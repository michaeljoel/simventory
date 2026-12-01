import { type NextRequest, NextResponse } from "next/server";

// Must match SESSION_COOKIE in lib/session.ts. It's duplicated here because
// lib/session.ts is server-only and proxy code should stay self-contained.
const SESSION_COOKIE = "simventory_session";

/*
 * Optimistic check that runs before every page: if there's no session cookie
 * at all, go straight to /login. The real check (is the cookie valid, is the
 * user active, what's their role?) happens in lib/dal.ts close to the data.
 */
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has(SESSION_COOKIE);
  if (!hasSession && request.nextUrl.pathname !== "/login") {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Skip static files, images and the health check (the load balancer
  // calls /api/health without a cookie and must get a 200, not a redirect).
  matcher: [
    "/((?!api/health|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
