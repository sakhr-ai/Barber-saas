import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";

export default async function OnboardingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The platform owner goes to the admin page.
  const { data: admin } = await createAdminClient()
    .from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  if (admin) redirect("/admin");

  return (
    <main className="auth-page">
      <div className="auth-panel">
        <div className="eyebrow">ALMOST THERE <span className="eyebrow-line" /></div>
        <h1>No shop yet<span className="heading-period">.</span></h1>
        <p className="page-subtitle">
          Your account isn’t linked to a shop yet. Shops are set up by BarberOS — contact us and we’ll connect your account.
        </p>
      </div>
    </main>
  );
}
