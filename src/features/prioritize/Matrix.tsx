import { useState } from "react";
import type { EnrichedInitiative } from "@shared/derive";
import type { scoreItem } from "@shared/scoring";
import type { Scorecard } from "@shared/types";
import { useInitiativeDrawer } from "@/lib/hooks";
import { money, plural } from "@/lib/format";

type RowT = { ini: EnrichedInitiative; score: ReturnType<typeof scoreItem> | null };
type Box = { x: number; y: number; w: number; h: number };

function median(xs: number[]) {
  if (!xs.length) return 50;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function Matrix({ rows, card }: { rows: RowT[]; card: Scorecard }) {
  const drawer = useInitiativeDrawer();
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = 580;
  const P = { l: 64, r: 64, t: 52, b: 52 };
  const scored = rows.filter((r) => r.score && (r.score.value > 0 || r.score.effort > 0));
  const unscored = rows.length - scored.length;
  const maxBudget = Math.max(1, ...scored.map((r) => r.ini.budget));
  const rad = (b: number) => 7 + Math.sqrt(b / maxBudget) * 24;

  // Fit axes to this portfolio (with padding) so the spread is readable; split quadrants at the medians.
  const vals = scored.map((r) => r.score!.value);
  const effs = scored.map((r) => r.score!.effort);
  const dom = (xs: number[]): [number, number] => {
    if (!xs.length) return [0, 100];
    const lo = Math.max(0, Math.min(...xs) - 12);
    const hi = Math.min(100, Math.max(...xs) + 12);
    return hi - lo < 30 ? [Math.max(0, lo - 10), Math.min(100, hi + 10)] : [lo, hi];
  };
  const [x0, x1] = dom(effs);
  const [y0, y1] = dom(vals);
  const x = (v: number) => P.l + ((v - x0) / (x1 - x0 || 1)) * (W - P.l - P.r);
  const y = (v: number) => H - P.b - ((v - y0) / (y1 - y0 || 1)) * (H - P.t - P.b);
  const mx = median(effs);
  const my = median(vals);

  const bubbles = [...scored]
    .sort((a, b) => b.ini.budget - a.ini.budget)
    .map(({ ini, score }) => ({ ini, score: score!, cx0: x(score!.effort), cy0: y(score!.value), r: rad(ini.budget) }));

  // Greedy label placement: biggest bubbles first; try right, left, then below; skip if it would collide.
  const circles: Box[] = bubbles.map((b) => ({ x: b.cx0 - b.r, y: b.cy0 - b.r, w: 2 * b.r, h: 2 * b.r }));
  const taken: Box[] = [];
  const labels = new Map<number, { x: number; y: number; anchor: "start" | "middle" | "end"; text: string }>();
  bubbles.forEach(({ ini, cx0, cy0, r }, idx) => {
    const text = ini.title.length > 30 ? ini.title.slice(0, 29) + "…" : ini.title;
    const w = text.length * 6.4;
    const opts: { box: Box; lx: number; ly: number; anchor: "start" | "middle" | "end" }[] = [
      { box: { x: cx0 + r + 4, y: cy0 - 8, w, h: 16 }, lx: cx0 + r + 4, ly: cy0 + 4, anchor: "start" },
      { box: { x: cx0 - r - 4 - w, y: cy0 - 8, w, h: 16 }, lx: cx0 - r - 4, ly: cy0 + 4, anchor: "end" },
      { box: { x: cx0 - w / 2, y: cy0 + r + 2, w, h: 16 }, lx: cx0, ly: cy0 + r + 13, anchor: "middle" },
    ];
    const ok = opts.find((o) => o.box.x > P.l && o.box.x + o.box.w < W - 4 && !taken.some((t) => overlap(o.box, t)) && !circles.some((c, ci) => ci !== idx && overlap(o.box, c)));
    if (ok) {
      taken.push(ok.box);
      labels.set(ini.id, { x: ok.lx, y: ok.ly, anchor: ok.anchor, text });
    }
  });

  const hovered = hover ? bubbles.find((b) => b.ini.id === hover) : null;
  const workstreams = [...new Map(scored.map((r) => [r.ini.workstream?.id ?? 0, r.ini.workstream])).values()];

  return (
    <div>
      <p className="mb-3 max-w-[90ch] text-[13px] text-ink-2">
        Value is the weighted benefit criteria of “{card.name}”; effort is the weighted cost criteria. Bubble size is budget. Quadrants split at this portfolio’s medians, so a “quick win” is
        relative to everything else on the list. {unscored > 0 && `${plural(unscored, "initiative")} not scored yet.`}
      </p>
      <div className="border border-rule bg-surface">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Value versus effort matrix">
          <rect x={x(x0)} y={y(y1)} width={x(mx) - x(x0)} height={y(my) - y(y1)} fill="var(--good-soft)" opacity={0.55} />
          <line x1={x(mx)} x2={x(mx)} y1={y(y0)} y2={y(y1)} stroke="var(--rule-strong)" strokeDasharray="3 4" />
          <line x1={x(x0)} x2={x(x1)} y1={y(my)} y2={y(my)} stroke="var(--rule-strong)" strokeDasharray="3 4" />
          <line x1={x(x0)} x2={x(x1)} y1={y(y0)} y2={y(y0)} stroke="var(--ink-3)" />
          <line x1={x(x0)} x2={x(x0)} y1={y(y0)} y2={y(y1)} stroke="var(--ink-3)" />
          {[
            { t: "Quick wins", xx: x(x0) + 2, yy: P.t - 30, a: "start", top: true },
            { t: "Big bets", xx: W - P.r, yy: P.t - 30, a: "end", top: true },
            { t: "Fill-ins", xx: x(x0) + 2, yy: H - P.b + 30, a: "start", top: false },
            { t: "Money pits", xx: W - P.r, yy: H - P.b + 30, a: "end", top: false },
          ].map((q) => (
            <text key={q.t} x={q.xx} y={q.yy} textAnchor={q.a as "start" | "end"} dominantBaseline={q.top ? "hanging" : "auto"} fontSize={14} fill="var(--ink-3)" fontStyle="italic" fontFamily="var(--font-serif)">
              {q.t}
            </text>
          ))}
          <text x={(x(x0) + x(x1)) / 2} y={H - 14} textAnchor="middle" fontSize={11} fill="var(--ink-3)" letterSpacing="0.08em">
            EFFORT & COST →
          </text>
          <text x={16} y={(y(y0) + y(y1)) / 2} textAnchor="middle" fontSize={11} fill="var(--ink-3)" letterSpacing="0.08em" transform={`rotate(-90 16 ${(y(y0) + y(y1)) / 2})`}>
            VALUE →
          </text>
          {bubbles.map(({ ini, score, cx0, cy0, r }) => {
            const color = ini.workstream?.color ?? "var(--ink-2)";
            const hot = hover === ini.id;
            const lab = labels.get(ini.id);
            return (
              <g key={ini.id} onMouseEnter={() => setHover(ini.id)} onMouseLeave={() => setHover(null)} onClick={() => drawer.open(ini.id)} style={{ cursor: "pointer" }}>
                <circle cx={cx0} cy={cy0} r={r} fill={color} fillOpacity={hot ? 0.45 : 0.18} stroke={color} strokeWidth={hot ? 2 : 1.25} />
                {lab && !hot && (
                  <text x={lab.x} y={lab.y} textAnchor={lab.anchor} fontSize={12} fill="var(--ink-2)">
                    {lab.text}
                  </text>
                )}
                <title>{`${ini.title}. Value ${score.value}, effort ${score.effort}, ${money(ini.budget)}`}</title>
              </g>
            );
          })}
          {hovered &&
            (() => {
              const text = `${hovered.ini.title} · ${money(hovered.ini.budget)}`;
              const w = text.length * 6.8 + 16;
              const left = hovered.cx0 + hovered.r + 6 + w > W ? hovered.cx0 - hovered.r - 6 - w : hovered.cx0 + hovered.r + 6;
              return (
                <g pointerEvents="none">
                  <rect x={left} y={hovered.cy0 - 13} width={w} height={26} rx={3} fill="var(--ink)" />
                  <text x={left + 8} y={hovered.cy0 + 4} fontSize={12} fill="var(--bg)" fontWeight={500}>
                    {text}
                  </text>
                </g>
              );
            })()}
        </svg>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-ink-3">
        {workstreams.map((w) => (
          <span key={w?.id ?? 0} className="flex items-center gap-1.5">
            <span className="h-[9px] w-[9px] rounded-full border" style={{ borderColor: w?.color ?? "var(--ink-2)", background: `color-mix(in oklab, ${w?.color ?? "var(--ink-2)"} 25%, transparent)` }} />
            {w?.name ?? "No workstream"}
          </span>
        ))}
        <span>Bubble size = budget · hover for detail · click to open</span>
      </div>
    </div>
  );
}
