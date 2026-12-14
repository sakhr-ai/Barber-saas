import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { PKPass } from "passkit-generator";
import { appOrigin, base64Env, getWalletCard, makeCardUrl, requiredEnv } from "@/lib/wallet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const card = await getWalletCard(token);
    if (!card) return NextResponse.json({ error: "This loyalty card link is unavailable." }, { status: 404 });

    const icon = await readFile(join(process.cwd(), "public", "wallet-icon.png"));
    const pass = new PKPass(
      {
        "pass.json": Buffer.from(JSON.stringify({
          formatVersion: 1,
          passTypeIdentifier: requiredEnv("APPLE_WALLET_PASS_TYPE_ID"),
          serialNumber: token,
          teamIdentifier: requiredEnv("APPLE_WALLET_TEAM_ID"),
          organizationName: "BarberOS",
          description: `${card.shop_name} loyalty card`,
          logoText: card.shop_name,
          ...(card.wallet_latitude !== null && card.wallet_longitude !== null ? {
            locations: [{
              latitude: card.wallet_latitude,
              longitude: card.wallet_longitude,
              relevantText: card.wallet_relevant_text?.trim() || `You're near ${card.shop_name}.`,
            }],
          } : {}),
          foregroundColor: "rgb(245, 247, 239)",
          backgroundColor: "rgb(37, 42, 34)",
          labelColor: "rgb(184, 203, 140)",
          storeCard: { primaryFields: [], secondaryFields: [], auxiliaryFields: [], backFields: [] },
        })),
        "icon.png": icon,
        "icon@2x.png": await readFile(join(process.cwd(), "public", "wallet-icon@2x.png")),
      },
      {
        wwdr: base64Env("APPLE_WALLET_WWDR_CERT_BASE64"),
        signerCert: base64Env("APPLE_WALLET_SIGNER_CERT_BASE64"),
        signerKey: base64Env("APPLE_WALLET_SIGNER_KEY_BASE64"),
        signerKeyPassphrase: process.env.APPLE_WALLET_SIGNER_KEY_PASSPHRASE,
      },
    );

    pass.primaryFields.push({ key: "stamps", label: "STAMPS", value: `${card.stamps} / ${card.stamp_goal}` });
    pass.secondaryFields.push({ key: "member", label: "MEMBER", value: card.customer_name });
    pass.auxiliaryFields.push({ key: "shop", label: "SHOP", value: card.shop_name });
    pass.setBarcodes({ format: "PKBarcodeFormatQR", message: makeCardUrl(appOrigin(), token), messageEncoding: "utf-8" });

    return new Response(new Uint8Array(pass.getAsBuffer()), {
      headers: {
        "Content-Type": "application/vnd.apple.pkpass",
        "Content-Disposition": `attachment; filename="barberos-${token}.pkpass"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Apple Wallet pass generation failed", error);
    const missingConfig = error instanceof Error && error.message.startsWith("Missing APPLE_WALLET_");
    return NextResponse.json(
      { error: missingConfig ? "Apple Wallet has not been configured yet." : "Could not create the Apple Wallet pass." },
      { status: missingConfig ? 503 : 500 },
    );
  }
}
