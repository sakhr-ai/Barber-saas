"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { formatAdminError } from "./admin-errors";

export type AdminShopState = { error: string; success: string };

async function findAuthUserByEmail(admin: ReturnType<typeof createAdminClient>, email: string) {
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return { user: null, error };
    const user = data.users.find((candidate) => candidate.email?.toLowerCase() === email);
    if (user) return { user, error: null };
    if (page >= data.lastPage) return { user: null, error: null };
    page += 1;
  }
}

export async function createShopWithOwnerAction(
  _previous: AdminShopState,
  formData: FormData,
): Promise<AdminShopState> {
  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch (error) {
    console.error("Create shop setup failed:", error instanceof Error ? error.message : error);
    return { error: formatAdminError("Login check", error), success: "" };
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) {
    console.error("Create shop login check failed:", authError.code, authError.message);
    return { error: formatAdminError("Login check", authError), success: "" };
  }
  if (!user) return { error: "Please log in again.", success: "" };

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (error) {
    console.error("Create shop admin client setup failed:", error instanceof Error ? error.message : error);
    return { error: formatAdminError("Admin database connection", error), success: "" };
  }

  const { data: isAdmin, error: adminCheckError } = await admin.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  if (adminCheckError) {
    console.error("Create shop admin check failed:", adminCheckError.code, adminCheckError.message);
    return { error: formatAdminError("Platform-admin access check", adminCheckError), success: "" };
  }
  if (!isAdmin) return { error: "Not allowed.", success: "" };

  const shopName = String(formData.get("shop_name") ?? "").trim();
  const shopSlug = String(formData.get("shop_slug") ?? "").trim().toLowerCase();
  const ownerEmail = String(formData.get("owner_email") ?? "").trim().toLowerCase();
  const password = String(formData.get("temp_password") ?? "");

  if (shopName.length < 2 || shopName.length > 100) return { error: "Shop name must be 2–100 characters.", success: "" };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(shopSlug)) return { error: "URL name: lowercase letters, numbers and single hyphens.", success: "" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) return { error: "Enter a valid owner email.", success: "" };
  if (password.length < 8) return { error: "The temporary password needs at least 8 characters.", success: "" };

  const { data: existingShop, error: shopLookupError } = await admin.from("shops")
    .select("id, name")
    .eq("slug", shopSlug)
    .maybeSingle();
  if (shopLookupError) {
    console.error("Check existing shop failed:", shopLookupError.code, shopLookupError.message);
    return { error: formatAdminError("Shop lookup", shopLookupError), success: "" };
  }
  if (existingShop && existingShop.name !== shopName) {
    return { error: "That shop URL already belongs to a differently named shop. No records were changed; choose another URL.", success: "" };
  }
  if (existingShop) {
    const { data: existingOwners, error: existingOwnerError } = await admin.from("shop_members")
      .select("user_id")
      .eq("shop_id", existingShop.id)
      .eq("role", "owner");
    if (existingOwnerError) {
      console.error("Check existing shop owner failed:", existingOwnerError.code, existingOwnerError.message);
      return { error: formatAdminError("Existing shop owner lookup", existingOwnerError), success: "" };
    }
    if (existingOwners?.length) {
      const ownerUsers = await Promise.all(existingOwners.map(({ user_id }) => admin.auth.admin.getUserById(user_id)));
      const ownerLookupError = ownerUsers.find((result) => result.error)?.error;
      if (ownerLookupError) {
        console.error("Resolve existing shop owner failed:", ownerLookupError.message);
        return { error: formatAdminError("Existing shop owner lookup", ownerLookupError), success: "" };
      }
      if (ownerUsers.some((result) => result.data.user?.email?.toLowerCase() === ownerEmail)) {
        return { error: "", success: `“${shopName}” is already linked to this owner. The existing password was not changed.` };
      }
      return { error: "That shop URL is already linked to a different owner. No records were changed.", success: "" };
    }
  }

  const { data: created, error: userError } = await admin.auth.admin.createUser({
    email: ownerEmail,
    password,
    email_confirm: true,
  });
  let owner = created.user;
  let createdOwner = Boolean(owner);
  if (userError || !owner) {
    const emailExists = userError?.code === "email_exists" || userError?.message?.toLowerCase().includes("already");
    if (!emailExists) {
      const reason = userError ?? new Error("Supabase Auth returned no owner account.");
      console.error("Create owner account failed:", userError?.code, userError?.message ?? "No user returned");
      return { error: formatAdminError("Owner account creation", reason), success: "" };
    }

    const found = await findAuthUserByEmail(admin, ownerEmail);
    if (found.error) {
      console.error("Find existing owner account failed:", found.error.message);
      return { error: formatAdminError("Existing owner lookup", found.error), success: "" };
    }
    if (!found.user) {
      return { error: "That email already has an account, but it could not be found for retry. No records were changed; check the email and try again.", success: "" };
    }
    owner = found.user;
    createdOwner = false;

    const { data: staffMemberships, error: staffCheckError } = await admin.from("shop_members")
      .select("shop_id, role")
      .eq("user_id", owner.id)
      .in("role", ["manager", "barber"]);
    if (staffCheckError) {
      console.error("Check existing staff memberships failed:", staffCheckError.code, staffCheckError.message);
      return { error: formatAdminError("Employee membership check", staffCheckError), success: "" };
    }
    if (staffMemberships?.length) {
      return { error: "That email belongs to an employee account at another shop. Employees can only belong to one shop. No records were changed.", success: "" };
    }
  }

  let shopId = existingShop?.id;
  if (!shopId) {
    const { data: shop, error: shopError } = await admin.from("shops").insert({ name: shopName, slug: shopSlug }).select("id").single();
    if (shopError || !shop) {
      console.error("Create shop database insert failed:", shopError?.code, shopError?.message ?? "No shop returned");
      const cause = shopError?.code === "23505" ? "That shop URL is already in use. Choose a different URL." : formatAdminError("Shop creation", shopError ?? new Error("Supabase returned no shop row."));
      const keptOwner = ` The owner account ${ownerEmail} was kept. Correct the shop issue and retry with the same email to resume; no data was deleted.`;
      return { error: `${cause}${keptOwner}`, success: "" };
    }
    shopId = shop.id;
  }

  const { data: memberships, error: membershipLookupError } = await admin.from("shop_members")
    .select("user_id, role")
    .eq("shop_id", shopId);
  if (membershipLookupError) {
    console.error("Check shop memberships failed:", membershipLookupError.code, membershipLookupError.message);
    revalidatePath("/admin");
    return { error: `${formatAdminError("Shop membership lookup", membershipLookupError)} The shop and owner account are preserved; retry the same details to resume.`, success: "" };
  }

  const currentMembership = memberships?.find((membership) => membership.user_id === owner.id);
  if (currentMembership?.role === "owner") {
    revalidatePath("/admin");
    return { error: "", success: `“${shopName}” is already linked to this owner. Nothing was deleted.` };
  }
  if (currentMembership) {
    return { error: `This account already has the role “${currentMembership.role}” at this shop. No records were changed.`, success: "" };
  }
  if (memberships?.some((membership) => membership.role === "owner")) {
    return { error: "This shop is already linked to a different owner. No records were changed.", success: "" };
  }

  const { error: memberError } = await admin.from("shop_members").insert({ shop_id: shopId, user_id: owner.id, role: "owner" });
  if (memberError) {
    console.error("Link owner to shop failed:", memberError.code, memberError.message);
    revalidatePath("/admin");
    return { error: `${formatAdminError("Owner-to-shop link", memberError)} The shop and account are preserved; retry the same details to finish linking. No data was deleted.`, success: "" };
  }

  revalidatePath("/admin");
  return {
    error: "",
    success: createdOwner
      ? `Created “${shopName}”. Give ${ownerEmail} the temporary password so they can log in.`
      : `Finished setting up “${shopName}” with the existing ${ownerEmail} account. Its password was not changed.`,
  };
}
