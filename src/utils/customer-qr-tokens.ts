import { createHmac, timingSafeEqual } from "node:crypto";
import { getAdminKey } from "@/utils/supabase/admin";

const SHOP_QR_TTL_SECONDS = 90;
const ENROLLMENT_SESSION_TTL_SECONDS = 15 * 60;

function createToken(kind: string, slug: string, ttlSeconds: number) {
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const signature = createHmac("sha256", getAdminKey())
    .update(`${kind}:${slug}:${expiresAt}`)
    .digest("hex");
  return `${expiresAt}.${signature}`;
}

function verifyToken(kind: string, slug: string, token: string, ttlSeconds: number) {
  const [expiresText, signature, extra] = token.split(".");
  if (!expiresText || !signature || extra !== undefined || !/^\d{10}$/.test(expiresText) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const expiresAt = Number(expiresText);
  const now = Math.floor(Date.now() / 1000);
  if (expiresAt <= now || expiresAt > now + ttlSeconds) return false;

  const expected = createHmac("sha256", getAdminKey())
    .update(`${kind}:${slug}:${expiresAt}`)
    .digest();
  return timingSafeEqual(Buffer.from(signature, "hex"), expected);
}

export function createShopQrToken(slug: string) {
  return createToken("shop-qr", slug, SHOP_QR_TTL_SECONDS);
}

export function verifyShopQrToken(slug: string, token: string) {
  return verifyToken("shop-qr", slug, token, SHOP_QR_TTL_SECONDS);
}

export function createEnrollmentSessionToken(slug: string) {
  return createToken("customer-enrollment", slug, ENROLLMENT_SESSION_TTL_SECONDS);
}

export function verifyEnrollmentSessionToken(slug: string, token: string) {
  return verifyToken("customer-enrollment", slug, token, ENROLLMENT_SESSION_TTL_SECONDS);
}

export function getTokenExpiry(token: string) {
  const [expiresText] = token.split(".");
  return Number(expiresText) * 1000;
}
