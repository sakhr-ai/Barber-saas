"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Scissors } from "lucide-react";
import { completeStaffPasswordChangeAction } from "@/app/settings/actions";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 12) { setError("Choose a password with at least 12 characters."); return; }
    if (password !== confirmPassword) { setError("The passwords do not match."); return; }
    setBusy(true);
    const result = await completeStaffPasswordChangeAction(password);
    if (!result.success) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.replace("/staff");
    router.refresh();
  }

  return <main className="auth-page"><div className="auth-shell"><div className="auth-logo"><span className="auth-logo-mark"><Scissors size={18}/></span>BarberOS</div><div className="auth-panel"><span className="settings-icon"><KeyRound size={18}/></span><h1>Set your password</h1><p className="page-subtitle">Your owner gave you a temporary password. Replace it with a private password before opening the shop workspace.</p><form className="auth-form" onSubmit={(event) => void submit(event)}><label>New password<input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)}/></label><label>Confirm new password<input type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}/></label>{error && <p className="auth-error" role="alert">{error}</p>}<button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save password"}</button></form></div></div></main>;
}
