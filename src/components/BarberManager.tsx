"use client";

import { useActionState, useEffect, useState } from "react";
import { Scissors, X } from "lucide-react";
import { addBarberAction, deleteBarberAction, type BarberState } from "@/app/settings/actions";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { useShopData } from "@/components/ShopData";

const initialState: BarberState = { error: "", success: false };

export function BarberManager() {
  const [state, formAction, pending] = useActionState(addBarberAction, initialState);
  const { barbers, refresh } = useShopData();
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (state.success) void refresh();
  }, [state, refresh]);

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    const result = await deleteBarberAction(toDelete.id);
    setDeleting(false);
    if (result.error) {
      setDeleteError(result.error);
      return;
    }
    setToDelete(null);
    await refresh();
  }

  return (
    <section className="panel settings-panel">
      <div className="settings-title">
        <span className="settings-icon"><Scissors size={18}/></span>
        <div><h2>Shop team</h2><p>{barbers.length} active barbers</p></div>
      </div>
      <ul className="barber-list">
        {barbers.map((barber) => (
          <li key={barber.id}>
            <span>{barber.displayName}</span>
            <button type="button" className="delete-x" aria-label={`Delete ${barber.displayName}`} onClick={() => { setDeleteError(""); setToDelete({ id: barber.id, name: barber.displayName }); }}><X size={14}/></button>
          </li>
        ))}
        {!barbers.length && <li>No barbers added yet.</li>}
      </ul>
      <form action={formAction} className="barber-form">
        <label htmlFor="barber-name">Add a barber</label>
        <div><input id="barber-name" name="display_name" required maxLength={80} placeholder="Barber name"/><button className="button button-primary" disabled={pending}>{pending ? "Adding…" : "Add barber"}</button></div>
        {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      </form>
      {toDelete && <DeleteConfirmDialog
        title="Delete barber"
        itemName={toDelete.name}
        description="Their past visits stay in the records, shown as unassigned."
        busy={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
      />}
    </section>
  );
}
