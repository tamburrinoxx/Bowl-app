"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Logo } from "@/components/logo";
import AccountModePicker from "@/components/account-mode-picker";
import { homeFor, modeOf, roleFor, type AccountMode } from "@/lib/accountMode";

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bowler, tournament director, or both: chosen when creating an account.
  const [accountMode, setAccountMode] = useState<AccountMode | null>(null);

  // Invite links (?join=1) open straight to "Create account".
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("join")) setMode("signup");
  }, []);

  async function ensureProfile(userId: string, name: string, userEmail: string, chosen?: AccountMode | null) {
    const { data: existing } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();

    if (!existing) {
      await supabase.from("profiles").insert({
        id: userId,
        full_name: name || userEmail,
        email: userEmail,
        role: roleFor(chosen ?? "bowler"),
      });
    }
  }

  async function landingFor(userId?: string, meta?: unknown) {
    if (!userId) return "/profile";
    const { data } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle();
    return homeFor(modeOf(data?.role, meta));
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    if (!accountMode) {
      setError("Pick what you'll use Pinfall for: Bowler, Tournament director, or Both.");
      setBusy(false);
      return;
    }

    // Saved with the account, so it's still known if they confirm by email first.
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { account_mode: accountMode, full_name: fullName } },
    });

    if (signUpError) {
      setError(signUpError.message);
      setBusy(false);
      return;
    }

    if (data.session && data.user) {
      await ensureProfile(data.user.id, fullName, email, accountMode);
      setBusy(false);
      router.push(homeFor(accountMode));
      return;
    }

    setBusy(false);
    setMessage(
      "Check your email to confirm your account, then come back and sign in."
    );
  }

  async function handleReset() {
    if (!email) { setError("Enter your email first."); return; }
    setError(""); setMessage(""); setBusy(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    setBusy(false);
    if (resetError) setError(resetError.message);
    else setMessage("Check your email for a reset link.");
  }


  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setError(signInError.message);
      setBusy(false);
      return;
    }

    const meta = data.user?.user_metadata;
    if (data.user) {
      // First sign-in after confirming email: create the profile with the
      // account type they picked at sign-up.
      const picked = (meta as { account_mode?: AccountMode } | undefined)?.account_mode ?? null;
      const name = (meta as { full_name?: string } | undefined)?.full_name || fullName;
      await ensureProfile(data.user.id, name, email, picked);
    }

    setBusy(false);
    router.push(await landingFor(data.user?.id, meta));
  }

  return (
    <main className="min-h-screen px-5 py-8 pb-24 sm:px-6 sm:py-12">
      <div className="mx-auto grid max-w-5xl items-center gap-12 lg:grid-cols-2">
        <div className="mb-2 text-center lg:hidden">
          <Logo className="mb-3 justify-center text-4xl" />
          <p className="text-ink-soft text-sm">
            Every game. Every tournament. One profile.
          </p>
        </div>

        <div className="hidden max-w-lg lg:block">
          <Logo className="mb-8 text-3xl" />

          <h1 className="font-display text-ink mb-4 text-5xl leading-[0.95]">
            Tournament night
            <br />
            without the clipboard.
          </h1>
          <p className="text-ink-soft mb-10 text-base">
            Build the format, take the entries, run the brackets, and let every
            bowler follow along from their own phone.
          </p>

          <div className="space-y-px">
            {[
              {
                n: "1",
                title: "Live standings, no app to install",
                body: "Scan the code taped to the pair. Scores, side action and brackets update as they go in.",
              },
              {
                n: "2",
                title: "Every pot worked out for you",
                body: "Brackets, high game, series, eliminator. Who won what, totalled per bowler at the end of the night.",
              },
              {
                n: "3",
                title: "Your average follows you",
                body: "Every tournament you bowl, every leave you throw at. One profile, one Bowl ID.",
              },
            ].map((f, i, arr) => (
              <div
                key={f.n}
                className={`relative border border-white/10 px-5 py-4 ${
                  i === 0 ? "rounded-t-lg" : ""
                } ${i === arr.length - 1 ? "rounded-b-lg" : ""}`}
              >
                <span className="text-ink-soft/50 absolute right-0 top-0 flex h-5 w-5 items-center justify-center border-b border-l border-white/10 text-[11px]">
                  {f.n}
                </span>
                <p className="text-accent mb-1 text-sm font-semibold">{f.title}</p>
                <p className="text-ink-soft text-sm">{f.body}</p>
              </div>
            ))}
          </div>

          <p className="text-ink-soft mt-8 text-xs">
            Built at a bowling centre, for people who actually run these.
          </p>
        </div>

        <div className="w-full max-w-sm glass-panel lg:justify-self-end">
          <p className="font-score text-accent mb-2 text-[13px] font-semibold uppercase tracking-[0.2em]">
            {mode === "signup" ? "Get started" : "Welcome back"}
          </p>
          <h2 className="font-display text-ink mb-6 text-3xl leading-none">
            {mode === "signup" ? "Create your account" : "Sign in"}
          </h2>

        <form
          onSubmit={mode === "signup" ? handleSignUp : handleSignIn}
          className="space-y-4"
        >
          {mode === "signup" && (
            <div>
              <label className="text-xs font-medium text-ink-soft block mb-1.5 ml-1">
                Name
              </label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jordan Smith"
                className={inputClass}
              />
            </div>
          )}

          {mode === "signup" && (
            <div>
              <p className="text-xs font-medium text-ink-soft mb-1.5 ml-1">
                What will you use Pinfall for?
              </p>
              <AccountModePicker value={accountMode} onChange={setAccountMode} />
              <p className="text-ink-soft mt-1.5 ml-1 text-[11px]">You can change this later on your profile.</p>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-ink-soft block mb-1.5 ml-1">
              Email
            </label>
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>

          <div>
            <label className="text-xs font-medium text-ink-soft block mb-1.5 ml-1">
              Password
            </label>
            <input
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className={inputClass}
            />
            {mode !== "signup" && (
              <button
                type="button"
                onClick={handleReset}
                className="text-ink-soft mt-2 ml-1 text-xs underline"
              >
                Forgot password?
              </button>
            )}
          </div>

          {error && (
            <p className="text-danger text-sm bg-danger/10 border border-danger/20 rounded-2xl p-3">
              {error}
            </p>
          )}

          {message && (
            <p className="text-success text-sm bg-success/10 border border-success/20 rounded-2xl p-3">
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="pill-button w-full bg-accent text-on-accent text-base py-3.5 hover:brightness-110 disabled:opacity-50"
          >
            {busy ? "Working…" : mode === "signup" ? "Create Account" : "Sign In"}
          </button>
        </form>

        <button
          onClick={() => {
            setMode(mode === "signup" ? "signin" : "signup");
            setError(null);
            setMessage(null);
          }}
          className="text-sm text-accent font-medium block mx-auto mt-6"
        >
          {mode === "signup"
            ? "Already have an account? Sign in"
            : "Need an account? Sign up"}
        </button>
        </div>
      </div>
    </main>
  );
}

const inputClass =
  "glass-input w-full px-4 py-3 text-ink placeholder:text-ink-soft/60 text-base";
