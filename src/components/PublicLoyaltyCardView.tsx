"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { LoyaltyCard } from "@/components/LoyaltyCard";
import { createClient } from "@/utils/supabase/client";

type PublicCard = {
  shop_name: string;
  customer_name: string;
  stamps: number;
  stamp_goal: number;
  loyalty_icon: string;
  loyalty_logo_path: string | null;
  waiting_count: number;
  in_service_count: number;
  customer_queue_enabled: boolean;
  customer_queue_status: "waiting" | "in_chair" | null;
  customer_queue_position: number | null;
};

function logoUrl(path: string | null) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return base && path ? `${base}/storage/v1/object/public/shop-logos/${path}` : null;
}

export function PublicLoyaltyCardView({ token, initialCard, appleWalletAvailable, googleWalletAvailable }: { token: string; initialCard: PublicCard; appleWalletAvailable: boolean; googleWalletAvailable: boolean }) {
  const [card, setCard] = useState(initialCard);
  const [copied, setCopied] = useState(false);
  const [url, setUrl] = useState("");
  const [joining, setJoining] = useState(false);
  const [queueMessage, setQueueMessage] = useState("");
  const [queueError, setQueueError] = useState("");

  useEffect(() => {
    setUrl(`${window.location.origin}/card/${token}`);
    const supabase = createClient();
    async function refreshQueue() {
      const { data } = await supabase.rpc("get_public_loyalty_card", { target_token: token });
      const latest = Array.isArray(data) ? data[0] : data;
      if (latest) setCard((current) => ({
        ...current,
        stamps: Number(latest.stamps),
        stamp_goal: Number(latest.stamp_goal),
        waiting_count: Number(latest.waiting_count),
        in_service_count: Number(latest.in_service_count),
        customer_queue_enabled: latest.customer_queue_enabled === true,
        customer_queue_status: latest.customer_queue_status === "waiting" || latest.customer_queue_status === "in_chair" ? latest.customer_queue_status : null,
        customer_queue_position: latest.customer_queue_position == null ? null : Number(latest.customer_queue_position),
      }));
    }
    const interval = window.setInterval(() => void refreshQueue(), 60_000);
    return () => window.clearInterval(interval);
  }, [token]);

  async function joinQueue() {
    setJoining(true);
    setQueueError("");
    setQueueMessage("");
    try {
      const { data, error } = await createClient().rpc("join_public_shop_queue", { target_token: token });
      if (error) {
        setQueueError(error.message.includes("QUEUE_DISABLED")
          ? "Online check-in is currently turned off by the shop."
          : "Could not join the queue. Please ask someone at the shop for help.");
        return;
      }
      const entry = Array.isArray(data) ? data[0] : data;
      if (!entry || (entry.queue_status !== "waiting" && entry.queue_status !== "in_chair")) {
        setQueueError("Could not confirm your place in the queue. Please check with the shop.");
        return;
      }
      setCard((current) => ({
        ...current,
        waiting_count: Number(entry.waiting_count),
        in_service_count: Number(entry.in_service_count),
        customer_queue_status: entry.queue_status,
        customer_queue_position: entry.queue_position == null ? null : Number(entry.queue_position),
      }));
      setQueueMessage(entry.queue_status === "in_chair"
        ? "Your service has started."
        : `You’re in the queue${entry.queue_position ? ` at position ${entry.queue_position}` : ""}.`);
    } catch {
      setQueueError("Could not join the queue. Check your connection and try again.");
    } finally {
      setJoining(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return <section className="customer-card-result">
    <p className="customer-eyebrow">{card.shop_name}</p>
    <h1>Your loyalty card</h1>
    <LoyaltyCard customerName={card.customer_name} stamps={card.stamps} goal={card.stamp_goal} shopName={card.shop_name} logoUrl={logoUrl(card.loyalty_logo_path)} icon={card.loyalty_icon}/>
    {appleWalletAvailable && <a className="button button-primary customer-wallet-button" href={`/api/wallet/apple/${encodeURIComponent(token)}`}><Image src="/Wallet_App_icon_iOS_12.png" width={26} height={26} alt="" aria-hidden="true"/><span>Add to Apple Wallet</span></a>}
    {googleWalletAvailable && <a className="button button-outline customer-wallet-button" href={`/api/wallet/google/${encodeURIComponent(token)}`}><Image src="/google-wallet.png" width={26} height={26} alt="" aria-hidden="true"/><span>Add to Google Wallet</span></a>}
    <div className="public-queue-count" aria-live="polite"><strong>{card.waiting_count}</strong> waiting <span>·</span> <strong>{card.in_service_count}</strong> in service</div>
    <p className="customer-refresh-note">Queue count refreshes every 60 seconds.</p>
    {card.customer_queue_enabled && <div className="customer-queue-join">
      {card.customer_queue_status ? <div className="customer-queue-status" role="status">
        <strong>{card.customer_queue_status === "waiting" ? "You’re in the queue" : "Your service has started"}</strong>
        {card.customer_queue_status === "waiting" && card.customer_queue_position && <span>Position {card.customer_queue_position}</span>}
      </div> : <>
        <p>Join the general queue without choosing a service or barber. Staff will take you next.</p>
        <button className="button button-primary" type="button" disabled={joining} onClick={() => void joinQueue()}>{joining ? "Joining…" : "Join the queue"}</button>
      </>}
      {queueMessage && <p className="settings-success" role="status">{queueMessage}</p>}
      {queueError && <p className="auth-error" role="alert">{queueError}</p>}
    </div>}
    <div className="personal-qr">{url ? <QRCodeSVG value={url} size={192} level="Q" marginSize={4} title="Private QR code for your loyalty card"/> : <div className="personal-qr-placeholder" aria-hidden="true"/>}<span>Save this personal QR</span></div>
    <button className="button button-outline customer-copy-link" type="button" onClick={() => void copyLink()}>{copied ? "Link copied" : "Copy private card link"}</button>
    <p className="customer-privacy-note">Anyone with this private link can view this card. Keep it to yourself.</p>
  </section>;
}
