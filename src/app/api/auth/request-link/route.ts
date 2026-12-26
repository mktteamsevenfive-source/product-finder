import { NextRequest, NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { email?: string } | null;
  const email = body?.email?.trim().toLowerCase() || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ message: "กรุณากรอกอีเมลให้ถูกต้อง" }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const supabase = createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: allowed, error: allowlistError } = await supabase.rpc(
    "is_app_user_allowed",
    { candidate_email: email }
  );

  if (allowlistError) {
    console.error("Allowlist lookup failed:", allowlistError);
    return NextResponse.json({ message: "ไม่สามารถตรวจสอบสิทธิ์ได้ กรุณาลองใหม่" }, { status: 500 });
  }
  if (!allowed) {
    return NextResponse.json({ message: "อีเมลนี้ไม่มีสิทธิ์เข้าใช้งาน" }, { status: 403 });
  }

  const origin = request.nextUrl.origin;
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${origin}/auth/confirm`,
      shouldCreateUser: true,
    },
  });

  if (error) {
    console.error("Magic link request failed:", error);
    if (error.status === 429 || error.code === "over_email_send_rate_limit") {
      return NextResponse.json(
        { message: "ส่งอีเมลครบโควตารายชั่วโมงของระบบแล้ว กรุณารอประมาณ 1 ชั่วโมงแล้วลองใหม่" },
        { status: 429, headers: { "Retry-After": "3600" } }
      );
    }
    return NextResponse.json({ message: "ส่งลิงก์เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }

  return NextResponse.json({ message: "ส่งลิงก์เข้าสู่ระบบไปยังอีเมลแล้ว" });
}
