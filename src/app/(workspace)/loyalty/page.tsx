"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, ArrowUpRight, Gift, Scissors, Users, TicketCheck } from "lucide-react";
import { LoyaltyCard } from "@/components/LoyaltyCard";
import { ShopEnrollmentQr } from "@/components/ShopEnrollmentQr";
import { LoyaltyBranding } from "@/components/LoyaltyBranding";
import { useShopData } from "@/components/ShopData";
import { useWorkspace } from "@/components/WorkspaceContext";

export default function LoyaltyPage() {
  return <LoyaltyContent />;
}

function LoyaltyContent() {
  const { activeShop } = useWorkspace();
  const { queue, loyaltyCustomers, stampsEarned, rewardsClaimed, selectedCustomer, loading, error, updateStampGoal, updateMaxStampsPerVisit } = useShopData();
  const [formOpen, setFormOpen] = useState(false);
  const [stampGoal, setStampGoal] = useState(String(activeShop?.loyalty_stamp_goal ?? 10));
  const [stampLimit, setStampLimit] = useState(String(activeShop?.loyalty_max_stamps_per_visit ?? 2));
  const [actionError, setActionError] = useState("");
  const [saved, setSaved] = useState(false);
  const [limitSaved, setLimitSaved] = useState(false);
  const goal = activeShop?.loyalty_stamp_goal ?? 10;
  const customer = selectedCustomer ?? { id: "", name: "Preview customer", stamps: 0 };
  const completedVisits = queue.filter((entry) => entry.status === "Done").length;

  useEffect(() => setStampGoal(String(goal)), [goal]);
  useEffect(() => setStampLimit(String(activeShop?.loyalty_max_stamps_per_visit ?? 2)), [activeShop?.loyalty_max_stamps_per_visit]);

  async function saveProgram(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError("");
    setSaved(false);
    try {
      await updateStampGoal(Number(stampGoal));
      setSaved(true);
      setFormOpen(false);
    } catch {
      setActionError("Could not update the stamp goal. Shop owners can edit this setting.");
    }
  }

  async function saveStampLimit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError("");
    setLimitSaved(false);
    try {
      await updateMaxStampsPerVisit(Number(stampLimit));
      setLimitSaved(true);
    } catch (saveError) {
      setActionError(saveError instanceof Error ? `Could not update the visit stamp limit: ${saveError.message}` : "Could not update the visit stamp limit. Shop owners can edit this setting.");
    }
  }

  return <div className="page-content">
    <div className="page-heading">
      <div><div className="eyebrow">Loyalty program <span className="eyebrow-line"/></div><h1>The Regulars Club</h1><p className="page-subtitle">Enrolled customers earn one stamp when service is completed. Staff can add bonus stamps. A reward unlocks at {goal} stamps.</p></div>
      {activeShop?.role === "owner" && <div className="heading-actions"><button className="button button-primary" onClick={() => setFormOpen((open) => !open)}><Gift size={16}/> Edit stamp goal</button></div>}
    </div>

    <section className="loyalty-metrics">
      <article><span className="metric-icon"><Users size={17}/></span><div><strong>{loading ? "—" : loyaltyCustomers.length}</strong><small>Loyalty cards</small></div><em>{activeShop?.name ?? "Shop"}</em></article>
      <article><span className="metric-icon"><Scissors size={17}/></span><div><strong>{loading ? "—" : stampsEarned.toLocaleString("en-IE")}</strong><small>Stamps earned</small></div><em>{completedVisits} completed visits</em></article>
      <article><span className="metric-icon"><TicketCheck size={17}/></span><div><strong>{loading ? "—" : rewardsClaimed}</strong><small>Rewards redeemed</small></div><em>From shop records</em></article>
    </section>

    <div className="loyalty-layout">
      <section className="panel loyalty-config"><div className="section-kicker">Card and reward</div><h2>Reward each completed visit</h2><p className="muted-copy">Enrolled customers receive one stamp when service is completed. Staff can scan the card to increase that visit’s total up to {activeShop?.loyalty_max_stamps_per_visit ?? 2}; extra stamps need a reason. Any stamps left after a reward roll over.</p>
        {formOpen && activeShop?.role === "owner" && <form className="reward-editor single-goal-form" onSubmit={(event) => void saveProgram(event)}>
          <strong>Edit the shop stamp goal</strong>
          <label>Visits to unlock<input required type="number" min={2} max={30} value={stampGoal} onChange={(event) => setStampGoal(event.target.value)}/></label>
          <div className="reward-editor-actions"><button type="button" className="button button-outline" onClick={() => setFormOpen(false)}>Cancel</button><button type="submit" className="button button-primary">Save goal</button></div>
        </form>}
        {actionError && <p className="auth-error" role="alert">{actionError}</p>}
        {saved && <p className="success-copy" role="status">Stamp goal saved for {activeShop?.name}.</p>}
        {activeShop?.role === "owner" && <form className="staff-limit-form" onSubmit={(event) => void saveStampLimit(event)}><label>Maximum stamps per visit<select value={stampLimit} onChange={(event) => setStampLimit(event.target.value)}><option value="1">1 stamp</option><option value="2">2 stamps</option><option value="3">3 stamps</option></select></label><button className="button button-outline" type="submit">Save limit</button>{limitSaved && <span role="status">Saved</span>}</form>}
        <LoyaltyCard customerName={customer.name} stamps={customer.stamps} goal={goal} shopName={activeShop?.name} logoUrl={activeShop?.loyalty_logo_path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/shop-logos/${activeShop.loyalty_logo_path}` : null} icon={activeShop?.loyalty_icon} rewardName="Free haircut"/>
        <LoyaltyBranding />
        <div className="reward-list"><div className="reward-rule"><div className="reward-rule-icon"><Gift size={18}/></div><div><strong>Free haircut</strong><span>Available after {goal} completed visits</span></div><span className="rule-active">Active</span></div></div>
        <div className="card-actions" id="shop-enrollment-qr"><ShopEnrollmentQr /></div>
      </section>
      <aside className="panel loyalty-side"><div className="section-kicker">How it works</div><h2>A card that rewards regular visits</h2><div className="steps"><div className="step"><b>01</b><div><strong>Customer joins</strong><p>The customer scans the shop QR to create a loyalty card.</p></div></div><div className="step"><b>02</b><div><strong>Service is completed</strong><p>Customers with a loyalty card receive one stamp automatically.</p></div></div><div className="step"><b>03</b><div><strong>Add a bonus when it fits</strong><p>Staff scan the card and choose a total up to the shop limit. Extra stamps need a reason.</p></div></div></div><div className="loyalty-callout"><Gift size={17}/><div><strong>Keep the regulars card at the counter</strong><p>Every stamp is tied to a completed visit and staff member.</p></div></div>{error && <p className="auth-error" role="alert">{error}</p>}<Link className="back-link" href="/"><ArrowLeft size={14}/> Back to overview</Link></aside>
    </div>
    <div className="demo-note"><span className="demo-note-mark">i</span><span><strong>Shop loyalty records are saved in Supabase.</strong> The shop QR opens a shop-specific sign-up page. Customers receive a separate private card link.</span><Link href="/settings">Workspace settings <ArrowUpRight size={13}/></Link></div>
  </div>;
}
