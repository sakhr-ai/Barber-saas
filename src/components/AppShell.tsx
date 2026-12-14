"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  CalendarDays, ChartNoAxesCombined, CircleHelp, CreditCard,
  LogOut, Scissors, Settings2, Users, WalletCards, X
} from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { ThemeApplier } from "@/components/ThemeApplier";
import { ThemeToggle } from "@/components/ThemeToggle";
import { switchShopAction } from "@/app/shop-actions";
import { ShopDataProvider } from "@/components/ShopData";
import { WorkspaceContext, type WorkspaceShop } from "@/components/WorkspaceContext";

type Shop = WorkspaceShop;

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "Unknown error";
}

const nav = [
  { label: "Overview", href: "/", icon: ChartNoAxesCombined },
  { label: "Queue", href: "/#queue", icon: CalendarDays },
  { label: "Customers", href: "/#customers", icon: Users },
  { label: "Loyalty", href: "/loyalty", icon: WalletCards },
  { label: "Billing", href: "/settings", icon: CreditCard },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [shops, setShops] = useState<Shop[]>([]);
  const [activeShopId, setActiveShopId] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [profileName, setProfileName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [accountError, setAccountError] = useState("");
  const [accountLoading, setAccountLoading] = useState(true);
  const [activeAnchor, setActiveAnchor] = useState("");

  useEffect(() => {
    function syncAnchor() {
      setActiveAnchor(window.location.pathname === "/" ? window.location.hash : "");
    }
    syncAnchor();
    window.addEventListener("hashchange", syncAnchor);
    return () => window.removeEventListener("hashchange", syncAnchor);
  }, [pathname]);

  useEffect(() => {
    let active = true;

    async function loadAccount() {
      try {
        const supabase = createClient();
        const [authResult, initialShopResult] = await Promise.all([
          supabase.auth.getUser(),
          supabase.from("shops").select("id, name, slug, loyalty_stamp_goal, loyalty_max_stamps_per_visit, loyalty_logo_path, loyalty_icon").order("name"),
        ]);
        if (!active) return;
        if (authResult.error) throw new Error(`Session check failed: ${authResult.error.message}`);
        if (!authResult.data.user) throw new Error("No signed-in session was found. Log in again.");

        let shopRows: Array<{ id: string; name: string; slug: string; loyalty_stamp_goal: number; loyalty_max_stamps_per_visit?: number; loyalty_logo_path?: string | null; loyalty_icon?: string | null }> = initialShopResult.data ?? [];
        if (initialShopResult.error?.code === "42703") {
          const fallback = await supabase.from("shops").select("id, name, slug, loyalty_stamp_goal, loyalty_logo_path, loyalty_icon").order("name");
          if (fallback.error?.code === "42703") {
            const oldestFallback = await supabase.from("shops").select("id, name, slug").order("name");
            if (oldestFallback.error) throw new Error(`Shop query failed (${oldestFallback.error.code}): ${oldestFallback.error.message}`);
            shopRows = (oldestFallback.data ?? []).map((shop) => ({ ...shop, loyalty_stamp_goal: 10, loyalty_max_stamps_per_visit: 2, loyalty_logo_path: null, loyalty_icon: "scissors" }));
            setAccountError("Your database is missing the loyalty settings columns. Run the SQL migration in supabase/migrations to finish setup.");
          } else if (fallback.error) {
            throw new Error(`Shop query failed (${fallback.error.code}): ${fallback.error.message}`);
          } else {
            shopRows = (fallback.data ?? []).map((shop) => ({ ...shop, loyalty_max_stamps_per_visit: 2, loyalty_logo_path: shop.loyalty_logo_path ?? null, loyalty_icon: shop.loyalty_icon ?? "scissors" }));
            setAccountError("Your database is missing a loyalty setting column. Run the latest SQL migration in supabase/migrations to enable per-visit stamp limits.");
          }
        } else if (initialShopResult.error) {
          throw new Error(`Shop query failed (${initialShopResult.error.code}): ${initialShopResult.error.message}`);
        }

        const { data: memberships } = await supabase.from("shop_members").select("shop_id, role").eq("user_id", authResult.data.user.id);
        const roles = new Map((memberships ?? []).map((membership) => [membership.shop_id, membership.role]));
        const availableShops = (shopRows ?? []).map((shop) => ({ ...shop, loyalty_max_stamps_per_visit: shop.loyalty_max_stamps_per_visit ?? 2, role: roles.get(shop.id) }));
        const savedShopId = window.localStorage.getItem("barberos_active_shop");
        const requestedShopId = new URLSearchParams(window.location.search).get("shop");
        const selectedShop = availableShops.find((shop) => shop.id === requestedShopId)
          ?? availableShops.find((shop) => shop.id === savedShopId)
          ?? availableShops[0];
        setShops(availableShops);
        setActiveShopId(selectedShop?.id ?? "");
        setUserEmail(authResult.data.user.email ?? "");
        setProfileName(String(authResult.data.user.user_metadata?.display_name ?? ""));
        setAvatarUrl(String(authResult.data.user.user_metadata?.avatar_url ?? ""));
        setAccountLoading(false);

        if (selectedShop && selectedShop.id !== savedShopId) {
          try {
            await switchShopAction(selectedShop.id);
            window.localStorage.setItem("barberos_active_shop", selectedShop.id);
          } catch (error) {
            setAccountError(`Shop loaded, but saving the active shop failed: ${errorMessage(error)}`);
          }
        }
        if (requestedShopId && availableShops.some((shop) => shop.id === requestedShopId)) {
          router.replace("/");
        }
      } catch (error) {
        if (active) {
          const detail = errorMessage(error);
          setAccountError(process.env.NODE_ENV === "development"
            ? `Could not load shop access: ${detail}`
            : "Could not load your shop access. Check your Supabase connection.");
          setAccountLoading(false);
        }
      }
    }

    void loadAccount();
    const supabase = createClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setProfileName(String(session?.user.user_metadata?.display_name ?? ""));
      setAvatarUrl(String(session?.user.user_metadata?.avatar_url ?? ""));
      setUserEmail(session?.user.email ?? "");
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [router]);

  async function handleShopChange(shopId: string) {
    setAccountError("");
    setActiveShopId(shopId);
    try {
      await switchShopAction(shopId);
      window.localStorage.setItem("barberos_active_shop", shopId);
      router.refresh();
    } catch (error) {
      setAccountError(process.env.NODE_ENV === "development"
        ? `Could not switch shops: ${errorMessage(error)}`
        : "You could not switch to that shop. Please try again.");
      const savedShopId = window.localStorage.getItem("barberos_active_shop");
      setActiveShopId(savedShopId ?? shops[0]?.id ?? "");
    }
  }

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.localStorage.removeItem("barberos_active_shop");
    router.replace("/login");
    router.refresh();
  }

  function updateActiveShop(updates: Partial<WorkspaceShop>) {
    setShops((current) => current.map((shop) => shop.id === activeShopId ? { ...shop, ...updates } : shop));
  }

  const activeShop = shops.find((shop) => shop.id === activeShopId);
  const initials = (profileName || userEmail.split("@")[0] || "U").slice(0, 2).toUpperCase();
  const profileLabel = profileName || userEmail || "Signed in";

  return (
    <div className="app-frame">
      {mobileOpen && <button className="scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-mark"><Scissors size={19} strokeWidth={2.2} /></div>
          <div><div className="brand-name">BARBER<span>OS</span></div><div className="brand-caption">SHOP MANAGEMENT</div></div>
          <button className="mobile-close icon-button" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={18}/></button>
        </div>

        <div className="shop-switcher">
          <div className="shop-avatar">{activeShop?.name.slice(0, 1).toUpperCase() ?? "B"}</div>
          {shops.length > 1 ? (
            <label className="shop-select-wrap">
              <span className="sr-only">Choose active shop</span>
              <select value={activeShopId} onChange={(event) => void handleShopChange(event.target.value)}>
                {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
              </select>
              <small>Switch workspace</small>
            </label>
          ) : activeShop ? (
            <div className="shop-meta"><strong>{activeShop.name}</strong><span>{activeShop.slug}</span></div>
          ) : (
            <div className="shop-meta"><strong>No shop yet</strong><Link href="/onboarding">Contact BarberOS</Link></div>
          )}
          {shops.length > 1 && <span className="switch-chevron">⌄</span>}
        </div>
        {accountError && <p className="account-error" role="alert">{accountError}</p>}

          <div className="nav-label">Workspace</div>
        <nav className="main-nav">
          {(activeShop?.role === "barber" ? [{ label: "Staff dashboard", href: "/staff", icon: Scissors }] : nav).map(({ label, href, icon: Icon }) => {
            const anchor = href.startsWith("/#") ? href.slice(1) : "";
            const active = anchor
              ? pathname === "/" && activeAnchor === anchor
              : href === "/" ? pathname === "/" && !activeAnchor : pathname.startsWith(href.split("#")[0]);
            return <Link key={label} href={href} aria-current={active ? "page" : undefined} onClick={() => { setActiveAnchor(anchor); setMobileOpen(false); }} className={`nav-link ${active ? "active" : ""}`}>
              <Icon size={17} strokeWidth={1.8}/><span>{label}</span>
            </Link>;
          })}
        </nav>

        <div className="sidebar-bottom">
          {activeShop?.role !== "barber" && <div className="plan-card">
            <div className="plan-top"><span className="plan-dot"/> BarberOS workspace</div>
            <strong>Everything in one chair.</strong>
            <p>Shop access is managed through your signed-in account.</p>
            <Link href="/settings" className="plan-link">Workspace settings <span>↗</span></Link>
          </div>}
          {activeShop?.role !== "barber" && <Link href="/settings" className="nav-link muted"><Settings2 size={17}/>Settings</Link>}
          <a href="mailto:support@example.com" className="nav-link muted"><CircleHelp size={17}/>Help &amp; support</a>
          <div className="profile-row"><div className="profile-avatar">{avatarUrl ? <Image src={avatarUrl} alt="" width={31} height={31} unoptimized/> : initials}</div><div className="profile-email"><strong>{profileLabel}</strong><span>{userEmail}</span></div><button className="sign-out-button" onClick={() => void handleSignOut()} aria-label="Log out"><LogOut size={15}/><span>Log out</span></button></div>
        </div>
      </aside>

      <WorkspaceContext.Provider value={{ shops, activeShop: activeShop ?? null, loading: accountLoading, updateActiveShop }}>
      <ThemeApplier />
      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu icon-button" onClick={() => setMobileOpen(true)} aria-label="Open menu"><span className="hamburger">☰</span></button>
          <div className="breadcrumbs"><span>{activeShop?.name ?? "BarberOS"}</span><b>/</b><strong>{pathname === "/staff" ? "Staff dashboard" : pathname === "/loyalty" ? "Loyalty program" : pathname === "/settings" ? "Settings" : "Overview"}</strong></div>
          <div className="topbar-right"><div className="topbar-date">{activeShop?.slug ?? "Setup"}</div><ThemeToggle/><div className="topbar-avatar">{avatarUrl ? <Image src={avatarUrl} alt="" width={29} height={29} unoptimized/> : initials}</div></div>
        </header>
        <ShopDataProvider>{children}</ShopDataProvider>
      </main>
      </WorkspaceContext.Provider>
    </div>
  );
}
