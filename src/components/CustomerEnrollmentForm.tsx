"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { LoyaltyCard } from "@/components/LoyaltyCard";
import { createClient } from "@/utils/supabase/client";

type ShopStatus = {
  shop_name: string;
  stamp_goal: number;
  loyalty_icon: string;
  loyalty_logo_path: string | null;
  waiting_count: number;
  in_service_count: number;
};

type NewCard = {
  public_token: string;
  shop_name: string;
  customer_name: string;
  stamps: number;
  stamp_goal: number;
  loyalty_icon: string;
  loyalty_logo_path: string | null;
  waiting_count: number;
  in_service_count: number;
};

function logoUrl(path: string | null) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return base && path ? `${base}/storage/v1/object/public/shop-logos/${path}` : null;
}

export function CustomerEnrollmentForm({ slug, sessionToken, shop, appleWalletAvailable, googleWalletAvailable }: { slug: string; sessionToken: string; shop: ShopStatus; appleWalletAvailable: boolean; googleWalletAvailable: boolean }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"details" | "code">("details");
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState("");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [card, setCard] = useState<NewCard | null>(null);
  const [copied, setCopied] = useState(false);
  const [queue, setQueue] = useState({ waiting: Number(shop.waiting_count), inService: Number(shop.in_service_count) });
  const cardUrl = card && typeof window !== "undefined" ? `${window.location.origin}/card/${card.public_token}` : "";

  useEffect(() => {
    const supabase = createClient();
    async function refreshQueue() {
      const { data } = await supabase.rpc("get_public_shop_status", { target_slug: slug });
      const latest = Array.isArray(data) ? data[0] : data;
      if (latest) setQueue({ waiting: Number(latest.waiting_count), inService: Number(latest.in_service_count) });
    }
    const interval = window.setInterval(() => void refreshQueue(), 60_000);
    return () => window.clearInterval(interval);
  }, [slug]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function sendCode() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/customer-enrollment/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, sessionToken, email, website }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not send the code.");
      setStep("code");
      setCode("");
      setCooldown(30);
      setNotice(typeof result.developmentCode === "string"
        ? `Local test code: ${result.developmentCode}. It expires in 10 minutes.`
        : `We sent a 6-digit code to ${email.trim()}. It expires in 10 minutes.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not send the code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "details") {
      await sendCode();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/customer-enrollment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, sessionToken, name, email, code, marketingConsent, website }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not create your card.");
      setCard(result.card as NewCard);
      setQueue({ waiting: Number(result.card.waiting_count), inService: Number(result.card.in_service_count) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create your card. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyCardLink() {
    try {
      await navigator.clipboard.writeText(cardUrl);
      setCopied(true);
    } catch {
      setError("Copying is not available in this browser. You can scan the personal QR below.");
    }
  }

  if (card) return <section className="customer-card-result">
    <p className="customer-eyebrow">Your card is ready</p>
    <h1>Keep this link private</h1>
    <p className="customer-intro">Save the QR or bookmark the link. Anyone who has it can view this card.</p>
    <LoyaltyCard customerName={card.customer_name} stamps={card.stamps} goal={card.stamp_goal} shopName={card.shop_name} logoUrl={logoUrl(card.loyalty_logo_path)} icon={card.loyalty_icon}/>
    {appleWalletAvailable && <a className="button button-primary customer-wallet-button" href={`/api/wallet/apple/${encodeURIComponent(card.public_token)}`}><Image src="/Wallet_App_icon_iOS_12.png" width={26} height={26} alt="" aria-hidden="true"/><span>Add to Apple Wallet</span></a>}
    {googleWalletAvailable && <a className="button button-outline customer-wallet-button" href={`/api/wallet/google/${encodeURIComponent(card.public_token)}`}><Image src="/google-wallet.png" width={26} height={26} alt="" aria-hidden="true"/><span>Add to Google Wallet</span></a>}
    <div className="personal-qr"><QRCodeSVG value={cardUrl} size={192} level="Q" marginSize={4} title="Private QR code for your loyalty card"/><span>Personal card QR</span></div>
    <button className="button button-outline customer-copy-link" type="button" onClick={() => void copyCardLink()}>{copied ? "Link copied" : "Copy private card link"}</button>
    <div className="public-queue-count" aria-live="polite"><strong>{queue.waiting}</strong> waiting <span>·</span> <strong>{queue.inService}</strong> in service</div>
    <p className="customer-refresh-note">Queue count refreshes every 60 seconds.</p>
    <p className="customer-privacy-note">There is no card recovery by email yet. Keep this link somewhere you can find it.</p>
  </section>;

  return <section className="customer-enrollment">
    <p className="customer-eyebrow">{shop.shop_name}</p>
    <h1>Join the Regulars Club</h1>
    <p className="customer-intro">Add your name and email to create a card and check this shop’s queue. We’ll email you a 6-digit code to confirm it’s you.</p>
    <div className="public-queue-count" aria-live="polite"><strong>{queue.waiting}</strong> waiting <span>·</span> <strong>{queue.inService}</strong> in service</div>
    <p className="customer-refresh-note">Queue count refreshes every 60 seconds.</p>
    <form className="customer-enrollment-form" onSubmit={(event) => void submit(event)}>
      <label htmlFor="customer-name">Your name</label>
      <input id="customer-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} autoComplete="name" required readOnly={step === "code"}/>
      <label htmlFor="customer-email">Email</label>
      <input id="customer-email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} autoComplete="email" type="email" required readOnly={step === "code"}/>
      {step === "code" && <>
        <label htmlFor="customer-code">6-digit code</label>
        <input id="customer-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required autoFocus/>
        {notice && <p className="customer-refresh-note" role="status">{notice}</p>}
        <button className="button button-outline" type="button" disabled={busy || cooldown > 0} onClick={() => void sendCode()}>{cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}</button>
        <button className="button button-outline" type="button" disabled={busy} onClick={() => { setStep("details"); setCode(""); setError(""); setNotice(""); }}>Change email</button>
      </>}
      <label className="customer-consent"><input type="checkbox" checked={marketingConsent} onChange={(event) => setMarketingConsent(event.target.checked)}/><span>Send me news and offers from this shop</span></label>
      <div className="customer-honeypot" aria-hidden="true"><label htmlFor="customer-website">Website</label><input id="customer-website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)}/></div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit" disabled={busy}>{busy ? (step === "details" ? "Sending code…" : "Creating card…") : (step === "details" ? "Send verification code" : "Create my loyalty card")}</button>
    </form>
    <p className="customer-privacy-note">Use a new email for this shop. Only one card can be created per network address at this shop. Marketing messages are sent only if you choose the checkbox.</p>
  </section>;
}
