"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";

export type BarberState = { error: string; success: boolean };

export type StaffAccountState = {
  error: string;
  success: boolean;
  username?: string;
  password?: string;
};

export type PasswordChangeState = { error: string; success: boolean };

export async function completeStaffPasswordChangeAction(password: string): Promise<PasswordChangeState> {
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    return { error: "Choose a password with at least 12 characters.", success: false };
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: "Your session ended. Log in again.", success: false };
  if (user.app_metadata?.must_change_password !== true) return { error: "This password change is no longer required. Log in again.", success: false };
  try {
    const admin = createAdminClient();
    const { data: membership, error: membershipError } = await admin.from("shop_members")
      .select("shop_id, role").eq("user_id", user.id).eq("role", "barber").maybeSingle();
    if (membershipError || !membership) return { error: "Your shop access is still being set up. Ask the owner to finish creating your account.", success: false };
    const { data: barber, error: barberError } = await admin.from("barbers")
      .select("id").eq("shop_id", membership.shop_id).eq("user_id", user.id).maybeSingle();
    if (barberError || !barber) return { error: "Your barber profile is still being set up. Ask the owner to finish creating your account.", success: false };
    const { error } = await admin.auth.admin.updateUserById(user.id, {
      password,
      app_metadata: { ...user.app_metadata, must_change_password: false, barberos_setup_pending: false, barberos_setup_shop_id: null },
    });
    if (error) return { error: `Could not save your password: ${error.message}`, success: false };
    return { error: "", success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save your password.", success: false };
  }
}

export async function createStaffAccountAction(formData: FormData): Promise<StaffAccountState> {
  const displayName = formData.get("display_name");
  const emailValue = formData.get("email");
  const passwordValue = formData.get("temporary_password");
  if (typeof displayName !== "string" || displayName.trim().length < 1 || displayName.trim().length > 80) {
    return { error: "Enter an employee name up to 80 characters.", success: false };
  }
  if (typeof emailValue !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue.trim()) || emailValue.length > 254) {
    return { error: "Enter a valid employee email address. This is their login username.", success: false };
  }
  if (typeof passwordValue !== "string" || passwordValue.length < 12 || passwordValue.length > 128) {
    return { error: "Use a temporary password with at least 12 characters.", success: false };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Log in again before creating an employee account.", success: false };
  const shopId = (await cookies()).get("barberos_active_shop")?.value;
  if (!shopId || !uuidPattern.test(shopId)) return { error: "Choose a valid shop first.", success: false };
  const { data: membership, error: membershipError } = await supabase.from("shop_members")
    .select("role").eq("shop_id", shopId).eq("user_id", user.id).maybeSingle();
  if (membershipError || membership?.role !== "owner") return { error: "Only the shop owner can create employee accounts.", success: false };

  const email = emailValue.trim().toLowerCase();
  const display = displayName.trim();
  const admin = createAdminClient();
  let employee = null as Awaited<ReturnType<typeof admin.auth.admin.createUser>>["data"]["user"];
  try {
    for (let page = 1; ; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return { error: `Could not check whether this email already has an account: ${error.message}`, success: false };
      employee = data.users.find((candidate) => candidate.email?.toLowerCase() === email) ?? null;
      if (employee || data.users.length < 1000) break;
    }
    if (employee) {
      const { data: existingMembership, error: existingMembershipError } = await admin.from("shop_members")
        .select("role").eq("shop_id", shopId).eq("user_id", employee.id).maybeSingle();
      if (existingMembershipError) return { error: `Could not check the existing shop account: ${existingMembershipError.message}`, success: false };
      const setupPendingForThisShop = employee.app_metadata?.barberos_setup_pending === true && employee.app_metadata?.barberos_setup_shop_id === shopId;
      const existingStaffInThisShop = existingMembership?.role === "barber";
      if (!setupPendingForThisShop && !existingStaffInThisShop) {
        return { error: "This email already has an account. Use an email that is not already registered or assigned to this shop.", success: false };
      }
      const { data, error } = await admin.auth.admin.updateUserById(employee.id, {
        password: passwordValue,
        app_metadata: { ...employee.app_metadata, must_change_password: true, barberos_setup_pending: true, barberos_setup_shop_id: shopId },
        user_metadata: { ...employee.user_metadata, display_name: display },
      });
      if (error || !data.user) return { error: `Could not resume employee setup: ${error?.message ?? "Supabase returned no user."}`, success: false };
      employee = data.user;
    }
    if (!employee) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: passwordValue,
        email_confirm: true,
        user_metadata: { display_name: display },
        app_metadata: { must_change_password: true, barberos_setup_pending: true, barberos_setup_shop_id: shopId },
      });
      if (error || !data.user) return { error: `Could not create the login: ${error?.message ?? "Supabase returned no user."}`, success: false };
      employee = data.user;
    }

    const { data: priorMembership, error: priorMembershipError } = await admin.from("shop_members")
      .select("role").eq("shop_id", shopId).eq("user_id", employee.id).maybeSingle();
    if (priorMembershipError) return { error: `Login exists, but shop access could not be checked. Keep the entered credentials and retry: ${priorMembershipError.message}`, success: false, username: email, password: passwordValue };
    if (priorMembership && priorMembership.role !== "barber") return { error: "This account already has an owner or manager role in this shop.", success: false };

    const { error: memberError } = await admin.from("shop_members").upsert({ shop_id: shopId, user_id: employee.id, role: "barber" }, { onConflict: "shop_id,user_id" });
    if (memberError) return { error: `Login created, but shop access could not be saved. Keep the entered credentials and retry: ${memberError.message}`, success: false, username: email, password: passwordValue };
    const { data: matchingBarbers, error: matchingBarberError } = await admin.from("barbers")
      .select("id").eq("shop_id", shopId).eq("display_name", display).is("user_id", null).limit(2);
    if (matchingBarberError) return { error: `Shop login is linked, but the barber profile could not be checked. Keep the entered credentials and retry: ${matchingBarberError.message}`, success: false, username: email, password: passwordValue };
    if ((matchingBarbers ?? []).length > 1) return { error: "More than one unlinked barber has this name. Rename the duplicate barber record first, then retry.", success: false, username: email, password: passwordValue };
    const barberWrite = matchingBarbers?.[0]
      ? await admin.from("barbers").update({ user_id: employee.id }).eq("shop_id", shopId).eq("id", matchingBarbers[0].id)
      : await admin.from("barbers").upsert({ shop_id: shopId, user_id: employee.id, display_name: display }, { onConflict: "shop_id,user_id" });
    const barberError = barberWrite.error;
    if (barberError) return { error: `Shop login is linked, but the barber profile could not be saved. Keep the entered credentials and retry: ${barberError.message}`, success: false, username: email, password: passwordValue };
    const { error: metadataError } = await admin.auth.admin.updateUserById(employee.id, {
      user_metadata: { ...employee.user_metadata, display_name: display },
      app_metadata: { ...employee.app_metadata, must_change_password: true, barberos_setup_pending: false, barberos_setup_shop_id: null },
    });
    if (metadataError) return { error: `Shop access is ready, but the first-login password step could not be set: ${metadataError.message}`, success: false, username: email, password: passwordValue };

    revalidatePath("/", "layout");
    return { error: "", success: true, username: email, password: passwordValue };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Supabase admin error.";
    return { error: `Could not finish employee setup: ${message}`, success: false };
  }
}

export async function addBarberAction(
  _previousState: BarberState,
  formData: FormData,
): Promise<BarberState> {
  const displayName = formData.get("display_name");
  if (typeof displayName !== "string" || displayName.trim().length < 1 || displayName.trim().length > 80) {
    return { error: "Enter a barber name up to 80 characters.", success: false };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Log in again before adding a barber.", success: false };

  const cookieStore = await cookies();
  const shopId = cookieStore.get("barberos_active_shop")?.value;
  if (!shopId) return { error: "Choose a shop first.", success: false };

  const { data: membership } = await supabase.from("shop_members")
    .select("role")
    .eq("shop_id", shopId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership || !["owner", "manager"].includes(membership.role)) {
    return { error: "Only a shop owner or manager can add barbers.", success: false };
  }

  const { error } = await supabase.from("barbers").insert({
    shop_id: shopId,
    display_name: displayName.trim(),
  });
  if (error) return { error: "Could not add that barber. Check whether the shop is available.", success: false };

  revalidatePath("/", "layout");
  return { error: "", success: true };
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DeleteState = { error: string };

export async function deleteBarberAction(barberId: string): Promise<DeleteState> {
  if (!uuidPattern.test(barberId)) return { error: "Invalid barber." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Log in again before deleting a barber." };

  const shopId = (await cookies()).get("barberos_active_shop")?.value;
  if (!shopId) return { error: "Choose a shop first." };

  const { data, error } = await supabase.from("barbers").delete().eq("id", barberId).eq("shop_id", shopId).select("id");
  if (error) return { error: "Could not delete that barber. Run the latest SQL migration and try again." };
  if (!data?.length) return { error: "Only a shop owner or manager can delete barbers." };

  revalidatePath("/", "layout");
  return { error: "" };
}

export async function deleteCustomerAction(customerId: string): Promise<DeleteState> {
  if (!uuidPattern.test(customerId)) return { error: "Invalid customer." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Log in again before deleting a customer." };

  const { error } = await supabase.rpc("delete_customer_for_current_user", { target_customer: customerId });
  if (error) {
    if (error.message.includes("FORBIDDEN")) return { error: "Only a shop owner or manager can delete customers." };
    if (error.message.includes("NOT_FOUND")) return { error: "That customer was already deleted." };
    return { error: "Could not delete that customer. Run the latest SQL migration and try again." };
  }

  revalidatePath("/", "layout");
  return { error: "" };
}
