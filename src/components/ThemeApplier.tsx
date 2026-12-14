"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useWorkspace } from "@/components/WorkspaceContext";
import { createClient } from "@/utils/supabase/client";
import { isThemeValue, readableTextOn, themeColor } from "@/utils/shop-theme";

/** Paints the sidebar of the dashboard only. Nothing outside the dashboard is affected. */
export function applyTheme(theme: string, shopId?: string) {
  if (!isThemeValue(theme)) return;
  const frame = document.querySelector<HTMLElement>(".app-frame");
  if (frame) {
    const bg = themeColor(theme);
    frame.style.setProperty("--sb-bg", bg);
    frame.style.setProperty("--sb-fg", readableTextOn(bg));
  }
  if (shopId) {
    try { localStorage.setItem(`barberos-theme:${shopId}`, theme); } catch { /* storage may be blocked */ }
  }
}

/**
 * Loads the active shop's colour and applies it to the sidebar.
 * Also sends a shop owner who has not finished the first-login setup to /setup.
 */
export function ThemeApplier() {
  const { activeShop } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const shopId = activeShop?.id;
  const role = activeShop?.role;

  useEffect(() => {
    if (!shopId) return;
    if (role === "barber" && pathname !== "/staff") {
      router.replace("/staff");
      return;
    }
    let cancelled = false;
    try {
      const cached = localStorage.getItem(`barberos-theme:${shopId}`);
      if (cached) applyTheme(cached);
    } catch { /* storage may be blocked */ }
    void createClient().from("shops").select("theme, setup_completed").eq("id", shopId).maybeSingle().then(({ data }) => {
      if (cancelled || !data) return;
      if (typeof data.theme === "string") applyTheme(data.theme, shopId);
      if (data.setup_completed === false && role === "owner" && pathname !== "/setup") router.replace("/setup");
    });
    return () => { cancelled = true; };
  }, [shopId, role, pathname, router]);

  return null;
}
