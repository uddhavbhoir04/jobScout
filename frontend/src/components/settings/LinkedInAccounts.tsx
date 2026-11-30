"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, timeAgo, type Account, type AccountSite, type JobSummary, type LogEvent } from "@/lib/api";
import { useJobStream } from "@/lib/useJobStream";
import { Badge, Button, Card, CardHeader, ErrorNote, Help, Input, Label, Notice, Segmented, Skeleton, Spinner } from "../ui";

// Logins for LinkedIn (required for LinkedIn searches), Naukri and Indeed (optional: searches run as a
// guest without one; auto apply needs one).
const SITE: Record<AccountSite, { name: string; passwordOptional?: boolean; tip: string }> = {
  linkedin: { name: "LinkedIn", tip: "Tip: a second LinkedIn account is safer for automated searching, since LinkedIn can restrict accounts that do it." },
  naukri: { name: "Naukri", tip: "If Naukri asks for an OTP, enter it in the browser window that opens." },
  indeed: {
    name: "Indeed",
    passwordOptional: true,
    tip: "Indeed usually emails you a code: enter it in the browser window that opens. Logged in, searches read more than one page of results.",
  },
};

export function LinkedInAccounts() {
  const [site, setSite] = useState<AccountSite>("linkedin");
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [adding, setAdding] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [login, setLogin] = useState<{ jobId: string; accountId: number; site: AccountSite } | null>(null);
  const { events, status } = useJobStream(login?.jobId ?? null);

  const load = useCallback(() => {
    api<Account[]>("/api/accounts").then(setAccounts).catch((e) => setError(e.message));
  }, []);

  useEffect(load, [load]);
  useEffect(() => {
    if (status && status !== "running") load();
  }, [status, load]);

  const startLogin = async (id: number, accountSite: AccountSite) => {
    setError(null);
    try {
      const job = await api<JobSummary>(`/api/accounts/${id}/login`, { method: "POST" });
      setLogin({ jobId: job.id, accountId: id, site: accountSite });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setAdding(true);
    try {
      const acc = await api<Account>("/api/accounts", { method: "POST", body: JSON.stringify({ platform: site, email, password }) });
      setEmail("");
      setPassword("");
      setShowForm(false);
      load();
      await startLogin(acc.id, acc.platform);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
    }
  };

  const toggle = async (a: Account) => {
    await api(`/api/accounts/${a.id}?active=${!a.active}`, { method: "PATCH" }).catch((e) => setError(e.message));
    load();
  };

  const remove = async (a: Account) => {
    if (!confirm(`Remove ${a.email} from jobscout? Contacts you already found are kept.`)) return;
    await api(`/api/accounts/${a.id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    load();
  };

  const loginRunning = status === "running";
  const loginLogs = events.filter((e) => e.type === "log" || e.type === "error") as LogEvent[];
  const loginResult = events.find((e) => e.type === "login") as { ok?: boolean } | undefined;
  const formOpen = showForm || accounts?.length === 0;

  return (
    <Card id="linkedin" className="scroll-mt-6">
      <CardHeader
        title="Site accounts"
        subtitle="LinkedIn (needed for LinkedIn searches), Naukri and Indeed (optional for searches, needed for auto apply). Passwords are stored encrypted. Logging in opens a browser window on the computer running jobscout, so you can finish any OTP or security check yourself."
      />
      <div className="space-y-4 px-5 py-5">
        <ErrorNote message={error} />

        {login && (
          <Notice
            tone={loginRunning ? "info" : loginResult?.ok ? "success" : "error"}
            action={!loginRunning && <Button size="sm" variant="ghost" onClick={() => setLogin(null)}>Dismiss</Button>}
          >
            <p className="flex items-center gap-2 font-medium">
              {loginRunning && <Spinner label="Waiting for login" />}
              {loginRunning
                ? `A browser window opened. Log in there and finish any check ${SITE[login.site].name} shows (you have 5 minutes).`
                : loginResult?.ok
                  ? "Logged in. jobscout will reuse this session for searches."
                  : `The login didn't finish. Try again and complete any check ${SITE[login.site].name} shows.`}
            </p>
            {loginLogs.length > 0 && (
              <div className="mt-1.5 space-y-0.5 text-[13px] opacity-90">{loginLogs.map((l) => <p key={l.seq}>{l.message}</p>)}</div>
            )}
          </Notice>
        )}

        {accounts === null ? (
          <Skeleton className="h-16" />
        ) : (
          accounts.length > 0 && (
            <ul className="divide-y divide-line rounded-md border border-line">
              {accounts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="wrap-anywhere text-sm font-medium text-ink">{a.email}</span>
                      <Badge dot={false}>{SITE[a.platform]?.name ?? a.platform}</Badge>
                      {!a.active ? <Badge>Paused</Badge> : a.last_status === "ok" ? <Badge tone="green">Logged in</Badge> : <Badge tone="amber">Needs login</Badge>}
                    </div>
                    <p className="mt-0.5 text-[13px] text-zinc-600">Last login {timeAgo(a.last_login_at)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant={a.active && a.last_status !== "ok" ? "primary" : "secondary"} onClick={() => startLogin(a.id, a.platform)} disabled={loginRunning}>
                      {loginRunning && login?.accountId === a.id && <Spinner label="Logging in" />} Log in
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => toggle(a)}>{a.active ? "Pause" : "Resume"}</Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(a)} className="text-red-700 hover:bg-red-50 hover:text-red-800">Remove</Button>
                  </div>
                </li>
              ))}
            </ul>
          )
        )}

        {formOpen ? (
          <form onSubmit={add} className="space-y-4 rounded-md border border-line p-4">
            <p className="text-sm font-medium text-ink">Connect {accounts?.length ? "another" : "an"} account</p>
            <Segmented<AccountSite>
              label="Site"
              value={site}
              onChange={setSite}
              options={[
                { value: "linkedin", label: "LinkedIn" },
                { value: "naukri", label: "Naukri" },
                { value: "indeed", label: "Indeed" },
              ]}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="acc-email">{SITE[site].name} email</Label>
                <Input id="acc-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
              </div>
              <div>
                <Label htmlFor="acc-password" hint={SITE[site].passwordOptional ? "Optional" : undefined}>{SITE[site].name} password</Label>
                <Input id="acc-password" type="password" required={!SITE[site].passwordOptional} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
              </div>
            </div>
            <Help>{SITE[site].tip}</Help>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" type="submit" disabled={adding || loginRunning}>
                {adding && <Spinner label="Connecting" />} Connect and log in
              </Button>
              {accounts && accounts.length > 0 && <Button variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>}
            </div>
          </form>
        ) : (
          <Button onClick={() => setShowForm(true)}>Connect another account</Button>
        )}
      </div>
    </Card>
  );
}
