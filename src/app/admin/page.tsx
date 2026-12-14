import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { formatAdminError } from "./admin-errors";
import { Scissors } from "lucide-react";
import { AdminCreateShopForm } from "./AdminCreateShopForm";
import { AdminLogout } from "./AdminLogout";
import { ThemeToggle } from "@/components/ThemeToggle";

export const dynamic = "force-dynamic";

function AdminFailure({ title, action, error }: { title: string; action: string; error: unknown }) {
  return <main className="auth-page"><div className="auth-panel"><h1>{title}</h1><p className="auth-error" role="alert">{formatAdminError(action, error)}</p></div></main>;
}

export default async function AdminPage() {
  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch (error) {
    console.error("Platform admin Supabase client setup failed:", error instanceof Error ? error.message : error);
    return <AdminFailure title="Admin connection failed" action="Supabase connection" error={error} />;
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) {
    console.error("Platform admin login check failed:", authError.code, authError.message);
    return <AdminFailure title="Admin login check failed" action="Login check" error={authError} />;
  }
  if (!user) redirect("/login");

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (error) {
    console.error("Platform admin client setup failed:", error instanceof Error ? error.message : error);
    return <AdminFailure title="Admin database connection failed" action="Admin database connection" error={error} />;
  }

  const { data: isAdmin, error: adminError } = await admin.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  if (adminError) {
    console.error("Platform admin check failed:", adminError.code, adminError.message);
    return <AdminFailure title="Platform-admin access check failed" action="Platform-admin access check" error={adminError} />;
  }
  if (!isAdmin) notFound();

  const { data: shops, error: shopsError } = await admin
    .from("shops")
    .select("id, name, slug, created_at, setup_completed, shop_members(user_id, role)")
    .order("created_at", { ascending: false });

  const rows = await Promise.all((shops ?? []).map(async (shop) => {
    const owner = (shop.shop_members ?? []).find((member) => member.role === "owner");
    const ownerEmail = owner ? (await admin.auth.admin.getUserById(owner.user_id)).data.user?.email ?? "—" : "—";
    return { id: shop.id, name: shop.name, slug: shop.slug, createdAt: shop.created_at, ownerEmail, setupDone: shop.setup_completed !== false };
  }));

  return (
    <main className="admin-page">
      <header className="admin-top">
        <div className="admin-brand"><span className="auth-logo-mark"><Scissors size={16} /></span>BarberOS <small>Platform admin</small></div>
        <div className="admin-header-actions"><ThemeToggle /><AdminLogout /></div>
      </header>
      <div className="admin-main">
        <section className="panel admin-card">
          <h2>Create a shop</h2>
          <p className="page-subtitle">Add the shop and its owner login. The owner then sets up colour, language, profile and loyalty card on first login.</p>
          <AdminCreateShopForm />
        </section>
        <section className="panel admin-card">
          <h2>All shops<span className="admin-count">{rows.length}</span></h2>
          {shopsError && <p className="auth-error" role="alert">{formatAdminError("Shop list query", shopsError)}</p>}
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Shop</th><th>Owner</th><th>Setup</th><th>Created</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td><div className="shop-name">{row.name}</div><div className="shop-slug">{row.slug}</div></td>
                    <td>{row.ownerEmail}</td>
                    <td><span className={`chip ${row.setupDone ? "chip-done" : "chip-wait"}`}>{row.setupDone ? "Done" : "Waiting for owner"}</span></td>
                    <td>{new Date(row.createdAt).toLocaleDateString("en-GB")}</td>
                  </tr>
                ))}
                {!shopsError && !rows.length && <tr><td colSpan={4} className="admin-empty">No shops yet. Create the first one.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
