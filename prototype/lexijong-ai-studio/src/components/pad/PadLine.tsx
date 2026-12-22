/**
 * How lines are drawn on the Sketchpad: every line type for every shape, stroke, arrow and wire, and the dropdown to pick one.
 * Dashes are plain dash patterns. A double, wavy or zigzag line is worked out from the path, so it follows any curve.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { r1, type Dash, type LineStyle } from './padModel.ts';

const LINE_TYPES: Array<[Dash, string]> = [['solid', 'Solid'], ['dashed', 'Dashed'], ['longdash', 'Long dash'], ['dotted', 'Dotted'], ['dashdot', 'Dash dot'], ['double', 'Double'], ['wavy', 'Wavy'], ['zigzag', 'Zigzag']];

/** Dash lengths grow with the thickness, so a pattern looks the same at every size and zoom. */
const dashes = (dash: Dash, w: number): string | undefined =>
  dash === 'dashed' ? `${w * 3.5} ${w * 3}` : dash === 'longdash' ? `${w * 9} ${w * 3.5}` : dash === 'dotted' ? `0.01 ${w * 2.4}` : dash === 'dashdot' ? `${w * 4} ${w * 2.8} 0.01 ${w * 2.8}` : undefined;

type Pt = [number, number];
/** A path of M, L, l, C, Q and Z commands (all this page makes) as points. */
function flatten(d: string): { pts: Pt[]; closed: boolean } {
  const pts: Pt[] = [];
  let closed = false;
  for (const m of d.matchAll(/([MLlCQZ])([^MLlCQZ]*)/g)) {
    const n = (m[2].match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
    const [px, py] = pts[pts.length - 1] ?? [0, 0];
    if (m[1] === 'Z') closed = true;
    else if (m[1] === 'l') pts.push([px + n[0], py + n[1]]);
    else if (m[1] === 'M' || m[1] === 'L') pts.push([n[0], n[1]]);
    else {
      // A quadratic curve is the cubic one with these control points.
      const c = m[1] === 'C' ? n : [px + (2 / 3) * (n[0] - px), py + (2 / 3) * (n[1] - py), n[2] + (2 / 3) * (n[0] - n[2]), n[3] + (2 / 3) * (n[1] - n[3]), n[2], n[3]];
      const len = Math.hypot(c[0] - px, c[1] - py) + Math.hypot(c[2] - c[0], c[3] - c[1]) + Math.hypot(c[4] - c[2], c[5] - c[3]);
      const k = Math.max(2, Math.min(48, Math.ceil(len / 8)));
      for (let i = 1; i <= k; i++) {
        const t = i / k, u = 1 - t;
        pts.push([u * u * u * px + 3 * u * u * t * c[0] + 3 * u * t * t * c[2] + t * t * t * c[4], u * u * u * py + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5]]);
      }
    }
  }
  const out = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.01);
  if (closed && out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.01) out.pop();
  return { pts: out, closed };
}
const draw = (pts: Pt[], closed: boolean) => (pts.length ? `M${pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join('L')}${closed ? 'Z' : ''}` : '');

/** The path moved sideways by `by`, with its corners kept sharp. */
function beside(pts: Pt[], closed: boolean, by: number): Pt[] {
  const n = pts.length;
  const normal = (i: number): Pt | null => {
    const a = pts[(i + n) % n], b = pts[(i + 1 + n) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return (!closed && (i < 0 || i >= n - 1)) || !l ? null : [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  };
  return pts.map((p, i) => {
    const a = normal(i - 1) ?? normal(i) ?? [0, 0], b = normal(i) ?? a;
    const x = a[0] + b[0], y = a[1] + b[1], l2 = x * x + y * y;
    // At a corner the offset point lies further out; a very sharp one is cut off instead of shooting away.
    const k = l2 > 0.5 ? 2 / l2 : 1;
    return [p[0] + (l2 > 0.5 ? x : b[0]) * k * by, p[1] + (l2 > 0.5 ? y : b[1]) * k * by];
  });
}

/** A wave or zigzag along the path, with a whole number of half waves, so that it starts and ends on the path itself. */
function wave(pts0: Pt[], closed: boolean, w: number, zig: boolean): Pt[] {
  const pts = closed ? [...pts0, pts0[0]] : pts0;
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = at[at.length - 1];
  const half = 5 + w * 2, high = 2 + w * 1.1;
  let halves = Math.min(2000, Math.max(1, Math.round(len / half)));
  if (closed && halves % 2) halves++;
  const per = zig ? 2 : 6;
  const steps = halves * per;
  const out: Pt[] = [];
  for (let s = 0, i = 1; s <= steps; s++) {
    const l = (s / steps) * len;
    while (i < pts.length - 1 && at[i] < l) i++;
    const a = pts[i - 1], b = pts[i], seg = at[i] - at[i - 1] || 1, t = (l - at[i - 1]) / seg;
    const h = high * Math.sin((s / per) * Math.PI);
    if (zig && s % 2 === 0 && s !== 0 && s !== steps) continue; // only the peaks: the line crosses the path in between by itself
    out.push([a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / seg) * h, a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / seg) * h]);
  }
  if (closed) out.pop();
  return out;
}

/** A path drawn in a line style (opacity is up to the caller), with its fill underneath. */
export const Line = memo(function Line({ d, color, width, dash, fill = 'none' }: { d: string; color: string; width: number; dash: Dash; fill?: string }) {
  const line = { fill: 'none', stroke: color, strokeLinejoin: 'round' as const, strokeLinecap: (dash === 'dashed' || dash === 'longdash' ? 'butt' : 'round') as 'butt' | 'round' };
  if (dash !== 'double' && dash !== 'wavy' && dash !== 'zigzag') return <path data-line={dash} d={d} {...line} fill={fill} strokeWidth={width} strokeDasharray={dashes(dash, width)} />;
  const { pts, closed } = flatten(d);
  const under = fill !== 'none' && <path d={d} fill={fill} />;
  if (pts.length < 2) return <path data-line={dash} d={d} {...line} strokeWidth={width} />;
  if (dash === 'double') {
    const by = 1 + width * 0.8;
    return <>{under}<path data-line={dash} d={draw(beside(pts, closed, by), closed) + draw(beside(pts, closed, -by), closed)} {...line} strokeWidth={Math.max(1, width * 0.7)} /></>;
  }
  return <>{under}<path data-line={dash} d={draw(wave(pts, closed, width, dash === 'zigzag'), closed)} {...line} strokeWidth={width} /></>;
});

/** Outlines of a box and an ellipse as paths. */
export const boxPath = (w: number, h: number) => `M0,0L${w},0L${w},${h}L0,${h}Z`;
export function ellipsePath(w: number, h: number): string {
  const x = w / 2, y = h / 2, kx = x * 0.5523, ky = y * 0.5523;
  return `M${w},${y}C${w},${y + ky} ${x + kx},${h} ${x},${h}C${x - kx},${h} 0,${y + ky} 0,${y}C0,${y - ky} ${x - kx},0 ${x},0C${x + kx},0 ${w},${y - ky} ${w},${y}Z`;
}

const Sample = ({ dash }: { dash: Dash }) => <svg width="64" height="14" aria-hidden><Line d="M4,7L60,7" color="currentColor" width={2} dash={dash} /></svg>;
/** Line type dropdown; every choice shows what it looks like. */
export function LineType({ value, onPick, disabled }: { value: LineStyle['dash']; onPick: (d: Dash) => void; disabled?: boolean }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => { if (!(e.target instanceof Node && root.current?.contains(e.target))) setAt(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null); };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  }, [at]);
  const open = () => {
    if (at) return setAt(null);
    const r = root.current!.getBoundingClientRect();
    const h = LINE_TYPES.length * 26 + 10;
    setAt({ left: Math.max(4, Math.min(r.left, window.innerWidth - 176)), top: r.bottom + h + 4 > window.innerHeight ? Math.max(4, r.top - h - 4) : r.bottom + 4 });
  };
  const name = LINE_TYPES.find(([d]) => d === value)?.[1] ?? value;
  return (
    <span ref={root} className="inline-flex">
      <button type="button" disabled={disabled} aria-label="Line type" aria-haspopup="listbox" aria-expanded={!!at} title={`Line type: ${name}`} onClick={open} className="inline-flex items-center gap-1 rounded border border-white/15 px-1 py-0.5 hover:bg-white/10"><Sample dash={value} /><ChevronDown className="h-3 w-3" /></button>
      {at && (
        <div role="listbox" aria-label="Line types" className="fixed z-50 w-[172px] rounded-lg border border-white/20 bg-[#12392A] p-1 text-xs shadow-2xl" style={at}>
          {LINE_TYPES.map(([d, label]) => <button key={d} type="button" role="option" aria-selected={d === value} onClick={() => { setAt(null); onPick(d); }} className={`flex h-[26px] w-full items-center gap-2 rounded px-1.5 text-left hover:bg-white/10 ${d === value ? 'text-[#F4B942]' : ''}`}><Sample dash={d} /><span>{label}</span></button>)}
        </div>
      )}
    </span>
  );
}
