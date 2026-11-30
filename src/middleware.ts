import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  verifyAccessToken,
  verifyRefreshToken,
} from "@/lib/jwt";

const PUBLIC_PATHS = new Set(["/login"]);

function isStaticOrPublicAsset(pathname: string): boolean {
  return (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/") ||
    pathname === "/favicon.ico" ||
    /\.(png|jpg|jpeg|svg|webp|ico|css|js|map|woff2?)$/i.test(pathname)
  );
}

/**
 * Edge JWT Authentication Middleware:
 * - Protects workspace UI routes (e.g., `/`) by verifying HttpOnly JWT cookies via `jose`.
 * - Redirects unauthenticated visitors to `/login?next=<path>`.
 * - Redirects already-authenticated visitors on `/login` directly into `/`.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isStaticOrPublicAsset(pathname)) {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(ACCESS_COOKIE_NAME)?.value ?? "";
  const refreshToken = request.cookies.get(REFRESH_COOKIE_NAME)?.value ?? "";

  const validAccess = accessToken ? await verifyAccessToken(accessToken) : null;
  const validRefresh = !validAccess && refreshToken ? await verifyRefreshToken(refreshToken) : null;
  const hasValidSession = Boolean(validAccess || validRefresh);

  if (PUBLIC_PATHS.has(pathname)) {
    if (hasValidSession) {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  if (!hasValidSession) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
