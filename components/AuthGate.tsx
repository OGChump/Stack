"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { StackInstallHelp } from "./StackPwa";

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let mounted = true;

    let received = false;
    const timer = window.setTimeout(() => {
      if (mounted && !received) setFailed(true);
    }, 12000);
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted || received) return;
      if (error) { setFailed(true); return; }
      received = true;
      clearTimeout(timer);
      setSignedIn(!!data.session);
      setReady(true);
    }).catch(() => { if (mounted && !received) setFailed(true); });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      received = true;
      clearTimeout(timer);
      setSignedIn(!!session);
      setReady(true);
    });

    return () => {
      mounted = false;
      clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen text-neutral-100 grid place-items-center" style={{background:"var(--stack-theme-bg, #0a0a0a)"}}>
        <div className="text-sm text-neutral-400">{failed ? <button type="button" onClick={() => location.reload()}>Session check timed out. Retry</button> : "Loading…"}</div>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-100 grid place-items-center p-6">
        <div className="w-full max-w-sm space-y-4 rounded-2xl bg-neutral-900/50 ring-1 ring-neutral-800/80 p-6">
          <div>
            <div className="text-lg font-semibold">Sign in</div>
            <div className="text-sm text-neutral-400">Log in to access your Stack.</div>
          </div>

          <button
            onClick={() => supabase.auth.signInWithOAuth({ provider: "github" })}
            className="w-full px-4 py-2 rounded-xl bg-white/10 border border-white/10 hover:bg-white/15"
          >
            Continue with GitHub
          </button>

          <StackInstallHelp />

          <div className="text-xs text-neutral-500">
            (If you didn’t enable these providers in Supabase Auth, enable at: Authentication → Providers.)
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
