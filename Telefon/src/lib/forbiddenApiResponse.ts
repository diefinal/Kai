import { NextResponse } from "next/server";
import { ROBOTS_NOINDEX_HEADER } from "@/lib/accessControl";

export function forbiddenApiResponse() {
  return NextResponse.json(
    { success: false, error: "Bu servis dış erişime kapatılmıştır." },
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
