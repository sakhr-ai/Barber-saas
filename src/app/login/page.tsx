"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Scissors } from "lucide-react";
import { createClient } from "@/utils/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const supabase = createClient();
      const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });

      if (result.error) {
        setError(result.error.message);
        return;
      }

      const { data: shops } = await supabase.from("shops").select("id").limit(1);
      const requestedPath = new URLSearchParams(window.location.search).get("next");
      const safeNextPath = requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
        ? requestedPath
        : "/";
      // /onboarding sends the platform owner to /admin and shows other users a "no shop yet" note.
      router.replace(shops?.length ? safeNextPath : "/onboarding");
      router.refresh();
    } catch (caught) {
      const missingEnv = caught instanceof Error && caught.message.includes("environment variables are missing");
      setError(missingEnv
        ? "Supabase is not configured in this build. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as build variables, then redeploy."
        : "Could not connect. Check your Supabase settings and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <div className="auth-logo"><span className="auth-logo-mark"><Scissors size={18} /></span>BarberOS</div>
        <div className="auth-panel">
          <h1>Log in</h1>
          <p className="page-subtitle">Open your shop workspace with the login details from your shop owner.</p>

          <form onSubmit={handleSubmit} className="auth-form">
            <label>
              Email / username
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>

            <label>
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>

            {error && <p className="auth-error" role="alert">{error}</p>}

            <button className="button button-primary" type="submit" disabled={loading}>
              {loading ? "Please wait…" : "Log in"}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
