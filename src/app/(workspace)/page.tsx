"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  ArrowUpRight, ArrowUpRightFromSquare, CircleHelp, RotateCw,
  Plus, Search, Check, ScanLine, QrCode
} from "lucide-react";
import { LoyaltyCard } from "@/components/LoyaltyCard";
import { useShopData } from "@/components/ShopData";
import { useWorkspace } from "@/components/WorkspaceContext";

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    const code = "code" in error && typeof error.code === "string" ? ` (${error.code})` : "";
    return `${error.message}${code}`;
  }
  return "Unknown error";
}

function undoErrorMessage(error: unknown) {
  const message = errorMessage(error);
  if (message.includes("UNDO_WINDOW_EXPIRED")) return "The 30-second undo window has expired.";
  if (message.includes("LOYALTY_ACTIVITY_CHANGED")) return "This visit can’t be undone because loyalty stamps have since been redeemed or adjusted.";
  if (message.includes("Not authorized") || message.includes("only undo")) return "You don’t have permission to undo this visit change.";
  return "Could not undo this visit. Refresh the queue and try again.";
}

function formatQueueTimestamp(value: string | null) {
  if (!value) return "Not yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function Page() {
  return <DashboardContent />;
}

function DashboardContent() {
  const { activeShop } = useWorkspace();
  const { queue, barbers, loyaltyCustomers, customerInsights, selectedCustomerId, selectedCustomer: loyaltyCustomer, loading, error, refresh, selectCustomer, addWalkIn, advanceQueueEntry, undoQueueEntry } = useShopData();
  const [filter, setFilter] = useState<"All" | "Waiting" | "In chair" | "Done">("All");
  const [query, setQuery] = useState("");
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInName, setWalkInName] = useState("");
  const [walkInService, setWalkInService] = useState("Classic cut");
  const [walkInBarber, setWalkInBarber] = useState("");
  const [walkInCustomerId, setWalkInCustomerId] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [queueNotice, setQueueNotice] = useState("");
  const [pendingUndo, setPendingUndo] = useState<{ id: string; name: string; status: "started" | "completed"; expiresAt: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!walkInBarber && barbers[0]) setWalkInBarber(barbers[0].id);
  }, [walkInBarber, barbers]);
  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || target?.isContentEditable || target?.matches("input, textarea, select")) return;
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key.toLowerCase() === "a") {
        event.preventDefault();
        setActionError("");
        setActionNotice("");
        setWalkInOpen(true);
      } else if (event.key === "Escape" && walkInOpen) {
        setWalkInOpen(false);
        if (walkInCustomerId) {
          setActionError("");
          setActionNotice("The customer record remains saved; no queue visit was added.");
          setWalkInCustomerId("");
          setWalkInName("");
        }
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [walkInOpen, walkInCustomerId]);
  useEffect(() => {
    if (!pendingUndo) return;
    const timer = window.setTimeout(() => {
      setPendingUndo(null);
      setQueueNotice((message) => message.replace(" Undo is available for 30 seconds.", ""));
    }, Math.max(0, pendingUndo.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pendingUndo]);
  const visible = useMemo(() => queue.filter((entry) => (filter === "All" || entry.status === filter) && `${entry.name} ${entry.service} ${entry.barber}`.toLowerCase().includes(query.toLowerCase())), [queue, filter, query]);
  const waiting = queue.filter((e) => e.status === "Waiting").length;
  const completed = queue.filter((e) => e.status === "Done").length;

  async function submitWalkIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!walkInName.trim()) return;
    setActionError("");
    setActionNotice("");
    try {
      const result = await addWalkIn(walkInName, walkInService, walkInBarber, walkInCustomerId || undefined);
      if (!result.queueAdded) {
        setWalkInCustomerId(result.customerId);
        setActionError("The customer record was saved, but the visit wasn’t added. Check the visit details and retry; this customer record will be reused.");
        return;
      }
      setActionNotice(result.refreshed
        ? `${walkInName.trim()} was added to the queue.`
        : "Walk-in added, but the queue didn’t refresh. Use Refresh queue to reload it.");
      setWalkInCustomerId("");
      setWalkInName("");
      setWalkInOpen(false);
      setFilter("All");
      setQuery("");
    } catch {
      setActionError("Could not add this visit. Check your shop role and database policies.");
    }
  }

  function cancelWalkIn() {
    setWalkInOpen(false);
    if (walkInCustomerId) {
      setActionError("");
      setActionNotice("The customer record remains saved; no queue visit was added.");
      setWalkInCustomerId("");
      setWalkInName("");
    }
  }

  async function changeQueueEntry(id: string, name: string, status: "Waiting" | "In chair") {
    setActionError("");
    setQueueNotice("");
    const expiresAt = Date.now() + 30_000;
    try {
      const result = await advanceQueueEntry(id);
      setPendingUndo({ id, name, status: status === "Waiting" ? "started" : "completed", expiresAt });
      setQueueNotice(`${name}’s service ${status === "Waiting" ? "started" : "was completed"}.${result.refreshed ? " Undo is available for 30 seconds." : " The queue did not refresh; use Refresh queue. Undo is available for 30 seconds."}`);
    } catch (error: unknown) {
      setActionError(process.env.NODE_ENV === "development" ? `Could not update visit: ${errorMessage(error)}` : "Could not update this visit. Check your shop role and database policies.");
    }
  }

  async function undoLastQueueChange() {
    if (!pendingUndo) return;
    setActionError("");
    try {
      const result = await undoQueueEntry(pendingUndo.id);
      setQueueNotice(`${pendingUndo.name}’s visit was restored to ${pendingUndo.status === "started" ? "the queue" : "in the chair"}.${result.refreshed ? "" : " The queue did not refresh; use Refresh queue."}`);
      setPendingUndo(null);
    } catch (error: unknown) {
      setActionError(undoErrorMessage(error));
      setPendingUndo(null);
    }
  }

  const selectedCustomer = loyaltyCustomer ?? { id: "", name: "Select a customer", stamps: 0, publicToken: null };
  const today = new Date().toDateString();
  const visitsToday = queue.filter((entry) => new Date(entry.createdAt).toDateString() === today).length;

  return <>
    <div className="page-content">
      <div className="page-heading">
        <div><div className="eyebrow">Shop floor <span className="eyebrow-line"/></div><h1>{activeShop?.name ?? "Your shop"}</h1><p className="page-subtitle">Today’s queue and customer activity</p></div>
        <div className="heading-actions"><button className="button button-primary" aria-keyshortcuts="A" onClick={() => { setActionError(""); setActionNotice(""); if (walkInOpen) cancelWalkIn(); else setWalkInOpen(true); }}><Plus size={16}/> Add walk-in <kbd>A</kbd></button></div>
      </div>

      {walkInOpen && <form className="walk-in-form" onSubmit={(event) => void submitWalkIn(event)}>
        <div className="walk-in-form-heading"><strong>Add a walk-in</strong><span>Saved to the active shop.</span></div>
        <label>Client name<input autoFocus required pattern=".*\S.*" title="Enter a client name" value={walkInName} onChange={(event) => setWalkInName(event.target.value)} placeholder="e.g. Alex Morgan" maxLength={80} disabled={Boolean(walkInCustomerId)}/>{walkInCustomerId && <small>Customer record saved. Retry to add the visit, or cancel to leave the record without a visit.</small>}</label>
        <label>Service<select value={walkInService} onChange={(event) => setWalkInService(event.target.value)}><option>Classic cut</option><option>Skin fade</option><option>Beard trim</option><option>Cut &amp; beard</option></select></label>
        <label>Barber<select required value={walkInBarber} onChange={(event) => setWalkInBarber(event.target.value)}><option value="">Choose barber</option>{barbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.displayName}</option>)}</select></label>
        <div className="walk-in-actions"><button type="button" className="button button-outline" onClick={cancelWalkIn}>Cancel</button><button className="button button-primary" type="submit" disabled={!barbers.length}>Add to queue</button></div>
      </form>}
      {actionError && <p className="auth-error" role="alert">{actionError}</p>}
      {actionNotice && <p className="queue-action-notice" role="status">{actionNotice}</p>}
      {queueNotice && <p className="queue-action-notice" role="status">{queueNotice}{pendingUndo && <button type="button" onClick={() => void undoLastQueueChange()}>Undo</button>}</p>}

      <section className="stats-grid dashboard-stats">
        <article className="stat-card"><div className="stat-label">Visits today</div><div className="stat-value">{visitsToday}</div><div className="stat-foot">Queue entries created today</div></article>
        <article className="stat-card"><div className="stat-label">Waiting</div><div className="stat-value">{waiting}</div><div className="stat-foot">Visits still in the queue</div></article>
        <article className="stat-card"><div className="stat-label">Loyalty cards</div><div className="stat-value">{loyaltyCustomers.length}</div><div className="stat-foot">{completed} completed visits</div><Link href="/loyalty" className="stat-link">View loyalty activity <ArrowUpRightFromSquare size={13}/></Link></article>
      </section>

      <div className="content-grid">
        <section className="panel queue-panel" id="queue">
          <div className="panel-header"><div><div className="section-kicker">The shop floor</div><h2>Queue</h2></div><button className="icon-button more-button" aria-label="Refresh queue" title="Refresh queue" onClick={() => void refresh()}><RotateCw size={16}/></button></div>
          <details className="queue-help"><summary><CircleHelp size={14}/> Queue help</summary><div><p><strong>Waiting</strong> means checked in and ready. Start the visit when the barber takes the customer.</p><p><strong>In chair</strong> means service has started. Complete it when the visit is finished.</p><p>Use <kbd>/</kbd> to search, <kbd>A</kbd> to add a walk-in, and <kbd>Esc</kbd> to close the form.</p></div></details>
          {error && <p className="auth-error queue-error" role="alert">{error}</p>}
          <div className="queue-toolbar"><div className="filter-tabs">{(["All","Waiting","In chair","Done"] as const).map((item) => <button key={item} onClick={() => setFilter(item)} className={filter === item ? "filter-active" : ""}>{item}{item === "All" && <span>{queue.length}</span>}</button>)}</div><label className="search-field"><Search size={15}/><input ref={searchRef} id="queue-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a client" aria-keyshortcuts="/"/></label></div>
          <div className="queue-table-wrap"><table className="queue-table"><thead><tr><th>Client</th><th>Service</th><th>Barber</th><th>Time</th><th>Status</th><th/></tr></thead><tbody>
            {visible.map((entry) => <tr key={entry.id}><td><div className="client-cell"><span className={`client-avatar ${entry.color}`}>{entry.initials}</span><button className={`client-select ${selectedCustomerId === entry.customerId ? "client-selected" : ""}`} onClick={() => selectCustomer(entry.customerId)}>{entry.name}</button></div></td><td>{entry.service}</td><td><span className="barber-name"><i/>{entry.barber}</span></td><td><strong className="time-main">{entry.time}</strong><small className="time-context">{entry.timeContext}</small><small className="time-sub">{entry.wait}</small><details className="queue-timeline"><summary>Timeline</summary><ol><li><span>Checked in</span><time dateTime={entry.createdAt}>{formatQueueTimestamp(entry.createdAt)}</time></li><li><span>In chair</span>{entry.startedAt ? <time dateTime={entry.startedAt}>{formatQueueTimestamp(entry.startedAt)}</time> : <span>Not yet</span>}</li><li><span>Done</span>{entry.completedAt ? <time dateTime={entry.completedAt}>{formatQueueTimestamp(entry.completedAt)}</time> : <span>Not yet</span>}</li></ol></details></td><td><span className={`status-pill ${entry.status.toLowerCase().replace(" ", "-")}`}><i/>{entry.status}</span></td><td><button className="row-action" title={entry.status === "Waiting" ? "Start service" : entry.status === "In chair" ? "Complete service" : "Completed"} aria-label={`${entry.status === "Waiting" ? "Start" : entry.status === "In chair" ? "Complete" : "Completed"} ${entry.name}'s service`} disabled={entry.status === "Done"} onClick={() => void changeQueueEntry(entry.id, entry.name, entry.status === "Waiting" ? "Waiting" : "In chair")}>{entry.status === "Done" ? <Check size={15}/> : <ArrowUpRight size={15}/>}</button></td></tr>)}
            {!loading && visible.length === 0 && <tr><td colSpan={6} className="empty-row">No visits in this shop yet. Add the first walk-in above.</td></tr>}
            {loading && <tr><td colSpan={6} className="empty-row">Loading this shop’s queue…</td></tr>}
          </tbody></table></div>
          <div className="queue-footer"><span>Showing {visible.length} of {queue.length} appointments</span><span>{waiting} waiting · {completed} completed</span></div>
        </section>

        <aside className="right-rail">
          <section className="panel team-panel"><div className="panel-header compact"><div><div className="section-kicker">On the floor</div><h2>Today’s team</h2></div></div>
            <div className="team-list">
              {barbers.map((barber) => {
                const cuts = queue.filter((entry) => entry.barberId === barber.id).length;
                const initials = barber.displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase();
                return <div className="team-member" key={barber.id}><div className="team-photo team-max">{initials}</div><div className="team-copy"><strong>{barber.displayName}</strong><span>Shop barber</span></div><span className="team-load">{cuts} <small>visits</small></span></div>;
              })}
              {!barbers.length && <p className="muted-copy">Add an active barber in workspace settings before adding walk-ins.</p>}
            </div><div className="team-footer"><span><i/> {barbers.length} active barbers</span></div>
          </section>
          <section className="loyalty-preview" id="customers">
            <div className="loyalty-preview-head">
              <div><div className="section-kicker">Customer loyalty</div><h2>Recognise their next visit</h2></div>
              {selectedCustomer.publicToken && <Link href={`/card/${encodeURIComponent(selectedCustomer.publicToken)}`} aria-label={`Open ${selectedCustomer.name}'s loyalty card`}><ArrowUpRight size={17}/></Link>}
            </div>
            {selectedCustomer.publicToken ? <>
              <LoyaltyCard customerName={selectedCustomer.name} stamps={selectedCustomer.stamps} goal={activeShop?.loyalty_stamp_goal ?? 10} shopName={activeShop?.name} logoUrl={activeShop?.loyalty_logo_path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/shop-logos/${activeShop.loyalty_logo_path}` : null} icon={activeShop?.loyalty_icon} rewardName="Free haircut"/>
              <div className="loyalty-preview-foot"><span>{selectedCustomer.name} · Shop loyalty card</span><div className="loyalty-preview-links"><Link href="/staff"><ScanLine size={12}/> Award bonus stamps</Link><Link href="/loyalty">Open program <ArrowUpRight size={12}/></Link></div></div>
            </> : <div className="loyalty-no-card"><strong>No loyalty card yet</strong><p>{selectedCustomer.name} needs to join the shop’s loyalty program before stamps can be saved.</p><Link href="/loyalty#shop-enrollment-qr"><QrCode size={14}/> Go to shop enrollment QR</Link></div>}
          </section>
        </aside>
      </div>

      {activeShop && (activeShop.role === "owner" || activeShop.role === "manager") && <section className="customer-insights" aria-labelledby="customer-insights-title">
        <div className="customer-insights-heading">
          <div><div className="section-kicker">Customer retention · Rolling 30 days</div><h2 id="customer-insights-title">Who’s coming back</h2></div>
          <p>Based on completed services. Segments can overlap.</p>
        </div>
        <div className="customer-insights-grid">
          <article className="customer-insight-card">
            <span className="customer-insight-label">New customers</span>
            <strong>{loading ? "—" : customerInsights.newCustomers}</strong>
            <span>First completed visit in the last 30 days</span>
          </article>
          <article className="customer-insight-card">
            <span className="customer-insight-label">Returning customers</span>
            <strong>{loading ? "—" : customerInsights.returningCustomers}</strong>
            <span>Two or more completed visits ever</span>
          </article>
          <article className="customer-insight-card customer-insight-risk">
            <span className="customer-insight-label">At risk</span>
            <strong>{loading ? "—" : customerInsights.atRiskCustomers}</strong>
            <span>Visited before, with no visit in 30 days</span>
          </article>
        </div>
      </section>}
      <div className="demo-note"><span className="demo-note-mark">i</span><span><strong>Shop records are saved in Supabase.</strong> Revenue stays blank because sales and service prices are not part of the current schema.</span><Link href="/settings">Workspace settings <ArrowUpRight size={13}/></Link></div>
    </div>
  </>;
}
