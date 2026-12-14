"use client";

import { useCallback, useEffect, useState } from "react";
import { Users, X } from "lucide-react";
import { deleteCustomerAction } from "@/app/settings/actions";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { useShopData } from "@/components/ShopData";
import { useWorkspace } from "@/components/WorkspaceContext";
import { createClient } from "@/utils/supabase/client";

type Row = { id: string; name: string; stamps: number | null };

export function CustomerManager() {
  const { activeShop } = useWorkspace();
  const { refresh } = useShopData();
  const [rows, setRows] = useState<Row[]>([]);
  const [loadError, setLoadError] = useState("");
  const [toDelete, setToDelete] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const shopId = activeShop?.id;

  const load = useCallback(async () => {
    if (!shopId) return;
    const supabase = createClient();
    const [customers, cards] = await Promise.all([
      supabase.from("customers").select("id, full_name").eq("shop_id", shopId).order("created_at", { ascending: false }).limit(500),
      supabase.from("loyalty_cards").select("customer_id, stamps").eq("shop_id", shopId),
    ]);
    if (customers.error || cards.error) {
      setLoadError("Could not load customers.");
      return;
    }
    const stampsByCustomer = new Map((cards.data ?? []).map((card) => [card.customer_id, card.stamps as number]));
    setLoadError("");
    setRows((customers.data ?? []).map((customer) => ({
      id: customer.id,
      name: customer.full_name,
      stamps: stampsByCustomer.get(customer.id) ?? null,
    })));
  }, [shopId]);

  useEffect(() => { void load(); }, [load]);

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    const result = await deleteCustomerAction(toDelete.id);
    setDeleting(false);
    if (result.error) {
      setDeleteError(result.error);
      return;
    }
    setToDelete(null);
    await Promise.all([load(), refresh()]);
  }

  return (
    <section className="panel settings-panel">
      <div className="settings-title">
        <span className="settings-icon"><Users size={18}/></span>
        <div><h2>Customers</h2><p>{rows.length} customers. Emails and phone numbers are hidden from shops.</p></div>
      </div>
      {loadError && <p className="auth-error" role="alert">{loadError}</p>}
      <ul className="barber-list customer-list">
        {rows.map((row) => (
          <li key={row.id}>
            <span>{row.name}<small>{row.stamps === null ? "No loyalty card" : `${row.stamps} stamps`}</small></span>
            <button type="button" className="delete-x" aria-label={`Delete ${row.name}`} onClick={() => { setDeleteError(""); setToDelete(row); }}><X size={14}/></button>
          </li>
        ))}
        {!rows.length && !loadError && <li>No customers yet.</li>}
      </ul>
      {toDelete && <DeleteConfirmDialog
        title="Delete customer"
        itemName={toDelete.name}
        description="Their loyalty card, stamps and visit history are removed too."
        busy={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
      />}
    </section>
  );
}
