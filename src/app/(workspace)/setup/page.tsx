import { SetupWizard } from "@/components/SetupWizard";
import { createClient } from "@/utils/supabase/server";

export default async function SetupPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return <SetupWizard
    initialName={String(user?.user_metadata?.display_name ?? "")}
    email={user?.email ?? ""}
    avatarUrl={String(user?.user_metadata?.avatar_url ?? "")}
  />;
}
