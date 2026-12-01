"use client";

import { useState, type FormEvent } from "react";
import { api, timeAgo, type EmailSettings } from "@/lib/api";
import { Badge, Button, Card, CardHeader, ErrorNote, Help, Input, Label, Notice, Spinner } from "../ui";

/** Connect the Gmail account outreach emails are sent from (Gmail address + App Password). */
export function SenderCard({ settings, onChange }: { settings: EmailSettings; onChange: (s: EmailSettings) => void }) {
  const [editing, setEditing] = useState(!settings.connected);
  const [gmail, setGmail] = useState(settings.gmail_address ?? "");
  const [appPassword, setAppPassword] = useState("");
  const [senderName, setSenderName] = useState(settings.sender_name ?? "");
  const [dailyCap, setDailyCap] = useState(settings.daily_cap);
  const [busy, setBusy] = useState<null | "save" | "test" | "self">(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy("save");
    try {
      const s = await api<EmailSettings>("/api/email/settings", {
        method: "PUT",
        body: JSON.stringify({ gmail_address: gmail, app_password: appPassword || null, sender_name: senderName, daily_cap: dailyCap }),
      });
      onChange(s);
      setAppPassword("");
      if (s.connected) {
        setBusy("test");
        const r = await api<{ ok: boolean; message: string }>("/api/email/test", { method: "POST", body: "{}" });
        setNotice({ ok: r.ok, text: r.message });
        onChange(await api<EmailSettings>("/api/email/settings"));
        if (r.ok) setEditing(false);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const test = async (sendToSelf: boolean) => {
    setNotice(null);
    setBusy(sendToSelf ? "self" : "test");
    try {
      const r = await api<{ ok: boolean; message: string }>("/api/email/test", {
        method: "POST",
        body: JSON.stringify({ send_to_self: sendToSelf }),
      });
      setNotice({ ok: r.ok, text: r.message });
      onChange(await api<EmailSettings>("/api/email/settings"));
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    if (!confirm("Disconnect Gmail? The saved App Password is deleted and sending stops until you connect again.")) return;
    await api("/api/email/settings/password", { method: "DELETE" });
    onChange(await api<EmailSettings>("/api/email/settings"));
    setEditing(true);
  };

  const status = settings.connected ? (
    settings.verified_at ? <Badge tone="green">Connected</Badge> : <Badge tone="amber">Not tested yet</Badge>
  ) : (
    <Badge tone="amber">Not connected</Badge>
  );

  return (
    <Card id="gmail" className="scroll-mt-6">
      <CardHeader title="Gmail sender" subtitle="Your emails go out from this Gmail address, so replies come straight to you." action={status} />
      <div className="space-y-4 px-5 py-5">
        {!editing && settings.connected ? (
          <>
            <div className="text-sm">
              <p className="wrap-anywhere font-medium text-ink">
                {settings.sender_name ? `${settings.sender_name} <${settings.gmail_address}>` : settings.gmail_address}
              </p>
              <p className="mt-0.5 text-[13px] text-zinc-600">
                Sends up to {settings.daily_cap} emails a day ·{" "}
                {settings.verified_at ? `login checked ${timeAgo(settings.verified_at)}` : "login not checked yet"}
              </p>
            </div>
            {settings.last_error && <ErrorNote message={settings.last_error} />}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => test(true)} disabled={!!busy}>
                {busy === "self" && <Spinner label="Sending" />} Send me a test email
              </Button>
              <Button size="sm" onClick={() => test(false)} disabled={!!busy}>
                {busy === "test" && <Spinner label="Checking" />} Check login
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Change</Button>
              <Button size="sm" variant="ghost" onClick={disconnect} className="text-red-700 hover:bg-red-50 hover:text-red-800">Disconnect</Button>
            </div>
          </>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="gmail">Gmail address</Label>
                <Input id="gmail" type="email" required value={gmail} onChange={(e) => setGmail(e.target.value)} placeholder="you@gmail.com" autoComplete="email" />
              </div>
              <div>
                <Label htmlFor="app-password" hint={settings.has_app_password ? "Saved. Leave empty to keep it." : "16 letters"}>App Password</Label>
                <Input
                  id="app-password"
                  type="password"
                  value={appPassword}
                  required={!settings.has_app_password}
                  onChange={(e) => setAppPassword(e.target.value)}
                  placeholder={settings.has_app_password ? "Saved" : "abcd efgh ijkl mnop"}
                  autoComplete="new-password"
                  aria-describedby="app-password-help"
                />
              </div>
            </div>
            <Help id="app-password-help">
              This is not your normal Gmail password. Turn on 2-Step Verification for your Google account, then create an App
              Password at{" "}
              <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline">
                myaccount.google.com/apppasswords
              </a>{" "}
              and paste it here.
            </Help>
            <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
              <div>
                <Label htmlFor="sender-name" hint="Recipients see this">Your name</Label>
                <Input id="sender-name" value={senderName} onChange={(e) => setSenderName(e.target.value)} autoComplete="name" />
              </div>
              <div>
                <Label htmlFor="daily-cap">Emails per day</Label>
                <Input id="daily-cap" type="number" inputMode="numeric" min={1} max={500} value={dailyCap}
                  onChange={(e) => setDailyCap(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} />
              </div>
            </div>
            <ErrorNote message={error} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" type="submit" disabled={!!busy}>
                {busy && <Spinner label="Saving" />} {busy === "test" ? "Checking login" : "Save and check login"}
              </Button>
              {settings.connected && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          </form>
        )}
        {notice && <Notice tone={notice.ok ? "success" : "error"}>{notice.text}</Notice>}
      </div>
    </Card>
  );
}
