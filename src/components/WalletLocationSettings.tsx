"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { useWorkspace } from "@/components/WorkspaceContext";
import { createClient } from "@/utils/supabase/client";

export function WalletLocationSettings() {
  const { activeShop } = useWorkspace();
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [relevantText, setRelevantText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!activeShop) return;
    let cancelled = false;
    setLoading(true);
    void createClient().from("shops")
      .select("wallet_latitude, wallet_longitude, wallet_relevant_text")
      .eq("id", activeShop.id)
      .maybeSingle()
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) {
          setError("Run supabase/migrations/2026-12-13_wallet_pass_location.sql in Supabase before configuring this feature.");
        } else if (data) {
          setLatitude(data.wallet_latitude == null ? "" : String(data.wallet_latitude));
          setLongitude(data.wallet_longitude == null ? "" : String(data.wallet_longitude));
          setRelevantText(data.wallet_relevant_text ?? "");
        }
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeShop]);

  if (!activeShop) return null;
  const canEdit = activeShop.role === "owner";

  async function saveLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShop || !canEdit) return;
    setError("");
    setMessage("");
    const cleanLatitude = latitude.trim();
    const cleanLongitude = longitude.trim();
    if (Boolean(cleanLatitude) !== Boolean(cleanLongitude)) {
      setError("Enter both coordinates, or clear both to disable nearby pass suggestions.");
      return;
    }
    const latitudeValue = cleanLatitude ? Number(cleanLatitude) : null;
    const longitudeValue = cleanLongitude ? Number(cleanLongitude) : null;
    if (latitudeValue !== null && (!Number.isFinite(latitudeValue) || latitudeValue < -90 || latitudeValue > 90)) {
      setError("Latitude must be between -90 and 90.");
      return;
    }
    if (longitudeValue !== null && (!Number.isFinite(longitudeValue) || longitudeValue < -180 || longitudeValue > 180)) {
      setError("Longitude must be between -180 and 180.");
      return;
    }
    const cleanText = relevantText.trim();
    if (cleanText.length > 80) {
      setError("Nearby pass text must be 80 characters or fewer.");
      return;
    }

    setBusy(true);
    const { data, error: saveError } = await createClient().from("shops").update({
      wallet_latitude: latitudeValue,
      wallet_longitude: longitudeValue,
      wallet_relevant_text: cleanText || null,
    }).eq("id", activeShop.id).select("id");
    if (saveError?.code === "42501") {
      setError("Supabase denied shop updates. Run supabase/migrations/2026-12-13_repair_shops_location_permissions.sql in the SQL Editor, then retry as the shop owner.");
    } else if (saveError) setError(`Could not save the shop location: ${saveError.message}`);
    else if (!data?.length) setError("Only the shop owner can update Wallet location settings.");
    else setMessage(latitudeValue === null ? "Nearby pass suggestions are turned off." : "Location saved for newly generated Apple Wallet passes.");
    setBusy(false);
  }

  return <section className="panel settings-panel wallet-location-panel">
    <div className="settings-title"><span className="settings-icon"><MapPin size={18}/></span><div><h2>Apple Wallet location</h2><p>Surface the loyalty pass near {activeShop.name} on supported iPhones.</p></div></div>
    {canEdit ? <form className="wallet-location-form" onSubmit={(event) => void saveLocation(event)}>
      <div className="wallet-coordinate-fields">
        <label>Latitude<input inputMode="decimal" value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="52.5200" disabled={loading || busy}/></label>
        <label>Longitude<input inputMode="decimal" value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="13.4050" disabled={loading || busy}/></label>
      </div>
      <label>Text shown when nearby<input value={relevantText} onChange={(event) => setRelevantText(event.target.value)} maxLength={80} placeholder={`Visit ${activeShop.name} for your next stamp`} disabled={loading || busy}/></label>
      <p className="muted-copy">Copy the coordinates for your shop entrance from a map. Apple Wallet decides when to surface the pass; it does not guarantee a notification.</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {message && <p className="settings-success" role="status">{message}</p>}
      <button className="button button-primary" type="submit" disabled={loading || busy}>{busy ? "Saving…" : loading ? "Loading location…" : "Save Wallet location"}</button>
    </form> : <p className="muted-copy">Only the shop owner can set the Wallet location.</p>}
  </section>;
}
