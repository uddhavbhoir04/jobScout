"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, type User } from "@/lib/api";
import { Logo } from "../AppShell";
import { Button, ErrorNote, Input, Label, Spinner } from "../ui";
import { useAuth } from "./AuthProvider";

const STEPS = [
  { title: "Find hiring posts", body: "Search LinkedIn by hashtag, or public Telegram job channels without any account." },
  { title: "Keep only real leads", body: "A post is saved only when it has a recruiter's email or phone number." },
  { title: "Email them from your Gmail", body: "Read a short, honest email written from your resume, then send it." },
];

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { signedIn } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isLogin = mode === "login";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await api<User>(isLogin ? "/api/auth/login" : "/api/auth/register", {
        method: "POST",
        body: JSON.stringify(isLogin ? { email, password } : { email, password, name: name || null }),
      });
      const next = new URLSearchParams(window.location.search).get("next");
      signedIn(user);
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="hidden flex-col justify-between border-r border-line bg-surface px-12 py-10 lg:flex">
        <Logo />
        <div className="max-w-md">
          <h2 className="text-[28px] font-semibold leading-tight text-ink">From hiring post to recruiter inbox, without the copy-pasting.</h2>
          <ol className="mt-8 space-y-6">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-[13px] font-semibold tabular-nums text-brand-800">
                  {i + 1}
                </span>
                <div>
                  <p className="text-[15px] font-medium text-ink">{s.title}</p>
                  <p className="mt-0.5 text-sm leading-6 text-zinc-600">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <p className="text-[13px] text-zinc-600">Your LinkedIn and Gmail passwords are stored encrypted and never shown again.</p>
      </aside>

      <main className="flex flex-col px-6 py-8 sm:px-10">
        <div className="lg:hidden"><Logo /></div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold text-ink">{isLogin ? "Log in" : "Create your account"}</h1>
          <p className="mt-1.5 text-[15px] text-zinc-600">
            {isLogin ? "Welcome back." : "Free to start. Searching and downloading contacts cost nothing."}
          </p>

          <form onSubmit={submit} className="mt-8 space-y-5">
            {!isLogin && (
              <div>
                <Label htmlFor="name" hint="Optional">Your name</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </div>
            )}
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
            </div>
            <div>
              <Label htmlFor="password" hint={isLogin ? undefined : "At least 8 characters"}>Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={isLogin ? 1 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isLogin ? "current-password" : "new-password"}
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-md text-zinc-500 hover:text-ink"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                </button>
              </div>
            </div>
            <ErrorNote message={error} />
            <Button variant="primary" type="submit" className="w-full" disabled={busy}>
              {busy && <Spinner label={isLogin ? "Logging in" : "Creating account"} />}
              {isLogin ? "Log in" : "Create account"}
            </Button>
          </form>

          <p className="mt-6 text-sm text-zinc-700">
            {isLogin ? "New to jobscout? " : "Already have an account? "}
            <Link href={isLogin ? "/register" : "/login"} className="font-medium text-brand-700 underline-offset-4 hover:underline">
              {isLogin ? "Create an account" : "Log in"}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
