import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { AUTH_ENABLED } from "@/lib/auth-config";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export async function updateSession(request: NextRequest) {
  if (!AUTH_ENABLED) return NextResponse.next({ request });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-app-user-email");
  let refreshedCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];
  let refreshedHeaders: Record<string, string> = {};
  let supabaseResponse = NextResponse.next({
    request: { headers: requestHeaders },
  });

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        refreshedCookies = cookiesToSet;
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        requestHeaders.set("cookie", request.cookies.toString());
        refreshedHeaders = headers;

        supabaseResponse = NextResponse.next({
          request: { headers: requestHeaders },
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
        Object.entries(headers).forEach(([name, value]) =>
          supabaseResponse.headers.set(name, value)
        );
      },
    },
  });

  const { data: authData } = await supabase.auth.getClaims();
  const email =
    typeof authData?.claims.email === "string"
      ? authData.claims.email.trim().toLowerCase()
      : "";
  const pathname = request.nextUrl.pathname;
  const publicPaths = ["/login", "/auth/confirm", "/api/auth/request-link"];
  const isPublic = publicPaths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  );
  const applyRefreshedAuth = (response: NextResponse) => {
    refreshedCookies.forEach(({ name, value, options }) =>
      response.cookies.set(name, value, options)
    );
    Object.entries(refreshedHeaders).forEach(([name, value]) =>
      response.headers.set(name, value)
    );
    return response;
  };

  if (isPublic) {
    if (pathname === "/login" && email) {
      const { data: allowed } = await supabase
        .from("app_users")
        .select("email")
        .eq("email", email)
        .eq("working_status", "permanent")
        .maybeSingle();
      if (allowed) return NextResponse.redirect(new URL("/", request.url));
    }
    return supabaseResponse;
  }

  if (pathname.startsWith("/api/")) {
    const { data: allowed, error: allowlistError } = email
      ? await supabase
          .from("app_users")
          .select("email")
          .eq("email", email)
          .eq("working_status", "permanent")
          .maybeSingle()
      : { data: null, error: null };

    if (allowlistError) {
      console.error("API allowlist lookup failed:", allowlistError);
      return applyRefreshedAuth(
        NextResponse.json(
          { message: "Authorization service unavailable" },
          { status: 503 }
        )
      );
    }

    if (!email || !allowed) {
      return applyRefreshedAuth(
        NextResponse.json({ message: "Unauthorized" }, { status: 401 })
      );
    }

    requestHeaders.set("x-app-user-email", email);
    const authorizedResponse = NextResponse.next({
      request: { headers: requestHeaders },
    });
    return applyRefreshedAuth(authorizedResponse);
  }

  let authorized = false;
  if (email) {
    const { data: allowed } = await supabase
      .from("app_users")
      .select("email")
      .eq("email", email)
      .eq("working_status", "permanent")
      .maybeSingle();
    authorized = Boolean(allowed);
  }

  if (!authorized) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return supabaseResponse;
}
