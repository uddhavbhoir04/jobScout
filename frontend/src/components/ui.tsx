import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ surfaces */

export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return <section id={id} className={cn("rounded-lg border border-line bg-surface", className)}>{children}</section>;
}

export function CardHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[13px] leading-5 text-zinc-600">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/** Title block at the top of every page: what the page is for, plus its main actions. */
export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 max-w-3xl">
        <h1 className="text-2xl font-semibold leading-tight text-ink">{title}</h1>
        {description && <p className="mt-1.5 text-[15px] leading-6 text-zinc-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Numbers with labels. Two per row on phones, one row from tablet up. */
export function StatRow({ items, className }: { items: { label: string; value: ReactNode; hint?: string }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:flex", className)}>
      {items.map((s) => (
        <div key={s.label} className="min-w-0 flex-1 bg-surface px-4 py-3">
          <dt className="text-[13px] text-zinc-600" title={s.hint}>{s.label}</dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums text-ink">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EmptyState({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {Icon && <Icon className="mb-3 h-6 w-6 text-zinc-400" strokeWidth={1.5} aria-hidden />}
      <p className="text-[15px] font-medium text-ink">{title}</p>
      {children && <p className="mt-1 max-w-md text-sm leading-6 text-zinc-600">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-zinc-100", className)} aria-hidden />;
}

/* ------------------------------------------------------------------ controls */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
};

export function buttonClass(variant: ButtonProps["variant"] = "secondary", size: ButtonProps["size"] = "md") {
  return cn(
    "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-50",
    size === "sm" ? "h-8 px-3 text-[13px]" : "h-10 px-4 text-sm",
    variant === "primary" && "bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900",
    variant === "secondary" && "border border-zinc-300 bg-surface text-zinc-800 hover:bg-zinc-50 active:bg-zinc-100",
    variant === "ghost" && "text-zinc-700 hover:bg-zinc-100 hover:text-ink active:bg-zinc-200",
    variant === "danger" && "border border-red-200 bg-surface text-red-700 hover:bg-red-50 active:bg-red-50",
  );
}

export function Button({ variant = "secondary", size = "md", className, type = "button", ...props }: ButtonProps) {
  return <button type={type} {...props} className={cn(buttonClass(variant, size), className)} />;
}

const fieldClass = cn(
  "w-full rounded-md border border-zinc-300 bg-surface text-sm text-ink placeholder:text-zinc-400",
  "transition-colors hover:border-zinc-400 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-100",
  "disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500 read-only:bg-zinc-50",
  "aria-[invalid=true]:border-red-600 aria-[invalid=true]:focus:ring-red-50",
);

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(fieldClass, "h-10 px-3", props.className)} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(fieldClass, "resize-y px-3 py-2 leading-6", props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(fieldClass, "h-10 px-3", props.className)} />;
}

export function Label({ children, hint, htmlFor, id }: { children: ReactNode; hint?: ReactNode; htmlFor?: string; id?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <label htmlFor={htmlFor} id={id} className="text-sm font-medium text-zinc-800">{children}</label>
      {hint && <span className="text-[13px] text-zinc-500">{hint}</span>}
    </div>
  );
}

/** Helper text under a field. Errors are announced and shown in red. */
export function Help({ id, error, children }: { id?: string; error?: boolean; children: ReactNode }) {
  return (
    <p id={id} role={error ? "alert" : undefined} className={cn("mt-1.5 text-[13px] leading-5", error ? "text-red-700" : "text-zinc-600")}>
      {children}
    </p>
  );
}

/** Row of pick-one (or pick-many) chips, e.g. date ranges or work types. */
export function ChoiceChips<T extends string>({
  label,
  options,
  isOn,
  onPick,
  disabled,
  columns = 3,
}: {
  label: string;
  options: { value: T; label: string }[];
  isOn: (v: T) => boolean;
  onPick: (v: T) => void;
  disabled?: boolean;
  columns?: 2 | 3;
}) {
  return (
    <div role="group" aria-label={label} className={cn("grid gap-2", columns === 3 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2")}>
      {options.map((o) => {
        const on = isOn(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onPick(o.value)}
            className={cn(
              "h-10 rounded-md border px-2 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-60",
              on
                ? "border-brand-700 bg-brand-50 font-medium text-brand-800"
                : "border-zinc-300 bg-surface text-zinc-700 hover:bg-zinc-50",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Segmented switch between views (Saved / Skipped, LinkedIn / Telegram, ...). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-zinc-100 p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-8 items-center rounded-md px-3 text-[13px] transition-colors",
            value === o.value ? "bg-surface font-medium text-ink shadow-[0_1px_2px_rgb(22_24_27/0.08)]" : "text-zinc-600 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ status */

const TONES = {
  neutral: { box: "bg-zinc-100 text-zinc-700", dot: "bg-zinc-400" },
  green: { box: "bg-emerald-50 text-emerald-800", dot: "bg-emerald-600" },
  amber: { box: "bg-amber-50 text-amber-800", dot: "bg-amber-600" },
  red: { box: "bg-red-50 text-red-800", dot: "bg-red-600" },
  blue: { box: "bg-sky-50 text-sky-800", dot: "bg-sky-600" },
};
export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", children, dot = true }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium", TONES[tone].box)}>
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", TONES[tone].dot)} aria-hidden />}
      {children}
    </span>
  );
}

/** Plain-language names for email statuses, used everywhere they appear. */
export const EMAIL_STATUS_LABEL: Record<string, string> = {
  pending: "Needs a draft",
  drafted: "Ready to send",
  sending: "Sending",
  sent: "Sent",
  failed: "Failed",
  bounced: "Bounced",
  replied: "Replied",
  skipped: "Not sending",
};

export function emailStatusTone(status: string | null): Tone {
  switch (status) {
    case "sent":
    case "replied":
      return "green";
    case "drafted":
    case "sending":
      return "blue";
    case "failed":
    case "bounced":
      return "red";
    case "pending":
      return "amber";
    default:
      return "neutral";
  }
}

const NOTICE: Record<string, { box: string; icon: LucideIcon }> = {
  info: { box: "border-line bg-zinc-50 text-zinc-800", icon: Info },
  success: { box: "border-brand-200 bg-brand-50 text-brand-900", icon: CircleCheck },
  warning: { box: "border-amber-200 bg-amber-50 text-amber-800", icon: TriangleAlert },
  error: { box: "border-red-200 bg-red-50 text-red-800", icon: CircleAlert },
};

export function Notice({
  tone = "info",
  children,
  className,
  action,
}: {
  tone?: "info" | "success" | "warning" | "error";
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const { box, icon: Icon } = NOTICE[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border px-3.5 py-3 text-sm leading-5", box, className)}
    >
      <Icon className="mt-px h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return <Notice tone="error">{message}</Notice>;
}

export function Spinner({ className, label = "Loading" }: { className?: string; label?: string }) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn("inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent opacity-70", className)}
    />
  );
}
