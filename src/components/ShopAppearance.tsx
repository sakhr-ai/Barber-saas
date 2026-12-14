"use client";

import { useEffect, useState } from "react";
import { Palette } from "lucide-react";
import { applyTheme } from "@/components/ThemeApplier";
import { useWorkspace } from "@/components/WorkspaceContext";
import { createClient } from "@/utils/supabase/client";
import { isThemeValue, THEME_PRESETS, themeColor, type ThemeId } from "@/utils/shop-theme";

export function ShopAppearance() {
  const { activeShop } = useWorkspace();
  const shopId = activeShop?.id;
  const [current, setCurrent] = useState<string>("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!shopId) return;
    let cancelled = false;
    void createClient().from("shops").select("theme").eq("id", shopId).maybeSingle().then(({ data }) => {
      if (!cancelled && typeof data?.theme === "string") setCurrent(data.theme);
    });
    return () => { cancelled = true; };
  }, [shopId]);

  async function choose(theme: string) {
    if (!shopId || !isThemeValue(theme)) return;
    setError("");
    const { data, error: updateError } = await createClient().from("shops").update({ theme }).eq("id", shopId).select("theme");
    if (updateError) {
      setError(updateError.code === "42703" || updateError.code === "23514"
        ? "The database needs the latest colour update. Run supabase/migrations/2026-12-13_sidebar_colour.sql in the Supabase SQL Editor."
        : `Could not save the colour (${updateError.message}).`);
      return;
    }
    if (!data?.length) {
      setError("Only the shop owner can change the colour.");
      return;
    }
    setCurrent(theme);
    applyTheme(theme, shopId);
  }

  const isCustom = current !== "" && !(current in THEME_PRESETS);

  return (
    <section className="panel settings-panel">
      <div className="settings-title">
        <span className="settings-icon"><Palette size={18}/></span>
        <div><h2>Sidebar colour</h2><p>Pick the colour of the left menu. Text switches between white and black automatically.</p></div>
      </div>
      <div className="theme-swatches" role="group" aria-label="Sidebar colour">
        {(Object.keys(THEME_PRESETS) as ThemeId[]).map((id) => (
          <button key={id} type="button" className="theme-swatch" aria-pressed={current === id} aria-label={THEME_PRESETS[id].label} onClick={() => void choose(id)}>
            <i style={{ background: THEME_PRESETS[id].bg }}/>
            <span>{THEME_PRESETS[id].label}</span>
          </button>
        ))}
        <label className="theme-swatch" aria-pressed={isCustom}>
          <input type="color" value={isCustom ? themeColor(current) : "#336699"} onChange={(event) => void choose(event.target.value)} aria-label="Custom sidebar colour"/>
          <span>Custom</span>
        </label>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  );
}
