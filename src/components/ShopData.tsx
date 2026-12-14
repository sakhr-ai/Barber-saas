"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { useWorkspace } from "@/components/WorkspaceContext";
import { getCustomerRetentionInsights } from "@/app/shop-actions";

export type ShopQueueEntry = {
  id: string;
  customerId: string;
  name: string;
  service: string;
  barberId: string;
  barber: string;
  time: string;
  timeContext: "Scheduled" | "Checked in";
  wait: string;
  status: "Waiting" | "In chair" | "Done";
  initials: string;
  color: string;
  stamps: number;
  stampsAwardedForVisit: number;
  position: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type ShopBarber = { id: string; displayName: string };
export type LoyaltyCustomer = { id: string; name: string; stamps: number; publicToken: string | null };
export type CustomerInsights = {
  newCustomers: number;
  returningCustomers: number;
  atRiskCustomers: number;
};

type ShopDataValue = {
  queue: ShopQueueEntry[];
  barbers: ShopBarber[];
  loyaltyCustomers: LoyaltyCustomer[];
  customerInsights: CustomerInsights;
  stampsEarned: number;
  rewardsClaimed: number;
  selectedCustomerId: string;
  selectedCustomer: LoyaltyCustomer | null;
  loading: boolean;
  error: string;
  refresh: () => Promise<boolean>;
  selectCustomer: (id: string) => void;
  addWalkIn: (name: string, service: string, barberId: string, customerId?: string) => Promise<{ customerId: string; queueAdded: boolean; refreshed: boolean }>;
  addCustomerWalkIn: (customerId: string, service: string, barberId: string) => Promise<void>;
  advanceQueueEntry: (id: string) => Promise<{ status: "in_chair" | "completed"; refreshed: boolean }>;
  undoQueueEntry: (id: string) => Promise<{ status: "waiting" | "in_chair"; refreshed: boolean }>;
  updateStampGoal: (goal: number) => Promise<void>;
  findLoyaltyCard: (scannedValue: string) => Promise<{ id: string; customerId: string; name: string; stamps: number } | null>;
  awardVisitStamps: (entryId: string, cardId: string, stampCount: number, reason: string) => Promise<void>;
  redeemLoyaltyReward: (cardId: string) => Promise<void>;
  updateMaxStampsPerVisit: (count: number) => Promise<void>;
};

const ShopDataContext = createContext<ShopDataValue | null>(null);
const colors = ["sand", "blue", "rose", "mint", "lilac", "peach"];

function displayTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    const code = "code" in error && typeof error.code === "string" ? ` (${error.code})` : "";
    return `${error.message}${code}`;
  }
  return "Unknown error";
}

export function ShopDataProvider({ children }: { children: React.ReactNode }) {
  const { activeShop, updateActiveShop } = useWorkspace();
  const [queue, setQueue] = useState<ShopQueueEntry[]>([]);
  const [barbers, setBarbers] = useState<ShopBarber[]>([]);
  const [loyaltyCustomers, setLoyaltyCustomers] = useState<LoyaltyCustomer[]>([]);
  const [customerInsights, setCustomerInsights] = useState<CustomerInsights>({ newCustomers: 0, returningCustomers: 0, atRiskCustomers: 0 });
  const [loyaltyTotals, setLoyaltyTotals] = useState({ stampsEarned: 0, rewardsClaimed: 0 });
  const [selectedCustomerId, selectCustomer] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!activeShop) {
      setQueue([]);
      setBarbers([]);
      setLoyaltyCustomers([]);
      setCustomerInsights({ newCustomers: 0, returningCustomers: 0, atRiskCustomers: 0 });
      setLoyaltyTotals({ stampsEarned: 0, rewardsClaimed: 0 });
      setLoading(false);
      return true;
    }

    setLoading(true);
    setError("");
    try {
      const supabase = createClient();
      const retentionInsights = activeShop.role === "owner" || activeShop.role === "manager"
        ? getCustomerRetentionInsights(activeShop.id)
        : Promise.resolve({ newCustomers: 0, returningCustomers: 0, atRiskCustomers: 0 });
      const [{ data: authData, error: authError }, queueResult, customersResult, barbersResult, cardsResult, eventsResult, insights] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("queue_entries")
          .select("id, customer_id, barber_id, service_name, status, position, estimated_minutes, scheduled_for, created_at, started_at, completed_at")
          .eq("shop_id", activeShop.id)
          .in("status", ["waiting", "in_chair", "completed"])
          .order("position"),
        supabase.from("customers").select("id, full_name").eq("shop_id", activeShop.id).limit(500),
        supabase.from("barbers").select("id, user_id, display_name").eq("shop_id", activeShop.id).eq("is_active", true).order("display_name"),
        supabase.from("loyalty_cards").select("id, customer_id, public_token, stamps").eq("shop_id", activeShop.id),
        supabase.from("loyalty_events").select("event_type, stamp_delta, queue_entry_id").eq("shop_id", activeShop.id),
        retentionInsights,
      ]);

      const failedQuery = [queueResult, customersResult, barbersResult, cardsResult, eventsResult].find((result) => result.error);
      if (authError) throw authError;
      if (!authData.user) throw new Error("Your session ended. Log in again.");
      if (failedQuery?.error) throw failedQuery.error;

      const customers = customersResult.data ?? [];
      const customerById = new Map(customers.map((customer) => [customer.id, customer.full_name]));
      const allBarberRows = barbersResult.data ?? [];
      const assignedBarber = activeShop.role === "barber" ? allBarberRows.find((barber) => barber.user_id === authData.user.id) : null;
      if (activeShop.role === "barber" && !assignedBarber) throw new Error("This employee account is not linked to a barber profile. Ask the shop owner to recreate the account from Settings.");
      const barberRows = activeShop.role === "barber" ? allBarberRows.filter((barber) => barber.user_id === authData.user.id) : allBarberRows;
      const barberById = new Map(allBarberRows.map((barber) => [barber.id, barber.display_name]));
      const stampsByCustomer = new Map((cardsResult.data ?? []).map((card) => [card.customer_id, card.stamps]));
      const stampsByVisit = new Map((eventsResult.data ?? [])
        .filter((event) => event.event_type === "stamp_awarded" && event.queue_entry_id)
        .map((event) => [event.queue_entry_id as string, Number(event.stamp_delta)]));
      const colorByIndex = (index: number) => colors[index % colors.length];

      const queueRows = activeShop.role === "barber"
        ? (queueResult.data ?? []).filter((entry) => entry.barber_id === assignedBarber?.id || entry.barber_id === null)
        : queueResult.data ?? [];
      const entries: ShopQueueEntry[] = queueRows.map((entry, index) => {
        const name = customerById.get(entry.customer_id) ?? "Customer";
        const status = entry.status === "in_chair" ? "In chair" : entry.status === "completed" ? "Done" : "Waiting";
        const initials = name.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0] ?? "").join("").toUpperCase();
        const expectedWait = Math.max(0, (entry.position - 1) * entry.estimated_minutes);

        return {
          id: entry.id,
          customerId: entry.customer_id,
          name,
          service: entry.service_name,
          barberId: entry.barber_id ?? "",
          barber: entry.barber_id ? barberById.get(entry.barber_id) ?? "Unassigned" : "Unassigned",
          time: displayTime(entry.scheduled_for ?? entry.created_at),
          timeContext: entry.scheduled_for ? "Scheduled" : "Checked in",
          wait: status === "In chair" ? "Now" : status === "Done" ? "Completed" : expectedWait === 0 ? "Next" : `~${expectedWait} min`,
          status,
          initials,
          color: colorByIndex(index),
          stamps: stampsByCustomer.get(entry.customer_id) ?? 0,
          stampsAwardedForVisit: stampsByVisit.get(entry.id) ?? 0,
          position: entry.position,
          createdAt: entry.created_at,
          startedAt: entry.started_at,
          completedAt: entry.completed_at,
        };
      });
      const cardCustomers: LoyaltyCustomer[] = (cardsResult.data ?? []).map((card) => ({
        id: card.customer_id,
        name: customerById.get(card.customer_id) ?? "Customer",
        stamps: card.stamps,
        publicToken: card.public_token,
      }));
      setQueue(entries);
      setBarbers(barberRows.map((barber) => ({ id: barber.id, displayName: barber.display_name })));
      setLoyaltyCustomers(cardCustomers);
      setCustomerInsights(insights);
      setLoyaltyTotals({
        stampsEarned: (eventsResult.data ?? []).filter((event) => event.event_type === "stamp_awarded").reduce((sum, event) => sum + event.stamp_delta, 0),
        rewardsClaimed: (eventsResult.data ?? []).filter((event) => event.event_type === "reward_redeemed").length,
      });
      if (!entries.some((entry) => entry.customerId === selectedCustomerId)) {
        selectCustomer(cardCustomers[0]?.id ?? entries[0]?.customerId ?? "");
      }
      return true;
    } catch (loadError) {
      setError(process.env.NODE_ENV === "development"
        ? `Could not load this shop's records: ${errorMessage(loadError)}`
        : "Could not load this shop's records. Check the Supabase tables and RLS policies.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [activeShop, selectedCustomerId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const addWalkIn = useCallback(async (name: string, service: string, barberId: string, existingCustomerId?: string) => {
    if (!activeShop) throw new Error("Choose a shop first.");
    const cleanName = name.trim();
    const cleanService = service.trim();
    if (cleanName.length < 1 || cleanName.length > 120 || cleanService.length < 1 || cleanService.length > 100) {
      throw new Error("Enter a valid customer name and service.");
    }
    if (!barbers.some((barber) => barber.id === barberId)) throw new Error("Choose an active barber.");

    const supabase = createClient();
    let customerId = existingCustomerId;
    if (customerId) {
      const { data: existingCustomer, error: lookupError } = await supabase.from("customers")
        .select("id").eq("shop_id", activeShop.id).eq("id", customerId).maybeSingle();
      if (lookupError) throw lookupError;
      if (!existingCustomer) throw new Error("The saved customer could not be found. Open Customers and check the record before retrying.");
    } else {
      const { data: customer, error: customerError } = await supabase
        .from("customers")
        .insert({ shop_id: activeShop.id, full_name: cleanName })
        .select("id")
        .single();
      if (customerError) throw customerError;
      customerId = customer.id;
    }
    if (!customerId) throw new Error("The customer record could not be verified. Reload the page before retrying.");

    const nextPosition = Math.max(0, ...queue.filter((entry) => entry.status === "Waiting").map((entry) => entry.position)) + 1;
    const { error: queueError } = await supabase.from("queue_entries").insert({
      shop_id: activeShop.id,
      customer_id: customerId,
      barber_id: barberId,
      service_name: cleanService,
      estimated_minutes: 30,
      position: nextPosition,
    });
    if (queueError) return { customerId, queueAdded: false, refreshed: false };

    selectCustomer(customerId);
    return { customerId, queueAdded: true, refreshed: await refresh() };
  }, [activeShop, barbers, queue, refresh]);

  const advanceQueueEntry = useCallback(async (id: string) => {
    if (!activeShop) throw new Error("Choose a shop first.");
    const entry = queue.find((item) => item.id === id);
    if (!entry || entry.status === "Done") throw new Error("This visit is no longer active. Refresh the queue before changing it.");

    const supabase = createClient();
    if (entry.status === "Waiting") {
      const { error: startError } = await supabase.rpc("start_queue_entry", { target_entry: id });
      if (startError) throw startError;
    } else {
      const { error: completeError } = await supabase.rpc("complete_queue_entry", { target_entry: id });
      if (completeError) throw completeError;
    }
    return { status: entry.status === "Waiting" ? "in_chair" as const : "completed" as const, refreshed: await refresh() };
  }, [activeShop, queue, refresh]);

  const undoQueueEntry = useCallback(async (id: string): Promise<{ status: "waiting" | "in_chair"; refreshed: boolean }> => {
    if (!activeShop) throw new Error("Choose a shop first.");
    const { data, error: undoError } = await createClient().rpc("undo_queue_entry_transition", { target_entry: id });
    if (undoError) throw undoError;
    const restoredStatus = data === "waiting" || data === "in_chair" ? data : null;
    if (!restoredStatus) throw new Error("The visit could not be restored. Refresh the queue and try again.");
    return { status: restoredStatus, refreshed: await refresh() };
  }, [activeShop, refresh]);

  const addCustomerWalkIn = useCallback(async (customerId: string, service: string, barberId: string) => {
    if (!activeShop) throw new Error("Choose a shop first.");
    const cleanService = service.trim();
    if (cleanService.length < 1 || cleanService.length > 100) throw new Error("Enter a valid service.");
    if (!loyaltyCustomers.some((customer) => customer.id === customerId)) throw new Error("Choose a customer with a loyalty card.");
    if (!barbers.some((barber) => barber.id === barberId)) throw new Error("Choose an active barber.");
    const nextPosition = Math.max(0, ...queue.filter((entry) => entry.status === "Waiting").map((entry) => entry.position)) + 1;
    const supabase = createClient();
    const { error: insertError } = await supabase.from("queue_entries").insert({
      shop_id: activeShop.id, customer_id: customerId, barber_id: barberId,
      service_name: cleanService, estimated_minutes: 30, position: nextPosition,
    });
    if (insertError) throw insertError;
    if (!await refresh()) throw new Error("The visit was saved, but the queue could not refresh. Use the refresh button to reload it.");
  }, [activeShop, barbers, loyaltyCustomers, queue, refresh]);

  const updateStampGoal = useCallback(async (goal: number) => {
    if (!activeShop || !Number.isInteger(goal) || goal < 2 || goal > 30) {
      throw new Error("Stamp goal must be between 2 and 30.");
    }
    const supabase = createClient();
    const { error: updateError } = await supabase.from("shops")
      .update({ loyalty_stamp_goal: goal })
      .eq("id", activeShop.id);
    if (updateError) throw updateError;
    updateActiveShop({ loyalty_stamp_goal: goal });
  }, [activeShop, updateActiveShop]);

  const findLoyaltyCard = useCallback(async (scannedValue: string) => {
    if (!activeShop) throw new Error("Choose a shop first.");
    const raw = scannedValue.trim();
    let token = raw;
    try {
      const parsed = new URL(raw);
      const match = parsed.pathname.match(/\/card\/([0-9a-f-]{36})\/?$/i);
      if (match) token = match[1];
    } catch { /* The value can be the UUID token itself. */ }
    if (!/^[0-9a-f-]{36}$/i.test(token)) throw new Error("This is not a BarberOS loyalty card QR.");
    const supabase = createClient();
    const { data: card, error: cardError } = await supabase.from("loyalty_cards")
      .select("id, customer_id, stamps").eq("shop_id", activeShop.id).eq("public_token", token).maybeSingle();
    if (cardError) throw cardError;
    if (!card) return null;
    const { data: customer, error: customerError } = await supabase.from("customers")
      .select("full_name").eq("shop_id", activeShop.id).eq("id", card.customer_id).single();
    if (customerError) throw customerError;
    return { id: card.id, customerId: card.customer_id, name: customer.full_name, stamps: card.stamps };
  }, [activeShop]);

  const awardVisitStamps = useCallback(async (entryId: string, cardId: string, stampCount: number, reason: string) => {
    const supabase = createClient();
    const { error: awardError } = await supabase.rpc("award_visit_stamps", {
      target_entry: entryId, target_card: cardId, stamp_count: stampCount, award_reason: reason.trim() || null,
    });
    if (awardError) throw awardError;
    if (!await refresh()) throw new Error("Stamps were recorded, but the dashboard could not refresh.");
  }, [refresh]);

  const redeemLoyaltyReward = useCallback(async (cardId: string) => {
    const supabase = createClient();
    const { error: redeemError } = await supabase.rpc("redeem_loyalty_reward", { target_card: cardId });
    if (redeemError) throw redeemError;
    if (!await refresh()) throw new Error("The reward was redeemed, but the dashboard could not refresh.");
  }, [refresh]);

  const updateMaxStampsPerVisit = useCallback(async (count: number) => {
    if (!activeShop || !Number.isInteger(count) || count < 1 || count > 3) throw new Error("Choose a limit from 1 to 3.");
    const supabase = createClient();
    const { error: updateError } = await supabase.rpc("set_shop_max_stamps_per_visit", { target_shop: activeShop.id, max_stamps: count });
    if (updateError) throw updateError;
    updateActiveShop({ loyalty_max_stamps_per_visit: count });
  }, [activeShop, updateActiveShop]);

  const value = useMemo<ShopDataValue>(() => ({
    queue,
    barbers,
    loyaltyCustomers,
    customerInsights,
    ...loyaltyTotals,
    selectedCustomerId,
    selectedCustomer: loyaltyCustomers.find((customer) => customer.id === selectedCustomerId)
      ?? (queue.find((entry) => entry.customerId === selectedCustomerId)
        ? { id: selectedCustomerId, name: queue.find((entry) => entry.customerId === selectedCustomerId)!.name, stamps: queue.find((entry) => entry.customerId === selectedCustomerId)!.stamps, publicToken: null }
        : null),
    loading,
    error,
    refresh,
    selectCustomer,
    addWalkIn,
    addCustomerWalkIn,
    advanceQueueEntry,
    undoQueueEntry,
    updateStampGoal,
    findLoyaltyCard,
    awardVisitStamps,
    redeemLoyaltyReward,
    updateMaxStampsPerVisit,
  }), [queue, barbers, loyaltyCustomers, customerInsights, loyaltyTotals, selectedCustomerId, loading, error, refresh, addWalkIn, addCustomerWalkIn, advanceQueueEntry, undoQueueEntry, updateStampGoal, findLoyaltyCard, awardVisitStamps, redeemLoyaltyReward, updateMaxStampsPerVisit]);

  return <ShopDataContext.Provider value={value}>{children}</ShopDataContext.Provider>;
}

export function useShopData() {
  const value = useContext(ShopDataContext);
  if (!value) throw new Error("useShopData must be used inside ShopDataProvider");
  return value;
}
