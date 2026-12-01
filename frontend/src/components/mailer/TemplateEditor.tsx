"use client";

import { useEffect, useState } from "react";
import { api, type MailerPreview, type MailerTemplate } from "@/lib/api";
import { Button, Card, CardHeader, ErrorNote, Input, Label, Notice, Skeleton, Spinner, Textarea } from "../ui";

/** Rendered email: headers, warnings and the HTML body in a sandboxed frame. */
export function EmailPreview({ preview }: { preview: MailerPreview | null }) {
  if (!preview) return <Skeleton className="h-80" />;
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[70px_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-zinc-500">From</dt><dd className="wrap-anywhere text-ink">{preview.from || "—"}</dd>
        <dt className="text-zinc-500">To</dt><dd className="wrap-anywhere text-ink">{preview.to}</dd>
        <dt className="text-zinc-500">Subject</dt><dd className="font-medium text-ink">{preview.subject}</dd>
        <dt className="text-zinc-500">Attached</dt><dd className="text-ink">{preview.attachment ?? "nothing"}</dd>
      </dl>
      {preview.warnings.length > 0 && (
        <Notice tone="warning"><ul className="list-disc pl-4">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Notice>
      )}
      <iframe title="Email preview" sandbox="" srcDoc={`<!doctype html><meta charset="utf-8"><body style="font:14px/1.6 system-ui,sans-serif;color:#18181b;margin:16px">${preview.html}</body>`}
        className="h-96 w-full rounded-md border border-line bg-white" />
    </div>
  );
}

export function TemplateEditor() {
  const [tpl, setTpl] = useState<MailerTemplate | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<MailerPreview | null>(null);
  const [busy, setBusy] = useState<null | "save" | "reset">(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const fill = (t: MailerTemplate) => {
    setTpl(t);
    setSubject(t.subject);
    setBody(t.body_html);
  };

  useEffect(() => {
    api<MailerTemplate>("/api/mailer/template").then(fill).catch((e) => setError(e.message));
  }, []);

  // live preview, a moment after typing stops
  useEffect(() => {
    if (!tpl) return;
    const t = setTimeout(() => {
      api<MailerPreview>("/api/mailer/template/preview", { method: "POST", body: JSON.stringify({ template: { subject, body_html: body, body_text: "" } }) })
        .then(setPreview).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [tpl, subject, body]);

  const insert = (p: string) => {
    const el = document.getElementById("t-body") as HTMLTextAreaElement | null;
    const token = `{{${p}}}`;
    if (!el) return setBody(body + token);
    const { selectionStart: a, selectionEnd: b } = el;
    setBody(body.slice(0, a) + token + body.slice(b));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  };

  const run = async (kind: "save" | "reset") => {
    if (kind === "reset" && !confirm("Replace your template with the starter template?")) return;
    setBusy(kind);
    setError(null);
    setSaved(false);
    try {
      fill(kind === "save"
        ? await api<MailerTemplate>("/api/mailer/template", { method: "PUT", body: JSON.stringify({ subject, body_html: body, body_text: "" }) })
        : await api<MailerTemplate>("/api/mailer/template/reset", { method: "POST" }));
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!tpl) return error ? <ErrorNote message={error} /> : <Skeleton className="h-96" />;
  const dirty = subject !== tpl.subject || body !== tpl.body_html;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Template" subtitle="One email for everyone, personalised with placeholders. Your resume from Settings is attached." />
        <div className="space-y-4 px-5 py-4">
          <div>
            <Label htmlFor="t-subject">Subject</Label>
            <Input id="t-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} />
          </div>
          <div>
            <Label htmlFor="t-body" hint="HTML">Body</Label>
            <Textarea id="t-body" rows={16} value={body} onChange={(e) => setBody(e.target.value)} className="font-mono text-[13px]" />
          </div>
          <div className="flex flex-wrap gap-1.5" aria-label="Insert a placeholder">
            {tpl.placeholders.map((p) => (
              <button key={p} type="button" onClick={() => insert(p)} className="rounded border border-line bg-zinc-50 px-1.5 py-0.5 font-mono text-[12px] text-zinc-700 hover:bg-zinc-100">{`{{${p}}}`}</button>
            ))}
          </div>
          <ErrorNote message={error} />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => run("save")} disabled={!!busy || !dirty}>{busy === "save" && <Spinner label="Saving" />} Save template</Button>
            <Button variant="ghost" onClick={() => run("reset")} disabled={!!busy}>Use starter template</Button>
            {saved && !dirty && <span className="text-[13px] text-zinc-600">Saved</span>}
            {dirty && <span className="text-[13px] text-amber-800">Unsaved changes</span>}
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Preview" subtitle="With a sample recruiter. Use Preview in the Recruiters list to see a real one." />
        <div className="px-5 py-4"><EmailPreview preview={preview} /></div>
      </Card>
    </div>
  );
}
