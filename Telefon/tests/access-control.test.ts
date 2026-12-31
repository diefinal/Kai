import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateRequestAccess,
  isAllowedAdminHost,
  normalizeHostname,
  sanitizeAdminRedirectPath,
} from "../src/lib/accessControl";

describe("TeknoReha Storefront Lockdown & Access Control Policy", () => {
  it("normalizes Host and X-Forwarded-Host headers cleanly", () => {
    assert.equal(normalizeHostname("TeknoReha.com:443"), "teknoreha.com");
    assert.equal(normalizeHostname("www.teknoreha.com, proxy.internal"), "www.teknoreha.com");
    assert.equal(normalizeHostname("APP.TEKNOREHA.COM"), "app.teknoreha.com");
    assert.equal(normalizeHostname(null), "");
  });

  it("allows ONLY app.teknoreha.com in Vercel production/preview environments", () => {
    assert.equal(isAllowedAdminHost("app.teknoreha.com", true), true);
    assert.equal(isAllowedAdminHost("teknoreha.com", true), false);
    assert.equal(isAllowedAdminHost("www.teknoreha.com", true), false);
    assert.equal(isAllowedAdminHost("teknoreha.vercel.app", true), false);
    assert.equal(isAllowedAdminHost("teknoreha-abc123-team.vercel.app", true), false);
    assert.equal(isAllowedAdminHost("localhost", true), false);
    assert.equal(isAllowedAdminHost("localhost", false), true);
  });

  it("forbids ALL routes (except /robots.txt) on teknoreha.com and www.teknoreha.com", () => {
    const blockedHosts = [
      "teknoreha.com",
      "www.teknoreha.com",
      "teknoreha.vercel.app",
      "teknoreha-git-main-preview.vercel.app",
    ];
    const paths = [
      "/",
      "/musteri",
      "/musteri?stok=true",
      "/urun/apple-iphone-16",
      "/login",
      "/yonetim",
      "/yonetim/stoklar",
      "/sitemap.xml",
      "/teknoreha-logo.png",
      "/_next/image",
    ];

    for (const host of blockedHosts) {
      assert.deepEqual(evaluateRequestAccess(host, "/robots.txt", true), { action: "robots" });

      for (const p of paths) {
        assert.deepEqual(
          evaluateRequestAccess(host, p, true),
          { action: "forbid", isApi: false },
          `Expected 403 HTML for ${host}${p}`
        );
      }

      for (const apiPath of [
        "/api/public/products",
        "/api/public/ads",
        "/api/public/leads",
        "/api/public/exchange-rates",
        "/api/images/phones/test.jpg",
        "/api/admin/overview",
        "/api/auth/login",
      ]) {
        assert.deepEqual(
          evaluateRequestAccess(host, apiPath, true),
          { action: "forbid", isApi: true },
          `Expected 403 JSON for ${host}${apiPath}`
        );
      }
    }
  });

  it("blocks all customer showcase, SEO, and public API routes even on app.teknoreha.com", () => {
    const blockedOnAdminHost = [
      { path: "/musteri", isApi: false },
      { path: "/musteri/detay", isApi: false },
      { path: "/urun/xiaomi-15", isApi: false },
      { path: "/sitemap.xml", isApi: false },
      { path: "/sitemap-0.xml", isApi: false },
      { path: "/_next/image", isApi: false },
      { path: "/api/public/products", isApi: true },
      { path: "/api/public/products/xiaomi-15", isApi: true },
      { path: "/api/public/ads", isApi: true },
      { path: "/api/public/leads", isApi: true },
      { path: "/api/public/exchange-rates", isApi: true },
      { path: "/bilinmeyen-sayfa", isApi: false },
      { path: "/api/unknown", isApi: true },
    ];

    for (const item of blockedOnAdminHost) {
      assert.deepEqual(
        evaluateRequestAccess("app.teknoreha.com", item.path, true),
        { action: "forbid", isApi: item.isApi },
        `Expected forbid for app.teknoreha.com${item.path}`
      );
    }
  });

  it("allows and protects admin panel routes and authenticated APIs on app.teknoreha.com", () => {
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/", true), {
      action: "redirect_admin",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/login", true), {
      action: "allow_public_admin_asset",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/api/auth/login", true), {
      action: "allow_public_admin_asset",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/api/auth/logout", true), {
      action: "allow_public_admin_asset",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/yonetim", true), {
      action: "require_admin_page_auth",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/yonetim/raporlar", true), {
      action: "require_admin_page_auth",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/api/admin/overview", true), {
      action: "require_admin_api_auth",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/api/admin/exchange-rates", true), {
      action: "require_admin_api_auth",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/api/images/phones/sample.jpg", true), {
      action: "require_image_auth",
    });
    assert.deepEqual(evaluateRequestAccess("app.teknoreha.com", "/api/images/supabase/sample.png", true), {
      action: "require_image_auth",
    });
  });

  it("sanitizes post-login redirect paths to stay inside /yonetim", () => {
    assert.equal(sanitizeAdminRedirectPath("/yonetim/satislar"), "/yonetim/satislar");
    assert.equal(sanitizeAdminRedirectPath("/yonetim"), "/yonetim");
    assert.equal(sanitizeAdminRedirectPath("/musteri"), "/yonetim");
    assert.equal(sanitizeAdminRedirectPath("https://evil.com"), "/yonetim");
    assert.equal(sanitizeAdminRedirectPath("//evil.com/yonetim"), "/yonetim");
    assert.equal(sanitizeAdminRedirectPath(null), "/yonetim");
  });
});
