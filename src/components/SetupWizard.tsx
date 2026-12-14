"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoyaltyBranding } from "@/components/LoyaltyBranding";
import { LoyaltyCard } from "@/components/LoyaltyCard";
import { ProfileSettings } from "@/components/ProfileSettings";
import { ShopAppearance } from "@/components/ShopAppearance";
import { useWorkspace } from "@/components/WorkspaceContext";
import { createClient } from "@/utils/supabase/client";

const steps = ["Language", "Colour", "Profile", "Loyalty card"];
const languages = [
  { id: "en", label: "English" },
  { id: "de", label: "Deutsch" },
  { id: "ar", label: "العربية" },
];

type Props = { initialName: string; email: string; avatarUrl: string };

export function SetupWizard({ initialName, email, avatarUrl }: Props) {
  const { activeShop, loading } = useWorkspace();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [language, setLanguage] = useState("");
  const [error, setError] = useState("");
  const [finishing, setFinishing] = useState(false);
  const shopId = activeShop?.id;

  useEffect(() => {
    if (!shopId) return;
    let cancelled = false;
    void createClient().from("shops").select("language").eq("id", shopId).maybeSingle().then(({ data }) => {
      if (!cancelled && typeof data?.language === "string") setLanguage(data.language);
    });
    return () => { cancelled = true; };
  }, [shopId]);

  if (loading || !activeShop) return <div className="page-content"><p className="muted-copy">Loading your shop…</p></div>;
  if (activeShop.role !== "owner") {
    return <div className="page-content"><p className="muted-copy">Only the shop owner can finish the setup. <Link href="/">Go to the dashboard</Link></p></div>;
  }

  const shop = activeShop;
  const supabase = createClient();
  const logoUrl = shop.loyalty_logo_path ? supabase.storage.from("shop-logos").getPublicUrl(shop.loyalty_logo_path).data.publicUrl : null;

  async function chooseLanguage(id: string) {
    setError("");
    const { error: saveError } = await supabase.from("shops").update({ language: id }).eq("id", shop.id);
    if (saveError) {
      setError("Could not save the language. Run supabase/migrations/2026-12-12_shop_setup.sql in the Supabase SQL Editor.");
      return;
    }
    setLanguage(id);
  }

  async function finish() {
    setFinishing(true);
    setError("");
    const { error: saveError } = await supabase.from("shops").update({ setup_completed: true }).eq("id", shop.id);
    if (saveError) {
      setError("Could not finish the setup. Run supabase/migrations/2026-12-12_shop_setup.sql and try again.");
      setFinishing(false);
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="page-content setup-wizard">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Welcome <span className="eyebrow-line"/></div>
          <h1>Set up {shop.name}<span className="heading-period">.</span></h1>
          <p className="page-subtitle">Four quick steps. You can change everything later in Settings.</p>
        </div>
      </div>

      <ol className="setup-steps">
        {steps.map((label, index) => (
          <li key={label} aria-current={index === step ? "step" : undefined} className={index < step ? "done" : ""}>
            <b>{index + 1}</b> {label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="panel settings-panel">
          <div className="settings-title"><div><h2>Choose your language</h2><p>The dashboard language for your shop. Translations are being added; your choice is saved.</p></div></div>
          <div className="language-options" role="group" aria-label="Language">
            {languages.map((item) => (
              <button key={item.id} type="button" className="theme-swatch" aria-pressed={language === item.id} onClick={() => void chooseLanguage(item.id)}>
                <span dir={item.id === "ar" ? "rtl" : "ltr"}>{item.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 1 && <ShopAppearance />}

      {step === 2 && (
        <>
          <ProfileSettings initialName={initialName} email={email} avatarUrl={avatarUrl} />
          <p className="muted-copy">Press “Save profile” before you continue.</p>
        </>
      )}

      {step === 3 && (
        <div className="setup-card-grid">
          <section className="panel settings-panel"><LoyaltyBranding /></section>
          <section className="panel settings-panel">
            <div className="settings-title"><div><h2>Preview</h2><p>This is what your customers see.</p></div></div>
            <div style={{ marginTop: 16 }}>
              <LoyaltyCard customerName="Your customer" stamps={3} goal={shop.loyalty_stamp_goal} shopName={shop.name} logoUrl={logoUrl} icon={shop.loyalty_icon}/>
            </div>
          </section>
        </div>
      )}

      {error && <p className="auth-error" role="alert">{error}</p>}

      <div className="setup-nav">
        <button className="button button-outline" type="button" disabled={step === 0 || finishing} onClick={() => setStep(step - 1)}>Back</button>
        {step < steps.length - 1
          ? <button className="button button-primary" type="button" onClick={() => setStep(step + 1)}>Next</button>
          : <button className="button button-primary" type="button" disabled={finishing} onClick={() => void finish()}>{finishing ? "Finishing…" : "Finish setup"}</button>}
      </div>
    </div>
  );
}
