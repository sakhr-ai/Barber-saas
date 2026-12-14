import { NextResponse } from "next/server";
import { createAdminClient, getAdminKey } from "@/utils/supabase/admin";
import { verifyEnrollmentSessionToken } from "@/utils/customer-qr-tokens";
import { getClientIp, hashIp, readJsonValues, text } from "@/utils/customer-enrollment-http";
import { isAllowedEmailProvider } from "@/utils/email-providers";
import { EmailNotConfiguredError, generateCode, hashCode, sendCodeEmail } from "@/utils/customer-email-code";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const parsed = await readJsonValues(request);
  if ("error" in parsed) return parsed.error;
  const values = parsed.values;

  const slug = text(values.slug);
  const sessionToken = text(values.sessionToken);
  const email = text(values.email).toLowerCase();
  if (text(values.website)) return NextResponse.json({ error: "The form could not be submitted." }, { status: 400 });
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (!isAllowedEmailProvider(email)) {
    return NextResponse.json(
      { error: "Please use an email from a common provider such as Gmail, Outlook, Yahoo or iCloud." },
      { status: 400 },
    );
  }

  const clientIp = getClientIp(request);
  if (!clientIp) return NextResponse.json({ error: "Customer sign-up is unavailable on this host." }, { status: 503 });

  let supabase: ReturnType<typeof createAdminClient>;
  let adminKey: string;
  try {
    adminKey = getAdminKey();
    supabase = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Customer sign-up is not configured yet." }, { status: 503 });
  }

  if (!verifyEnrollmentSessionToken(slug, sessionToken)) {
    return NextResponse.json({ error: "This sign-up session expired. Scan the shop’s current QR code again." }, { status: 410 });
  }

  const code = generateCode();
  const { data, error } = await supabase.rpc("create_customer_email_code", {
    target_slug: slug,
    input_email: email,
    input_code_hash: hashCode(slug, email, code),
    input_ip_hash: hashIp(clientIp, adminKey),
  });

  if (error) {
    if (error.message.includes("DUPLICATE_EMAIL")) return NextResponse.json({ error: "A card already exists for this email at this shop." }, { status: 409 });
    if (error.message.includes("RATE_LIMITED")) return NextResponse.json({ error: "Too many codes requested. Wait a few minutes and try again." }, { status: 429 });
    if (error.message.includes("SHOP_NOT_FOUND")) return NextResponse.json({ error: "This shop link is no longer available." }, { status: 404 });
    if (error.message.includes("INVALID_EMAIL")) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    if (error.code === "PGRST202" || error.code === "42883" || error.code === "42P01") {
      return NextResponse.json({ error: "Email verification setup is incomplete. Ask the shop owner to run the latest Supabase migration." }, { status: 503 });
    }
    console.error("Create email code RPC failed", { code: error.code, message: error.message });
    return NextResponse.json({ error: "Could not send a code. Try again." }, { status: 400 });
  }

  if (process.env.NODE_ENV === "development") {
    return NextResponse.json(
      { sent: true, developmentCode: code },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    await sendCodeEmail({ to: email, code, shopName: typeof data === "string" && data ? data : "your barbershop" });
  } catch (caught) {
    if (caught instanceof EmailNotConfiguredError) {
      return NextResponse.json({ error: "Email sending is not configured yet." }, { status: 503 });
    }
    console.error("Sending verification email failed", caught);
    return NextResponse.json({ error: "We could not send the email. Check the address and try again." }, { status: 502 });
  }

  return NextResponse.json({ sent: true }, { headers: { "Cache-Control": "no-store" } });
}
