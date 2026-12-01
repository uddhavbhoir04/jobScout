// Same origin: every /api/* call goes to a Next.js route handler (src/app/api/**), which forwards it
// to the private Python backend. The httpOnly login cookie is sent automatically.
export const API_URL = "";

export const UNAUTHORIZED_EVENT = "jobscout:unauthorized";
const BACKEND_DOWN = 'Can\'t reach the backend. Is "jobscout serve" running?';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// is_paid comes from the profile API; paid users get the features that cost API money (Emails).
export type User = { id: number; email: string; name: string | null; is_paid: boolean; plan: "paid" | "free" };

export type AccountSite = "linkedin" | "naukri" | "indeed";

export type Account = {
  id: number;
  platform: AccountSite;
  email: string;
  active: boolean;
  last_login_at: string | null;
  last_status: string | null;
};

export type TelegramChannel = {
  id: number;
  name: string;
  url: string;
  title: string | null;
  subscribers: string | null;
  posts_checked: number;
  contact_pct: number | null; // % of recent posts with a recruiter email or phone
  posts_per_day: string | null;
  last_post_at: string | null;
  checked_at: string | null;
  active: boolean;
};

export type JobStatus = "running" | "done" | "error" | "stopped";

export type JobSummary = {
  id: string;
  kind: string;
  status: JobStatus;
  params: Record<string, unknown>;
  started_at: number;
  events: number;
};

export type JobEvent = { seq: number; ts: number; type: string; [key: string]: unknown };

export type PostEvent = JobEvent & {
  type: "post";
  status: "saved" | "skipped";
  reason?: string | null;
  tag: string;
  author?: string | null;
  author_url?: string | null;
  posted?: string | null;
  text: string;
  hiring_for?: string | null;
  contact_name?: string | null;
  emails?: string[];
  phones?: string[];
  post_id?: number;
  counted?: boolean; // gave at least one NEW email/phone (counts toward the target)
  note?: string | null; // why a saved post didn't count
  // job boards (Naukri, Indeed) and auto apply
  kind?: "job" | "application" | "link";
  site?: Platform; // "All sites" searches: which site this came from
  apply_status?: ApplyStatus;
  questions?: ApplyQA[];
  url?: string | null;
  job_title?: string | null;
  company?: string | null;
  location?: string | null;
  salary?: string | null;
  experience?: string | null;
  work_mode?: string | null;
  // job links
  apply_url?: string | null;
  apply_type?: ApplyType;
  link_id?: number;
};

export type ProgressEvent = JobEvent & { type: "progress"; scanned: number; saved: number; collected: number; limit: number };
export type LogEvent = JobEvent & { type: "log" | "error"; level?: string; message: string };
export type SummaryEvent = JobEvent & {
  type: "summary";
  run_id: number;
  scanned: number;
  saved: number;
  collected: number;
  limit: number;
  stop_reason: string;
  skipped: Record<string, number>;
  failed_accounts: string[];
  unprocessed_tags: string[];
  stopped: boolean;
  run_ids?: number[]; // "All sites": one run per site
  sites?: SiteOutcome[];
};

/** One site's part of an "All sites" search. */
export type SiteOutcome = {
  site: Platform;
  name: string;
  collected: number;
  scanned: number;
  run_id: number | null;
  stop_reason: string;
  skipped: boolean;
};

export type Stats = {
  posts: number;
  contacts: number;
  with_email: number;
  with_phone: number;
  emails: Record<string, number>;
};

export type Contact = {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  hiring_for: string | null;
  author_url: string | null;
  posts: number;
  created_at: string;
  email_status: string | null;
  sent_at: string | null;
};

export type Post = {
  id: number;
  author: string | null;
  author_url: string | null;
  url: string | null;
  hiring_for: string | null;
  contact_name: string | null;
  emails: string[];
  phones: string[];
  hashtags: string[];
  posted_at: string | null;
  scraped_at: string;
  run_id: number | null;
  text: string;
  platform: Platform;
  job_title: string | null;
  company: string | null;
  location: string | null;
  experience: string | null;
  salary: string | null;
  work_mode: string | null;
};

export type Platform = "linkedin" | "telegram" | "naukri" | "indeed" | "foundit" | "instahyre" | "cutshort" | "wellfound";

/** Job boards: runs save every matching job, so exports list jobs rather than contacts. */
export const JOB_BOARDS: Platform[] = ["naukri", "indeed", "foundit", "instahyre", "cutshort", "wellfound"];
export const PLATFORM_LABEL: Record<Platform, string> = {
  linkedin: "LinkedIn",
  telegram: "Telegram",
  naukri: "Naukri",
  indeed: "Indeed",
  foundit: "foundit",
  instahyre: "Instahyre",
  cutshort: "Cutshort",
  wellfound: "Wellfound",
};

export type Run = {
  id: number;
  kind: "scrape" | "apply";
  platform: Platform;
  hashtags: string[];
  date_filter: string;
  limit: number;
  scanned: number;
  saved: number;
  status: string;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

export type Page<T> = { total: number; items: T[] };

export type EmailSettings = {
  gmail_address: string | null;
  has_app_password: boolean;
  sender_name: string | null;
  daily_cap: number;
  profile_text: string;
  resume_filename: string | null;
  resume_text_chars: number;
  verified_at: string | null;
  last_error: string | null;
  connected: boolean;
};

export type EmailStatus = "pending" | "drafted" | "sending" | "sent" | "failed" | "bounced" | "replied" | "skipped";

export type Outreach = {
  id: number;
  status: EmailStatus;
  subject: string | null;
  body: string | null;
  attempts: number;
  last_error: string | null;
  scheduled_at: string | null;
  sent_at: string | null;
  updated_at: string;
  contact: { id: number; name: string | null; email: string | null; phone: string | null };
  post: { id: number; hiring_for: string | null; author: string | null; author_url: string | null; text: string } | null;
};

export type EmailStats = Record<EmailStatus, number> & { sent_today: number; daily_cap: number };

export type EmailJobEvent = JobEvent & {
  type: "email";
  id: number;
  outcome: "drafted" | "sent" | "failed" | "retry";
  to: string;
  name: string | null;
  subject: string | null;
  error: string | null;
  source?: string;
};

/** FastAPI's validation errors ([{loc, msg}, ...]) as a readable sentence. */
function validationText(detail: unknown): string {
  if (!Array.isArray(detail)) return JSON.stringify(detail);
  return detail
    .map((d: { loc?: unknown[]; msg?: string }) => {
      const field = String((d.loc ?? []).filter((x) => x !== "body").join(" ")).replace(/_/g, " ");
      return field ? `${field}: ${d.msg ?? "invalid"}` : d.msg ?? "invalid";
    })
    .join("; ");
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(BACKEND_DOWN, 0);
  }
  if (!res.ok) {
    let message = res.status >= 500 ? BACKEND_DOWN : res.statusText;
    try {
      const body = await res.json();
      if (body.detail) message = typeof body.detail === "string" ? body.detail : validationText(body.detail);
    } catch {}
    if (res.status === 401 && !path.startsWith("/api/auth/")) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT)); // session expired: back to login
    }
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// ---------------------------------------------------------------- auto apply
export type ApplyStatus = "applied" | "dry_run" | "needs_you" | "skipped" | "failed";
export type ApplyQA = { q: string; answer: string | null; source: "saved" | "learned" | "ai" | "prefilled" | "none" };

export type ApplyAnswers = {
  notice_period_days: number | null;
  current_ctc: string | null;
  expected_ctc: string | null;
  total_experience_years: number | null;
  skills_experience: Record<string, number>;
  relocate: boolean | null;
  authorized_to_work: boolean | null;
  needs_sponsorship: boolean | null;
  phone: string | null;
  city: string | null;
  linkedin_url: string | null;
  portfolio_url: string | null;
  custom: { q: string; a: string }[];
};

export type ApplySettings = {
  answers: Partial<ApplyAnswers>;
  learned: Record<string, string>;
  daily_cap: number;
  applied_today: Record<AccountSite, number>;
  resume_filename: string | null;
  resume_chars: number;
};

export type Application = {
  id: number;
  platform: AccountSite;
  external_id: string;
  url: string | null;
  title: string | null;
  company: string | null;
  location: string | null;
  status: ApplyStatus;
  reason: string | null;
  questions: ApplyQA[];
  run_id: number | null;
  created_at: string;
  updated_at: string;
};

// ---------------------------------------------------------------- job links
/** easy_apply: applied to on the site itself; external: on the company's site; unknown: couldn't tell. */
export type ApplyType = "easy_apply" | "external" | "unknown";

export type JobLink = {
  id: number;
  platform: AccountSite;
  external_id: string;
  job_url: string | null;
  apply_url: string | null;
  apply_type: ApplyType;
  title: string | null;
  company: string | null;
  location: string | null;
  experience: string | null;
  salary: string | null;
  work_mode: string | null;
  posted_at: string | null;
  keyword: string | null;
  run_id: number | null;
  created_at: string;
};

/** Excel export of job links: one run (or several), or everything matching the list's filters. */
export function linksExcelUrl(params: { runIds?: number[]; platform?: string; applyType?: string; q?: string }) {
  const sp = new URLSearchParams();
  for (const id of params.runIds ?? []) sp.append("run_id", String(id));
  if (params.platform) sp.set("platform", params.platform);
  if (params.applyType) sp.set("apply_type", params.applyType);
  if (params.q) sp.set("q", params.q);
  const qs = sp.toString();
  return `${API_URL}/api/links.xlsx${qs ? `?${qs}` : ""}`;
}

/* ------------------------------------------------------------------ bulk mailer (Emails → Bulk mailer) */
export type MailerStatus = "pending" | "queued" | "sending" | "sent" | "failed" | "unsubscribed";

export type MailerRecipient = {
  id: number;
  sno: string | null;
  name: string;
  email: string;
  title: string;
  company: string;
  is_valid_email: boolean;
  validation_error: string | null;
  status: MailerStatus;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  dry_run_sent: boolean;
  source: string | null;
  contact_id: number | null;
  created_at: string | null;
};

export type MailerImportResult = {
  extracted: number;
  inserted: number;
  duplicates: number;
  invalid: number;
  skipped: { name?: string; reason: string }[];
  requires_ocr?: boolean;
  ocr_available?: boolean;
  pages?: number;
  message?: string;
};

export type MailerStats = {
  total: number;
  valid_emails: number;
  invalid_emails: number;
  sent: number;
  pending: number;
  failed: number;
  unsubscribed: number;
  dry_run_tested: number;
  duplicates: number;
  sent_today: number;
  daily_cap: number;
};

export type MailerSettings = {
  sender_phone: string;
  delay_ms: number;
  batch_size: number;
  batch_pause_ms: number;
  dry_run: boolean;
  daily_cap: number;
  sender_name: string;
  gmail_address: string | null;
  connected: boolean;
  resume_filename: string | null;
  ocr_available: boolean;
};

export type MailerTemplate = { subject: string; body_html: string; body_text: string; updated_at: string | null; placeholders: string[] };

export type MailerPreview = { subject: string; html: string; text: string; warnings: string[]; to: string; from: string; attachment: string | null };

export type MailerCampaign = {
  id: number;
  status: "running" | "paused" | "stopped" | "completed";
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  processed: number;
  dry_run: boolean;
  note: string | null;
  job_id: string | null;
  job_running: boolean;
  started_at: string | null;
  finished_at: string | null;
};

export type MailerSnapshot = { campaign: MailerCampaign | null; job: JobSummary | null; resumable: boolean; ineligible?: number };

export type MailerLog = {
  id: number;
  recipient_id: number | null;
  campaign_id: number | null;
  email: string;
  company: string | null;
  title: string | null;
  subject: string | null;
  status: "sent" | "failed" | "skipped" | "retry" | "deferred";
  error: string | null;
  dry_run: boolean;
  attempt: number;
  created_at: string | null;
};

export type MailerSuppression = { id: number; email: string; reason: string | null; created_at: string | null };
