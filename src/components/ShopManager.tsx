"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { deleteShopAction } from "@/app/shop-actions";
import { useWorkspace } from "@/components/WorkspaceContext";

export function ShopManager() {
  const { shops, activeShop } = useWorkspace();
  const ownedShops = shops.filter((shop) => shop.role === "owner");
  const [selectedId, setSelectedId] = useState(ownedShops[0]?.id ?? "");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selectedShop = ownedShops.find((shop) => shop.id === selectedId);

  async function removeShop() {
    if (!selectedShop || confirmation !== selectedShop.name) return;
    setBusy(true);
    setError("");
    try {
      const nextShopId = await deleteShopAction(selectedShop.id);
      if (nextShopId) window.localStorage.setItem("barberos_active_shop", nextShopId);
      else window.localStorage.removeItem("barberos_active_shop");
      window.location.assign("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the shop.");
      setBusy(false);
    }
  }

  if (!ownedShops.length) return null;

  return <section className="panel settings-panel shop-manager">
    <div className="settings-title"><span className="settings-icon"><Trash2 size={18}/></span><div><h2>Manage shops</h2><p>Remove a shop you own from your account.</p></div></div>
    <label className="shop-manager-label">Choose a shop
      <select value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setConfirmation(""); setError(""); }}>
        {ownedShops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}{shop.id === activeShop?.id ? " · active" : ""}</option>)}
      </select>
    </label>
    {selectedShop && <div className="delete-shop-box">
      <p>Deleting <strong>{selectedShop.name}</strong> permanently removes its barbers, customers, queue and loyalty records.</p>
      <label className="shop-manager-label">Type <strong>{selectedShop.name}</strong> to confirm
        <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" />
      </label>
      <button className="button button-danger" type="button" disabled={busy || confirmation !== selectedShop.name} onClick={() => void removeShop()}>
        <Trash2 size={14}/>{busy ? "Deleting shop…" : "Delete shop permanently"}
      </button>
    </div>}
    {error && <p className="auth-error" role="alert">{error}</p>}
  </section>;
}
