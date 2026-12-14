"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { createClient } from "@/utils/supabase/client";

export function AdminLogout() {
  const router = useRouter();
  async function logout() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }
  return <button className="button button-outline" type="button" onClick={() => void logout()}><LogOut size={15}/>Log out</button>;
}
