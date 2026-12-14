"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { Copy, KeyRound, UserPlus } from "lucide-react";
import { createStaffAccountAction } from "@/app/settings/actions";
import { useWorkspace } from "@/components/WorkspaceContext";

export function StaffAccountManager() {
  const { activeShop } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [credentials, setCredentials] = useState<{ username: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  if (activeShop?.role !== "owner") return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setCredentials(null);
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await createStaffAccountAction(formData);
      if (result.username && result.password) setCredentials({ username: result.username, password: result.password });
      if (result.error) { setError(result.error); return; }
      form.reset();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not create the employee account.");
    } finally { setBusy(false); }
  }

  async function copyCredentials() {
    if (!credentials) return;
    try {
      await navigator.clipboard.writeText(`Username: ${credentials.username}\nTemporary password: ${credentials.password}`);
      setCopied(true);
    } catch { setCopied(false); }
  }

  return <section className="panel settings-panel staff-account-manager">
    <div className="settings-title"><span className="settings-icon"><UserPlus size={18}/></span><div><h2>Employee accounts</h2><p>Create a shop login for a barber.</p></div></div>
    <form className="staff-account-form" onSubmit={(event) => void submit(event)}>
      <label>Employee name<input name="display_name" required maxLength={80} autoComplete="name" placeholder="e.g. Alex Morgan"/></label>
      <label>Username (email)<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="alex@example.com"/></label>
      <label>Temporary password<input name="temporary_password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" placeholder="At least 12 characters"/><small>Give this to the employee in person. They’ll set a private password when they first log in.</small></label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit" disabled={busy}><UserPlus size={15}/>{busy ? "Creating account…" : "Create employee account"}</button>
    </form>
    {credentials && <div className="staff-credentials" role="status"><div className="staff-credential-title"><KeyRound size={17}/><div><strong>Hand these login details to the employee</strong><span>Shown only in this owner session; save or pass them on now.</span></div></div><div><span>Username</span><code>{credentials.username}</code></div><div><span>Temporary password</span><code>{credentials.password}</code></div><button className="button button-outline" type="button" onClick={() => void copyCredentials()}><Copy size={14}/>{copied ? "Copied" : "Copy credentials"}</button></div>}
  </section>;
}
