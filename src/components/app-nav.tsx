"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/logo";
import { createClient } from "@/lib/supabase/client";
import ThemeToggle from "./theme-toggle";
import { modeOf, type AccountMode } from "@/lib/accountMode";

const SECTIONS = [
  { group: "Host", links: [
    { label: "My tournaments", href: "/host/tournaments" },
    { label: "Build a tournament", href: "/host/tournaments/wizard" },
    { label: "Manual setup", href: "/host/tournaments/new" },
  ]},
  { group: "Everything", links: [
    { label: "All pages", href: "/admin" },
  ]},
  { group: "Bowler", links: [
    { label: "Public tournaments", href: "/t" },
    { label: "My leagues", href: "/profile/leagues" },
    { label: "My collection", href: "/profile/cards" },
    { label: "My profile", href: "/profile" },
    { label: "Practice scoring", href: "/profile/score" },
  ]},
];

const HOST_QUICK = [
  { label: "Tournaments", href: "/host/tournaments" },
  { label: "Create", href: "/host/tournaments/wizard" },
  { label: "Find", href: "/t" },
  { label: "Bowl", href: "/profile" },
  { label: "All pages", href: "/admin" },
];

type Stage = { status: string; sideOpen: boolean };
type NavLink = { label: string; href: string; locked?: string };

/**
 * A tournament's bowler pages, in order. Each step appears once the tournament
 * reaches it: sign-up always; check-in & side action when the host opens QR
 * sign-up or bowling starts; live and brackets once it's in progress; results
 * once it's completed.
 */
function bowlerSteps(tid: string, st: Stage | null): NavLink[] {
  const status = st?.status ?? "open";
  const started = status === "in_progress" || status === "completed";
  const steps: (NavLink & { on: boolean })[] = [
    { label: "1 · Info & Sign up", href: `/t/${tid}/signup`, on: true },
    { label: "2 · Check-in & Side action", href: `/t/${tid}/side-action`, on: started || !!st?.sideOpen, locked: "opens at check-in" },
    { label: "3 · Live scores & Standings", href: `/t/${tid}`, on: started, locked: "opens when bowling starts" },
    { label: "4 · Brackets & Eliminators", href: `/t/${tid}/brackets`, on: started, locked: "opens when bowling starts" },
    { label: "5 · Results & Payouts", href: `/t/${tid}/results`, on: status === "completed", locked: "opens when it's over" },
  ];
  return steps.map(({ on, ...l }) => (on ? { label: l.label, href: l.href } : l));
}

const BOWLER_QUICK = [
  { label: "Tournaments", href: "/t" },
  { label: "Bowl", href: "/profile" },
  { label: "Stats", href: "/profile/career" },
];

export default function AppNav() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [isHost, setIsHost] = useState(false);
  const [accountMode, setAccountMode] = useState<AccountMode>("bowler");
  const [stage, setStage] = useState<Stage | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let off = false;
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", auth.user.id)
        .single();
      if (!off) {
        setIsHost(data?.role === "host");
        setAccountMode(modeOf(data?.role, auth.user.user_metadata));
      }
    })();
    return () => { off = true; };
  }, []);

  const QUICK = isHost ? HOST_QUICK : BOWLER_QUICK;
  const MOBILE_QUICK = isHost
    ? HOST_QUICK.filter((l) => ["Tournaments", "Find", "Bowl"].includes(l.label))
    : BOWLER_QUICK;
  const tid =
    pathname.match(/\/(?:host\/tournaments|t)\/([0-9a-f-]{36})/)?.[1] ?? null;

  // Where this tournament is (status, and whether QR side action sign-up is open).
  useEffect(() => {
    if (!tid) return;
    let off = false;
    (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from("tournaments")
        .select("status,side_action_open")
        .eq("id", tid)
        .maybeSingle();
      if (!off && data) setStage({ status: data.status as string, sideOpen: !!data.side_action_open });
    })();
    return () => { off = true; };
  }, [tid, pathname]);
  const steps = tid ? bowlerSteps(tid, stage) : [];
  // Tournament-director-only accounts keep just the public list and their
  // profile from the bowler menu; bowler and "both" accounts get all of it.
  const BOWLER_KEEP = ["/t", "/profile"];
  const sections = accountMode === "director"
    ? SECTIONS.map((x) =>
        x.group === "Bowler" ? { ...x, links: x.links.filter((l) => BOWLER_KEEP.includes(l.href)) } : x,
      )
    : SECTIONS;
  const BASE = isHost ? sections : sections.filter((x) => x.group === "Bowler");
  const VISIBLE = tid
    ? [
        {
          group: "This tournament",
          links: isHost
            ? [
                { label: "Overview", href: `/host/tournaments/${tid}` },
                { label: "Roster & side action", href: `/host/tournaments/${tid}/roster` },
                { label: "Side action recap", href: `/host/tournaments/${tid}/recap` },
                { label: "Team signups", href: `/host/tournaments/${tid}/signups` },
                { label: "Brackets", href: `/host/tournaments/${tid}/brackets` },
                { label: "TV board", href: `/t/${tid}/tv` },
                { label: "Public roster", href: `/t/${tid}/roster` },
                { label: "Public page", href: `/t/${tid}` },
                { label: "Signup form", href: `/t/${tid}/signup` },
              ]
            : [
                ...steps.filter((l) => !l.locked),
                { label: "Roster & handicaps", href: `/t/${tid}/roster` },
                ...(stage && (stage.status === "in_progress" || stage.status === "completed")
                  ? [{ label: "Your day", href: `/t/${tid}/me` }]
                  : []),
              ],
        },
        // Hosts also see every step bowlers will get, with the locked ones marked.
        ...(isHost ? [{ group: "What bowlers see", links: steps }] : []),
        ...BASE,
      ]
    : BASE;
  if (pathname === "/" || pathname === "/login") return null;

  return (
    <>
      <aside className="fixed left-0 top-0 z-50 hidden h-full w-56 flex-col border-r border-white/10 bg-canvas-alt sm:flex">
        <div className="px-5 py-5">
          <Link href="/profile"><Logo className="text-lg" /></Link>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-6">
          {VISIBLE.map((sec) => (
            <div key={sec.group} className="mb-5">
              <p className="text-ink-soft/60 mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.15em]">
                {sec.group}
              </p>
              {sec.links.map((l: NavLink) => {
                if (l.locked) {
                  return (
                    <span key={l.href} className="block rounded-xl px-3 py-1.5 text-sm text-ink-soft/50" title={`Bowlers can't see this yet: ${l.locked}`}>
                      {l.label}
                      <span className="block text-[10px] uppercase tracking-wide">not yet · {l.locked}</span>
                    </span>
                  );
                }
                const active =
                  l.href === "/t" || l.href === `/t/${tid}`
                    ? pathname === l.href
                    : pathname.startsWith(l.href);
                return (
                  <Link key={l.href} href={l.href}
                    className={`block rounded-xl px-3 py-2 text-sm transition-colors ${
                      active ? "bg-accent/15 text-accent" : "text-ink-soft hover:bg-white/8 hover:text-ink"
                    }`}>
                    {l.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="px-3 pb-4">
          <ThemeToggle />
        </div>
      </aside>

      <nav className="bottom-nav fixed bottom-0 left-0 right-0 z-50 flex border-t border-white/10 bg-canvas-alt pb-[env(safe-area-inset-bottom)] sm:hidden">
        {MOBILE_QUICK.map((l) => {
          const active =
            l.href === "/t" ? pathname === "/t" : pathname.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`flex-1 py-3 text-center text-[11px] font-medium ${
                active ? "text-accent" : "text-ink-soft"
              }`}
            >
              {l.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Menu-bottom"
          className="text-ink-soft flex-1 py-3 text-center text-[11px] font-medium"
        >
          Menu
        </button>
      </nav>

      {open && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="ml-auto h-full w-72 max-w-[85vw] overflow-y-auto border-l border-white/10 bg-canvas-alt p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-6 flex items-center justify-between">
              <Logo className="text-lg" />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
                className="text-ink-soft hover:text-ink text-xl leading-none"
              >
                ×
              </button>
            </div>

            {VISIBLE.map((s) => (
              <div key={s.group} className="mb-6">
                <p className="text-ink-soft mb-2 text-xs font-medium uppercase tracking-wide">
                  {s.group}
                </p>
                <div className="space-y-1">
                  {s.links.map((l: NavLink) => l.locked ? (
                    <span key={l.href} className="block rounded-xl px-3 py-2 text-sm text-ink-soft/50">
                      {l.label} <span className="text-[10px] uppercase">· not yet</span>
                    </span>
                  ) : (
                    <Link
                      key={l.href}
                      href={l.href}
                      onClick={() => setOpen(false)}
                      className="text-ink hover:bg-white/8 block rounded-xl px-3 py-2 text-sm"
                    >
                      {l.label}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
            <ThemeToggle className="mt-2" />
          </div>
        </div>
      )}
    </>
  );
}
