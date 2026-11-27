/**
 * Packs goal cards onto fixed-size 16:9 slides. Every row on a slide has a fixed height, so layout
 * is computed in "units" (one initiative row) rather than measured in the DOM. That keeps the export
 * deterministic: what you see on screen is exactly what gets copied, downloaded or printed.
 */

/** A goal header (title up to two lines + progress line) costs this many row units. */
export const HEADER_UNITS = 3;
/** Space between two goal cards stacked in the same column. */
export const GAP_UNITS = 1;

export interface Block {
  /** Index into the goals array. */
  goal: number;
  /** Initiative rows [from, to) shown in this block. */
  from: number;
  to: number;
  /** True when this block continues a goal from the previous column or slide. */
  cont: boolean;
  /** True when the goal carries on in another block. */
  more: boolean;
  units: number;
}

export interface Slide {
  columns: Block[][];
}

const blockUnits = (rows: number) => HEADER_UNITS + Math.max(1, rows);

/** Split goals into blocks no taller than one column. */
function toBlocks(rowCounts: number[], capacity: number): Block[] {
  const perBlock = Math.max(1, capacity - HEADER_UNITS);
  const out: Block[] = [];
  rowCounts.forEach((n, goal) => {
    if (blockUnits(n) <= capacity) {
      out.push({ goal, from: 0, to: n, cont: false, more: false, units: blockUnits(n) });
      return;
    }
    for (let from = 0; from < n; from += perBlock) {
      const to = Math.min(n, from + perBlock);
      out.push({ goal, from, to, cont: from > 0, more: to < n, units: blockUnits(to - from) });
    }
  });
  return out;
}

const height = (blocks: Block[]) => blocks.reduce((s, b, i) => s + b.units + (i ? GAP_UNITS : 0), 0);

/** Contiguous split of `blocks` into at most `k` columns, minimising the tallest column. */
function balance(blocks: Block[], k: number): Block[][] {
  const n = blocks.length;
  k = Math.min(k, n);
  if (k <= 1) return [blocks];
  // best[j][i]: minimal max height splitting the first i blocks into j columns.
  const best: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity));
  const cut: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let j = 1; j <= k; j++) {
    for (let i = 1; i <= n; i++) {
      for (let p = j - 1; p < i; p++) {
        const v = Math.max(best[j - 1][p], height(blocks.slice(p, i)));
        if (v < best[j][i]) {
          best[j][i] = v;
          cut[j][i] = p;
        }
      }
    }
  }
  const cols: Block[][] = [];
  let i = n;
  for (let j = k; j >= 1; j--) {
    const p = cut[j][i];
    cols.unshift(blocks.slice(p, i));
    i = p;
  }
  return cols.filter((c) => c.length);
}

/**
 * @param rowCounts number of initiative rows per goal, in display order
 * @param columns   columns per slide
 * @param capacity  row units that fit in one column
 */
export function packSlides(rowCounts: number[], columns: number, capacity: number): Slide[] {
  if (!rowCounts.length) return [{ columns: [] }];
  const blocks = toBlocks(rowCounts, capacity);

  // Greedy fill decides which blocks land on which slide…
  const slides: Block[][] = [];
  let slide: Block[] = [];
  let col = 0;
  let used = 0;
  for (const b of blocks) {
    const need = b.units + (used ? GAP_UNITS : 0);
    if (used && used + need > capacity) {
      col++;
      used = 0;
      if (col >= columns) {
        slides.push(slide);
        slide = [];
        col = 0;
      }
    }
    slide.push(b);
    used += b.units + (used ? GAP_UNITS : 0);
  }
  if (slide.length) slides.push(slide);

  // …then each slide's blocks are spread evenly across its columns.
  return slides.map((s) => ({ columns: balance(s, columns) }));
}
