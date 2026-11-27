import { Suspense, lazy, useEffect, useState } from "react";
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Check, ChevronsUpDown, Menu as MenuIcon, Moon, PanelLeftClose, Plus, Sun, Search, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { DS_KEY, isManager, useDatasetQuery } from "@/lib/data";
import { ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth";
import type { Dataset } from "@shared/types";
import { useHotkey, useLocalState } from "@/lib/hooks";
import { NAV, SETTINGS_NAV } from "./nav";
import { Mark } from "./Mark";
import { CommandPalette } from "./CommandPalette";
import { InitiativeDrawer } from "@/features/initiatives/InitiativeDrawer";
import { Avatar, Button, Kbd, Menu, Tip, cx } from "./ui";

const LandingPage = lazy(() => import("@/features/landing/LandingPage").then((m) => ({ default: m.LandingPage })));

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setMatches(mq.matches);
    fn();
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [query]);
  return matches;
}

type Theme = "system" | "light" | "dark";

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useLocalState<Theme>("theme", "system");
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
  }, [theme]);
  return [theme, setTheme];
}

const NAV_DEFAULT = 220;
const NAV_MIN = 180;
const NAV_MAX = 380;
const NAV_SLIM = 56;

export function Shell() {
  const q = useDatasetQuery();
  const [theme, setTheme] = useTheme();
  const [mobileNav, setMobileNav] = useState(false);
  const loc = useLocation();
  useEffect(() => setMobileNav(false), [loc.pathname]);

  // Desktop side menu: collapsible to an icon strip and resizable by dragging its edge.
  const [navWidth, setNavWidth] = useLocalState("nav.width", NAV_DEFAULT);
  const [navCollapsed, setNavCollapsed] = useLocalState("nav.collapsed", false);
  const [resizing, setResizing] = useState(false);
  const onDesktop = useMediaQuery("(min-width: 768px)");
  useHotkey("[", () => setNavCollapsed(!navCollapsed), [navCollapsed]);

  const startResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = navCollapsed ? NAV_SLIM : navWidth;
    let collapsed = navCollapsed;
    let width = navWidth;
    setResizing(true);
    document.body.style.cursor = "col-resize";
    const move = (ev: PointerEvent) => {
      const w = w0 + ev.clientX - x0;
      // Dragging well past the minimum collapses it; dragging back out expands it.
      collapsed = w < NAV_MIN - 60;
      width = Math.max(NAV_MIN, Math.min(NAV_MAX, Math.round(w)));
      setNavCollapsed(collapsed);
      if (!collapsed) setNavWidth(width);
    };
    const up = () => {
      setResizing(false);
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  if (q.isPending) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex items-center gap-3 text-ink-3">
          <Mark size={22} />
          <span className="text-[13px]">Loading plan…</span>
        </div>
      </div>
    );
  }
  // Signed out on the front door: show the landing page rather than bouncing to the sign-in form.
  if (q.error instanceof ApiError && q.error.status === 401 && loc.pathname === "/")
    return (
      <Suspense fallback={null}>
        <LandingPage />
      </Suspense>
    );
  if (q.error instanceof ApiError && q.error.status === 401) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (q.error instanceof ApiError && q.error.status === 409) return <Navigate to="/new-workspace" replace />;
  if (q.isError || !q.data) return <SetupHelp error={q.error instanceof Error ? q.error.message : "Unknown error"} onRetry={() => q.refetch()} />;

  const me = q.data.me;
  const isDark = theme === "dark" || (theme === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const openPalette = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, ctrlKey: true }));

  const rail = (slim: boolean) => (
    <nav className="flex h-full flex-col" aria-label="Main">
      <div className={cx("flex h-14 shrink-0 items-center", slim ? "justify-center" : "gap-2.5 pl-4 pr-2")}>
        {slim ? (
          <Tip content="Expand menu  [" side="right">
            <button type="button" onClick={() => setNavCollapsed(false)} className="rounded-[var(--radius)] p-1.5 hover:bg-surface-2" aria-label="Expand menu">
              <Mark size={20} />
            </button>
          </Tip>
        ) : (
          <>
            <Mark size={20} />
            <span className="display text-[22px] leading-none">Waystrider</span>
            <span className="flex-1" />
            {onDesktop && (
              <Tip content="Collapse menu  [" side="right">
                <Button variant="ghost" size="iconSm" className="shrink-0 text-ink-3" aria-label="Collapse menu" onClick={() => setNavCollapsed(true)}>
                  <PanelLeftClose size={14} />
                </Button>
              </Tip>
            )}
          </>
        )}
      </div>
      <WorkspaceSwitcher ds={q.data} slim={slim} />
      {slim ? (
        <Tip content="Jump to…  ⌘K" side="right">
          <button type="button" onClick={openPalette} className="mx-auto mb-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius)] border border-rule-strong bg-surface text-ink-3 hover:border-ink-3" aria-label="Jump to">
            <Search size={14} />
          </button>
        </Tip>
      ) : (
        <button
          type="button"
          onClick={openPalette}
          className="mx-3 mb-3 flex h-8 shrink-0 items-center gap-2 rounded-[var(--radius)] border border-rule-strong bg-surface px-2.5 text-[12.5px] text-ink-3 hover:border-ink-3"
        >
          <Search size={13} />
          Jump to…
          <span className="ml-auto flex gap-0.5">
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
      )}
      <div className={cx("flex-1 overflow-y-auto overflow-x-hidden pb-4", slim ? "px-2" : "px-2")}>
        {NAV.map((g) => (
          <div key={g.group} className={cx("first:mt-1", slim ? "mt-2 border-t border-rule pt-2 first:border-t-0 first:pt-0" : "mt-3")}>
            {!slim && <div className="eyebrow px-2 pb-1">{g.group}</div>}
            {g.items.map((n) => (
              <Tip key={n.to} content={slim ? n.label : null} side="right">
                <NavLink
                  to={n.to}
                  end={n.to === "/"}
                  aria-label={slim ? n.label : undefined}
                  className={({ isActive }) =>
                    cx(
                      "group relative flex h-[30px] items-center rounded-[var(--radius)] text-[13px] transition-colors",
                      slim ? "justify-center" : "gap-2.5 px-2",
                      isActive ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:bg-surface-2/60 hover:text-ink",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className="absolute -left-2 top-1.5 bottom-1.5 w-[2px] bg-accent" />}
                      <n.icon size={15} strokeWidth={1.6} className={cx("shrink-0", isActive ? "text-ink" : "text-ink-3 group-hover:text-ink-2")} />
                      {!slim && <span className="truncate">{n.label}</span>}
                    </>
                  )}
                </NavLink>
              </Tip>
            ))}
          </div>
        ))}
      </div>
      <div className="shrink-0 border-t border-rule px-2 py-2">
        <Tip content={slim ? SETTINGS_NAV.label : null} side="right">
          <NavLink
            to={SETTINGS_NAV.to}
            aria-label={slim ? SETTINGS_NAV.label : undefined}
            className={({ isActive }) =>
              cx(
                "flex h-[30px] items-center rounded-[var(--radius)] text-[13px]",
                slim ? "justify-center" : "gap-2.5 px-2",
                isActive ? "bg-surface-2 font-medium" : "text-ink-2 hover:bg-surface-2/60",
              )
            }
          >
            <SETTINGS_NAV.icon size={15} strokeWidth={1.6} className="shrink-0 text-ink-3" />
            {!slim && SETTINGS_NAV.label}
          </NavLink>
        </Tip>
        {slim ? (
          <div className="mt-1 flex flex-col items-center gap-1 py-1">
            <UserMenu me={me}>
              <button type="button" aria-label="Account" className="rounded-full">
                <Avatar name={me.name ?? me.email} size={24} />
              </button>
            </UserMenu>
            <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(isDark ? "light" : "dark")} title="Toggle light / dark">
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
            </Button>
          </div>
        ) : (
          <div className="mt-1 flex items-center gap-1 py-1">
            <UserMenu me={me}>
              <button type="button" className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius)] px-2 py-1 text-left hover:bg-surface-2" aria-label="Account and sign out">
                <Avatar name={me.name ?? me.email} size={24} />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-[12.5px]">{me.name ?? me.email}</span>
                  <span className="block text-[11px] capitalize text-ink-3">{me.role}</span>
                </span>
              </button>
            </UserMenu>
            <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(isDark ? "light" : "dark")} title="Toggle light / dark">
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
            </Button>
          </div>
        )}
      </div>
    </nav>
  );

  return (
    <div className="flex h-full">
      <aside
        className={cx("no-print relative hidden shrink-0 border-r border-rule bg-bg md:block", !resizing && "transition-[width] duration-150")}
        style={{ width: navCollapsed ? NAV_SLIM : navWidth }}
      >
        {rail(navCollapsed)}
        {/* Drag the edge to resize; drag far enough left to collapse; double-click to reset. */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize menu"
          title="Drag to resize · double-click to reset"
          className={cx("absolute inset-y-0 -right-[3px] z-10 w-[6px] cursor-col-resize hover:bg-accent/40", resizing && "bg-accent/60")}
          onPointerDown={startResize}
          onDoubleClick={() => {
            setNavCollapsed(false);
            setNavWidth(NAV_DEFAULT);
          }}
        />
      </aside>

      {mobileNav && (
        <div className="no-print fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-[color-mix(in_oklab,var(--ink)_30%,transparent)]" onClick={() => setMobileNav(false)} />
          <aside className="anim-drawer absolute inset-y-0 left-0 w-[260px] border-r border-rule bg-bg">{rail(false)}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-print flex h-12 items-center gap-2 border-b border-rule px-4 md:hidden">
          <Button variant="ghost" size="icon" aria-label="Menu" onClick={() => setMobileNav((v) => !v)}>
            {mobileNav ? <X size={16} /> : <MenuIcon size={16} />}
          </Button>
          <Mark size={18} />
          <span className="display text-[20px]">Waystrider</span>
        </div>
        {q.data.demo && (
          <div className="no-print flex items-center gap-2 border-b border-warn/40 bg-warn-soft px-4 py-1.5 text-[12.5px]">
            <span className="font-medium">Demo mode.</span>
            <span className="text-ink-2">You’re looking at sample data held in memory; changes won’t save. Put a Neon connection string in .dev.vars to use it for real.</span>
          </div>
        )}
        {/* relative: absolutely positioned bits inside pages stay inside this scroll area */}
        <main className="print-full relative min-h-0 flex-1 overflow-auto">
          <Suspense fallback={<div className="px-8 py-10 text-[13px] text-ink-3">Loading…</div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <CommandPalette />
      <InitiativeDrawer />
    </div>
  );
}

/** Current workspace, with a menu to switch to another one or create one. */
function WorkspaceSwitcher({ ds, slim }: { ds: Dataset; slim: boolean }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const ws = ds.workspace;
  const switchTo = async (id: string) => {
    if (id === ws.id) return;
    const { error } = await authClient.organization.setActive({ organizationId: id });
    if (error) return;
    await qc.resetQueries({ queryKey: DS_KEY });
    nav("/");
  };
  const items = [
    ...ds.workspaces.map((w) => ({
      label: (
        <span className="flex w-full min-w-[200px] items-center gap-2">
          <span className="w-3.5 shrink-0">{w.id === ws.id && <Check size={13} />}</span>
          <span className="min-w-0 flex-1 truncate">{w.name}</span>
          <span className="text-[11px] capitalize text-ink-3">{w.role}</span>
        </span>
      ),
      onSelect: () => void switchTo(w.id),
    })),
    "sep" as const,
    ...(isManager(ds) ? [{ label: "Workspace settings", onSelect: () => nav("/settings") }] : []),
    {
      label: (
        <span className="flex items-center gap-2">
          <Plus size={13} /> Create workspace
        </span>
      ),
      onSelect: () => nav("/new-workspace"),
    },
  ];
  if (ds.demo) return slim ? null : <div className="mx-3 mb-2 truncate px-1 text-[12px] text-ink-3">{ws.name}</div>;
  return (
    <div className={cx("mb-2 shrink-0", slim ? "flex justify-center" : "mx-3")}>
      <Menu
        align="start"
        items={items}
        trigger={
          slim ? (
            <button type="button" aria-label={`Workspace: ${ws.name}`} title={ws.name} className="flex h-8 w-8 items-center justify-center rounded-[var(--radius)] border border-rule bg-surface-2 text-[12px] font-semibold hover:border-ink-3">
              {ws.name.slice(0, 1).toUpperCase()}
            </button>
          ) : (
            <button type="button" className="flex h-8 w-full items-center gap-2 rounded-[var(--radius)] px-1.5 text-left hover:bg-surface-2" aria-label="Switch workspace">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] bg-ink text-[10.5px] font-semibold text-bg">{ws.name.slice(0, 1).toUpperCase()}</span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{ws.name}</span>
              <ChevronsUpDown size={13} className="shrink-0 text-ink-3" />
            </button>
          )
        }
      />
    </div>
  );
}

function UserMenu({ me, children }: { me: Dataset["me"]; children: React.ReactNode }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  return (
    <Menu
      align="start"
      trigger={children}
      items={[
        { label: <span className="block min-w-[180px] truncate text-ink-3">{me.email}</span>, onSelect: () => nav("/account"), disabled: true },
        { label: "Account", onSelect: () => nav("/account") },
        "sep",
        {
          label: "Sign out",
          onSelect: () =>
            void authClient.signOut().then(() => {
              qc.clear();
              nav("/login", { replace: true });
            }),
        },
      ]}
    />
  );
}

function SetupHelp({ error, onRetry }: { error: string; onRetry: () => void }) {
  const needsDb = /DATABASE_URL|relation|does not exist|connect/i.test(error);
  const needsAuth = /BETTER_AUTH_SECRET|secret/i.test(error);
  return (
    <div className="mx-auto max-w-[640px] px-6 py-16">
      <div className="mb-6 flex items-center gap-2.5">
        <Mark size={22} />
        <span className="display text-[26px]">Waystrider</span>
      </div>
      <h1 className="display text-[34px]">The plan couldn’t load.</h1>
      <p className="mt-2 text-ink-2">
        The server said: <span className="num text-[12.5px] text-bad">{error}</span>
      </p>
      <div className="mt-6 border-t border-rule pt-5 text-[13.5px] leading-relaxed text-ink-2">
        {needsDb && (
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Copy <code className="num">.dev.vars.example</code> to <code className="num">.dev.vars</code> and paste your Neon dev-branch connection string.</li>
            <li>Run <code className="num">npm run db:migrate</code> then <code className="num">npm run db:seed</code>.</li>
            <li>Restart <code className="num">npm run dev</code>.</li>
          </ol>
        )}
        {needsAuth && (
          <p>
            Set <code className="num">BETTER_AUTH_SECRET</code> (a long random string) and <code className="num">APP_URL</code>: in <code className="num">.dev.vars</code> locally, or with{" "}
            <code className="num">npx wrangler secret put BETTER_AUTH_SECRET</code> in production.
          </p>
        )}
        {!needsDb && !needsAuth && <p>Check the terminal running the dev server for details.</p>}
      </div>
      <Button className="mt-6" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
