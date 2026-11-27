import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router";
import { Mark } from "@/components/Mark";
import "./landing.css";
import ganttShot from "./gantt.webp";

/**
 * Public front page (waystrider.com for signed-out visitors, and /welcome).
 * A night map: contour lines light up around the pointer, which leaves a fading dashed
 * route behind it. Sign up / Sign in buttons ([data-waypoint]) pulse when the pointer reaches them.
 */
export function LandingPage() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const contours = useMemo(() => contourPaths(), []);

  useEffect(() => {
    document.title = "Waystrider — Plot the course";
    return () => {
      document.title = "Waystrider — Technology roadmap";
    };
  }, []);

  // Scroll reveals and the nav border.
  useEffect(() => {
    const root = rootRef.current!;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) (e.target as HTMLElement).classList.add("is-in");
      },
      { root, threshold: 0.25 },
    );
    root.querySelectorAll(".lp-reveal, .lp-route").forEach((el) => io.observe(el));
    const onScroll = () => root.classList.toggle("is-scrolled", root.scrollTop > 8);
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      io.disconnect();
      root.removeEventListener("scroll", onScroll);
    };
  }, []);

  // Pointer effects: the lit contours, the trail, and the pulse on a Sign in button you reach.
  useEffect(() => {
    const root = rootRef.current!;
    const hud = hudRef.current;
    const canvas = canvasRef.current!;
    if (!matchMedia("(pointer: fine)").matches) {
      root.classList.add("is-coarse");
      return;
    }
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = canvas.getContext("2d")!;
    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const mouse = { x: w * 0.74, y: h * 0.46 };
    const pos = { ...mouse };
    let moved = false;
    let travelled = 0;
    let sinceCairn = 0;
    const trail: { x: number; y: number; t: number; d: number }[] = [];
    const cairns: { x: number; y: number; t: number }[] = [];
    const TRAIL_MS = 1500;
    const CAIRN_MS = 2600;

    const onMove = (e: PointerEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      moved = true;
    };
    root.addEventListener("pointermove", onMove);
    window.addEventListener("resize", resize);

    let raf = 0;
    const frame = (now: number) => {
      const px = pos.x;
      const py = pos.y;
      pos.x = mouse.x;
      pos.y = mouse.y;

      // Pointer over (or right next to) a Sign in button: make it pulse.
      const PAD = 22;
      let reached: HTMLElement | null = null;
      for (const el of root.querySelectorAll<HTMLElement>("[data-waypoint]")) {
        const r = el.getBoundingClientRect();
        if (mouse.x > r.left - PAD && mouse.x < r.right + PAD && mouse.y > r.top - PAD && mouse.y < r.bottom + PAD) reached = el;
      }
      for (const el of root.querySelectorAll<HTMLElement>("[data-waypoint].is-target")) if (el !== reached) el.classList.remove("is-target");
      reached?.classList.add("is-target");

      root.style.setProperty("--mx", `${pos.x}px`);
      root.style.setProperty("--my", `${pos.y}px`);
      root.style.setProperty("--px", ((pos.x / w - 0.5) * 2).toFixed(3));
      root.style.setProperty("--py", ((pos.y / h - 0.5) * 2).toFixed(3));
      if (hud) hud.textContent = `${String(Math.round(pos.x)).padStart(4, "0")} E · ${String(Math.round(pos.y)).padStart(4, "0")} S`;

      // The route you've walked: a fading dashed line, with a marker dropped every so often.
      const step = Math.hypot(pos.x - px, pos.y - py);
      if (moved && !reduce && step > 0.4) {
        travelled += step;
        sinceCairn += step;
        trail.push({ x: pos.x, y: pos.y, t: now, d: travelled });
        if (sinceCairn > 150) {
          cairns.push({ x: pos.x, y: pos.y, t: now });
          sinceCairn = 0;
        }
      }
      while (trail.length && now - trail[0].t > TRAIL_MS) trail.shift();
      while (cairns.length && now - cairns[0].t > CAIRN_MS) cairns.shift();

      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = "round";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([1, 7]);
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1];
        const b = trail[i];
        const life = 1 - (now - b.t) / TRAIL_MS;
        ctx.strokeStyle = `rgba(240, 96, 63, ${(life * 0.9).toFixed(3)})`;
        ctx.lineDashOffset = -a.d;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const c of cairns) {
        const age = (now - c.t) / CAIRN_MS;
        const life = 1 - age;
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.strokeStyle = `rgba(240, 96, 63, ${(life * 0.5).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, 4 + age * 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = `rgba(255, 138, 92, ${life.toFixed(3)})`;
        ctx.fillRect(-3, -3, 6, 6);
        ctx.restore();
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      root.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const year = new Date().getFullYear();

  return (
    <div className="lp" ref={rootRef}>
      <div className="lp-map" aria-hidden>
        <Contours paths={contours} />
      </div>
      <div className="lp-map lp-map--lit" aria-hidden>
        <Contours paths={contours} />
      </div>
      <div className="lp-vignette" aria-hidden />
      <canvas className="lp-trail" ref={canvasRef} aria-hidden />
      <header className="lp-nav">
        <div className="lp-wrap">
          <Link to="/" className="lp-brand" aria-label="Waystrider home">
            <Mark size={24} />
            <span>Waystrider</span>
          </Link>
          <nav className="lp-navlinks" aria-label="Sections">
            <a href="#route">The route</a>
            <a href="#slide">The board slide</a>
            <a href="#principles">How it holds up</a>
          </nav>
          <div className="lp-navcta">
            <Link to="/login" className="lp-textlink" data-waypoint>
              Sign in
            </Link>
            <Link to="/request-access" className="lp-btn lp-btn--sm" data-waypoint>
              Sign up
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="lp-wrap lp-hero">
          <div className="lp-hero-copy">
            <div className="lp-mono eyebrow">For whoever owns the technology roadmap</div>
            <h1>
              <span className="line">
                <span>Plot the course.</span>
              </span>
            </h1>
            <p className="sub">
              Goals, initiatives, schedules and team capacity, kept on one map. When the quarter closes, the board update is a slide you export, not a weekend you lose.
            </p>
            <div className="cta">
              <Link to="/request-access" className="lp-btn" data-waypoint>
                Sign up <Arrow />
              </Link>
              <Link to="/login" className="lp-btn lp-btn--ghost" data-waypoint>
                Sign in
              </Link>
              <small>Already invited? Open the link in your email.</small>
            </div>
          </div>
          <figure className="lp-hero-shot">
            <div className="lp-window">
              <div className="lp-window-bar" aria-hidden>
                <i />
                <i />
                <i />
                <span>waystrider.com/gantt</span>
              </div>
              <img src={ganttShot} width={2160} height={1350} alt="The Waystrider Gantt chart: initiatives and their tasks over time, with dependencies, progress, milestones and lab bookings." />
            </div>
            <figcaption className="lp-mono">Gantt · sample data</figcaption>
          </figure>
          <div className="lp-hud lp-mono" aria-hidden>
            <span className="lp-hud-pos">
              Position <b ref={hudRef}>0000 E · 0000 S</b>
            </span>
            <span>
              Scale <b>1 px : 1 m</b>
            </span>
            <a href="#route">
              Next waypoint <b>↓ The route</b>
            </a>
          </div>
        </section>

        <section id="route" className="lp-section">
          <div className="lp-wrap">
            <div className="lp-mono lp-reveal">The route</div>
            <h2 className="lp-reveal">
              Four stops between a hallway idea and <em>the boardroom.</em>
            </h2>
            <div className="lp-route">
              <svg className="lp-route-line" viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden>
                <path pathLength={1} d="M4 0 C 120 0, 140 26, 260 22 S 420 -4, 515 2 S 700 30, 770 20 S 900 0, 1000 0" />
              </svg>
              <div className="lp-stops">
                {STOPS.map((s, i) => (
                  <div className="lp-stop" key={s.title}>
                    <div className="pin" />
                    <h3>{s.title}</h3>
                    <p>{s.body}</p>
                    <span className="lp-mono">
                      WP-0{i + 1} · {s.where}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="slide" className="lp-section">
          <div className="lp-wrap lp-split">
            <div>
              <div className="lp-mono lp-reveal">The board slide</div>
              <h2 className="lp-reveal">
                The plan already knows how the quarter went. <em>The slide just says it.</em>
              </h2>
              <p className="lp-lead lp-reveal">Every strategic goal, the initiatives behind it and how far along each one is, with the finished work marked. Built from the plan you keep anyway.</p>
              <ul className="lp-points lp-reveal">
                <li>Show or hide the money before you share it.</li>
                <li>Copy it as an image and paste it straight into PowerPoint.</li>
                <li>Pick the period: a quarter, a half, or the whole year ahead.</li>
              </ul>
            </div>
            <div className="lp-reveal">
              <div className="lp-stage">
                <MockSlide />
              </div>
              <div className="lp-mono lp-caption">Example data</div>
            </div>
          </div>
        </section>

        <section id="principles" className="lp-section">
          <div className="lp-wrap">
            <div className="lp-mono lp-reveal">How it holds up</div>
            <h2 className="lp-reveal">
              Made for the person who has to <em>answer for the plan.</em>
            </h2>
            <div className="lp-three lp-reveal">
              {PRINCIPLES.map((p, i) => (
                <div key={p.title}>
                  <span className="lp-mono">0{i + 1}</span>
                  <h3>{p.title}</h3>
                  <p>{p.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section lp-finale">
          <div className="lp-wrap">
            <div className="lp-mono lp-reveal">Destination</div>
            <h2 className="lp-reveal">
              The next board meeting is already <em>in the calendar.</em>
            </h2>
            <div className="lp-finale-cta lp-reveal">
              <Link to="/request-access" className="lp-btn" data-waypoint>
                Sign up <Arrow />
              </Link>
              <Link to="/login" className="lp-btn lp-btn--ghost" data-waypoint>
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-mono">
          <span>© {year} Waystrider</span>
          <span>waystrider.com</span>
        </div>
      </footer>
    </div>
  );
}

const STOPS = [
  { title: "Gather", where: "Ideas & brainstorm", body: "Brainstorm boards, ideas and votes. The good suggestion from the hallway gets written down before it's forgotten." },
  { title: "Choose", where: "Prioritise", body: "Score value against effort and fit with strategy, then commit to Now, Next and Later where everyone can see it." },
  { title: "Schedule", where: "Gantt & resources", body: "Dependencies, the critical path, saved baselines and lab bookings. The clash shows up in March, not in June." },
  { title: "Report", where: "Board summary", body: "A summary that's current every time you open it, and a one-page update you can copy straight into the deck." },
];

const PRINCIPLES = [
  { title: "Strategy that traces down", body: "Every initiative hangs off a goal. Pull on a goal and you see exactly what's moving it, and what isn't." },
  { title: "Capacity you can't wish away", body: "People, allocations and lab time sit next to the schedule, so over-commitment shows up before it ships late." },
  { title: "One workspace per team", body: "Invite people as owners, admins, editors or viewers. Board members can look around without touching anything." },
];

export function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MockSlide() {
  const goals = [
    { name: "Modernise the core platform", pct: 64, inits: [{ name: "Retire the legacy billing system", done: true }, { name: "Move reporting to the new stack", pct: 58 }] },
    { name: "Automate sample intake", pct: 90, inits: [{ name: "Barcode scanning at reception", done: true }, { name: "Instrument data import", pct: 80 }] },
    { name: "Launch the customer portal", pct: 35, inits: [{ name: "Portal beta with three customers", pct: 35 }] },
  ];
  return (
    <div className="lp-slide" aria-label="Example board update slide">
      <div className="lp-slide-head">
        <span className="t">Board update</span>
        <span className="m">Q4 · Oct–Dec</span>
      </div>
      <div className="lp-slide-body">
        <div className="lp-slide-status">
          <div className="k">PLAN STATUS</div>
          <div className="v">On track</div>
          <div className="bars">
            <i />
            <i />
            <i />
          </div>
          <p>5 of 6 active initiatives on track. 2 finished this quarter.</p>
        </div>
        <div>
          {goals.map((g) => (
            <div className="lp-goal" key={g.name}>
              <div className="lp-goal-h">
                <span className="name">{g.name}</span>
                <span className="lp-bar">
                  <i style={{ width: `${g.pct}%` }} />
                </span>
                <span className="lp-pct">{g.pct}%</span>
              </div>
              {g.inits.map((it) => (
                <div className="lp-init" key={it.name}>
                  <span className="name">{it.name}</span>
                  {"done" in it ? (
                    <span className="done">DONE</span>
                  ) : (
                    <>
                      <span className="lp-bar">
                        <i style={{ width: `${it.pct}%` }} />
                      </span>
                      <span className="lp-pct">{it.pct}%</span>
                    </>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Contours({ paths }: { paths: { d: string; idx: boolean }[] }) {
  return (
    <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
      {paths.map((p, i) => (
        <path key={i} d={p.d} className={p.idx ? "idx" : undefined} />
      ))}
    </svg>
  );
}

/** Topographic contour rings around a few "hills", drawn once from a fixed seed so the map never changes. */
export function contourPaths() {
  let seed = 20260127;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const hills = [
    { x: 1190, y: 320, rings: 16, gap: 30 },
    { x: 260, y: 860, rings: 12, gap: 34 },
    { x: 1500, y: 980, rings: 9, gap: 38 },
    { x: 560, y: 120, rings: 7, gap: 28 },
  ];
  const out: { d: string; idx: boolean }[] = [];
  for (const hill of hills) {
    const ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
    const amp = [0.1 + rnd() * 0.08, 0.05 + rnd() * 0.05, 0.025 + rnd() * 0.02];
    for (let k = 1; k <= hill.rings; k++) {
      const r = hill.gap * k + 8;
      const pts: [number, number][] = [];
      const n = 72;
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        const wob = 1 + amp[0] * Math.sin(2 * t + ph[0] + k * 0.16) + amp[1] * Math.sin(3 * t + ph[1] - k * 0.11) + amp[2] * Math.sin(7 * t + ph[2] + k * 0.31);
        pts.push([hill.x + Math.cos(t) * r * wob * 1.35, hill.y + Math.sin(t) * r * wob]);
      }
      out.push({ d: smoothClosed(pts), idx: k % 5 === 0 });
    }
  }
  return out;
}

/** Closed Catmull-Rom spline through the points, as cubic Béziers. */
function smoothClosed(p: [number, number][]) {
  const n = p.length;
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n];
    const p1 = p[i];
    const p2 = p[(i + 1) % n];
    const p3 = p[(i + 2) % n];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}
