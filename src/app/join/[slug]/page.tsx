import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { createEnrollmentSessionToken, verifyShopQrToken } from "@/utils/customer-qr-tokens";
import { CustomerEnrollmentForm } from "@/components/CustomerEnrollmentForm";
import { walletAvailability } from "@/lib/wallet";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Join the loyalty club",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function JoinShopPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ code?: string }>;
}) {
  const { slug } = await params;
  const { code = "" } = await searchParams;
  const qrIsValid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && verifyShopQrToken(slug, code);
  const enrollmentSession = qrIsValid ? createEnrollmentSessionToken(slug) : "";
  const supabase = await createClient();
  const { data, error } = qrIsValid
    ? await supabase.rpc("get_public_shop_status", { target_slug: slug })
    : { data: null, error: null };
  const shop = Array.isArray(data) ? data[0] : data;
  const wallet = walletAvailability();

  return <main className="customer-page">
    <div className="customer-brand">BARBER<span>OS</span></div>
    {shop && enrollmentSession ? <CustomerEnrollmentForm slug={slug} sessionToken={enrollmentSession} appleWalletAvailable={wallet.apple} googleWalletAvailable={wallet.google} shop={{
      shop_name: shop.shop_name,
      stamp_goal: shop.stamp_goal,
      loyalty_icon: shop.loyalty_icon,
      loyalty_logo_path: shop.loyalty_logo_path,
      waiting_count: Number(shop.waiting_count),
      in_service_count: Number(shop.in_service_count),
    }}/> : <section className="customer-enrollment"><p className="customer-eyebrow">BarberOS</p><h1>{!qrIsValid ? "This shop QR has expired" : error ? "Sign-up isn’t ready yet" : "This shop link isn’t available"}</h1><p className="customer-intro">{!qrIsValid ? "Scan the current QR code displayed by the shop to continue." : error ? "The shop owner needs to finish the customer QR setup. Please try again later." : "Ask the shop for a current loyalty QR code."}</p></section>}
    <footer className="customer-footer">A loyalty card for this shop</footer>
  </main>;
}
