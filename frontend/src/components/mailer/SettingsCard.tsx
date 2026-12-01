"use client";

import Link from "next/link";
import { useState } from "react";
import { api, type MailerSettings } from "@/lib/api";
import { Button, buttonClass, Card, CardHeader, ErrorNote, Help, Input, Label, Spinner } from "../ui";

/** Pacing + dry run for bulk campaigns. Gmail, name, resume and daily limit live in Settings. */
export function SettingsCard({ settings, onSaved }: { settings: MailerSettings; onSaved: (s: MailerSettings) => void }) {
  const [phone, setPhone] = useState(settings.sender_phone);
  const [delay, setDelay] = useState(Math.round(settings.delay_ms / 1000));
  const [batch, setBatch] = useState(settings.batch_size);
  const [pause, setPause] = useState(Math.round(settings.batch_pause_ms / 1000));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async (extra: Partial<MailerSettings> = {}) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      onSaved(await api<MailerSettings>("/api/mailer/settings", {
        method: "PUT",
        body: JSON.stringify({ sender_phone: phone, delay_ms: delay * 1000, batch_size: batch, batch_pause_ms: pause * 1000, ...extra }),
      }));
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));

  return (
    <Card>
      <CardHeader
        title="Sending"
        subtitle={<>From {settings.gmail_address ?? "your Gmail (not connected)"} as {settings.sender_name || "your name"} · up to {settings.daily_cap} emails a day (shared with AI outreach) · <Link href="/settings#gmail" className="underline underline-offset-2">change</Link></>}
      />
      <form className="space-y-4 px-5 py-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">{settings.dry_run ? "Dry run is on" : "Real sending is on"}</p>
            <p className="text-[13px] text-zinc-600">{settings.dry_run ? "Campaigns build every email but send nothing. Use it to test." : "Campaigns send real emails from your Gmail."}</p>
          </div>
          <Button size="sm" variant={settings.dry_run ? "secondary" : "danger"} disabled={busy} onClick={() => save({ dry_run: !settings.dry_run })}>
            {settings.dry_run ? "Turn on real sending" : "Back to dry run"}
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <Label htmlFor="m-phone">Your phone</Label>
            <Input id="m-phone" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" placeholder="+91 …" />
          </div>
          <div>
            <Label htmlFor="m-delay" hint="seconds">Between emails</Label>
            <Input id="m-delay" type="number" min={0} max={3600} value={delay} onChange={(e) => setDelay(num(e.target.value, 0, 3600))} />
          </div>
          <div>
            <Label htmlFor="m-batch">Batch size</Label>
            <Input id="m-batch" type="number" min={1} max={500} value={batch} onChange={(e) => setBatch(num(e.target.value, 1, 500))} />
          </div>
          <div>
            <Label htmlFor="m-pause" hint="seconds">After a batch</Label>
            <Input id="m-pause" type="number" min={0} max={86400} value={pause} onChange={(e) => setPause(num(e.target.value, 0, 86400))} />
          </div>
        </div>
        <Help>The wait between emails varies by ±20% so they look less automated. Changes apply to a running campaign.</Help>
        <ErrorNote message={error} />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>{busy && <Spinner label="Saving" />} Save</Button>
          {saved && <span className="text-[13px] text-zinc-600">Saved</span>}
          {!settings.resume_filename && <Link href="/settings#resume" className={buttonClass("ghost", "sm")}>Add resume</Link>}
        </div>
      </form>
    </Card>
  );
}
