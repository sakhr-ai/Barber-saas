"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Scissors } from "lucide-react";

export default function StaffSetupPendingPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await createClient().auth.signOut();
    router.replace("/login");
  }
  return <main className="auth-page"><div className="auth-shell"><div className="auth-logo"><span className="auth-logo-mark"><Scissors size={18}/></span>BarberOS</div><div className="auth-panel"><h1>Account setup is finishing</h1><p className="page-subtitle">Your owner has started creating your login, but shop access isn’t ready yet. Ask them to finish setup in Settings, then sign in again.</p><button className="button button-outline" disabled={busy} onClick={() => void signOut()}>{busy ? "Signing out…" : "Back to login"}</button></div></div></main>;
}
