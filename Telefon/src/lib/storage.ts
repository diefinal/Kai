import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

export const STORAGE_BUCKET_NAME = process.env.R2_BUCKET_NAME || "teknoreha-gorseller";
export const SUPABASE_IMAGES_BUCKET = "phone-images";
export const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const publicBaseUrl = process.env.R2_PUBLIC_URL?.replace(/\/$/, "");

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

let cachedClient: S3Client | null = null;
let cachedSupabaseClient: SupabaseClient | null = null;

export function isStorageConfigured(): boolean {
  return Boolean(accountId && accessKeyId && secretAccessKey);
}

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(supabaseUrl && supabaseSecretKey);
}

export function getSupabaseStorageClient(): SupabaseClient {
  if (!supabaseUrl || !supabaseSecretKey) {
    throw new Error(
      "Supabase Storage yapılandırması eksik. NEXT_PUBLIC_SUPABASE_URL ve SUPABASE_SECRET_KEY değişkenlerini tanımlayın."
    );
  }

  if (!cachedSupabaseClient) {
    cachedSupabaseClient = createClient(supabaseUrl, supabaseSecretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return cachedSupabaseClient;
}

export function getStorageClient(): S3Client {
  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Cloudflare R2 yapılandırması eksik. R2_ACCOUNT_ID, R2_ACCESS_KEY_ID ve R2_SECRET_ACCESS_KEY değişkenlerini tanımlayın."
    );
  }

  if (!cachedClient) {
    cachedClient = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  return cachedClient;
}

function getExtensionFromMime(mimeType: string): string {
  switch (mimeType) {
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    default:
      return ".jpg";
  }
}

async function uploadImage(
  buffer: Buffer | Uint8Array,
  mimeType: string,
  prefix = "phones"
): Promise<{ publicUrl: string; path: string }> {
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new Error("Desteklenmeyen dosya formatı. Yalnızca JPG, PNG veya WEBP formatı kabul edilir.");
  }

  if (buffer.byteLength > MAX_FILE_SIZE) {
    throw new Error("Dosya boyutu 5 MB sınırını aşıyor.");
  }

  const ext = getExtensionFromMime(mimeType);
  const path = `${prefix}/${crypto.randomUUID()}${ext}`;

  try {
    await getStorageClient().send(
      new PutObjectCommand({
        Bucket: STORAGE_BUCKET_NAME,
        Key: path,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: "private, max-age=300",
      })
    );
  } catch (error) {
    console.error("Cloudflare R2 yükleme hatası:", error);
    const message = error instanceof Error ? error.message : "Bilinmeyen R2 hatası";
    throw new Error(`Görsel R2'ye yüklenemedi: ${message}`);
  }

  const publicUrl = `/api/images/${path}`;

  return {
    publicUrl,
    path,
  };
}

export async function uploadPhoneImage(
  buffer: Buffer | Uint8Array,
  mimeType: string
): Promise<{ publicUrl: string; path: string }> {
  return uploadImage(buffer, mimeType, "phones");
}

export async function uploadAdImage(
  buffer: Buffer | Uint8Array,
  mimeType: string
): Promise<{ publicUrl: string; path: string }> {
  return uploadImage(buffer, mimeType, "ads");
}

export async function deletePhoneImage(imageUrlOrPath?: string | null): Promise<boolean> {
  if (!imageUrlOrPath || !isStorageConfigured()) {
    return false;
  }

  try {
    let path = imageUrlOrPath.trim();

    if (path.includes("/api/images/")) {
      const parts = path.split("/api/images/");
      if (parts.length > 1) {
        path = parts[1].split("?")[0];
      }
    } else if (publicBaseUrl && path.startsWith(`${publicBaseUrl}/`)) {
      path = path.slice(publicBaseUrl.length + 1).split("?")[0];
    } else if (path.includes(".r2.dev/")) {
      const parts = path.split(".r2.dev/");
      if (parts.length > 1) {
        path = parts[1].split("?")[0];
      }
    } else if (path.startsWith("http://") || path.startsWith("https://")) {
      return false;
    }

    if (!path.startsWith("phones/") && !path.startsWith("ads/")) {
      console.warn("Geçersiz silme yolu, atlandı:", path);
      return false;
    }

    await getStorageClient().send(
      new DeleteObjectCommand({
        Bucket: STORAGE_BUCKET_NAME,
        Key: path,
      })
    );
    return true;
  } catch (error) {
    console.warn("R2 görsel silme hatası:", error);
    return false;
  }
}
