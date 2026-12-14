import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { walletAvailability } from "@/lib/wallet";
import { PublicLoyaltyCardView } from "@/components/PublicLoyaltyCardView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Your loyalty card",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CustomerCardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data } = uuidPattern.test(token)
    ? await supabase.rpc("get_public_loyalty_card", { target_token: token })
    : { data: null };
  const card = Array.isArray(data) ? data[0] : data;
  const wallet = walletAvailability();

  return <main className="customer-page">
    <div className="customer-brand">BARBER<span>OS</span></div>
    {card ? <PublicLoyaltyCardView token={token} appleWalletAvailable={wallet.apple} googleWalletAvailable={wallet.google} initialCard={{
      shop_name: card.shop_name,
      customer_name: card.customer_name,
      stamps: card.stamps,
      stamp_goal: card.stamp_goal,
      loyalty_icon: card.loyalty_icon,
      loyalty_logo_path: card.loyalty_logo_path,
      waiting_count: Number(card.waiting_count),
      in_service_count: Number(card.in_service_count),
      customer_queue_enabled: card.customer_queue_enabled === true,
      customer_queue_status: card.customer_queue_status === "waiting" || card.customer_queue_status === "in_chair" ? card.customer_queue_status : null,
      customer_queue_position: card.customer_queue_position == null ? null : Number(card.customer_queue_position),
    }}/> : <section className="customer-enrollment"><p className="customer-eyebrow">BarberOS</p><h1>This card link isn’t available</h1><p className="customer-intro">Ask the shop to scan its sign-up QR again.</p></section>}
    <footer className="customer-footer">A loyalty card for this shop</footer>
  </main>;
}
