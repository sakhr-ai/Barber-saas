"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

type Props = {
  title: string;
  itemName: string;
  description: string;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function DeleteConfirmDialog({ title, itemName, description, busy, error, onConfirm, onCancel }: Props) {
  const [typed, setTyped] = useState("");
  const ready = typed.trim().toUpperCase() === "DELETE";

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready && !busy) onConfirm();
  }

  return (
    <div className="confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
      <form className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onSubmit={submit}>
        <h2 id="confirm-title">{title}</h2>
        <p>Are you sure you want to delete <strong>{itemName}</strong>? {description} This cannot be undone.</p>
        <label htmlFor="confirm-input">Type DELETE to confirm</label>
        <input id="confirm-input" value={typed} onChange={(event) => setTyped(event.target.value)} autoFocus autoComplete="off" />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <div className="confirm-actions">
          <button className="button button-outline" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="button button-danger" type="submit" disabled={!ready || busy}>{busy ? "Deleting…" : "Delete"}</button>
        </div>
      </form>
    </div>
  );
}
