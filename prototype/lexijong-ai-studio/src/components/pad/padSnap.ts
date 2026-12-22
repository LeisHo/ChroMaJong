/**
 * Snapping of the Sketchpad: what is moved or resized lines up with the edges and centers of the things around it, and keeps an even gap next to them.
 * Pure geometry in pad coordinates; the caller passes how close counts (in pad units), so it feels the same at every zoom level.
 */
import { boundsOf, chainOf, groupRects, nameOf, nameRoom, type Doc, type Rect, type Sizes } from './padModel.ts';

/** `top`: room its name takes above it, kept free when something is stacked over it. */
export interface Block extends Rect { top?: number }
export interface Guide { x1: number; y1: number; x2: number; y2: number }
type Axis = 'x' | 'y';
/** The parts of the moving thing that may snap: low edge, center, high edge, or a single point (fits any of the three). */
export type Part = 'lo' | 'mid' | 'hi' | 'pt';
/** The gap things are placed at, wide enough that the wire nubs of neighbours stay apart. */
export const SNAP_GAP = 20;
/** Equal spacing is only offered for gaps up to this size. */
const MAX_GAP = 400;

/** Everything the moving items can line up with: other panels, text boxes, shapes and whole groups in view. Strokes and arrows are not lined up with. */
export function snapTargets(doc: Doc, moving: Set<string>, sizes: Sizes, view: Rect): Block[] {
  const seen = (r: Rect) => r.x < view.x + view.w && r.x + r.w > view.x && r.y < view.y + view.h && r.y + r.h > view.y;
  const busy = new Set(doc.items.filter((i) => moving.has(i.id)).flatMap((i) => chainOf(doc, i.parent)));
  const out: Block[] = [];
  for (const i of doc.items) {
    if (moving.has(i.id) || i.type === 'draw' || i.type === 'arrow') continue;
    const r = boundsOf(i, sizes);
    if (seen(r)) out.push({ ...r, top: i.type === 'tiles' ? nameRoom(nameOf(i), r.w) : 0 });
  }
  for (const [id, r] of groupRects(doc, sizes)) if (!busy.has(id) && seen(r)) out.push({ ...r, top: nameRoom(doc.groups.find((g) => g.id === id)?.name, r.w) });
  return out;
}

const span = (r: Rect, a: Axis) => (a === 'x' ? { lo: r.x, hi: r.x + r.w } : { lo: r.y, hi: r.y + r.h });
/** A line at `at` on the axis, or (for a gap) between two places on it. */
const across = (a: Axis, at: number, from: number, to: number): Guide => (a === 'x' ? { x1: at, y1: from, x2: at, y2: to } : { x1: from, y1: at, x2: to, y2: at });
const along = (a: Axis, from: number, to: number, at: number): Guide => (a === 'x' ? { x1: from, y1: at, x2: to, y2: at } : { x1: at, y1: from, x2: at, y2: to });

/** Every way to line up on one axis: the shift it takes, and the guides that explain it. */
function ways(a: Axis, m: Block, parts: Part[], targets: Block[]): Array<{ d: number; g: Guide[] }> {
  const o: Axis = a === 'x' ? 'y' : 'x';
  const s = span(m, a), c = span(m, o);
  const has = (p: Part) => parts.includes(p);
  const out: Array<{ d: number; g: Guide[] }> = [];
  const row: Array<{ lo: number; hi: number; mid: number }> = [];
  for (const t of targets) {
    const ts = span(t, a), tc = span(t, o);
    const line = (at: number, from: number) => out.push({ d: at - from, g: [across(a, at, Math.min(c.lo, tc.lo), Math.max(c.hi, tc.hi))] });
    const mid = (ts.lo + ts.hi) / 2;
    if (has('lo')) line(ts.lo, s.lo);
    if (has('hi')) line(ts.hi, s.hi);
    if (has('mid')) line(mid, (s.lo + s.hi) / 2);
    if (has('pt')) for (const at of [ts.lo, mid, ts.hi]) line(at, s.lo);
    // Next to each other: they share some height (or width), so the gap between them counts.
    if (c.lo >= tc.hi || c.hi <= tc.lo) continue;
    const at = (Math.max(c.lo, tc.lo) + Math.min(c.hi, tc.hi)) / 2;
    row.push({ ...ts, mid: at });
    const room = (b: Block) => SNAP_GAP + (a === 'y' ? b.top ?? 0 : 0);
    if (has('lo')) out.push({ d: ts.hi + room(m) - s.lo, g: [along(a, ts.hi, ts.hi + room(m), at)] });
    if (has('hi')) out.push({ d: ts.lo - room(t) - s.hi, g: [along(a, ts.lo - room(t), ts.lo, at)] });
  }
  row.sort((p, q) => p.lo - q.lo);
  for (let i = 0; i + 1 < row.length; i++) {
    const p = row[i], q = row[i + 1];
    const gap = q.lo - p.hi;
    if (gap < 1) continue;
    if (gap <= MAX_GAP) {
      const same = along(a, p.hi, q.lo, q.mid);
      if (has('lo')) out.push({ d: q.hi + gap - s.lo, g: [same, along(a, q.hi, q.hi + gap, q.mid)] });
      if (has('hi')) out.push({ d: p.lo - gap - s.hi, g: [same, along(a, p.lo - gap, p.lo, p.mid)] });
    }
    // In the middle between two neighbours.
    const left = (gap - (s.hi - s.lo)) / 2;
    if (has('lo') && has('hi') && left > 0 && left <= MAX_GAP) out.push({ d: p.hi + left - s.lo, g: [along(a, p.hi, p.hi + left, p.mid), along(a, q.lo - left, q.lo, q.mid)] });
  }
  return out;
}

/** The shift that lines the block up (0 when nothing is within `near`), with the guides to draw. `parts` says what may snap on each axis. */
export function snap(m: Block, parts: { x: Part[]; y: Part[] }, targets: Block[], near: number): { dx: number; dy: number; guides: Guide[] } {
  const best = (a: Axis, b: Block) => {
    let d: number | null = null;
    if (parts[a].length) for (const w of ways(a, b, parts[a], targets)) if (Math.abs(w.d) <= near && (d === null || Math.abs(w.d) < Math.abs(d))) d = w.d;
    return d;
  };
  const dx = best('x', m);
  const mx = { ...m, x: m.x + (dx ?? 0) };
  const dy = best('y', mx);
  const at = { ...mx, y: mx.y + (dy ?? 0) };
  const guides: Guide[] = [];
  for (const a of ['x', 'y'] as Axis[]) {
    if ((a === 'x' ? dx : dy) === null) continue;
    for (const w of ways(a, at, parts[a], targets)) if (Math.abs(w.d) < 0.06) guides.push(...w.g);
  }
  return { dx: dx ?? 0, dy: dy ?? 0, guides };
}
