import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { APP_CONFIG } from "@/lib/constants";
import {
  evaluateRequestAccess,
  normalizeHostname,
  ROBOTS_NOINDEX_HEADER,
} from "@/lib/accessControl";

const secretKey = new TextEncoder().encode(APP_CONFIG.jwtSecret);

const FORBIDDEN_HTML = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>403 Forbidden</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0;">
  <main style="text-align:center;padding:24px;max-width:420px;">
    <h1 style="font-size:24px;margin:0 0 8px 0;">403 Forbidden</h1>
    <p style="font-size:14px;color:#94a3b8;margin:0;">Bu kaynağa erişim kapalıdır.</p>
  </main>
</body>
</html>`;

function createForbiddenResponse(isApi: boolean): NextResponse {
  if (isApi) {
    return NextResponse.json(
      { success: false, error: "Erişim engellendi." },
      {
        status: 403,
        headers: {
          "X-Robots-Tag": ROBOTS_NOINDEX_HEADER,
          "Cache-Control": "no-store, no-cache, must-revalidate, private",
          Pragma: "no-cache",
        },
      }
    );
  }

  return new NextResponse(FORBIDDEN_HTML, {
    status: 403,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": ROBOTS_NOINDEX_HEADER,
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
    },
  });
}

function createRobotsResponse(): NextResponse {
  return new NextResponse("User-agent: *\nDisallow: /\n", {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": ROBOTS_NOINDEX_HEADER,
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

function extractToken(request: NextRequest): string | undefined {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.substring(7).trim();
  }
  return request.cookies.get(APP_CONFIG.authCookieName)?.value;
}

async function isAuthenticatedRequest(request: NextRequest, allowBearer: boolean): Promise<boolean> {
  const token = allowBearer
    ? extractToken(request)
    : request.cookies.get(APP_CONFIG.authCookieName)?.value;

  if (!token) return false;
  try {
    await jwtVerify(token, secretKey);
    return true;
  } catch {
    return false;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hostHeader =
    request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const hostname = normalizeHostname(hostHeader);

  const decision = evaluateRequestAccess(hostname, pathname);

  switch (decision.action) {
    case "robots":
      return createRobotsResponse();

    case "forbid":
      return createForbiddenResponse(decision.isApi);

    case "redirect_admin": {
      const response = NextResponse.redirect(new URL("/yonetim", request.url));
      response.headers.set("X-Robots-Tag", ROBOTS_NOINDEX_HEADER);
      response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
      return response;
    }

    case "allow_public_admin_asset": {
      const response = NextResponse.next();
      response.headers.set("X-Robots-Tag", ROBOTS_NOINDEX_HEADER);
      return response;
    }

    case "require_image_auth": {
      const authed = await isAuthenticatedRequest(request, true);
      if (!authed) {
        return createForbiddenResponse(true);
      }
      const response = NextResponse.next();
      response.headers.set("X-Robots-Tag", ROBOTS_NOINDEX_HEADER);
      return response;
    }

    case "require_admin_api_auth": {
      const authed = await isAuthenticatedRequest(request, true);
      if (!authed) {
        return NextResponse.json(
          { success: false, error: "Yetkisiz erişim. Giriş yapmanız gerekiyor." },
          {
            status: 401,
            headers: {
              "X-Robots-Tag": ROBOTS_NOINDEX_HEADER,
              "Cache-Control": "no-store, no-cache, must-revalidate, private",
            },
          }
        );
      }
      const response = NextResponse.next();
      response.headers.set("X-Robots-Tag", ROBOTS_NOINDEX_HEADER);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }

    case "require_admin_page_auth": {
      const authed = await isAuthenticatedRequest(request, false);
      if (!authed) {
        const loginUrl = new URL("/login", request.url);
        loginUrl.searchParams.set("from", pathname);
        const response = NextResponse.redirect(loginUrl);
        response.headers.set("X-Robots-Tag", ROBOTS_NOINDEX_HEADER);
        response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
        return response;
      }
      const response = NextResponse.next();
      response.headers.set("X-Robots-Tag", ROBOTS_NOINDEX_HEADER);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
  }
}

export const config = {
  matcher: ["/((?!_next/static).*)"],
};
