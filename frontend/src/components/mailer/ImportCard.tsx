"use client";

import { FileUp, ScanText, UserPlus, Users } from "lucide-react";
import { useRef, useState } from "react";
import { api, type MailerImportResult } from "@/lib/api";
import { Button, Card, CardHeader, ErrorNote, Label, Notice, Spinner, Textarea } from "../ui";

function readBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",", 2)[1] ?? "");
    r.onerror = () => reject(new Error("Could not read the file."));
    r.readAsDataURL(file);
  });
}

function summary(r: MailerImportResult) {
  const parts = [`Added ${r.inserted}`];
  if (r.duplicates) parts.push(`${r.duplicates} duplicate${r.duplicates === 1 ? "" : "s"} skipped`);
  if (r.invalid) parts.push(`${r.invalid} with an invalid email`);
  if (r.skipped?.length) parts.push(`${r.skipped.length} row${r.skipped.length === 1 ? "" : "s"} without an email`);
  return parts.join(" · ") + ".";
}

/** Step 1: get recruiters into the list (file, OCR, scraped contacts, or typed / pasted). */
export function ImportCard({ onImported, ocrAvailable }: { onImported: () => void; ocrAvailable: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<null | "file" | "ocr" | "contacts" | "manual">(null);
  const [result, setResult] = useState<string | null>(null);
  const [needsOcr, setNeedsOcr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [text, setText] = useState("");

  const run = async (kind: NonNullable<typeof busy>, call: () => Promise<MailerImportResult>) => {
    setError(null);
    setResult(null);
    setBusy(kind);
    try {
      const r = await call();
      if (r.requires_ocr) {
        setNeedsOcr(true);
        setResult(null);
      } else {
        setNeedsOcr(false);
        setResult(r.message ?? summary(r));
        onImported();
      }
      return r;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const upload = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) return setError("The file must be under 5 MB.");
    await run("file", async () =>
      api<MailerImportResult>("/api/mailer/upload", {
        method: "POST",
        body: JSON.stringify({ filename: file.name, content_base64: await readBase64(file) }),
      }),
    );
    if (fileRef.current) fileRef.current.value = "";
  };

  const addManual = async () => {
    const r = await run("manual", () => api<MailerImportResult>("/api/mailer/recipients", { method: "POST", body: JSON.stringify({ text }) }));
    if (r && !r.requires_ocr) setText("");
  };

  return (
    <Card>
      <CardHeader title="Add recruiters" subtitle="Upload a list (PDF, Excel or CSV), pull in the contacts you scraped, or paste them. Duplicates are skipped automatically." />
      <div className="space-y-4 px-5 py-4">
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xls,.csv" className="sr-only" id="mailer-file"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <Button variant="primary" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            {busy === "file" ? <Spinner label="Reading" /> : <FileUp className="h-4 w-4" aria-hidden />} Upload list
          </Button>
          <Button onClick={() => run("contacts", () => api<MailerImportResult>("/api/mailer/recipients/import-contacts", { method: "POST" }))} disabled={!!busy}>
            {busy === "contacts" ? <Spinner label="Importing" /> : <Users className="h-4 w-4" aria-hidden />} Import scraped contacts
          </Button>
          <Button variant="ghost" onClick={() => setShowManual((v) => !v)} aria-expanded={showManual} disabled={!!busy}>
            <UserPlus className="h-4 w-4" aria-hidden /> Type or paste
          </Button>
        </div>

        {needsOcr && (
          <Notice tone="warning" action={ocrAvailable ? (
            <Button size="sm" onClick={() => run("ocr", () => api<MailerImportResult>("/api/mailer/upload/ocr", { method: "POST" }))} disabled={!!busy}>
              {busy === "ocr" ? <Spinner label="Reading" /> : <ScanText className="h-4 w-4" aria-hidden />} Read with OCR
            </Button>
          ) : undefined}>
            This PDF looks scanned (no text in it). {ocrAvailable ? "OCR can read it; this can take a minute." : "OCR isn't installed on the server, so export the list as Excel or CSV instead."}
          </Notice>
        )}

        {showManual && (
          <div>
            <Label htmlFor="mailer-paste" hint="One per line">Recruiters</Label>
            <Textarea id="mailer-paste" rows={5} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={"Name, email, Title, Company\nPriya Patel, priya@acme.com, Node.js Developer, Acme\nhr@example.com"} />
            <div className="mt-2 flex justify-end">
              <Button variant="primary" size="sm" onClick={addManual} disabled={!!busy || !text.trim()}>
                {busy === "manual" && <Spinner label="Adding" />} Add to list
              </Button>
            </div>
          </div>
        )}

        {result && <Notice tone="success">{result}</Notice>}
        <ErrorNote message={error} />
      </div>
    </Card>
  );
}
