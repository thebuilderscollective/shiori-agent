import { NextResponse, type NextRequest } from "next/server";

/**
 * Middleware only handles the token-link path, because it is a plain string comparison and
 * therefore safe on the edge runtime. Password verification needs argon2 from `node:crypto`,
 * so it lives in the page and the login route instead.
 *
 * Anything without a valid `?key=` is passed through: the page decides whether to render the
 * dashboard or the login form.
 */
const TOKEN_COOKIE = "shiori_dash";

export function middleware(request: NextRequest) {
  const expected = process.env.DASHBOARD_TOKEN;
  const provided = request.nextUrl.searchParams.get("key");

  if (expected && provided && provided === expected) {
    // Redirect so the token does not linger in the address bar or in history.
    const clean = request.nextUrl.clone();
    clean.searchParams.delete("key");
    const response = NextResponse.redirect(clean);
    // Take the scheme from the forwarded header: behind Railway's proxy the request
    // arrives over plain http internally, which would drop the Secure flag.
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
    response.cookies.set(TOKEN_COOKIE, expected, {
      httpOnly: true,
      sameSite: "lax",
      secure: (forwardedProto ?? request.nextUrl.protocol.replace(":", "")) === "https",
      path: "/", // must cover /api/google-calendar/* too, not just /dashboard
      maxAge: 60 * 60 * 24 * 90,
    });
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard", "/dashboard/:path*"],
};
