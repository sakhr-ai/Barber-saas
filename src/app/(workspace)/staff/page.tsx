"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useShopData, type ShopQueueEntry } from "@/components/ShopData";
import { useWorkspace } from "@/components/WorkspaceContext";
import { ArrowRight, Camera, Check, Gift, RotateCw, ScanLine, Scissors, TicketCheck, UserRound } from "lucide-react";

type StaffCard = { id: string; customerId: string; name: string; stamps: number };

function describeError(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return "Something went wrong. Please try again.";
}

export default function StaffPage() {
  return <StaffDashboard />;
}

function StaffDashboard() {
  const { activeShop, loading: workspaceLoading } = useWorkspace();
  const { queue, barbers, loading, error, refresh, advanceQueueEntry, undoQueueEntry, findLoyaltyCard, awardVisitStamps, redeemLoyaltyReward, addCustomerWalkIn } = useShopData();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cardInput, setCardInput] = useState("");
  const [card, setCard] = useState<StaffCard | null>(null);
  const [stampVisit, setStampVisit] = useState("");
  const [stampCount, setStampCount] = useState(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [queueNotice, setQueueNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [walkInService, setWalkInService] = useState("Classic cut");
  const [walkInBarber, setWalkInBarber] = useState("");
  const [pendingUndo, setPendingUndo] = useState<{ id: string; customerId: string; name: string; completed: boolean; expiresAt: number } | null>(null);

  const waiting = queue.filter((entry) => entry.status === "Waiting");
  const inChair = queue.filter((entry) => entry.status === "In chair");
  const completedToday = queue.filter((entry) => entry.status === "Done" && entry.completedAt && new Date(entry.completedAt).toDateString() === new Date().toDateString());

  useEffect(() => { if (!walkInBarber && barbers[0]) setWalkInBarber(barbers[0].id); }, [walkInBarber, barbers]);
  useEffect(() => {
    if (!pendingUndo) return;
    const timer = window.setTimeout(() => {
      setPendingUndo(null);
      setQueueNotice((message) => message.replace(" Undo is available for 30 seconds.", ""));
    }, Math.max(0, pendingUndo.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pendingUndo]);

  const handleScanValue = useCallback(async (value: string) => {
    setCameraOpen(false);
    setActionError("");
    setNotice("");
    try {
      const found = await findLoyaltyCard(value);
      if (!found) throw new Error("No loyalty card found for this shop. Check that the customer is showing their BarberOS card.");
      setCard(found);
      setCardInput("");
      setStampVisit("");
      setStampCount(1);
      setReason("");
    } catch (scanError) {
      setActionError(describeError(scanError));
    }
  }, [findLoyaltyCard]);

  async function submitCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await handleScanValue(cardInput);
  }

  async function changeVisit(entry: ShopQueueEntry) {
    setActionError("");
    setNotice("");
    setQueueNotice("");
    setBusy(true);
    const expiresAt = Date.now() + 30_000;
    try {
      const result = await advanceQueueEntry(entry.id);
      if (entry.status === "In chair" && card?.customerId === entry.customerId) {
        setCard((current) => current ? { ...current, stamps: current.stamps + 1 } : null);
      }
      setPendingUndo({ id: entry.id, customerId: entry.customerId, name: entry.name, completed: entry.status === "In chair", expiresAt });
      setQueueNotice(`${entry.name}’s service ${entry.status === "Waiting" ? "started" : "was completed"}.${result.refreshed ? " Undo is available for 30 seconds." : " The queue did not refresh; use Refresh. Undo is available for 30 seconds."}`);
    } catch (visitError) {
      setActionError(describeError(visitError));
    } finally { setBusy(false); }
  }

  async function undoVisit() {
    if (!pendingUndo) return;
    setActionError("");
    setBusy(true);
    try {
      const result = await undoQueueEntry(pendingUndo.id);
      if (pendingUndo.completed && card?.customerId === pendingUndo.customerId) {
        setCard((current) => current ? { ...current, stamps: Math.max(0, current.stamps - 1) } : null);
      }
      setQueueNotice(`${pendingUndo.name}’s visit was restored to ${pendingUndo.completed ? "the chair" : "the queue"}.${result.refreshed ? "" : " The queue did not refresh; use Refresh."}`);
      setPendingUndo(null);
    } catch (undoError) {
      const message = describeError(undoError);
      setActionError(message.includes("UNDO_WINDOW_EXPIRED")
        ? "The 30-second undo window has expired."
        : message.includes("LOYALTY_ACTIVITY_CHANGED")
          ? "This visit can’t be undone because loyalty stamps have since been redeemed or adjusted."
          : "Could not undo this visit. Refresh the queue and try again.");
      setPendingUndo(null);
    } finally { setBusy(false); }
  }

  async function awardStamps(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!card || !stampVisit) return;
    setActionError("");
    setNotice("");
    setBusy(true);
    try {
      const currentVisitStamps = eligibleVisits.find((entry) => entry.id === stampVisit)?.stampsAwardedForVisit ?? 0;
      await awardVisitStamps(stampVisit, card.id, stampCount, reason);
      const addedStamps = stampCount - currentVisitStamps;
      setCard((current) => current ? { ...current, stamps: current.stamps + addedStamps } : null);
      setNotice(addedStamps ? `${addedStamps} ${addedStamps === 1 ? "stamp" : "stamps"} added for ${card.name}.` : `This visit already has ${stampCount} stamp${stampCount === 1 ? "" : "s"}.`);
      setStampVisit("");
      setStampCount(1);
      setReason("");
    } catch (awardError) {
      setActionError(describeError(awardError));
    } finally { setBusy(false); }
  }

  async function redeemReward() {
    if (!card || !activeShop) return;
    setActionError("");
    setNotice("");
    setBusy(true);
    try {
      await redeemLoyaltyReward(card.id);
      const remaining = Math.max(0, card.stamps - activeShop.loyalty_stamp_goal);
      setCard({ ...card, stamps: remaining });
      setNotice(`Reward redeemed for ${card.name}.`);
    } catch (redeemError) {
      setActionError(describeError(redeemError));
    } finally { setBusy(false); }
  }

  async function createCustomerWalkIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!card || !walkInBarber) return;
    setActionError("");
    setNotice("");
    setBusy(true);
    try {
      await addCustomerWalkIn(card.customerId, walkInService, walkInBarber);
      setNotice(`Walk-in added for ${card.name}. One stamp is added when service is completed; scan again to add a bonus.`);
    } catch (walkInError) {
      setActionError(describeError(walkInError));
    } finally { setBusy(false); }
  }

  const maxStamps = activeShop?.loyalty_max_stamps_per_visit ?? 1;
  const eligibleVisits = card ? queue.filter((entry) => entry.customerId === card.customerId && entry.status === "Done" && entry.stampsAwardedForVisit < maxStamps) : [];
  const selectedVisitStamps = eligibleVisits.find((entry) => entry.id === stampVisit)?.stampsAwardedForVisit ?? 0;
  const stampOptions = Array.from({ length: Math.max(0, maxStamps - Math.max(1, selectedVisitStamps) + 1) }, (_, index) => Math.max(1, selectedVisitStamps) + index);
  const activeCustomerVisit = card ? queue.some((entry) => entry.customerId === card.customerId && entry.status !== "Done") : false;
  const completedCustomerVisitToday = card ? queue.some((entry) => entry.customerId === card.customerId && entry.status === "Done" && entry.completedAt && new Date(entry.completedAt).toDateString() === new Date().toDateString()) : false;

  if (!workspaceLoading && activeShop?.role !== "barber") {
    return <div className="page-content"><div className="staff-access panel"><UserRound size={20}/><div><h1>Employee access only</h1><p>This workspace is for a barber account invited by the shop owner.</p></div></div></div>;
  }

  return <div className="page-content staff-page">
    <div className="page-heading staff-heading">
      <div><div className="eyebrow">Staff workspace <span className="eyebrow-line"/></div><h1>{activeShop?.name ?? "Shop floor"}</h1><p className="page-subtitle">Your shift, the live queue, and customer loyalty.</p></div>
      <button className="button button-outline" onClick={() => void refresh()} disabled={loading}><RotateCw size={15}/> Refresh</button>
    </div>

    <section className="staff-stats" aria-label="Today's shop activity">
      <article><span>Waiting</span><strong>{loading ? "—" : waiting.length}</strong><small>Ready for a chair</small></article>
      <article><span>In chair</span><strong>{loading ? "—" : inChair.length}</strong><small>Service in progress</small></article>
      <article><span>Completed today</span><strong>{loading ? "—" : completedToday.length}</strong><small>Visits finished today</small></article>
    </section>

    <section className="panel staff-queue" aria-labelledby="staff-queue-title">
      <div className="panel-header"><div><div className="section-kicker">Shop floor</div><h2 id="staff-queue-title">Active visits</h2></div><span className="staff-live"><i/> Live shop queue</span></div>
      {error && <p className="auth-error queue-error" role="alert">{error}</p>}
      {queueNotice && <p className="staff-notice" role="status"><Check size={15}/>{queueNotice}{pendingUndo && <button type="button" disabled={busy} onClick={() => void undoVisit()}>Undo</button>}</p>}
      <div className="staff-visit-list">{queue.filter((entry) => entry.status !== "Done").map((entry) => <article className="staff-visit" key={entry.id}><span className={`client-avatar ${entry.color}`}>{entry.initials}</span><div className="staff-visit-main"><strong>{entry.name}</strong><span>{entry.service} · {entry.barber}</span></div><div className="staff-visit-time"><b>{entry.time}</b><small>{entry.status === "Waiting" ? entry.wait : "In service"}</small></div><span className={`status-pill ${entry.status.toLowerCase().replace(" ", "-")}`}><i/>{entry.status}</span><button className="button button-outline staff-visit-action" disabled={busy} onClick={() => void changeVisit(entry)}>{entry.status === "Waiting" ? "Start service" : "Complete service"}<ArrowRight size={14}/></button></article>)}
        {!loading && !queue.some((entry) => entry.status !== "Done") && <p className="staff-empty">No active visits. The shop queue is clear.</p>}
        {loading && <p className="staff-empty">Loading today’s visits…</p>}
      </div>
    </section>

    <section className="staff-scan panel" aria-labelledby="staff-scan-title">
      <div className="staff-scan-copy"><span className="staff-scan-icon"><ScanLine size={20}/></span><div><div className="section-kicker">Customer check-in</div><h2 id="staff-scan-title">Scan a loyalty card</h2><p>Find the customer, review completed visits, and add bonus stamps where they fit.</p></div></div>
      <div className="staff-scan-actions"><button className="button button-primary" onClick={() => { setActionError(""); setCameraOpen((open) => !open); }}><Camera size={16}/>{cameraOpen ? "Close camera" : "Open camera"}</button><form className="staff-card-form" onSubmit={(event) => void submitCard(event)}><label className="sr-only" htmlFor="staff-card-link">Paste a customer card link or QR token</label><input id="staff-card-link" value={cardInput} onChange={(event) => setCardInput(event.target.value)} placeholder="Paste card link or QR token" required/><button className="button button-outline" type="submit" disabled={busy}>Find card</button></form></div>
      {cameraOpen && <CameraScanner onDetected={(value) => void handleScanValue(value)} />}
      {actionError && <p className="auth-error staff-alert" role="alert">{actionError}</p>}
      {notice && <p className="staff-notice" role="status"><Check size={15}/>{notice}</p>}
    </section>

      {card && activeShop && <section className="staff-card-detail panel" aria-labelledby="staff-customer-title">
      <div className="staff-customer-head"><span className="staff-customer-avatar">{card.name.trim().split(/\s+/).slice(0,2).map((part) => part[0] ?? "").join("").toUpperCase()}</span><div><div className="section-kicker">Loyalty card</div><h2 id="staff-customer-title">{card.name}</h2><p>{card.stamps} stamps · reward at {activeShop.loyalty_stamp_goal}</p></div><button className="button button-outline" onClick={() => setCard(null)}>Close</button></div>
      {card.stamps >= activeShop.loyalty_stamp_goal && <div className="staff-reward-ready"><Gift size={18}/><div><strong>Reward ready</strong><span>Redeeming uses {activeShop.loyalty_stamp_goal} stamps. Any extra stamps carry forward.</span></div><button className="button button-primary" disabled={busy} onClick={() => void redeemReward()}>Redeem reward</button></div>}
      <form className="staff-award-form" onSubmit={(event) => void awardStamps(event)}>
        <div><div className="section-kicker">Award for a visit</div><h3>Choose a completed service</h3></div>
        <label>Completed visit<select required value={stampVisit} onChange={(event) => { const selectedVisit = eligibleVisits.find((entry) => entry.id === event.target.value); setStampVisit(event.target.value); setStampCount(Math.max(1, selectedVisit?.stampsAwardedForVisit ?? 0)); }}><option value="">Choose a visit</option>{eligibleVisits.map((entry) => <option value={entry.id} key={entry.id}>{entry.service} · {entry.barber} · {new Date(entry.createdAt).toLocaleDateString()}</option>)}</select></label>
        <label>Total stamps for this visit<select disabled={!stampVisit} value={stampCount} onChange={(event) => setStampCount(Number(event.target.value))}>{stampOptions.map((value) => <option key={value} value={value}>{value} {value === 1 ? "stamp" : "stamps"} total</option>)}</select></label>
        <p className="muted-copy">One stamp is added automatically when service is completed. Scan the card to award more.</p>
        {stampCount > 1 && <label className="staff-reason">Reason for extra stamps<input required maxLength={240} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. service recovery or opening offer"/></label>}
        <button className="button button-primary" type="submit" disabled={busy || !stampVisit || stampCount <= selectedVisitStamps}><Scissors size={15}/>{busy ? "Saving…" : "Save visit stamps"}</button>
        {!eligibleVisits.length && <p className="muted-copy staff-empty-visits">No completed visit with room for bonus stamps. Each visit has a limit of {activeShop.loyalty_max_stamps_per_visit}.</p>}
      </form>
      {!eligibleVisits.length && !activeCustomerVisit && !completedCustomerVisitToday && <form className="staff-walkin-form" onSubmit={(event) => void createCustomerWalkIn(event)}><strong>Start a walk-in for {card.name}</strong><label>Service<select value={walkInService} onChange={(event) => setWalkInService(event.target.value)}><option>Classic cut</option><option>Skin fade</option><option>Beard trim</option><option>Cut &amp; beard</option></select></label><label>Barber<select required value={walkInBarber} onChange={(event) => setWalkInBarber(event.target.value)}><option value="">Choose barber</option>{barbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.displayName}</option>)}</select></label><button className="button button-outline" type="submit" disabled={busy || !barbers.length}>Add walk-in to queue</button></form>}
      {activeCustomerVisit && <p className="muted-copy staff-empty-visits">This customer already has an active visit. Complete that service before starting another.</p>}
    </section>}

    <p className="staff-footnote"><TicketCheck size={14}/> Stamps are recorded against completed visits. Every award is linked to your signed-in staff account.</p>
  </div>;
}

function CameraScanner({ onDetected }: { onDetected: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const detectedRef = useRef(false);
  const [message, setMessage] = useState("Starting camera…");

  useEffect(() => {
    let cancelled = false;
    let scanner: { destroy: () => void; start: () => Promise<void> } | null = null;
    if (!window.isSecureContext) {
      setMessage("Camera access requires a secure connection. Paste the customer’s private card link below.");
      return;
    }
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) {
      setMessage("Camera access requires a secure connection. Paste the customer’s private card link below.");
      return;
    }
    void import("qr-scanner").then(({ default: QrScanner }) => {
      if (cancelled || !videoRef.current) return;
      scanner = new QrScanner(videoRef.current, (result) => {
        if (detectedRef.current) return;
        detectedRef.current = true;
        onDetected(result.data);
      }, { preferredCamera: "environment", highlightScanRegion: true, returnDetailedScanResult: true, onDecodeError: () => undefined });
      return scanner.start().then(() => setMessage("Point the camera at the customer’s BarberOS QR."));
    }).catch(() => setMessage("Camera could not start. Check permission or paste the customer’s private card link below."));
    return () => { cancelled = true; scanner?.destroy(); };
  }, [onDetected]);

  return <div className="staff-camera"><video ref={videoRef} autoPlay muted playsInline aria-label="Camera view for scanning a customer QR"/><div className="staff-camera-frame" aria-hidden="true"/><p>{message}</p></div>;
}
