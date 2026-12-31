import { NextRequest, NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import {
  getStorageClient,
  getSupabaseStorageClient,
  isStorageConfigured,
  isSupabaseStorageConfigured,
  STORAGE_BUCKET_NAME,
  SUPABASE_IMAGES_BUCKET,
} from "@/lib/storage";
import { verifyToken } from "@/lib/auth";
import { APP_CONFIG } from "@/lib/constants";
import { ROBOTS_NOINDEX_HEADER } from "@/lib/accessControl";

export const dynamic = "force-dynamic";

const MIME_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const ALLOWED_PREFIXES = new Set(["phones", "ads", "supabase"]);
const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i;

const PRIVATE_SECURITY_HEADERS = {
  "X-Robots-Tag": ROBOTS_NOINDEX_HEADER,
  Vary: "Cookie, Authorization",
};

async function requireAdminSession(request: NextRequest): Promise<boolean> {
  const authHeader = request.headers.get("authorization");
  const cookieToken = request.cookies.get(APP_CONFIG.authCookieName)?.value;
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.substring(7).trim()
    : cookieToken;

  if (!token) return false;
  const payload = await verifyToken(token);
  return Boolean(payload);
}

export async function GET(
  request: NextRequest,
  { params }: { params: { path?: string[] } }
) {
  try {
    // 0. Yetkili yönetici oturumu zorunlu (Defense-in-depth)
    const authorized = await requireAdminSession(request);
    if (!authorized) {
      return NextResponse.json(
        { success: false, error: "Yetkisiz erişim." },
        {
          status: 403,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate, private",
            ...PRIVATE_SECURITY_HEADERS,
          },
        }
      );
    }

    const pathSegments = params.path;

    if (!pathSegments || pathSegments.length !== 2) {
      return new NextResponse("Geçersiz görsel yolu.", {
        status: 400,
        headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
      });
    }

    const [prefix, filename] = pathSegments;

    if (!ALLOWED_PREFIXES.has(prefix)) {
      return new NextResponse("Yetkisiz görsel dizini.", {
        status: 403,
        headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
      });
    }

    if (!SAFE_FILENAME_REGEX.test(filename)) {
      return new NextResponse("Geçersiz veya güvensiz dosya adı.", {
        status: 400,
        headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
      });
    }

    const ext = filename.split(".").pop()?.toLowerCase() || "jpg";

    // A. Gizli Supabase Storage bucket (phone-images) proxy'si
    if (prefix === "supabase") {
      if (!isSupabaseStorageConfigured()) {
        return new NextResponse("Supabase depolama yapılandırılmamış.", {
          status: 503,
          headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
        });
      }

      const supabase = getSupabaseStorageClient();
      const { data, error } = await supabase.storage
        .from(SUPABASE_IMAGES_BUCKET)
        .download(filename);

      if (error || !data) {
        return new NextResponse("Görsel bulunamadı.", {
          status: 404,
          headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
        });
      }

      const arrayBuffer = await data.arrayBuffer();
      const contentType = data.type || MIME_TYPES[ext] || "image/jpeg";

      return new NextResponse(Buffer.from(arrayBuffer), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "private, max-age=300, must-revalidate",
          "Content-Length": String(arrayBuffer.byteLength),
          ...PRIVATE_SECURITY_HEADERS,
        },
      });
    }

    // B. Cloudflare R2 (phones / ads) proxy'si
    if (!isStorageConfigured()) {
      console.error("Cloudflare R2 yapılandırması eksik.");
      return new NextResponse("Depolama servisi yapılandırılmamış.", {
        status: 503,
        headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
      });
    }

    const key = `${prefix}/${filename}`;
    const s3 = getStorageClient();

    try {
      const command = new GetObjectCommand({
        Bucket: STORAGE_BUCKET_NAME,
        Key: key,
      });

      const s3Response = await s3.send(command);

      if (!s3Response.Body) {
        return new NextResponse("Görsel içeriği boş.", {
          status: 404,
          headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
        });
      }

      const clientEtag = request.headers.get("if-none-match");
      if (s3Response.ETag && clientEtag === s3Response.ETag) {
        return new NextResponse(null, {
          status: 304,
          headers: {
            "Cache-Control": "private, max-age=300, must-revalidate",
            ...PRIVATE_SECURITY_HEADERS,
          },
        });
      }

      const contentType = s3Response.ContentType || MIME_TYPES[ext] || "image/jpeg";
      const byteArray = await s3Response.Body.transformToByteArray();

      return new NextResponse(Buffer.from(byteArray), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "private, max-age=300, must-revalidate",
          ...(s3Response.ETag ? { ETag: s3Response.ETag } : {}),
          ...(s3Response.ContentLength ? { "Content-Length": String(s3Response.ContentLength) } : {}),
          ...PRIVATE_SECURITY_HEADERS,
        },
      });
    } catch (s3Error: unknown) {
      const err = s3Error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404) {
        return new NextResponse("Görsel bulunamadı.", {
          status: 404,
          headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
        });
      }
      console.error("R2 görsel getirme hatası:", s3Error);
      return new NextResponse("Görsel yüklenirken sunucu hatası oluştu.", {
        status: 500,
        headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
      });
    }
  } catch (error) {
    console.error("Görsel sunma API genel hatası:", error);
    return new NextResponse("Sunucu hatası.", {
      status: 500,
      headers: { "Cache-Control": "no-store", ...PRIVATE_SECURITY_HEADERS },
    });
  }
}
