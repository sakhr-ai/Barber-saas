import Link from "next/link";
import { BarberManager } from "@/components/BarberManager";
import { CustomerManager } from "@/components/CustomerManager";
import { ShopAppearance } from "@/components/ShopAppearance";
import { ProfileSettings } from "@/components/ProfileSettings";
import { StaffAccountManager } from "@/components/StaffAccountManager";
import { ShopManager } from "@/components/ShopManager";
import { WalletLocationSettings } from "@/components/WalletLocationSettings";
import { CustomerQueueSetting } from "@/components/CustomerQueueSetting";
import { ArrowLeft, ArrowUpRight, Check, CreditCard, Database, ShieldCheck } from "lucide-react";
import { createClient } from "@/utils/supabase/server";

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const profileName = String(user?.user_metadata?.display_name ?? "");
  const avatarUrl = String(user?.user_metadata?.avatar_url ?? "");
  return <div className="page-content">
    <div className="page-heading"><div><div className="eyebrow">Workspace <span className="eyebrow-line"/></div><h1>Settings</h1><p className="page-subtitle">Profile, shop access and connection details</p></div></div>
    <div className="settings-grid">
      <ProfileSettings initialName={profileName} email={user?.email ?? ""} avatarUrl={avatarUrl}/>
      <section className="panel settings-panel"><div className="settings-title"><span className="settings-icon"><Database size={18}/></span><div><h2>Supabase connection</h2><p>Authentication and shop access use Supabase.</p></div><span className="connection-status">Connected</span></div>
        <div className="settings-info"><strong>Connected records</strong><ul><li><Check size={14}/> Accounts and shop membership use Supabase Auth and RLS</li><li><Check size={14}/> Queue visits, customers and loyalty stamps are saved per shop</li><li><Check size={14}/> Revenue is untracked because service prices are not in the schema</li></ul></div>
        <div className="sql-row"><div><strong>Database schema</strong><span>Shop setup uses the secure create_shop_for_current_user function.</span></div><code>supabase/schema.sql</code></div>
      </section>
      <BarberManager />
      <StaffAccountManager />
      <CustomerManager />
      <ShopAppearance />
      <CustomerQueueSetting />
      <WalletLocationSettings />
      <ShopManager />
      <section className="panel settings-panel"><div className="settings-title"><span className="settings-icon"><CreditCard size={18}/></span><div><h2>Subscription</h2><p>Billing setup for your shop.</p></div><span className="connection-status">Not connected</span></div>
        <div className="price-panel"><span>Stripe</span><strong>Pricing not set</strong><p>No subscription price is configured.</p></div>
        <p className="muted-copy">Stripe is not connected. Before accepting payments, the checkout endpoint must verify shop ownership and subscription access must be controlled by verified webhooks.</p>
        <button className="button button-outline" disabled>Stripe setup pending</button>
      </section>
      <section className="panel settings-panel security-panel"><ShieldCheck size={20}/><div><h2>Security first</h2><p>Each shop&apos;s records are isolated using PostgreSQL row-level security. Public customer views will expose only the minimum fields needed for a loyalty card or queue status.</p><Link href="/">Return to dashboard <ArrowUpRight size={13}/></Link></div></section>
    </div>
    <Link className="back-link" href="/"><ArrowLeft size={14}/> Back to overview</Link>
  </div>;
}
