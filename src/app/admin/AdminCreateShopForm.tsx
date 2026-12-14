"use client";

import { useActionState, useRef } from "react";
import { Wand2 } from "lucide-react";
import { createShopWithOwnerAction, type AdminShopState } from "./actions";

const initialState: AdminShopState = { error: "", success: "" };

function randomPassword() {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export function AdminCreateShopForm() {
  const [state, formAction, pending] = useActionState(createShopWithOwnerAction, initialState);
  const passwordRef = useRef<HTMLInputElement>(null);

  return (
    <form action={formAction} className="admin-form">
      <label>Shop name<input name="shop_name" required minLength={2} maxLength={100} placeholder="Black & Blade" /></label>
      <label>Shop URL name
        <input name="shop_slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={100} placeholder="black-and-blade" />
        <small>Lowercase letters, numbers and hyphens.</small>
      </label>
      <label>Owner email<input name="owner_email" type="email" required autoComplete="off" placeholder="owner@example.com" /></label>
      <label>Temporary password
        <span className="password-row">
          <input ref={passwordRef} name="temp_password" type="text" required minLength={8} autoComplete="off" />
          <button className="button button-outline" type="button" onClick={() => { if (passwordRef.current) passwordRef.current.value = randomPassword(); }}><Wand2 size={15}/>Generate</button>
        </span>
        <small>The owner can use it to log in for the first time.</small>
      </label>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="admin-success" role="status">{state.success}</p>}
      <button className="button button-primary" type="submit" disabled={pending}>{pending ? "Creating…" : "Create shop and owner"}</button>
    </form>
  );
}
