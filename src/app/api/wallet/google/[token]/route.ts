import { createSign } from "node:crypto";
import { NextResponse } from "next/server";
import { appOrigin, getWalletCard, makeCardUrl, requiredEnv } from "@/lib/wallet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signJwt(payload: object, privateKey: string) {
  const signingInput = `${encode({ alg: "RS256", typ: "JWT" })}.${encode(payload)}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  return `${signingInput}.${signer.sign(privateKey).toString("base64url")}`;
}

function getGooglePrivateKey() {
  const key = requiredEnv("GOOGLE_WALLET_PRIVATE_KEY").replaceAll("\\n", "\n").trim();
  if (!key.startsWith("-----BEGIN PRIVATE KEY-----") && !key.startsWith("-----BEGIN RSA PRIVATE KEY-----")) {
    throw new Error("GOOGLE_WALLET_PRIVATE_KEY must be the PEM private_key value from your Google Cloud service-account JSON file.");
  }
  return key;
}

function assertPublicWalletOrigin(origin: string) {
  const { hostname, protocol } = new URL(origin);
  const isLocalHost = hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "::1";
  if (protocol !== "https:" || isLocalHost) {
    throw new Error("Google Wallet needs NEXT_PUBLIC_APP_URL to be a publicly reachable HTTPS address. Use the deployed app URL or an HTTPS tunnel, and make sure the shop logo and card page are publicly accessible.");
  }
}

function shopLogoUrl(path: string | null) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!path || !supabaseUrl) {
    throw new Error("Add a shop logo in shop settings before creating a Google Wallet pass.");
  }
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  return `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/shop-logos/${safePath}`;
}

async function getGoogleAccessToken(serviceEmail: string, privateKey: string) {
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt({
    iss: serviceEmail,
    scope: "https://www.googleapis.com/auth/wallet_object.issuer",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }, privateKey);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 600);
    throw new Error(`Google Wallet authentication failed (${response.status}): ${detail || "No error details returned."}`);
  }
  const result = await response.json() as { access_token?: string };
  if (!result.access_token) throw new Error("Google Wallet did not return an access token.");
  return result.access_token;
}

async function saveObject(accessToken: string, method: "GET" | "POST" | "PUT", path: string, body?: object) {
  const response = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 600);
    throw new Error(`Google Wallet API returned ${response.status}: ${detail || "No error details returned."}`);
  }
  return await response.json() as Record<string, unknown>;
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const card = await getWalletCard(token);
    if (!card) return NextResponse.json({ error: "This loyalty card link is unavailable." }, { status: 404 });

    const issuerId = requiredEnv("GOOGLE_WALLET_ISSUER_ID");
    const serviceEmail = requiredEnv("GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL");
    const privateKey = getGooglePrivateKey();
    const origin = appOrigin();
    assertPublicWalletOrigin(origin);
    const logoUrl = shopLogoUrl(card.loyalty_logo_path);
    const classId = `${issuerId}.barberos_loyalty`;
    const objectId = `${issuerId}.${token.replaceAll("-", "_")}`;
    const accessToken = await getGoogleAccessToken(serviceEmail, privateKey);

    const passClass = {
      id: classId,
      issuerName: card.shop_name,
      reviewStatus: "UNDER_REVIEW",
      programName: card.shop_name,
      programLogo: {
        sourceUri: { uri: logoUrl },
        contentDescription: { defaultValue: { language: "en-US", value: card.shop_name } },
      },
    };
    const existingClass = await saveObject(accessToken, "GET", `loyaltyClass/${encodeURIComponent(classId)}`);
    if (!existingClass) {
      try {
        await saveObject(accessToken, "POST", "loyaltyClass", passClass);
      } catch (error) {
        // A concurrent first save can create the shared class before this request.
        const check = await saveObject(accessToken, "GET", `loyaltyClass/${encodeURIComponent(classId)}`);
        if (!check) throw error;
      }
    } else {
      await saveObject(accessToken, "PUT", `loyaltyClass/${encodeURIComponent(classId)}`, {
        ...existingClass,
        issuerName: card.shop_name,
        programName: card.shop_name,
        programLogo: passClass.programLogo,
      });
    }

    const passObject = {
      id: objectId,
      classId,
      state: "ACTIVE",
      accountId: token,
      accountName: card.customer_name,
      loyaltyPoints: { label: "Stamps", balance: { string: `${card.stamps} / ${card.stamp_goal}` } },
      barcode: { type: "QR_CODE", value: makeCardUrl(origin, token) },
      textModulesData: [{ header: "Shop", body: card.shop_name, id: "shop" }],
      merchantLocations: card.wallet_latitude !== null && card.wallet_longitude !== null
        ? [{ latitude: card.wallet_latitude, longitude: card.wallet_longitude }]
        : [],
    };
    const existing = await saveObject(accessToken, "GET", `loyaltyObject/${encodeURIComponent(objectId)}`);
    if (existing) {
      await saveObject(accessToken, "PUT", `loyaltyObject/${encodeURIComponent(objectId)}`, { ...existing, ...passObject });
    } else {
      await saveObject(accessToken, "POST", "loyaltyObject", passObject);
    }

    const saveToken = signJwt({
      iss: serviceEmail,
      aud: "google",
      typ: "savetowallet",
      origins: [new URL(origin).host],
      payload: { loyaltyObjects: [{ id: objectId }] },
    }, privateKey);
    const url = `https://pay.google.com/gp/v/save/${saveToken}`;
    return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) {
    console.error("Google Wallet save link creation failed", error);
    const missingConfig = error instanceof Error && error.message.startsWith("Missing GOOGLE_WALLET_");
    const detail = error instanceof Error ? error.message : "Unknown error.";
    const invalidServiceAccountSignature = /invalid_grant[\s\S]*Invalid JWT Signature/i.test(detail);
    return NextResponse.json(
      {
        error: missingConfig
          ? "Google Wallet has not been configured yet."
          : process.env.NODE_ENV === "development" && invalidServiceAccountSignature
            ? "Google rejected the service-account signature. Set GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL and GOOGLE_WALLET_PRIVATE_KEY from the same active Google Cloud service-account JSON key, then restart the dev server."
          : process.env.NODE_ENV === "development"
            ? `Could not create the Google Wallet save link: ${detail}`
            : "Could not create the Google Wallet save link.",
      },
      { status: missingConfig ? 503 : 500 },
    );
  }
}
