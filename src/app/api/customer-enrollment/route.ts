import { NextResponse } from "next/server";
import { createAdminClient, getAdminKey } from "@/utils/supabase/admin";
import { verifyEnrollmentSessionToken } from "@/utils/customer-qr-tokens";
import { getClientIp, hashIp, readJsonValues, text } from "@/utils/customer-enrollment-http";
import { hashCode } from "@/utils/customer-email-code";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const parsed = await readJsonValues(request);
  if ("error" in parsed) return parsed.error;
  const values = parsed.values;

  const slug = text(values.slug);
  const name = text(values.name);
  const sessionToken = text(values.sessionToken);
  const email = text(values.email).toLowerCase();
  const code = text(values.code);
  if (text(values.website)) return NextResponse.json({ error: "The form could not be submitted." }, { status: 400 });
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || name.length < 1 || name.length > 120) {
    return NextResponse.json({ error: "Check your name." }, { status: 400 });
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (!/^\d{6}$/.test(code)) return NextResponse.json({ error: "Enter the 6-digit code from your email." }, { status: 400 });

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

  const { data: status, error: verifyError } = await supabase.rpc("verify_customer_email_code", {
    target_slug: slug,
    input_email: email,
    input_code_hash: hashCode(slug, email, code),
  });
  if (verifyError) {
    if (verifyError.code === "PGRST202" || verifyError.code === "42883" || verifyError.code === "42P01") {
      return NextResponse.json({ error: "Email verification setup is incomplete. Ask the shop owner to run the latest Supabase migration." }, { status: 503 });
    }
    console.error("Verify email code RPC failed", { code: verifyError.code, message: verifyError.message });
    return NextResponse.json({ error: "Could not check your code. Try again." }, { status: 400 });
  }
  if (status === "INVALID") return NextResponse.json({ error: "That code is not correct. Check the email and try again." }, { status: 400 });
  if (status === "LOCKED") return NextResponse.json({ error: "Too many wrong codes. Request a new code." }, { status: 429 });
  if (status !== "OK") return NextResponse.json({ error: "That code expired. Request a new code." }, { status: 410 });

  const requestHost = new URL(request.url).hostname;
  const isLocalHost = requestHost === "localhost" || requestHost === "127.0.0.1" || requestHost === "::1" || requestHost === "[::1]";
  const allowRepeatNetwork = process.env.NODE_ENV === "development"
    && isLocalHost
    && process.env.CUSTOMER_ENROLLMENT_ALLOW_REPEAT_NETWORKS === "true";

  const { data, error } = await supabase.rpc("enroll_public_loyalty_customer", {
    target_slug: slug,
    input_customer_name: name,
    input_customer_email: email,
    input_allow_marketing: values.marketingConsent === true,
    input_ip_hash: hashIp(clientIp, adminKey),
    input_allow_repeat_network: allowRepeatNetwork,
  });

  if (error) {
    if (error.message.includes("IP_ALREADY_USED")) return NextResponse.json({ error: "A card has already been created from this network for this shop." }, { status: 409 });
    if (error.message.includes("DUPLICATE_EMAIL")) return NextResponse.json({ error: "A card already exists for this email at this shop." }, { status: 409 });
    if (error.message.includes("DUPLICATE_CONTACT")) return NextResponse.json({ error: "A card already exists for this email at this shop." }, { status: 409 });
    if (error.message.includes("DUPLICATE_PHONE")) return NextResponse.json({ error: "A card already exists for this phone number at this shop." }, { status: 409 });
    if (error.message.includes("INVALID_NAME")) return NextResponse.json({ error: "Enter a valid name." }, { status: 400 });
    if (error.message.includes("INVALID_EMAIL")) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    if (error.message.includes("INVALID_REQUEST")) return NextResponse.json({ error: "The sign-up request expired. Scan the shop QR again." }, { status: 400 });
    if (error.message.includes("EMAIL_NOT_VERIFIED")) return NextResponse.json({ error: "Your code expired. Request a new code." }, { status: 410 });
    if (error.message.includes("RATE_LIMITED")) return NextResponse.json({ error: "Too many sign-ups from this connection. Try again in a few minutes." }, { status: 429 });
    if (error.message.includes("SHOP_NOT_FOUND")) return NextResponse.json({ error: "This shop link is no longer available." }, { status: 404 });
    if (error.code === "42P01" && error.message.includes("customer_qr_enrollment_")) {
      return NextResponse.json({ error: "Customer sign-up tables are missing. Run supabase/migrations/2026-12-13_repair_customer_enrollment_tables.sql in the Supabase SQL Editor." }, { status: 503 });
    }
    if (error.code === "PGRST202" || error.code === "42883") return NextResponse.json({ error: "Customer QR setup is incomplete. Ask the shop owner to run the latest Supabase migration." }, { status: 503 });
    console.error("Customer enrollment RPC failed", { code: error.code, message: error.message });
    const message = process.env.NODE_ENV === "development"
      ? `Could not create your loyalty card: ${error.message} (${error.code}).`
      : "Could not create your loyalty card. Check your details and try again.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const card = Array.isArray(data) ? data[0] : data;
  if (!card?.public_token) {
    console.error("Customer enrollment returned no card token", { hasData: Boolean(data) });
    const message = process.env.NODE_ENV === "development"
      ? "Customer enrollment finished without returning a card token. Check that the latest customer enrollment migration is installed."
      : "Could not create your loyalty card. Try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json({ card }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
