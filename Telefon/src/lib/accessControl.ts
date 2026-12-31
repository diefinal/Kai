/**
 * Centralized access control policy for TeknoReha.
 * Only the authenticated admin panel on app.teknoreha.com is permitted.
 * All public storefront domains, preview domains, public pages, and public APIs return 403 Forbidden.
 */

export const ROBOTS_NOINDEX_HEADER = "noindex, nofollow, noarchive, nosnippet";

export const ALLOWED_ADMIN_STATIC_PATHS = new Set([
  "/favicon.ico",
  "/teknoreha-logo-animated.gif",
  "/TeknoReha-animated-logo.gif",
  "/teknoreha-logo.png",
  "/teknoreha-logo-v2.png",
]);

export const ALLOWED_AUTH_API_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/logout",
]);

export type AccessDecision =
  | { action: "robots" }
  | { action: "forbid"; isApi: boolean }
  | { action: "redirect_admin" }
  | { action: "allow_public_admin_asset" }
  | { action: "require_admin_api_auth" }
  | { action: "require_image_auth" }
  | { action: "require_admin_page_auth" };

/**
 * Normalizes a Host / X-Forwarded-Host header value to a lowercase hostname without port.
 */
export function normalizeHostname(hostHeader: string | null | undefined): string {
  if (!hostHeader) return "";
  const firstHost = hostHeader.split(",")[0]?.trim().toLowerCase() || "";
  return firstHost.split(":")[0]?.trim() || "";
}

/**
 * Determines whether a hostname is permitted to serve the admin application.
 * On Vercel deployments (VERCEL === "1"), ONLY app.teknoreha.com is allowed.
 * Locally (outside Vercel), localhost and 127.0.0.1 are also allowed for local testing.
 */
export function isAllowedAdminHost(
  hostname: string,
  isVercelEnv: boolean = process.env.VERCEL === "1"
): boolean {
  if (hostname === "app.teknoreha.com") {
    return true;
  }

  if (!isVercelEnv && (hostname === "localhost" || hostname === "127.0.0.1")) {
    return true;
  }

  return false;
}

/**
 * Returns true if the path belongs to any customer-facing showcase, SEO, or public API route.
 */
export function isExplicitlyBlockedPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  return (
    lower === "/musteri" ||
    lower.startsWith("/musteri/") ||
    lower === "/urun" ||
    lower.startsWith("/urun/") ||
    lower === "/api/public" ||
    lower.startsWith("/api/public/") ||
    lower === "/sitemap.xml" ||
    lower === "/sitemap" ||
    lower.startsWith("/sitemap-") ||
    lower === "/_next/image" ||
    lower.startsWith("/_next/image/")
  );
}

/**
 * Evaluates the access decision for a given hostname and pathname.
 */
export function evaluateRequestAccess(
  hostname: string,
  pathname: string,
  isVercelEnv: boolean = process.env.VERCEL === "1"
): AccessDecision {
  const lowerPath = pathname.toLowerCase();

  // Always serve disallow-all robots.txt so crawlers respect crawl restrictions
  if (lowerPath === "/robots.txt") {
    return { action: "robots" };
  }

  // Block ALL non-admin hosts (teknoreha.com, www.teknoreha.com, *.vercel.app, unknown hosts)
  if (!isAllowedAdminHost(hostname, isVercelEnv)) {
    return { action: "forbid", isApi: lowerPath.startsWith("/api/") };
  }

  // Even on app.teknoreha.com, explicitly block all showcase, SEO, image optimizer, and public API routes
  if (isExplicitlyBlockedPath(pathname)) {
    return { action: "forbid", isApi: lowerPath.startsWith("/api/") };
  }

  // Root of app.teknoreha.com redirects to /yonetim (which requires admin auth)
  if (pathname === "/") {
    return { action: "redirect_admin" };
  }

  // Admin login page and auth APIs
  if (pathname === "/login" || ALLOWED_AUTH_API_PATHS.has(pathname)) {
    return { action: "allow_public_admin_asset" };
  }

  // Allowed static branding assets needed by /login and /yonetim
  if (ALLOWED_ADMIN_STATIC_PATHS.has(pathname)) {
    return { action: "allow_public_admin_asset" };
  }

  // Protected image proxy API (/api/images/*)
  if (pathname === "/api/images" || pathname.startsWith("/api/images/")) {
    return { action: "require_image_auth" };
  }

  // Protected admin API (/api/admin/*)
  if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
    return { action: "require_admin_api_auth" };
  }

  // Protected admin pages (/yonetim and /yonetim/*)
  if (pathname === "/yonetim" || pathname.startsWith("/yonetim/")) {
    return { action: "require_admin_page_auth" };
  }

  // Default-deny all other paths
  return { action: "forbid", isApi: lowerPath.startsWith("/api/") };
}

/**
 * Sanitizes post-login redirect target so users can only be redirected inside /yonetim.
 */
export function sanitizeAdminRedirectPath(from: string | null | undefined): string {
  if (!from || typeof from !== "string") return "/yonetim";
  const trimmed = from.trim();
  if (trimmed === "/yonetim" || (trimmed.startsWith("/yonetim/") && !trimmed.startsWith("//"))) {
    return trimmed;
  }
  return "/yonetim";
}
