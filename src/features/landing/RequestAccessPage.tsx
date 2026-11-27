import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Mark } from "@/components/Mark";
import { api, ApiError } from "@/lib/api";
import { useAuthConfig } from "@/lib/auth";
import { Arrow, Contours, contourPaths } from "./LandingPage";
import "./landing.css";

const TEAM_SIZES = ["1–10", "11–50", "51–200", "200+"];

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/** Load Cloudflare Turnstile once (explicit rendering). */
let turnstileScript: Promise<Turnstile> | null = null;
function loadTurnstile() {
  turnstileScript ??= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile didn't load")));
    s.onerror = () => {
      turnstileScript = null;
      reject(new Error("Turnstile didn't load"));
    };
    document.head.appendChild(s);
  });
  return turnstileScript;
}

/** "Sign up": ask for access. Waystrider is invite-only; this emails whoever runs it. */
export function RequestAccessPage() {
  const contours = useMemo(() => contourPaths(), []);
  const cfg = useAuthConfig();
  const siteKey = cfg.data?.turnstileSiteKey ?? null;
  const widgetEl = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState("");
  const [checkFailed, setCheckFailed] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", company: "", teamSize: "", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    document.title = "Sign up — Waystrider";
    return () => {
      document.title = "Waystrider — Technology roadmap";
    };
  }, []);

  useEffect(() => {
    if (!siteKey || sent || !widgetEl.current) return;
    let cancelled = false;
    loadTurnstile()
      .then((ts) => {
        if (cancelled || !widgetEl.current) return;
        widgetId.current = ts.render(widgetEl.current, {
          sitekey: siteKey,
          theme: "dark",
          action: "access-request",
          callback: (t: string) => {
            setToken(t);
            setCheckFailed(false);
          },
          "expired-callback": () => setToken(""),
          "error-callback": () => {
            setToken("");
            setCheckFailed(true);
          },
        });
      })
      .catch(() => setCheckFailed(true));
    return () => {
      cancelled = true;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, sent]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post("/access-request", { ...form, token });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Something went wrong. Please try again.");
      // A Turnstile token works once: get a fresh one for the next try.
      setToken("");
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
    } finally {
      setBusy(false);
    }
  };

  const closed = cfg.isSuccess && !siteKey;

  return (
    <div className="lp">
      <div className="lp-map" aria-hidden>
        <Contours paths={contours} />
      </div>
      <div className="lp-map lp-map--lit" aria-hidden>
        <Contours paths={contours} />
      </div>
      <div className="lp-vignette" aria-hidden />

      <header className="lp-nav">
        <div className="lp-wrap">
          <Link to="/" className="lp-brand" aria-label="Waystrider home">
            <Mark size={24} />
            <span>Waystrider</span>
          </Link>
          <div className="lp-navcta" style={{ marginLeft: "auto" }}>
            <span className="lp-textlink lp-hide-sm">Already invited?</span>
            <Link to="/login" className="lp-btn lp-btn--sm lp-btn--ghost">
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main className="lp-wrap lp-request">
        <div className="lp-request-intro">
          <div className="lp-mono">Sign up</div>
          <h1>
            Ask for
            <br />
            <em>a way in.</em>
          </h1>
          <p className="lp-lead">Waystrider is invite-only while we set teams up properly. Tell us who you are and what you're planning, and we'll get back to you with an invitation.</p>
          <ul className="lp-points">
            <li>A person reads every request.</li>
            <li>We only use your details to reply.</li>
            <li>Already invited? Use the link in your email.</li>
          </ul>
        </div>

        <div className="lp-card">
          {sent ? (
            <div className="lp-sent" role="status">
              <div className="lp-sent-pin" aria-hidden />
              <h2>Request sent.</h2>
              <p>
                Thanks, {form.name.split(" ")[0] || "there"}. We'll reply to <b>{form.email}</b>.
              </p>
              <Link to="/" className="lp-btn lp-btn--ghost">
                Back to the home page
              </Link>
            </div>
          ) : closed ? (
            <div className="lp-sent">
              <h2>Not open yet.</h2>
              <p>Requests aren't open just now. Please check back soon.</p>
            </div>
          ) : (
            <form onSubmit={submit} className="lp-form" noValidate={false}>
              <div className="lp-form-row">
                <label className="lp-field">
                  <span>Your name</span>
                  <input required autoComplete="name" maxLength={120} value={form.name} onChange={set("name")} />
                </label>
                <label className="lp-field">
                  <span>Work email</span>
                  <input required type="email" autoComplete="email" maxLength={200} value={form.email} onChange={set("email")} />
                </label>
              </div>
              <div className="lp-form-row">
                <label className="lp-field">
                  <span>Company</span>
                  <input required autoComplete="organization" maxLength={160} value={form.company} onChange={set("company")} />
                </label>
                <label className="lp-field">
                  <span>
                    Team size <i>optional</i>
                  </span>
                  <select value={form.teamSize} onChange={set("teamSize")}>
                    <option value="">Choose…</option>
                    {TEAM_SIZES.map((s) => (
                      <option key={s} value={s}>
                        {s} people
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="lp-field">
                <span>
                  What would you use it for? <i>optional</i>
                </span>
                <textarea rows={4} maxLength={1000} value={form.message} onChange={set("message")} placeholder="e.g. Our board wants a quarterly view of the platform roadmap." />
              </label>
              {/* Honeypot: hidden from people, tempting to bots. */}
              <label className="lp-hp" aria-hidden>
                Website
                <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} />
              </label>

              <div className="lp-form-foot">
                <div ref={widgetEl} className="lp-turnstile" />
                {checkFailed && <p className="lp-form-note">The human check couldn't load. Refresh the page, or turn off anything blocking challenges.cloudflare.com.</p>}
                {error && (
                  <p className="lp-form-error" role="alert">
                    {error}
                  </p>
                )}
                <button type="submit" className="lp-btn" disabled={busy || !token}>
                  {busy ? "Sending…" : "Send request"} {!busy && <Arrow />}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
