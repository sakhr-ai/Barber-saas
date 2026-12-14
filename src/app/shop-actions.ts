"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";

const ACTIVE_SHOP_COOKIE = "barberos_active_shop";

export async function switchShopAction(shopId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId)) {
    throw new Error("Invalid shop selection.");
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Please log in to switch shops.");

  const { data: shop, error } = await supabase
    .from("shops")
    .select("id")
    .eq("id", shopId)
    .maybeSingle();

  if (error || !shop) throw new Error("You do not have access to that shop.");

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_SHOP_COOKIE, shop.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
}

export async function getCustomerRetentionInsights(shopId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId)) {
    throw new Error("Invalid shop selection.");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Please log in again to view customer insights.");

  const { data: membership, error: membershipError } = await supabase.from("shop_members")
    .select("role").eq("shop_id", shopId).eq("user_id", user.id).maybeSingle();
  if (membershipError || !membership || !["owner", "manager"].includes(membership.role)) {
    throw new Error("Only shop owners and managers can view customer insights.");
  }

  const historyByCustomer = new Map<string, { count: number; firstVisit: number; lastVisit: number }>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("queue_entries")
      .select("customer_id, completed_at")
      .eq("shop_id", shopId)
      .eq("status", "completed")
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(`Could not load customer visit history: ${error.message}`);

    const page = data ?? [];
    for (const visit of page) {
      const completedAt = new Date(visit.completed_at).getTime();
      if (!Number.isFinite(completedAt)) continue;
      const history = historyByCustomer.get(visit.customer_id);
      if (history) {
        history.count += 1;
        history.lastVisit = completedAt;
      } else {
        historyByCustomer.set(visit.customer_id, { count: 1, firstVisit: completedAt, lastVisit: completedAt });
      }
    }
    if (page.length < 1000) break;
  }

  const now = Date.now();
  const recentCutoff = now - 30 * 24 * 60 * 60 * 1000;
  let newCustomers = 0;
  let returningCustomers = 0;
  let atRiskCustomers = 0;
  for (const history of historyByCustomer.values()) {
    if (history.firstVisit >= recentCutoff && history.firstVisit <= now) newCustomers += 1;
    if (history.count >= 2) returningCustomers += 1;
    if (history.lastVisit < recentCutoff) atRiskCustomers += 1;
  }
  return { newCustomers, returningCustomers, atRiskCustomers };
}

export async function deleteShopAction(shopId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId)) {
    throw new Error("Invalid shop selection.");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Please log in again before deleting a shop.");

  const { data: membership, error: membershipError } = await supabase.from("shop_members")
    .select("role").eq("shop_id", shopId).eq("user_id", user.id).maybeSingle();
  if (membershipError || membership?.role !== "owner") throw new Error("Only a shop owner can delete that shop.");

  const { data: shop, error: shopError } = await supabase.from("shops")
    .select("loyalty_logo_path").eq("id", shopId).maybeSingle();
  if (shopError && shopError.code !== "42703") throw new Error("Could not load the shop before deleting it.");
  const logoPath = shop?.loyalty_logo_path;
  if (typeof logoPath === "string" && logoPath.startsWith(`${shopId}/`)) {
    const { error: logoError } = await supabase.storage.from("shop-logos").remove([logoPath]);
    if (logoError) throw new Error("Could not remove the shop logo. Try again before deleting the shop.");
  }

  const { error } = await supabase.rpc("delete_shop_for_current_user", { target_shop: shopId });
  if (error) throw new Error("Shop deletion is not ready. Run the latest SQL migration in supabase/migrations, then try again.");

  const cookieStore = await cookies();
  const activeShopId = cookieStore.get(ACTIVE_SHOP_COOKIE)?.value;
  const { data: remainingShops, error: listError } = await supabase.from("shops").select("id").order("name");
  const nextShopId = listError ? null : remainingShops?.find((shop) => shop.id === activeShopId)?.id ?? remainingShops?.[0]?.id ?? null;
  if (activeShopId === shopId) {
    if (nextShopId) {
      cookieStore.set(ACTIVE_SHOP_COOKIE, nextShopId, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    } else {
      cookieStore.delete(ACTIVE_SHOP_COOKIE);
    }
  }
  revalidatePath("/", "layout");
  return nextShopId;
}
