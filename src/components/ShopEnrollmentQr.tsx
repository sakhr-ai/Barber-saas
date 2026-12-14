"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Link2, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useWorkspace } from "@/components/WorkspaceContext";

type QrResponse = { url: string; expiresAt: number };

export function ShopEnrollmentQr() {
  const { activeShop } = useWorkspace();
  const activeShopSlug = activeShop?.slug;
  const [url, setUrl] = useState("");
  const [showingQr, setShowingQr] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refreshQr = useCallback(async () => {
    if (!activeShopSlug) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/shop-enrollment-qr?slug=${encodeURIComponent(activeShopSlug)}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not refresh the shop QR.");
      setUrl((result as QrResponse).url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not refresh the shop QR.");
    } finally {
      setLoading(false);
    }
  }, [activeShopSlug]);

  useEffect(() => {
    if (!showingQr) return;
    void refreshQr();
    const interval = window.setInterval(() => void refreshQr(), 60_000);
    return () => window.clearInterval(interval);
  }, [refreshQr, showingQr]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Current sign-up link copied. It expires shortly.");
    } catch {
      setMessage("Copying is not available in this browser.");
    }
  }

  function downloadQr() {
    const svg = document.querySelector<SVGSVGElement>("#shop-enrollment-qr svg");
    if (!svg || !activeShop) return;
    const source = new XMLSerializer().serializeToString(svg);
    const file = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const downloadUrl = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `${activeShop.slug}-loyalty-signup-expiring.svg`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1_000);
  }

  return <div className="shop-enrollment-qr">
    <button className="button button-primary" type="button" disabled={!activeShop || loading} onClick={() => showingQr ? void refreshQr() : setShowingQr(true)}>
      <QrCode size={16}/>{showingQr ? "Refresh shop sign-up QR" : "Show shop sign-up QR"}
    </button>
    {showingQr && url && <div className="shop-qr-preview">
      <div id="shop-enrollment-qr"><QRCodeSVG value={url} size={192} level="Q" marginSize={4} title={`Expiring loyalty sign-up QR for ${activeShop?.name ?? "shop"}`}/></div>
      <p>Customers scan to join {activeShop?.name}. The QR changes every 60 seconds; each displayed, copied or downloaded link expires after 90 seconds.</p>
      <code>{url}</code>
      <div className="shop-qr-actions">
        <button className="button button-outline" type="button" onClick={downloadQr}><Download size={14}/>Download current QR</button>
        <button className="button button-outline" type="button" onClick={() => void copyLink()}><Link2 size={14}/>Copy current link</button>
        <button className="button button-outline" type="button" onClick={() => { setShowingQr(false); setUrl(""); setError(""); setMessage(""); }}>Close</button>
      </div>
      {loading && <p className="success-copy" role="status">Refreshing QR…</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {message && <p className="success-copy" role="status">{message}</p>}
    </div>}
    {showingQr && loading && !url && <p className="muted-copy" role="status">Generating the current shop QR…</p>}
    {showingQr && error && !url && <p className="auth-error" role="alert">{error}</p>}
  </div>;
}
