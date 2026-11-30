"use client";

import { House, Link2, LogOut, Mail, Menu, Search, Send, Settings, Users, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "./auth/AuthProvider";
import { cn } from "./ui";

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <span className="grid h-7 w-7 place-items-center rounded-md bg-brand-700 text-[13px] font-semibold leading-none text-white" aria-hidden>
        j
      </span>
      <span className="text-[15px] font-semibold text-ink">jobscout</span>
    </span>
  );
}

type NavItem = { href: string; label: string; icon: LucideIcon; paid?: boolean };

// The order follows the job: find people, review them, email them.
const NAV: NavItem[] = [
  { href: "/", label: "Home", icon: House },
  { href: "/search", label: "Find leads", icon: Search },
  { href: "/contacts", label: "Contacts", icon: Users },
  { href: "/apply", label: "Auto apply", icon: Send },
  { href: "/links", label: "Job links", icon: Link2 },
  { href: "/emails", label: "Emails", icon: Mail, paid: true },
];

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors",
        active ? "bg-brand-50 font-medium text-brand-900" : "text-zinc-700 hover:bg-zinc-100 hover:text-ink",
      )}
    >
      <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-brand-700" : "text-zinc-500")} strokeWidth={1.75} aria-hidden />
      <span className="flex-1">{item.label}</span>
      {item.paid && !user?.is_paid && <span className="text-xs text-zinc-500">Paid</span>}
    </Link>
  );
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  if (!user) return null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5">
        <Link href="/" onClick={onNavigate} aria-label="jobscout home"><Logo /></Link>
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4" aria-label="Main">
        {NAV.map((item) => <NavLink key={item.href} item={item} onNavigate={onNavigate} />)}
        <div className="my-3 border-t border-line" />
        <NavLink item={{ href: "/settings", label: "Settings", icon: Settings }} onNavigate={onNavigate} />
      </nav>

      <div className="border-t border-line p-3">
        <div className="flex items-center gap-3 px-1 py-1">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-zinc-200 text-sm font-semibold uppercase text-zinc-700" aria-hidden>
            {(user.name || user.email).slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-ink">{user.name || user.email.split("@")[0]}</div>
            <div className="truncate text-xs text-zinc-600">{user.is_paid ? "Paid plan" : "Free plan"}</div>
          </div>
          <button
            type="button"
            onClick={logout}
            aria-label="Log out"
            title="Log out"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-ink"
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Logged-in layout: fixed sidebar on desktop, top bar + slide-in menu on smaller screens. */
export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  // close the menu when the page changes
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-pop"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-line bg-surface lg:block">
        <SidebarNav />
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-surface px-4 lg:hidden">
        <Link href="/" aria-label="jobscout home"><Logo /></Link>
        <button
          ref={menuButton}
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="mobile-menu"
          className="grid h-11 w-11 place-items-center rounded-md text-zinc-700 hover:bg-zinc-100"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </button>
      </header>

      {open && (
        <div className="fixed inset-0 z-30 lg:hidden" id="mobile-menu" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-zinc-950/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[min(18rem,85vw)] bg-surface shadow-pop">
            <button
              ref={closeButton}
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
              className="absolute right-2 top-2.5 grid h-11 w-11 place-items-center rounded-md text-zinc-700 hover:bg-zinc-100"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
            <SidebarNav onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <main id="main" tabIndex={-1} className="outline-none lg:pl-64">
        <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10">{children}</div>
      </main>
    </div>
  );
}
