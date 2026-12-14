import { createHmac, randomInt } from "node:crypto";
import { getAdminKey } from "@/utils/supabase/admin";

export function generateCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashCode(slug: string, email: string, code: string) {
  return createHmac("sha256", getAdminKey()).update(`email-code:${slug}:${email}:${code}`).digest("hex");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

export class EmailNotConfiguredError extends Error {}

/** Sends the 6-digit code through Resend (https://resend.com). */
export async function sendCodeEmail({ to, code, shopName }: { to: string; code: string; shopName: string }) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !from) throw new EmailNotConfiguredError("Missing RESEND_API_KEY or RESEND_FROM_EMAIL.");

  const safeShop = escapeHtml(shopName);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `${code} is your ${shopName} verification code`,
      text: `Your ${shopName} verification code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this email.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:420px;margin:0 auto;padding:24px">
  <p style="margin:0 0 8px;color:#555">${safeShop}</p>
  <h1 style="margin:0 0 16px;font-size:20px">Your verification code</h1>
  <p style="margin:0 0 16px;font-size:34px;font-weight:700;letter-spacing:8px">${code}</p>
  <p style="margin:0;color:#555;font-size:14px">It expires in 10 minutes. If you did not request it, you can ignore this email.</p>
</div>`,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Resend returned ${response.status}: ${detail.slice(0, 300)}`);
  }
  if (process.env.NODE_ENV === "development") {
  console.log(`[DEV ONLY] Verification code for ${to}: ${code}`);
  return;
}
throw new EmailNotConfiguredError("Set BREVO_API_KEY + BREVO_SENDER_EMAIL, or RESEND_API_KEY + RESEND_FROM_EMAIL.");
}
