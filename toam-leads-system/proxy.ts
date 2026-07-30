import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";

// Optimistic check only (cookie presence, no DB) — Proxy runs on every
// request including prefetches, so a DB round-trip here would be wasteful.
// The real, authoritative check (session validity + inactivity timeout) runs
// in requireUser()/requireAdmin() (lib/authGuard.ts) inside each admin page
// and API route, per Next.js's own recommended auth pattern.
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isAdminRoute = path.startsWith("/admin") && path !== "/admin/login";
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value);

  if (isAdminRoute && !hasSessionCookie) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
