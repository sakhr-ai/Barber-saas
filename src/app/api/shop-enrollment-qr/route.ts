import { NextResponse } from "next/server";
import { createShopQrToken, getTokenExpiry } from "@/utils/customer-qr-tokens";
import { createClient } from "@/utils/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("slug")?.trim() ?? "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return NextResponse.json({ error: "Choose a valid shop." }, { status: 400 });
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json({ error: "Shop QR generation is not configured." }, { status: 503 });
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to generate this shop QR." }, { status: 401 });

  const { data: shop, error: shopError } = await supabase
    .from("shops")
    .select("slug")
    .eq("slug", slug)
    .maybeSingle();
  if (shopError || !shop) return NextResponse.json({ error: "You don’t have access to this shop." }, { status: 403 });

  try {
    const token = createShopQrToken(slug);
    const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
    const joinUrl = new URL(`/join/${slug}`, appUrl);
    joinUrl.searchParams.set("code", token);
    return NextResponse.json({ url: joinUrl.toString(), expiresAt: getTokenExpiry(token) }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Shop QR generation is not configured." }, { status: 503 });
  }
}
