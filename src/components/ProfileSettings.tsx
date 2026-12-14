"use client";

import { useState } from "react";
import Image from "next/image";
import { Camera, UserRound } from "lucide-react";
import { createClient } from "@/utils/supabase/client";

type Props = { initialName: string; email: string; avatarUrl: string };

export function ProfileSettings({ initialName, email, avatarUrl }: Props) {
  const [name, setName] = useState(initialName);
  const [avatar, setAvatar] = useState(avatarUrl);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function saveProfile() {
    const trimmedName = name.trim();
    if (trimmedName.length < 1 || trimmedName.length > 80) {
      setError("Enter a name between 1 and 80 characters.");
      return;
    }
    setBusy(true);
    setError("");
    setSaved(false);
    const supabase = createClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      setError("Your session expired. Log in again to update your profile.");
      setBusy(false);
      return;
    }

    let avatarPath = user.user_metadata?.avatar_path as string | undefined;
    let nextAvatarUrl = avatar;
    if (file) {
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const newPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("user-avatars").upload(newPath, file, { contentType: file.type, upsert: false });
      if (uploadError) {
        setError("Could not upload the image. Run the latest SQL migration and use a PNG, JPG or WebP under 2 MB.");
        setBusy(false);
        return;
      }
      avatarPath = newPath;
      nextAvatarUrl = supabase.storage.from("user-avatars").getPublicUrl(newPath).data.publicUrl;
    }

    const { error: updateError } = await supabase.auth.updateUser({ data: { display_name: trimmedName, avatar_url: nextAvatarUrl, avatar_path: avatarPath } });
    if (updateError) {
      if (file && avatarPath) await supabase.storage.from("user-avatars").remove([avatarPath]);
      setError("Could not save your profile. Please try again.");
      setBusy(false);
      return;
    }
    const oldPath = user.user_metadata?.avatar_path;
    if (file && typeof oldPath === "string" && oldPath.startsWith(`${user.id}/`)) {
      await supabase.storage.from("user-avatars").remove([oldPath]);
    }
    setAvatar(nextAvatarUrl);
    setFile(null);
    setSaved(true);
    setBusy(false);
  }

  function chooseFile(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0] ?? null;
    setError("");
    setSaved(false);
    if (!selected) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(selected.type) || selected.size > 2 * 1024 * 1024) {
      setError("Choose a PNG, JPG or WebP image smaller than 2 MB.");
      event.currentTarget.value = "";
      return;
    }
    setFile(selected);
    setAvatar(URL.createObjectURL(selected));
  }

  return <section className="panel settings-panel profile-settings">
    <div className="settings-title"><span className="settings-icon"><UserRound size={18}/></span><div><h2>Your profile</h2><p>Update the name and picture shown in the workspace.</p></div></div>
    <div className="profile-editor">
      <div className="profile-avatar-preview">{avatar ? <Image src={avatar} alt="Profile preview" width={58} height={58} unoptimized/> : name.trim().slice(0, 2).toUpperCase() || "U"}</div>
      <label className="button button-outline profile-upload"><Camera size={14}/>Choose image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseFile}/></label>
    </div>
    <label className="shop-manager-label">Display name<input value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} maxLength={80}/></label>
    <p className="profile-email-note">Signed in as {email}</p>
    <button className="button button-primary" type="button" disabled={busy} onClick={() => void saveProfile()}>{busy ? "Saving…" : "Save profile"}</button>
    {saved && <p className="success-copy" role="status">Profile saved.</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
  </section>;
}
