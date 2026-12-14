import { createClient } from "@/utils/supabase/server";

const tokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type WalletCard = {
  shop_name: string;
  customer_name: string;
  stamps: number;
  stamp_goal: number;
  loyalty_icon: string;
  loyalty_logo_path: string | null;
  wallet_latitude: number | null;
  wallet_longitude: number | null;
  wallet_relevant_text: string | null;
};

export function isWalletToken(value: string) {
  return tokenPattern.test(value);
}

export async function getWalletCard(token: string): Promise<WalletCard | null> {
  if (!isWalletToken(token)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_public_loyalty_card", { target_token: token });
  if (error) throw new Error("Could not load this loyalty card.");
  const card = Array.isArray(data) ? data[0] : data;
  if (!card) return null;

  return {
    shop_name: String(card.shop_name),
    customer_name: String(card.customer_name),
    stamps: Number(card.stamps),
    stamp_goal: Number(card.stamp_goal),
    loyalty_icon: String(card.loyalty_icon ?? "scissors"),
    loyalty_logo_path: card.loyalty_logo_path ? String(card.loyalty_logo_path) : null,
    wallet_latitude: card.wallet_latitude == null ? null : Number(card.wallet_latitude),
    wallet_longitude: card.wallet_longitude == null ? null : Number(card.wallet_longitude),
    wallet_relevant_text: card.wallet_relevant_text ? String(card.wallet_relevant_text) : null,
  };
}

export function walletAvailability() {
  const hasAppUrl = Boolean(process.env.NEXT_PUBLIC_APP_URL?.trim());
  return {
    apple: Boolean(
      hasAppUrl &&
      process.env.APPLE_WALLET_PASS_TYPE_ID &&
        process.env.APPLE_WALLET_TEAM_ID &&
        process.env.APPLE_WALLET_WWDR_CERT_BASE64 &&
        process.env.APPLE_WALLET_SIGNER_CERT_BASE64 &&
        process.env.APPLE_WALLET_SIGNER_KEY_BASE64
    ),
    google: Boolean(
      hasAppUrl &&
      process.env.GOOGLE_WALLET_ISSUER_ID &&
        process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL &&
        process.env.GOOGLE_WALLET_PRIVATE_KEY
    ),
  };
}

export function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}.`);
  return value;
}

export function base64Env(name: string) {
  return Buffer.from(requiredEnv(name), "base64");
}

export function makeCardUrl(origin: string, token: string) {
  return new URL(`/card/${encodeURIComponent(token)}`, origin).toString();
}

export function appOrigin() {
  const configured = requiredEnv("NEXT_PUBLIC_APP_URL");
  const url = new URL(configured);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("NEXT_PUBLIC_APP_URL must use HTTPS outside localhost.");
  }
  return url.origin;
}
