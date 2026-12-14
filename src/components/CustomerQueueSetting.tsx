"use client";

import { useEffect, useState } from "react";
import { UserRoundPlus } from "lucide-react";
import { useWorkspace } from "@/components/WorkspaceContext";
import { createClient } from "@/utils/supabase/client";

export function CustomerQueueSetting() {
  const { activeShop } = useWorkspace();
  const shopId = activeShop?.id;
  const isOwner = activeShop?.role === "owner";
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!shopId || !isOwner) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void createClient().from("shops").select("customer_queue_enabled").eq("id", shopId).maybeSingle().then(({ data, error: loadError }) => {
      if (cancelled) return;
      if (loadError) {
        setError(loadError.code === "42703"
          ? "Run the customer queue migration to add this setting."
          : "Could not load the customer queue setting.");
      } else {
        setEnabled(data?.customer_queue_enabled === true);
      }
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [shopId, isOwner]);

  if (!isOwner) return null;

  async function changeEnabled(nextEnabled: boolean) {
    if (!shopId || loading || saving) return;
    setSaving(true);
    setError("");
    setMessage("");
    const { data, error: updateError } = await createClient()
      .from("shops")
      .update({ customer_queue_enabled: nextEnabled })
      .eq("id", shopId)
      .select("customer_queue_enabled");
    if (updateError) {
      setError(updateError.code === "42703"
        ? "Run the customer queue migration to enable this setting."
        : "Could not save this setting. Try again.");
    } else if (!data?.length) {
      setError("Only the shop owner can change this setting.");
    } else {
      setEnabled(nextEnabled);
      setMessage(nextEnabled ? "Customer check-in is on." : "Customer check-in is off.");
    }
    setSaving(false);
  }

  return (
    <section className="panel settings-panel customer-queue-setting">
      <div className="settings-title">
        <span className="settings-icon"><UserRoundPlus size={18}/></span>
        <div><h2>Customer queue check-in</h2><p>Let customers join from their loyalty card.</p></div>
      </div>
      <div className="customer-queue-setting-row">
        <div><strong>Allow online check-in</strong><p>Customers join the general queue. Staff assigns a barber when they start the service.</p></div>
        <label className="switch-control">
          <span className="sr-only">Allow customers to join the queue from their loyalty card</span>
          <input type="checkbox" role="switch" checked={enabled} disabled={loading || saving} onChange={(event) => void changeEnabled(event.target.checked)}/>
        </label>
      </div>
      {loading && <p className="muted-copy" role="status">Loading setting…</p>}
      {saving && <p className="muted-copy" role="status">Saving…</p>}
      {message && <p className="settings-success" role="status">{message}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  );
}
