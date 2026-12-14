import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isPublicRoute =
    pathname === "/login" ||
    pathname === "/auth/callback" ||
    pathname.startsWith("/card/") ||
    pathname.startsWith("/join/") ||
    pathname.startsWith("/api/customer-enrollment");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !publishableKey) {
    return isPublicRoute
      ? NextResponse.next({ request })
      : NextResponse.redirect(new URL("/login", request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  function redirectWithSession(url: URL) {
    const redirectResponse = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
    return redirectResponse;
  }

  if (!user && !isPublicRoute) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return redirectWithSession(loginUrl);
  }

  let isPlatformAdmin = false;
  if (user) {
    const { data } = await supabase.rpc("is_platform_admin");
    isPlatformAdmin = data === true;
    const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
    const isAuthUtility = pathname === "/login" || pathname.startsWith("/auth/") || pathname.startsWith("/account/");
    if (isPlatformAdmin && !isAdminPage && !isAuthUtility) {
      return redirectWithSession(new URL("/admin", request.url));
    }
  }

  if (user?.app_metadata?.barberos_setup_pending === true && pathname !== "/account/setup-pending") {
    return redirectWithSession(new URL("/account/setup-pending", request.url));
  }

  if (user?.app_metadata?.must_change_password === true && user.app_metadata?.barberos_setup_pending !== true && pathname !== "/account/change-password") {
    return redirectWithSession(new URL("/account/change-password", request.url));
  }

  if (user && pathname === "/login") {
    return redirectWithSession(new URL(isPlatformAdmin ? "/admin" : user.app_metadata?.must_change_password === true ? "/account/change-password" : "/", request.url));
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|theme-init\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
