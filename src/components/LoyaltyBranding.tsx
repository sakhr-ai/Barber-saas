"use client";

import { useState } from "react";
import Image from "next/image";
import { Crown, ImagePlus, Scissors, Sparkles, Star, Trash2 } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import { useWorkspace } from "@/components/WorkspaceContext";

const icons = [
  { id: "scissors", label: "Scissors", Icon: Scissors },
  { id: "sparkles", label: "Sparkles", Icon: Sparkles },
  { id: "star", label: "Star", Icon: Star },
  { id: "crown", label: "Crown", Icon: Crown },
];

export function LoyaltyBranding() {
  const { activeShop, updateActiveShop } = useWorkspace();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!activeShop) return null;
  const canEdit = activeShop.role === "owner";
  const supabase = createClient();
  const logoUrl = activeShop.loyalty_logo_path
    ? supabase.storage.from("shop-logos").getPublicUrl(activeShop.loyalty_logo_path).data.publicUrl
    : null;

  async function setIcon(icon: string) {
    if (!activeShop || !canEdit) return;
    setError("");
    setBusy(true);
    const { error: saveError } = await supabase.from("shops").update({ loyalty_icon: icon, loyalty_logo_path: null }).eq("id", activeShop.id);
    if (saveError) setError("Could not save the card icon. Run the latest SQL migration and check that you are a shop owner.");
    else {
      if (activeShop.loyalty_logo_path) await supabase.storage.from("shop-logos").remove([activeShop.loyalty_logo_path]);
      updateActiveShop({ loyalty_icon: icon, loyalty_logo_path: null });
    }
    setBusy(false);
  }

  async function uploadLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !activeShop || !canEdit) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1024 * 1024) {
      setError("Choose a PNG, JPG or WebP image smaller than 1 MB.");
      return;
    }
    setError("");
    setBusy(true);
    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${activeShop.id}/loyalty-${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from("shop-logos").upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) {
      setError("Could not upload the logo. Run the latest SQL migration and use an image under 1 MB.");
      setBusy(false);
      return;
    }
    const { error: saveError } = await supabase.from("shops").update({ loyalty_logo_path: path }).eq("id", activeShop.id);
    if (saveError) {
      await supabase.storage.from("shop-logos").remove([path]);
      setError("The image uploaded, but the shop could not save it. Check the latest SQL migration and owner access.");
    } else {
      if (activeShop.loyalty_logo_path) await supabase.storage.from("shop-logos").remove([activeShop.loyalty_logo_path]);
      updateActiveShop({ loyalty_logo_path: path });
    }
    setBusy(false);
  }

  async function removeLogo() {
    if (!activeShop?.loyalty_logo_path || !canEdit) return;
    setBusy(true);
    setError("");
    const { error: saveError } = await supabase.from("shops").update({ loyalty_logo_path: null }).eq("id", activeShop.id);
    if (saveError) setError("Could not remove the logo. Please try again.");
    else {
      await supabase.storage.from("shop-logos").remove([activeShop.loyalty_logo_path]);
      updateActiveShop({ loyalty_logo_path: null });
    }
    setBusy(false);
  }

  return <div className="branding-editor">
    <div className="settings-title"><span className="settings-icon"><ImagePlus size={18}/></span><div><h2>Loyalty card logo</h2><p>Upload a shop mark or choose an icon for {activeShop.name}.</p></div></div>
    {logoUrl && <div className="branding-current"><Image src={logoUrl} alt="Current shop logo" width={36} height={36} unoptimized/><span>Current uploaded logo</span><button className="icon-button" type="button" aria-label="Remove logo" disabled={busy} onClick={() => void removeLogo()}><Trash2 size={15}/></button></div>}
    {canEdit ? <>
      <label className="button button-outline profile-upload"><ImagePlus size={14}/>Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void uploadLogo(event)}/></label>
      <div className="branding-icon-list" aria-label="Choose a loyalty card icon">{icons.map(({ id, label, Icon }) => <button key={id} type="button" className={`branding-icon-option ${activeShop.loyalty_icon === id && !activeShop.loyalty_logo_path ? "selected" : ""}`} aria-label={`Use ${label} icon`} aria-pressed={activeShop.loyalty_icon === id && !activeShop.loyalty_logo_path} disabled={busy} onClick={() => void setIcon(id)}><Icon size={18}/><span>{label}</span></button>)}</div>
      <small className="muted-copy">PNG, JPG or WebP, up to 1 MB. A square logo works best. It replaces the icon on the card.</small>
    </> : <p className="muted-copy">Only a shop owner can change the loyalty card branding.</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
  </div>;
}
