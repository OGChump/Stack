"use client";

import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabaseClient";

const input = "mt-1 block min-h-12 w-full rounded-xl border border-white/20 bg-neutral-950 px-3 py-2 text-base text-white focus:border-emerald-300";
const primary = "min-h-12 w-full rounded-xl bg-emerald-300 px-4 py-3 font-semibold text-neutral-950 disabled:opacity-60";
const secondary = "min-h-11 px-1 text-sm text-emerald-200 underline underline-offset-4 disabled:opacity-60";

function PasswordFields({ creating }: { creating: boolean }) {
  return <>
    <label className="block text-sm">Stack password
      <input name="password" type="password" required minLength={creating ? 10 : 1}
        autoComplete={creating ? "new-password" : "current-password"} className={input} />
    </label>
    {creating && <>
      <p className="text-xs text-neutral-400">Use at least 10 characters. Choose a password unique to Stack.</p>
      <label className="block text-sm">Confirm Stack password
        <input name="confirm" type="password" required minLength={10} autoComplete="new-password" className={input} />
      </label>
    </>}
  </>;
}

function messageFor(code?: string) {
  if (code === "weak_password") return "Choose a stronger Stack password.";
  if (code === "same_password") return "Choose a different Stack password.";
  if (code === "email_not_confirmed") return "Confirm your email before signing in.";
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit")
    return "Too many attempts. Wait a few minutes before trying again.";
  if (code === "email_address_not_authorized" || code === "unexpected_failure")
    return "Email delivery is unavailable. Try GitHub or contact the Stack owner.";
  return "";
}

export function SetStackPassword({ userId, email, onDone }: {
  userId: string; email: string; onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verify,setVerify]=useState(false);
  const [saved, setSaved] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") || "");
    setSaved(false);
    if (password !== fields.get("confirm")) return setError("Passwords do not match.");
    setBusy(true);
    setError("");
    try {
      const { data: { user }, error: check } = await supabase.auth.getUser();
      if (check || !user || user.id !== userId || user.email !== email || !user.email_confirmed_at)
        return setError("Sign in again and confirm your account email before setting a password.");
      const nonce=String(fields.get("nonce")||"").trim();
      const { error } = await supabase.auth.updateUser(verify?{password,nonce}:{password});
      if(error?.code==="reauthentication_needed"||error?.code==="reauth_nonce_missing"){
        const challenge=await supabase.auth.reauthenticate();
        if(challenge.error)return setError("Sign in again to confirm your identity.");
        setVerify(true);
        return;
      }
      if(error?.code==="reauthentication_not_valid")return setError("Invalid or expired code. Sign in again to retry.");
      if (error) return setError(messageFor(error.code) || "Sign in again before changing your password.");
      form.reset();
      setVerify(false);
      setSaved(true);
      onDone?.();
    } catch {
      setError("Unable to update your password. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  return <form className="space-y-3 text-neutral-100" onSubmit={save}>
    <p className="text-sm break-all">Sign in with <strong>{email}</strong> and a Stack password. Your linked sign-in methods and library stay on this account.</p>
    <input type="email" name="username" autoComplete="username" value={email} hidden readOnly />
    <PasswordFields creating />
    {verify&&<label className="block text-sm">Enter the security code sent to your email<input required name="nonce" autoComplete="one-time-code" inputMode="numeric" className={input}/></label>}
    {error && <p className="text-rose-300 text-sm" role="alert">{error}</p>}
    {saved && <p className="text-emerald-300 text-sm" role="status">Password saved. Email sign-in is ready.</p>}
    <button type="submit" className={primary} disabled={busy || !email}>{busy ? "Saving…" : "Save Stack password"}</button>
  </form>;
}

type Mode = "login" | "signup" | "reset";

export function EmailLogin() {
  const [mode, change] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const title = mode === "login" ? "Sign in" : mode === "signup" ? "Create account" : "Reset password";
  function switchTo(next: Mode) {
    change(next);
    setError("");
    setNotice("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") || "");
    const address = email.trim();
    setError("");
    setNotice("");
    if (mode === "signup" && password !== fields.get("confirm")) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const home = window.location.origin + "/";
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: address, password });
        if (error) setError(messageFor(error.code) || "Sign-in failed. Check your email and Stack password. GitHub users should set a password in their profile first.");
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email: address, password, options: { emailRedirectTo: home } });
        if (error && error.code !== "user_already_exists") return setError(messageFor(error.code) || "Unable to create an account. Check the address or try GitHub.");
        if (!data?.session) {
          switchTo("login");
          setNotice("For new accounts, check your email for a confirmation link. Already using GitHub? Sign in below to set a password.");
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: home });
        if (error) return setError(messageFor(error.code) || "Unable to request a reset. Try again later.");
        switchTo("login");
        setNotice("If this address is registered, check your inbox for a password reset link.");
      }
    } catch { setError("Connection failed. Please try again."); }
    finally { setBusy(false); }
  }
  async function github() {
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: "github" });
      if (!error) return;
    } catch {}
    setError("GitHub sign-in could not start. Please retry.");
    setBusy(false);
  }
  return <>
    <h1 className="text-2xl font-semibold">{title} · Stack</h1>
    <form key={mode} className="space-y-3" onSubmit={submit}>
      <label className="block text-sm">Email
        <input type="email" name="email" required autoComplete="username" autoCapitalize="none" spellCheck={false}
          value={email} onChange={e => setEmail(e.target.value)} className={input} />
      </label>
      {mode !== "reset" && <PasswordFields creating={mode === "signup"} />}
      {error && <p className="text-rose-300 text-sm" role="alert">{error}</p>}
      {notice && <p className="text-emerald-300 text-sm" role="status">{notice}</p>}
      <button type="submit" className={primary} disabled={busy}>{busy ? "Please wait…" : mode === "reset" ? "Send reset link" : title}</button>
    </form>
    <div className="flex flex-wrap justify-between gap-1">
      {mode === "login" ? <>
        <button className={secondary} disabled={busy} onClick={()=>switchTo("signup")}>Create account</button>
        <button className={secondary} disabled={busy} onClick={()=>switchTo("reset")}>Forgot password?</button>
      </> : <button className={secondary} disabled={busy} onClick={()=>switchTo("login")}>Back to sign in</button>}
    </div>
    <div className="border-t border-white/10 pt-4 space-y-3">
      <p className="text-sm text-neutral-300">Already use GitHub? Continue below, then open Settings → Account to set a password for your existing library.</p>
      <button type="button" disabled={busy} onClick={github} className="min-h-12 w-full px-4 py-2 rounded-xl bg-white/10 border border-white/15 hover:bg-white/15">Continue with GitHub</button>
    </div>
  </>;
}
