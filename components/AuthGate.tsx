"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { EmailLogin, SetStackPassword } from "./EmailAccess";
import { StackInstallHelp } from "./StackPwa";

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  const [recovery, setRecovery] = useState<{id:string;email:string}|null>(null);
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
      if (_event === "PASSWORD_RECOVERY" && session?.user.email) {
        setRecovery({id:session.user.id,email:session.user.email});
      } else {
        setRecovery(old => old && old.id === session?.user.id ? old : null);
      }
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

  if (!signedIn || recovery) {
    return (
      <main className="min-h-dvh bg-neutral-950 text-neutral-100 grid place-items-center px-4 py-12">
        <div className="w-full min-w-0 max-w-sm space-y-4 rounded-2xl bg-neutral-900/60 ring-1 ring-neutral-800/80 p-5">
          {recovery ? <>
            <h1 className="text-xl font-semibold">Reset your Stack password</h1>
            <SetStackPassword userId={recovery.id} email={recovery.email} onDone={()=>setRecovery(null)} />
            <button className="min-h-11 text-sm" onClick={()=>setRecovery(null)}>Continue without changing password</button>
          </> : <><EmailLogin /><StackInstallHelp /></>}
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
