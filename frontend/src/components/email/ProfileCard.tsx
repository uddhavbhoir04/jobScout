"use client";

import { FileText } from "lucide-react";
import { useRef, useState } from "react";
import { api, type EmailSettings } from "@/lib/api";
import { Button, Card, CardHeader, ErrorNote, Help, Label, Notice, Spinner, Textarea } from "../ui";

/** What the AI knows about the user when writing emails, plus the resume that gets attached. */
export function ProfileCard({ settings, onChange }: { settings: EmailSettings; onChange: (s: EmailSettings) => void }) {
  const [text, setText] = useState(settings.profile_text);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = text !== settings.profile_text;

  const saveProfile = async () => {
    setSaving(true);
    setError(null);
    try {
      onChange(await api<EmailSettings>("/api/email/settings", { method: "PUT", body: JSON.stringify({ profile_text: text }) }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const upload = async (file: File) => {
    setError(null);
    if (file.size > 5 * 1024 * 1024) return setError("The resume must be under 5 MB.");
    setUploading(true);
    try {
      const b64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",", 2)[1] ?? "");
        r.onerror = () => reject(new Error("Could not read the file."));
        r.readAsDataURL(file);
      });
      onChange(await api<EmailSettings>("/api/email/settings/resume", {
        method: "POST",
        body: JSON.stringify({ filename: file.name, content_base64: b64 }),
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const removeResume = async () => {
    if (!confirm("Remove your resume? Emails will no longer have it attached.")) return;
    onChange(await api<EmailSettings>("/api/email/settings/resume", { method: "DELETE" }));
  };

  return (
    <Card id="resume" className="scroll-mt-6">
      <CardHeader title="Resume and notes" subtitle="Each email is written only from your resume and these notes. Nothing is made up." />
      <div className="space-y-5 px-5 py-5">
        <div>
          <Label>Resume</Label>
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-line px-4 py-3">
            <FileText className="h-5 w-5 shrink-0 text-zinc-500" strokeWidth={1.75} aria-hidden />
            <div className="min-w-0 flex-1 basis-48">
              <p className="wrap-anywhere text-sm font-medium text-ink">{settings.resume_filename ?? "No resume yet"}</p>
              <p className="text-[13px] text-zinc-600">
                {!settings.resume_filename
                  ? "PDF or Word, up to 5 MB. It's attached to every email."
                  : settings.resume_text_chars > 0
                    ? "Attached to every email, and read by the AI to write each one."
                    : "Attached, but its text couldn't be read (a scanned PDF?). The AI only uses your notes."}
              </p>
            </div>
            <input ref={fileRef} type="file" accept=".pdf,.doc,.docx" className="sr-only" tabIndex={-1} aria-hidden
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <div className="flex gap-2">
              <Button size="sm" variant={settings.resume_filename ? "secondary" : "primary"} onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading && <Spinner label="Uploading" />} {settings.resume_filename ? "Replace" : "Upload resume"}
              </Button>
              {settings.resume_filename && (
                <Button size="sm" variant="ghost" onClick={removeResume} className="text-red-700 hover:bg-red-50 hover:text-red-800">Remove</Button>
              )}
            </div>
          </div>
        </div>

        <div>
          <Label htmlFor="profile-notes" hint="Optional">Anything else the AI should know</Label>
          <Textarea
            id="profile-notes"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            maxLength={8000}
            placeholder={"For example: Looking for backend roles. Can join immediately. Open to remote or hybrid in Pune."}
            aria-describedby="profile-help"
          />
          <Help id="profile-help">Things your resume doesn&apos;t say: the roles you want, notice period, where you can work.</Help>
          <div className="mt-3 flex items-center gap-3">
            <Button size="sm" variant="primary" onClick={saveProfile} disabled={!dirty || saving}>
              {saving && <Spinner label="Saving" />} Save notes
            </Button>
            {saved && <span role="status" className="text-[13px] text-brand-800">Saved</span>}
            {dirty && !saving && <span className="text-[13px] text-zinc-600">Unsaved changes</span>}
          </div>
        </div>

        {!text.trim() && !settings.resume_text_chars && (
          <Notice tone="warning">Upload your resume or add notes. Without them, every email is a generic template.</Notice>
        )}
        <ErrorNote message={error} />
      </div>
    </Card>
  );
}
