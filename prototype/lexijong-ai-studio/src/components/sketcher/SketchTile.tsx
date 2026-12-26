import { createContext, Fragment, useContext, useId, type ReactNode } from 'react';
import { MauveTileGlyph, MauveTileView, getGlyphSlots } from '../MauveTileView.tsx';
import type { GlyphSlot } from '../MauveTileView.tsx';
import { COLOR_HEX, FACE_PATTERNS, type ModelTile } from '../../../shared/deckConfig.ts';
import { useTileStyle } from '../../utils/tileStyle.tsx';
import { DEFAULT_ROT3, polySymbol, solidParts } from './solid3d.ts';
import { handleTilePick } from './tilePicker.ts';
import { DEFAULT_RESOLVED, shades3d, getTileLook, lookTouches, resolveBorder, concLines, resolveColor, resolveLook, subscribeTileLook, useTileLook, type ResolvedLook } from './tileLook.ts';

/** Per-tile visual tweaks (shift, scale, spacing, outline and hatch) for the tile being drawn. */
const LookCtx = createContext<ResolvedLook>(DEFAULT_RESOLVED);

/** Moves, scales and spreads the shape slots of a tile by its look. */
function adjustSlots<T extends { cx: number; cy: number; r: number }>(slots: T[], L: ResolvedLook): Array<T & { rot: number; fx: number; fy: number }> {
  return slots.map((s, i) => ({ ...s, cx: 24 + (s.cx - 24) * L.spacing + L.dx, cy: 32 + (s.cy - 32) * L.spacing + L.dy, r: s.r * L.scale, rot: L.rotate + i * L.rotateStep, fx: L.flipX ? -1 : 1, fy: L.flipY ? -1 : 1 }));
}
/** Turns a drawn shape around its own center. */
const rotG = (sl: { cx: number; cy: number; rot?: number; fx?: number; fy?: number }) => {
  const mirror = (sl.fx ?? 1) !== 1 || (sl.fy ?? 1) !== 1 ? `translate(${sl.cx} ${sl.cy}) scale(${sl.fx ?? 1} ${sl.fy ?? 1}) translate(${-sl.cx} ${-sl.cy})` : '';
  const turn = sl.rot ? `rotate(${sl.rot} ${sl.cx} ${sl.cy})` : '';
  return `${turn} ${mirror}`.trim() || undefined;
};

const CREAM = '#FFFDF8';
const COLOR_FILL: Record<string, string> = { ...COLOR_HEX };
// Base colors chosen in the tile look panel replace the deck colors for every tile of that color. Registered before any
// tile subscribes, so the colors are in place when the tiles redraw.
const applyColorLook = () => {
  for (const k of Object.keys(COLOR_FILL)) delete COLOR_FILL[k];
  Object.assign(COLOR_FILL, COLOR_HEX, getTileLook().colors);
};
applyColorLook();
subscribeTileLook(applyColorLook);
/** White tiles get a dark face with white shapes; white specials get a dark symbol; every other color keeps the cream face. */
const WHITE_FACE = '#26302B';
const INK = '#1C1C1C';
const faceOf = (color: string) => (color === 'white' ? WHITE_FACE : CREAM);
const CLASSIC_COLORS = ['red', 'blue', 'yellow'];
const COLOR_STROKE: Record<string, string> = { red: '#DC2626', blue: '#2563EB', yellow: '#CA8A04' };

/** The subborder as inset rings, outermost first: one line of thickness t, or the given list of line colors ('self' = the tile's own color). */
function subShadow(t: number, color: string, lines: string[] | undefined, own: string): string {
  const list = lines?.length ? lines.map((c) => (c === 'self' ? own : c)) : [color];
  return list.map((c, i) => `inset 0 0 0 ${(t * (i + 1)).toFixed(2)}px ${c}`).join(', '); // the first (smallest) ring is on top, the next ones show beyond it
}
/** The added borders as inset rings: each line's thickness is t times its multiplier, and every line sits outside the ones before it (an exact offset of the border). */
function subShadowRes(t: number, res: Array<{ c: string; m: number }>, own: string): string {
  let cum = 0;
  return res.map(({ c, m }) => { cum += t * m; return `inset 0 0 0 ${cum.toFixed(2)}px ${c === 'self' ? own : c}`; }).join(', ');
}
/** Corner radius of each tile size (the rounded-[..px] of SIZE_CLASSES). The subborder's corners are the tile's radius minus the border width, so every line is an exact offset of the one outside it. */
/** Narrowest width of each tile size in px (the depth the fully concentric borders fill is half of it). */
const TILE_MIN_W: Record<string, number> = { dict: 24, xs: 32, sm: 40, rack: 48, md: 48, lg: 64, xl: 80 };
const TILE_RADIUS: Record<string, number> = { dict: 5, xs: 6, sm: 7, rack: 9, md: 9, lg: 11, xl: 13 };
const SIZE_CLASSES: Record<string, string> = {
  dict: 'w-6 h-[30px] rounded-[5px]',
  xs: 'w-8 h-10 sm:w-9 sm:h-11 rounded-[6px]',
  sm: 'w-10 h-13 sm:w-11 sm:h-14 rounded-[7px]',
  rack: 'w-12 h-[62px] sm:w-[58px] sm:h-[76px] rounded-[9px]',
  md: 'w-12 h-[64px] sm:w-[58px] sm:h-[76px] rounded-[9px]',
  lg: 'w-16 h-[84px] rounded-[11px]',
  xl: 'w-20 h-[104px] rounded-[13px]',
};

const polygon = (n: number, rot = -90, r = 1): string =>
  Array.from({ length: n }, (_x, i) => {
    const a = ((rot + (360 / n) * i) * Math.PI) / 180;
    return `${(Math.cos(a) * r).toFixed(3)},${(Math.sin(a) * r).toFixed(3)}`;
  }).join(' ');
const starPoints = Array.from({ length: 10 }, (_x, i) => {
  const a = ((-90 + 36 * i) * Math.PI) / 180;
  const r = i % 2 === 0 ? 1 : 0.42;
  return `${(Math.cos(a) * r).toFixed(3)},${(Math.sin(a) * r).toFixed(3)}`;
}).join(' ');
const sunPoints = Array.from({ length: 16 }, (_x, i) => {
  const a = ((-90 + 22.5 * i) * Math.PI) / 180;
  const r = i % 2 === 0 ? 1 : 0.53;
  return `${(Math.cos(a) * r).toFixed(3)},${(Math.sin(a) * r).toFixed(3)}`;
}).join(' ');
const swirlPoints = Array.from({ length: 90 }, (_x, i) => {
  const t = i / 89;
  const a = t * 2.4 * Math.PI * 2;
  const r = 0.08 + 0.92 * t;
  return `${(Math.cos(a) * r).toFixed(3)},${(Math.sin(a) * r).toFixed(3)}`;
}).join(' ');
/** One full wavelength, running top to bottom. `trim` shortens both ends (used with square caps so grown offsets keep flat ends). */
const squiggleAt = (trim: number) =>
  Array.from({ length: 61 }, (_x, i) => {
    const t = i / 60;
    const half = 1.045 - trim;
    return `${(0.4 * Math.sin(t * Math.PI * 2)).toFixed(3)},${(-half + 2 * half * t).toFixed(3)}`;
  }).join(' ');
const squigglePoints = squiggleAt(0);
const SQUIGGLE_BASE = 0.4125;
const squigglePointsTrimmed = squiggleAt(SQUIGGLE_BASE / 2);
const PLUS_PATH = 'M-0.216 -0.95 H0.216 V-0.216 H0.95 V0.216 H0.216 V0.95 H-0.216 V0.216 H-0.95 V-0.216 H-0.216 Z';

/** A special symbol drawn in unit space (radius about 1) as a cream silhouette. `bg` is the tile color, used for inner detail lines. */
/** Every symbol except the game's own Clover / Moon / Sun is drawn 25% bigger (for line-based icons that also makes the strokes 25% thicker). */
const ORIGINAL_SYMBOLS = ['clover', 'moon', 'sun'];
/** How a symbol is painted: plain silhouette, silhouette grown by s (outward offset), or only the band of depth s along its edge (for inward offsets). */
type Mode = { kind: 'plain' } | { kind: 'grow'; s: number } | { kind: 'inner'; s: number };
const PLAIN: Mode = { kind: 'plain' };
const scaleMode = (m: Mode, k: number): Mode => (m.kind === 'plain' ? m : { ...m, s: m.s * k });
const fillProps = (m: Mode, ink: string) =>
  m.kind === 'plain'
    ? ({ fill: ink, stroke: 'none' } as const)
    : m.kind === 'grow'
      ? ({ fill: ink, stroke: ink, strokeWidth: 2 * m.s, strokeLinejoin: 'round' } as const)
      : ({ fill: 'none', stroke: ink, strokeWidth: 2 * m.s, strokeLinejoin: 'round' } as const);
/** Stroke width of a line-type symbol: grows by 2s outward, shrinks by 2s inward (0 = nothing left). `k` is a scale applied around the stroke. */
const lineWidth = (base: number, m: Mode, k = 1): number => {
  const w = m.kind === 'plain' ? base * k : m.kind === 'grow' ? base * k + 2 * m.s : base * k - 2 * m.s;
  return Math.max(0, w) / k;
};
/** Symbols that are drawn as a stroked line (everything else is a filled silhouette). */
const LINE_TYPE = ['swirl', 'squiggle', 'check', 'line_h', 'line_v', 'line_v_long', 'line_d1_long', 'line_d1', 'line_d2'];
/** A straight, flat-ended line. Offsets go around the short ends too: grown lines extend by s, inner bands shrink by s from each end. */
function Seg({ x0, y0, x1, y1, base, mode, ink }: { x0: number; y0: number; x1: number; y1: number; base: number; mode: Mode; ink: string }): ReactNode {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  let trim = 0;
  let cap: 'butt' | 'square' = 'butt';
  if (mode.kind === 'grow') {
    trim = base / 2; // square caps add base/2 + s, so the flat end moves out by exactly s
    cap = 'square';
  } else if (mode.kind === 'inner') {
    trim = mode.s;
  }
  const width = lineWidth(base, mode);
  if (width <= 0 || len - 2 * trim <= 0) return null;
  return (
    <path
      d={`M${x0 + ux * trim} ${y0 + uy * trim} L${x1 - ux * trim} ${y1 - uy * trim}`}
      stroke={ink}
      strokeWidth={width}
      strokeLinecap={cap}
      fill="none"
    />
  );
}

/**
 * The three flat parts of the 3D shapes (index 0 = lightest, 1 = middle, 2 = darkest). The light comes from the top right.
 * Sphere parts are drawn upright and turned 45 degrees when drawn, so the light bands run from top right to bottom left.
 */
const SPH = { x: 0.73, y: 0.26, R: 0.775, b: 1.25 };
const PARTS_3D: Record<string, string> = {
  'cube:0': 'M0 -0.8 L0.69 -0.4 L0 0 L-0.69 -0.4 Z',
  'cube:1': 'M0.69 -0.4 L0.69 0.4 L0 0.8 L0 0 Z',
  'cube:2': 'M-0.69 -0.4 L0 0 L0 0.8 L-0.69 0.4 Z',
  'pyramid:0': 'M0.05 0.22 L0 -0.8 L0.78 0.6 Z',
  'pyramid:1': 'M0.05 0.22 L0.78 0.6 L-0.78 0.6 Z',
  'pyramid:2': 'M0.05 0.22 L-0.78 0.6 L0 -0.8 Z',
  'sphere:0': `M${-SPH.x} ${-SPH.y} A${SPH.R} ${SPH.R} 0 0 1 ${SPH.x} ${-SPH.y} A${SPH.b} ${SPH.b} 0 0 1 ${-SPH.x} ${-SPH.y} Z`,
  'sphere:1': `M${-SPH.x} ${-SPH.y} A${SPH.b} ${SPH.b} 0 0 0 ${SPH.x} ${-SPH.y} A${SPH.R} ${SPH.R} 0 0 1 ${SPH.x} ${SPH.y} A${SPH.b} ${SPH.b} 0 0 1 ${-SPH.x} ${SPH.y} A${SPH.R} ${SPH.R} 0 0 1 ${-SPH.x} ${-SPH.y} Z`,
  'sphere:2': `M${-SPH.x} ${SPH.y} A${SPH.b} ${SPH.b} 0 0 0 ${SPH.x} ${SPH.y} A${SPH.R} ${SPH.R} 0 0 1 ${-SPH.x} ${SPH.y} Z`,
};

/** Add a signed offset (symbol units; + grows, - shrinks) to a mode. */
const offsetMode = (m: Mode, d: number): Mode => {
  if (!d) return m;
  const cur = m.kind === 'plain' ? 0 : m.kind === 'grow' ? m.s : -m.s;
  const t = cur + d;
  return Math.abs(t) < 1e-9 ? PLAIN : t > 0 ? { kind: 'grow', s: t } : { kind: 'inner', s: -t };
};
function SymbolUnit({ wt = 0, ...props }: { symbol: string; bg: string; ink?: string; mode?: Mode; solid?: boolean; wt?: number }): ReactNode {
  const orig = ORIGINAL_SYMBOLS.includes(props.symbol);
  const withW = wt ? offsetMode(props.mode ?? PLAIN, wt) : props.mode;
  const inner = <SymbolShape {...props} mode={orig ? withW : scaleMode(withW ?? PLAIN, 1 / 1.25)} />;
  return orig ? inner : <g transform="scale(1.25)">{inner}</g>;
}

function SymbolShape({ symbol, bg, ink = CREAM, mode = PLAIN, solid = false }: { symbol: string; bg: string; ink?: string; mode?: Mode; solid?: boolean }): ReactNode {
  const f = fillProps(mode, ink);
  switch (symbol) {
    case 'clover': {
      // The game's own Clover (same leaves, hub and stem as MauveTileView), drawn in the tile's 16.5-unit space.
      const K = 16.5;
      const g = fillProps(scaleMode(mode, K), ink);
      const hub = -2.2;
      const leaf = `M 0 ${hub} C -6.8 ${hub - 4.8}, -8.4 ${hub - 13.6}, -2.6 ${hub - 14.4} C -0.8 ${hub - 14.7}, 0 ${hub - 12.6}, 0 ${hub - 11.2} C 0 ${hub - 12.6}, 0.8 ${hub - 14.7}, 2.6 ${hub - 14.4} C 8.4 ${hub - 13.6}, 6.8 ${hub - 4.8}, 0 ${hub} Z`;
      const sw = mode.kind === 'plain' ? 2.7 : mode.kind === 'grow' ? 2.7 + 2 * mode.s * K : Math.max(0, 2.7 - 2 * mode.s * K);
      return (
        <g transform={`scale(${1 / K})`}>
          {[45, 135, 225, 315].map((deg) => (
            <path key={deg} d={leaf} transform={`rotate(${deg} 0 ${hub})`} {...g} />
          ))}
          <circle cx={0} cy={hub} r={2.2} {...g} />
          {sw > 0 && <path d={`M 0 ${hub + 1.5} Q -0.5 11 3.4 16.2`} fill="none" stroke={ink} strokeWidth={sw} strokeLinecap="round" />}
        </g>
      );
    }
    case 'fullface':
      return <rect x={-1} y={-1.3} width={2} height={2.6} {...f} />;
    case 'checker':
      return <g {...f}><rect x={-1} y={-1.3} width={1} height={1.3} /><rect x={0} y={0} width={1} height={1.3} /></g>;
    case 'chevron':
      return <polyline points="-1,-0.9 0,-0.3 1,-0.9 1,-0.1 0,0.5 -1,-0.1" {...f} />;
    case 'dots':
      return <g {...f}><circle cx={-0.4} cy={-0.5} r={0.5} /><circle cx={0.6} cy={0.1} r={0.35} /><circle cx={-0.3} cy={0.75} r={0.25} /></g>;
    case 'scribble':
      return <polyline points="-1,-0.8 0.9,-0.5 -0.9,-0.1 0.9,0.3 -0.8,0.6 0.8,0.9" fill="none" stroke={ink} strokeWidth={0.18} strokeLinecap="round" strokeLinejoin="round" />;
    case 'moon':
      return <path d="M0.3 -0.95 A1 1 0 1 0 0.3 0.95 A0.78 0.78 0 1 1 0.3 -0.95 Z" {...f} />;
    case 'sun':
      return <polygon points={sunPoints} {...f} />;
    case 'star':
      return <polygon points={starPoints} {...f} />;
    case 'heart':
      return <path d="M0 0.9 C-0.6 0.55 -1.3 0.1 -1.3 -0.4 C-1.3 -0.85 -0.95 -0.95 -0.65 -0.95 C-0.3 -0.95 -0.08 -0.75 0 -0.55 C0.08 -0.75 0.3 -0.95 0.65 -0.95 C0.95 -0.95 1.3 -0.85 1.3 -0.4 C1.3 0.1 0.6 0.55 0 0.9 Z" {...f} />;
    case 'swirl':
      return <polyline points={swirlPoints} transform="scale(1.15)" fill="none" stroke={ink} strokeWidth={lineWidth(0.1495, mode, 1.15)} strokeLinecap="round" strokeLinejoin="round" />;
    case 'squiggle':
      return <polyline points={mode.kind === 'grow' ? squigglePointsTrimmed : mode.kind === 'inner' ? squiggleAt(mode.s) : squigglePoints} fill="none" stroke={ink} strokeWidth={lineWidth(SQUIGGLE_BASE, mode)} strokeLinecap={mode.kind === 'grow' ? 'square' : 'butt'} strokeLinejoin="round" />;
    case 'plus':
      return <path d={PLUS_PATH} {...f} />;
    case 'cross':
      return <path d={PLUS_PATH} transform="rotate(45)" {...f} />;
    case 'semicircle':
      return <path d="M-1 0.5 A1 1 0 0 1 1 0.5 Z" transform="rotate(45)" {...f} />;
    case 'circle_small':
      // Half the size of the regular circle (the regular circle is 0.775 in these units).
      return <circle r={0.42625} {...f} />;
    case 'circle_quarter':
      // A quarter of the regular circle (same radius, 0.775), pivot at the circle's centre.
      return <path d="M0 0 L0 -0.775 A0.775 0.775 0 0 1 0.775 0 Z" transform="translate(-0.3875 0.3875)" {...f} />;
    case 'circle_half':
      // Half of the regular circle (same radius, 0.775), flat side left, centred in the box.
      return <path d="M0 -0.775 A0.775 0.775 0 0 1 0 0.775 Z" transform="translate(-0.3875 0)" {...f} />;
    case 'circle_three_quarter':
      return <path d="M0 0 L0.775 0 A0.775 0.775 0 1 1 0 -0.775 Z" {...f} />;
    case 'square_large': {
      // The regular square (half-side 0.69 here) made 15% bigger.
      const h = 0.69 * 1.15 * (solid ? 1.1 : 1); // solid fill: another 10% bigger
      return <rect x={-h} y={-h} width={2 * h} height={2 * h} {...f} />;
    }
    case 'bolt':
      return <polygon points="0.2,-1 -0.6,0.15 -0.1,0.15 -0.3,1 0.6,-0.25 0.08,-0.25 0.5,-1" {...f} />;
    case 'exclaim':
      return (
        <g {...f}>
          <rect x={-0.24} y={-0.95} width={0.48} height={1.3} rx={0.24} />
          <circle cx={0} cy={0.72} r={0.264} />
        </g>
      );
    case 'jewel':
      return <polygon points="-0.55,-0.85 0.55,-0.85 1,-0.25 0,0.95 -1,-0.25" {...f} />;
    case 'check':
      return <polyline points="-0.9,0.05 -0.3,0.65 0.95,-0.7" fill="none" stroke={ink} strokeWidth={lineWidth(0.36, mode)} strokeLinecap="round" strokeLinejoin="round" />;
    case 'dog':
      // Simple side-profile dog: body, head with snout and ear, two legs, tail.
      return (
        <g {...fillProps(scaleMode(mode, 1 / 1.2), ink)} transform="scale(1.2) translate(-0.08 0.05)">
          <rect x={-0.7} y={-0.25} width={1.35} height={0.6} rx={0.28} />
          <circle cx={0.62} cy={-0.42} r={0.34} />
          <polygon points="0.8,-0.42 1.12,-0.3 0.82,-0.1" />
          <polygon points="0.4,-0.7 0.58,-0.96 0.72,-0.64" />
          <rect x={-0.55} y={0.2} width={0.24} height={0.65} rx={0.08} />
          <rect x={0.3} y={0.2} width={0.24} height={0.65} rx={0.08} />
          <path d="M-0.62 -0.02 L-0.96 -0.42" stroke={ink} strokeWidth={lineWidth(0.2, mode, 1.2)} strokeLinecap="round" fill="none" />
        </g>
      );
    case 'circle':
      return <circle r={0.775} {...f} />;
    case 'triangle':
      return <polygon points="0,-0.9 0.85,0.6 -0.85,0.6" {...f} />;
    case 'square':
      return <rect x={-0.69} y={-0.69} width={1.38} height={1.38} {...f} />;
    case 'hexagon':
      return <polygon points={polygon(6, 0)} {...f} />;
    case 'pentagon':
      return <polygon points={polygon(5)} {...f} />;
    case 'octagon':
      return <polygon points={polygon(8, -22.5)} {...f} />;
    case 'line_h':
      return <Seg x0={-1} y0={0} x1={1} y1={0} base={0.408} mode={mode} ink={ink} />;
    case 'line_v':
      return <Seg x0={0} y0={-1} x1={0} y1={1} base={0.408} mode={mode} ink={ink} />;
    case 'line_d1_long':
      // The bottom-left to top-right line: 50% longer then 10% shorter than the base diagonal; stroke 10% thicker; turned 10 degrees counterclockwise.
      return (
        <g transform="rotate(-10)">
          <Seg x0={-1.0935} y0={1.0935} x1={1.0935} y1={-1.0935} base={0.408 * 1.1} mode={mode} ink={ink} />
        </g>
      );
    case 'line_v_long':
      // 50% longer than the vertical line, stroke 10% thicker.
      return <Seg x0={0} y0={-1.5} x1={0} y1={1.5} base={0.408 * 1.1} mode={mode} ink={ink} />;
    case 'line_d1':
      return <Seg x0={-0.9} y0={0.9} x1={0.9} y1={-0.9} base={0.408 * 1.05} mode={mode} ink={ink} />;
    case 'line_d2':
      return <Seg x0={-0.9} y0={-0.9} x1={0.9} y1={0.9} base={0.408 * 1.05} mode={mode} ink={ink} />;
    case 'cube':
    case 'sphere':
    case 'pyramid':
      // Icon form: the three parts in three strengths of one ink.
      return (
        <g>
          {[1, 0.7, 0.45].map((o, i) => (
            <g key={i} opacity={o}>
              <SymbolShape symbol={`${symbol}:${i}`} bg={bg} ink={ink} mode={mode} />
            </g>
          ))}
        </g>
      );
    default: {
      if (symbol.startsWith('poly:')) {
        const pf = mode.kind === 'plain' ? ({ fill: ink, stroke: ink, strokeWidth: 0.03, strokeLinejoin: 'round' } as const) : f;
        return <polygon points={symbol.slice(5)} {...pf} />;
      }
      const part = PARTS_3D[symbol];
      if (part) {
        const pf = mode.kind === 'plain' ? ({ fill: ink, stroke: ink, strokeWidth: 0.03, strokeLinejoin: 'round' } as const) : f;
        return <path d={part} transform={symbol.startsWith('sphere') ? 'rotate(45)' : undefined} {...pf} />;
      }
      return <circle r={0.8} {...f} />;
    }
  }
}

/** Icon only (no tile): used by pickers. */
export function SymbolIcon({ symbol, className = 'w-7 h-7', bg = '#2563EB' }: { symbol: string; className?: string; bg?: string }) {
  return (
    <svg viewBox="-1.2 -1.2 2.4 2.4" className={className} aria-hidden="true">
      <rect x={-1.2} y={-1.2} width={2.4} height={2.4} rx={0.35} fill={bg} />
      <g transform="scale(0.78)">
        <SymbolUnit symbol={symbol} bg={bg} ink={bg.toUpperCase() === '#FFFFFF' ? INK : CREAM} />
      </g>
    </svg>
  );
}

/** Icon for a standard shape (circle, triangle, square). */
export function ShapeIcon({ shape, className = 'w-7 h-7', color = '#2563EB' }: { shape: string; className?: string; color?: string }) {
  return (
    <svg viewBox="-1.2 -1.2 2.4 2.4" className={className} aria-hidden="true">
      <rect x={-1.2} y={-1.2} width={2.4} height={2.4} rx={0.35} fill={color.toUpperCase() === '#FFFFFF' ? WHITE_FACE : CREAM} />
      {shape === 'circle' && <circle r={0.75} fill={color} />}
      {shape === 'triangle' && <polygon points="0,-0.85 0.8,0.55 -0.8,0.55" fill={color} />}
      {shape === 'square' && <rect x={-0.65} y={-0.65} width={1.3} height={1.3} fill={color} />}
    </svg>
  );
}

interface Slot {
  cx: number;
  cy: number;
  r: number;
}
/** Scales a whole pattern about the tile centre (24, 32). */
const scaleSlots = (slots: Slot[], f: number): Slot[] =>
  slots.map((s) => ({ cx: 24 + (s.cx - 24) * f, cy: 32 + (s.cy - 32) * f, r: s.r * f }));

function slotsFor(n: number): Slot[] {
  if (n === 1) return [{ cx: 24, cy: 32, r: 15 }];
  // 2-shape patterns are 15% larger, 3-shape patterns 25% larger.
  if (n === 2) return scaleSlots([{ cx: 24, cy: 19.5, r: 9 }, { cx: 24, cy: 44.5, r: 9 }], 1.15);
  // 3 shapes: another 20% larger (x1.5 of the base), gaps between shapes reduced to fit.
  if (n === 3) return [{ cx: 24, cy: 22, r: 11.7 }, { cx: 12.1, cy: 42, r: 11.7 }, { cx: 35.9, cy: 42, r: 11.7 }];
  if (n === 4) return [{ cx: 14, cy: 21, r: 8 }, { cx: 34, cy: 21, r: 8 }, { cx: 14, cy: 43, r: 8 }, { cx: 34, cy: 43, r: 8 }];
  if (n === 5) return [{ cx: 14, cy: 16, r: 7.4 }, { cx: 34, cy: 16, r: 7.4 }, { cx: 24, cy: 32, r: 7.4 }, { cx: 14, cy: 48, r: 7.4 }, { cx: 34, cy: 48, r: 7.4 }];
  if (n === 6) return [14, 34].flatMap((cx) => [15, 32, 49].map((cy) => ({ cx, cy, r: 7 })));
  const cols = 3;
  const rows = Math.ceil(n / cols);
  const r = Math.min(6, 24 / rows);
  return Array.from({ length: n }, (_x, i) => ({ cx: 10 + (i % cols) * 14, cy: 32 + ((Math.floor(i / cols) - (rows - 1) / 2) * 52) / Math.max(rows, 1) , r }));
}

/** Hatch lines cover the whole shape: diagonals y = -x + c, evenly spaced in tile units whatever the shape size. */
const HATCH_PITCH = 6 * 1.15; // spacing between hatch lines (+15%)
const HATCH_WIDTH = 3.6 * 0.75; // hatch lines are 25% thinner (the edge line keeps its width)
function hatchLines(r: number, pitchMul = 1): number[] {
  const step = (HATCH_PITCH * pitchMul * Math.SQRT2) / r;
  const out: number[] = [];
  for (let c = -2.1; c <= 2.1; c += step) out.push(c);
  return out;
}

function ShapeAt({ shape, slot, fillMode, color, hatchId, styleB = false }: { shape: string; slot: Slot; fillMode: string; color: string; hatchId: string; styleB?: boolean }) {
  const L = useContext(LookCtx);
  const face = L.shapeColor ?? faceOf(color);
  const stroke = L.lineColor ?? COLOR_FILL[color] ?? color;
  const fill = L.shapeColor ?? COLOR_FILL[color] ?? color;
  const ww = (L.weight ?? 0) / slot.r; // weight: offset of the outline (tile units -> shape units)
  const body = (props: Record<string, unknown>) => {
    if (shape === 'circle') return <circle r={Math.max(0.05, 0.92 + ww)} {...props} />;
    if (shape === 'triangle') {
      const g = Math.max(0.05, 1 + 2 * ww);
      return <polygon points={`0,${-g} ${0.9 * g},${0.55 * g} ${-0.9 * g},${0.55 * g}`} {...props} />;
    }
    const h = Math.max(0.05, 0.82 + ww);
    return <rect x={-h} y={-h} width={h * 2} height={h * 2} {...props} />;
  };
  // Outline: 2x thicker border (interior stays white). Border of hatched shapes keeps the normal width.
  const sw = (BORDER_WIDTH * L.outline) / slot.r;
  const swOutlineTile = 5.85 * L.outline;
  const kIn = Math.max(0.3, 1 - swOutlineTile / 2 / (0.85 * slot.r));
  const swOutline = swOutlineTile / (slot.r * kIn);
  if (styleB && fillMode === 'outlined') {
    return (
      <g transform={`translate(${slot.cx} ${slot.cy}) scale(${slot.r})`}>{body({ fill: L.shapeColor ?? SHAPE_WHITE })}</g>
    );
  }
  if (styleB && fillMode === 'hatched') {
    const rings: ReactNode[] = [];
    const base = shape === 'circle' ? 0.92 : shape === 'triangle' ? 1 : 0.82;
    for (let k = -10; k < 40; k++) {
      if ((k < 0 && !L.hatchOut) || (k > 0 && !L.hatchIn)) continue;
      const rs = ringSpec(k, L.outline, L.hatchW, L.hatchPitch);
      const off = (rs.edge + rs.width / 2) / slot.r;
      const sz = shape === 'triangle' ? base - 2 * off : base - off;
      if (sz <= 0.05) break;
      const p = { fill: 'none', stroke, strokeWidth: rs.width / slot.r, strokeLinejoin: 'miter' as const, strokeMiterlimit: 10 };
      rings.push(
        shape === 'circle' ? <circle key={k} r={sz} {...p} /> :
        shape === 'triangle' ? <polygon key={k} points={`0,${-sz} ${0.9 * sz},${0.55 * sz} ${-0.9 * sz},${0.55 * sz}`} {...p} /> :
        <rect key={k} x={-sz} y={-sz} width={sz * 2} height={sz * 2} {...p} />
      );
    }
    return <g transform={`translate(${slot.cx} ${slot.cy}) scale(${slot.r})`}>{rings}</g>;
  }
  return (
    <g transform={`translate(${slot.cx} ${slot.cy}) scale(${slot.r})`}>
      {fillMode === 'filled' && body({ fill })}
      {fillMode === 'outlined' && (
        <g transform={`scale(${kIn})`}>{body({ fill: face, stroke, strokeWidth: swOutline })}</g>
      )}
      {fillMode === 'hatched' && (
        <>
          {body({ fill: face })}
          <clipPath id={`${hatchId}${Math.round(slot.cx * 10)}${Math.round(slot.cy * 10)}`}>{body({})}</clipPath>
          <g clipPath={`url(#${hatchId}${Math.round(slot.cx * 10)}${Math.round(slot.cy * 10)})`}>
            {hatchLines(slot.r, L.hatchPitch).map((c, i) => (
              <path key={i} d={`M-2 ${c + 2} L2 ${c - 2}`} stroke={stroke} strokeWidth={(HATCH_WIDTH * L.hatchW) / slot.r} fill="none" />
            ))}
          </g>
          {body({ fill: 'none', stroke, strokeWidth: sw })}
        </>
      )}
    </g>
  );
}

const SQRT3_HALF = Math.sqrt(3) / 2;
/** Style B: ring stroke = outline thickness - 10%. */
const RING_WIDTH_B = 5.85 * 0.9 * 0.75; // ordinary rings: 25% thinner
const RING_EDGE_B = 5.85 * 0.9 * 1.25 * 1.15 * 1.1; // the ring on the shape's edge keeps its thickness
/** Clear gap between rings = today's hatch gap (pitch 6 - line 3.6). */
/** Pitch between rings: the previous pitch (thickness + 2.4) made 15% larger. */
const RING_PITCH_B = (5.85 * 0.9 * 0.75 + 2.4) * 1.15;
const RING_GAP_B = RING_PITCH_B - RING_WIDTH_B;
/** Ring k (k < 0 outside the shape, 0 on its edge, k > 0 inside): distance of its outer edge from the shape edge, and its width (tile units). */
function ringSpec(k: number, edgeScale = 1, wMul = 1, pMul = 1, centered = true): { edge: number; width: number } {
  const edgeW = RING_EDGE_B * edgeScale;
  const w = RING_WIDTH_B * wMul;
  const pitch = RING_PITCH_B * pMul;
  const gap = Math.max(0.3, pitch - w);
  if (!centered) {
    if (k < 0) return { edge: k * (w + gap), width: w };
    if (k === 0) return { edge: 0, width: edgeW };
    return { edge: edgeW + gap + (k - 1) * (w + gap), width: w };
  }
  // The edge line is centred on the shape's outline; the rings are offsets of that thick line's inner and outer boundaries.
  if (k < 0) return { edge: k * (w + gap) - edgeW / 2, width: w };
  if (k === 0) return { edge: -edgeW / 2, width: edgeW };
  return { edge: edgeW / 2 + gap + (k - 1) * (w + gap), width: w };
}
const SHAPE_WHITE = '#FFFFFF';
const OUTLINE_WIDTH = 5.85;
const BORDER_WIDTH = 3.25 * 1.15 * 1.1; // hatch edge line, 25% thicker than before (2.6)

/**
 * Outline / hatched shapes for 1-3 shapes per tile. They use the very same slots, rotations and outer
 * sizes as the solid tiles in the game (MauveTileView), so every fill style lines up. The stroke is drawn
 * inside the outer edge, so thicker lines never grow the shape.
 */
function BasicShape({ shape, slot, fillMode, color, clipId, styleB = false }: { shape: string; slot: GlyphSlot; fillMode: string; color: string; clipId: string; styleB?: boolean }) {
  const L = useContext(LookCtx);
  const stroke = L.lineColor ?? COLOR_FILL[color] ?? color; // exactly the solid-fill color
  const face = L.shapeColor ?? faceOf(color);
  const { cx, cy, r, angle } = slot;
  const wgt = L.weight ?? 0;
  const geom = (inset0: number, props: Record<string, unknown>) => {
    const inset = inset0 - wgt; // weight = offset of the outline, out (+) or in (-)
    if (shape === 'circle') return <circle cx={cx} cy={cy} r={Math.max(0.5, r + 1.6 - inset)} {...props} />;
    if (shape === 'square') {
      const half = Math.max(0.5, r * 0.9 + 1.6 - inset);
      return <rect x={cx - half} y={cy - half} width={half * 2} height={half * 2} {...props} />;
    }
    const R = Math.max(1, r + 3.2 - 2 * inset);
    const pts = `${cx},${cy - R} ${cx - R * SQRT3_HALF},${cy + R / 2} ${cx + R * SQRT3_HALF},${cy + R / 2}`;
    return <polygon points={pts} transform={angle ? `rotate(${angle} ${cx} ${cy})` : undefined} strokeLinejoin="miter" strokeMiterlimit={10} {...props} />;
  };
  if (fillMode === 'filled') return geom(0, { fill: L.shapeColor ?? COLOR_FILL[color] ?? color });
  if (styleB && fillMode === 'outlined') return geom(0, { fill: L.shapeColor ?? SHAPE_WHITE });
  if (styleB && fillMode === 'hatched') {
    // Concentric copies of the shape outline: outward until past the tile edges, inward until nothing is left.
    const size = (inset0: number, inset = inset0 - wgt) => (shape === 'circle' ? r + 1.6 - inset : shape === 'square' ? r * 0.9 + 1.6 - inset : (r + 3.2 - 2 * inset) / 2);
    const rings: ReactNode[] = [];
    for (let k = -10; k < 40; k++) {
      if ((k < 0 && !L.hatchOut) || (k > 0 && !L.hatchIn)) continue;
      const rs = ringSpec(k, L.outline, L.hatchW, L.hatchPitch);
      const inset = rs.edge + rs.width / 2;
      if (size(inset) <= 0.6) break;
      rings.push(<g key={k}>{geom(inset, { fill: 'none', stroke, strokeWidth: rs.width })}</g>);
    }
    return <>{rings}</>;
  }
  if (fillMode === 'outlined') {
    return geom((OUTLINE_WIDTH * L.outline) / 2, { fill: face, stroke, strokeWidth: OUTLINE_WIDTH * L.outline });
  }
  const step = HATCH_PITCH * L.hatchPitch * Math.SQRT2;
  const lines: number[] = [];
  for (let c = -40; c <= 40; c += step) lines.push(c);
  return (
    <>
      {geom(0, { fill: face })}
      <clipPath id={clipId}>{geom(0, {})}</clipPath>
      <g clipPath={`url(#${clipId})`}>
        {lines.map((c, i) => (
          <path key={i} d={`M${cx - 30} ${cy + c + 30} L${cx + 30} ${cy + c - 30}`} stroke={stroke} strokeWidth={HATCH_WIDTH * L.hatchW} fill="none" />
        ))}
      </g>
      {geom((BORDER_WIDTH * L.outline) / 2, { fill: 'none', stroke, strokeWidth: BORDER_WIDTH * L.outline })}
    </>
  );
}

/**
 * A symbol (star, heart, ...) used as a regular shape with an outline or hatch fill. Drawn in the symbol's unit
 * space; thicknesses are given in tile units and divided by the unit scale. Offsets are true round offsets: the
 * symbol is stroked with round joins (outward) or masked by itself (inward), never approximated with filters.
 */
/** An outlined 3D shape with only its outer outline: the parts are painted solid inside a mask of the whole shape shrunk by the edge width. */
function Outer3D({ sl, parts, cols, face, ink, uid, depth, shaded, single = true, cell }: { sl: { cx: number; cy: number; r: number; rot?: number; fx?: number; fy?: number }; parts: Array<{ sym: string; shade: number }>; cols: string[]; face: string; ink: string; uid: string; depth: number; shaded: boolean; single?: boolean; cell?: string }) {
  const scale = sl.r * 0.95;
  const wedges = backdropWedges(parts, cols);
  const sphere = parts.some((p) => p.sym.startsWith('sphere'));
  const edges = boundaryEdges(parts);
  // The backdrop fills the tile (or, with several shapes on a tile, a box around this one).
  const clip = single || cell ? { x: -1.53, y: -2.04, w: 51.06, h: 68.08 } : { x: sl.cx - sl.r * 1.5, y: sl.cy - sl.r * 1.5, w: sl.r * 3, h: sl.r * 3 };
  return (
    <>
      <clipPath id={`${uid}c`}>{cell ? <polygon points={cell} /> : <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />}</clipPath>
      <g clipPath={`url(#${uid}c)`}>
        <g transform={`translate(${sl.cx} ${sl.cy}) rotate(${sl.rot ?? 0}) scale(${scale * (sl.fx ?? 1)} ${scale * (sl.fy ?? 1)})`}>
          {sphere ? <SphereBackdrop cols={cols} uid={uid} /> : wedges.map((w, i) => <polygon key={i} points={w.pts} fill={w.color} />)}
        </g>
      </g>
      <g transform={`translate(${sl.cx} ${sl.cy}) rotate(${sl.rot ?? 0}) scale(${scale * (sl.fx ?? 1)} ${scale * (sl.fy ?? 1)})`}>
        {/* The shape's face is the silhouette shrunk by the edge width (exact: the boundary is stroked out of a mask), so the edge ring takes the color of its region. */}
        <mask id={`${uid}m`} maskUnits="userSpaceOnUse" x={-4} y={-4} width={8} height={8}>
          {parts.map((p, i) => <SymbolUnit key={i} symbol={p.sym} bg="#fff" ink="#fff" solid />)}
          {sphere ? <circle r={0.775 * 1.25} fill="none" stroke="#000" strokeWidth={(2 * depth) / scale} /> : edges.all.map((e, i) => <line key={i} x1={e[0]} y1={e[1]} x2={e[2]} y2={e[3]} stroke="#000" strokeWidth={(2 * depth) / scale} strokeLinecap="round" />)}
        </mask>
        <g mask={`url(#${uid}m)`}>{parts.map((p, i) => <SymbolUnit key={i} symbol={p.sym} bg={face} ink={shaded ? cols[p.shade] : face} solid />)}</g>
      </g>
    </>
  );
}

/**
 * The space around a 3D shape in Fill mode: split where the shape's inner edge lines meet (extended outward), each region in the color of the nearest edge.
 * Returns polygons in symbol units, far larger than the tile (the caller clips them).
 */
function backdropWedges(parts: Array<{ sym: string; shade: number }>, cols: string[]): Array<{ pts: string; color: string }> {
  const FAR = 30;
  const polys = parts.map((pt) => (pt.sym.startsWith('poly:') ? pt.sym.slice(5).split(' ').map((c) => c.split(',').map((v) => Number(v) * 1.25) as [number, number]) : null));
  const whole = [[-FAR, -FAR], [FAR, -FAR], [FAR, FAR], [-FAR, FAR]].map((q) => q.join(',')).join(' ');
  if (parts.length === 0) return [];
  if (parts.every((pt) => pt.sym.startsWith('sphere'))) {
    // A sphere has no straight edges: three even sectors, the lightest toward the light (top right), the darkest opposite.
    const sec = (shade: number, from: number) => {
      const pts = ['0,0'];
      for (let k = 0; k <= 8; k++) { const ang = ((from + (k * 120) / 8) * Math.PI) / 180; pts.push(`${(Math.cos(ang) * FAR).toFixed(3)},${(Math.sin(ang) * FAR).toFixed(3)}`); }
      return { pts: pts.join(' '), color: cols[shade] };
    };
    return [sec(0, -105), sec(1, 15), sec(2, 135)];
  }
  if (parts.length === 1 || polys.some((q) => !q)) return [{ pts: whole, color: cols[parts[parts.length > 1 ? 1 : 0].shade] ?? cols[1] }];
  const P = polys as Array<Array<[number, number]>>;
  const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
  // Two faces can share a shade (the pyramid's lower two): give three regions three colors, lightest toward the top right.
  const colorOf = (i: number) => {
    if (parts.length === 3 && new Set(parts.map((x) => x.shade)).size < 3) {
      const rank = P.map((q, k) => [k, (q.reduce((a, v) => a + v[0], 0) - q.reduce((a, v) => a + v[1], 0)) / q.length] as [number, number]).sort((x, y) => y[1] - x[1]).map((x) => x[0]);
      return cols[rank.indexOf(i)];
    }
    return cols[parts[i].shade];
  };
  const cen = P.map((q) => [q.reduce((a, v) => a + v[0], 0) / q.length, q.reduce((a, v) => a + v[1], 0) / q.length] as [number, number]);
  const wedgePts = (c: [number, number], a1: number, delta: number, dir: number) => {
    const out = [c];
    const n = Math.max(2, Math.ceil(Math.abs(delta) / (Math.PI / 12)));
    for (let k = 0; k <= n; k++) { const a = a1 + dir * Math.abs(delta) * (k / n); out.push([c[0] + Math.cos(a) * FAR, c[1] + Math.sin(a) * FAR] as [number, number]); }
    return out.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(' ');
  };
  // A corner shared by every part (the cube's and pyramid's front corner): one wedge per part.
  const common = P[0].find((v) => P.every((q) => q.some((w) => near(v, w))));
  if (common && parts.length >= 3) {
    return P.map((q, i) => {
      const k = q.findIndex((w) => near(w, common));
      const prev = q[(k + q.length - 1) % q.length];
      const next = q[(k + 1) % q.length];
      const a1 = Math.atan2(prev[1] - common[1], prev[0] - common[0]);
      const a2 = Math.atan2(next[1] - common[1], next[0] - common[0]);
      const ac = Math.atan2(cen[i][1] - common[1], cen[i][0] - common[0]);
      const ccw = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const dCcw = ccw(a2 - a1);
      const inCcw = ccw(ac - a1) <= dCcw;
      return { pts: wedgePts(common, a1, inCcw ? dCcw : 2 * Math.PI - dCcw, inCcw ? 1 : -1), color: colorOf(i) };
    });
  }
  // Two parts sharing an edge: split by the line through that edge.
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
    for (let a = 0; a < P[i].length; a++) {
      const e0 = P[i][a], e1 = P[i][(a + 1) % P[i].length];
      const hit = P[j].some((w, b) => near(w, e1) && near(P[j][(b + 1) % P[j].length], e0));
      if (!hit) continue;
      const dx = e1[0] - e0[0], dy = e1[1] - e0[1], len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const half = (side: number) => [[e0[0] - ux * FAR, e0[1] - uy * FAR], [e1[0] + ux * FAR, e1[1] + uy * FAR], [e1[0] + ux * FAR + side * nx * FAR, e1[1] + uy * FAR + side * ny * FAR], [e0[0] - ux * FAR + side * nx * FAR, e0[1] - uy * FAR + side * ny * FAR]].map((q) => q.map((v) => v.toFixed(3)).join(',')).join(' ');
      const side = ((cen[i][0] - e0[0]) * nx + (cen[i][1] - e0[1]) * ny) >= 0 ? 1 : -1;
      return [{ pts: half(side), color: cols[parts[i].shade] }, { pts: half(-side), color: cols[parts[j].shade] }];
    }
  }
  return [{ pts: whole, color: cols[parts[0].shade] }];
}

/**
 * The space around a sphere in Fill / Hatch: three sections. The solid sphere is three bands (light, middle, dark) meeting along two
 * arcs of radius SPH_B (the very arcs sphere:0 / sphere:1 / sphere:2 draw). Each arc is continued smoothly past both of its ends
 * (its curvature fades to a straight line, so it never turns back or closes), out beyond the tile. The tile is split into the dark
 * side of the lower arc, the light side of the upper arc, and the middle between them. Drawn in the sphere's own frame (turned 45 degrees).
 */
export const SPH_X = 0.73 * 1.25;
export const SPH_Y = 0.26 * 1.25;
const SPH_B = 1.25 * 1.25;
export const SPH_H = Math.sqrt(SPH_B * SPH_B - SPH_X * SPH_X);
/** One of the two dividing curves as a polyline from far left to far right. cy = the circle's center height; the arc runs through (-SPH_X, chordY) and (SPH_X, chordY). */
/**
 * How much of the arc's own curvature the continued curves keep where they leave the sphere (1 = the same curvature as at the outline,
 * fading out; 0 = straight on along the tangent). One number to change.
 */
export const SPH_BEND = 0.35;
/** Distance (symbol units) over which the kept curvature fades to a straight line. */
const SPH_FADE = 1.5;
export function sphereCurve(cy: number, bend = SPH_BEND, fade = SPH_FADE): Array<[number, number]> {
  const arc: Array<[number, number]> = [];
  const t0 = Math.atan2(SPH_H, SPH_X); // right end, about 54 degrees
  for (let k = 0; k <= 24; k++) {
    const th = Math.PI - t0 - (k / 24) * (Math.PI - 2 * t0); // from the left end (126 degrees) to the right end (54 degrees)
    arc.push([SPH_B * Math.cos(th), cy + SPH_B * Math.sin(th)]);
  }
  // Right branch: leave the right end along the circle, the curvature fading linearly to zero, until far outside the tile.
  const right: Array<[number, number]> = [];
  let [x, y] = arc[arc.length - 1];
  let psi = Math.atan2(-Math.cos(t0), Math.sin(t0));
  const L = fade;
  const ds = 0.1;
  for (let s = 0; s < 40; s += ds) {
    const kappa = Number.isFinite(L) ? (s < L ? ((bend / SPH_B) * (1 - s / L)) : 0) : bend / SPH_B;
    psi -= kappa * ds;
    x += Math.cos(psi) * ds;
    y += Math.sin(psi) * ds;
    right.push([x, y]);
  }
  const left = right.map(([px, py]) => [-px, py] as [number, number]).reverse();
  return [...left, ...arc, ...right];
}
const SPH_LOWER = sphereCurve(SPH_Y - SPH_H); // dark | middle
const SPH_UPPER = sphereCurve(-SPH_Y - SPH_H); // middle | light
const polyStr = (pts: Array<[number, number]>) => pts.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(' ');
const SPH_DARK = polyStr([...SPH_LOWER, [80, SPH_LOWER[SPH_LOWER.length - 1][1]], [80, 80], [-80, 80], [-80, SPH_LOWER[0][1]]]);
const SPH_LIGHT = polyStr([...SPH_UPPER, [80, SPH_UPPER[SPH_UPPER.length - 1][1]], [80, -80], [-80, -80], [-80, SPH_UPPER[0][1]]]);
function SphereBackdrop({ cols }: { cols: string[]; uid?: string }) {
  return (
    <g transform="rotate(45)">
      <rect x={-80} y={-80} width={160} height={160} fill={cols[1]} />
      <polygon points={SPH_DARK} fill={cols[2]} />
      <polygon points={SPH_LIGHT} fill={cols[0]} />
    </g>
  );
}

/** Outer boundary edges of the visible parts of a 3D shape (an edge shared by two parts is inside the shape, not on its boundary). */
function boundaryEdges(parts: Array<{ sym: string }>): { all: Array<[number, number, number, number]>; per: Array<Array<[number, number, number, number]>> } {
  const key = (a: number[], b: number[]) => {
    const p = a.map((v) => v.toFixed(3)).join(',');
    const q = b.map((v) => v.toFixed(3)).join(',');
    return p < q ? `${p}|${q}` : `${q}|${p}`;
  };
  const edgesOf = parts.map((pt) => {
    if (!pt.sym.startsWith('poly:')) return [] as Array<[number[], number[]]>;
    const pts = pt.sym.slice(5).split(' ').map((c) => c.split(',').map(Number));
    return pts.map((a, i) => [a, pts[(i + 1) % pts.length]] as [number[], number[]]);
  });
  const count = new Map<string, number>();
  for (const es of edgesOf) for (const [a, b] of es) count.set(key(a, b), (count.get(key(a, b)) ?? 0) + 1);
  // The parts are drawn at scale 1.25 (SymbolUnit), so the edges are given in the same units.
  const per = edgesOf.map((es) => es.filter(([a, b]) => count.get(key(a, b)) === 1).map(([a, b]) => [a[0] * 1.25, a[1] * 1.25, b[0] * 1.25, b[1] * 1.25] as [number, number, number, number]));
  return { all: per.flat(), per };
}

/**
 * A hatched 3D shape: white face and concentric offsets of the whole shape's outer boundary (true round offsets), inside and/or outside.
 * Inside, a ring takes the color of the part it passes through; outside, the color of the part whose boundary it follows.
 */
function Hatch3D({ sl, parts, cols, uid, edgeMul, wMul, pMul, inside, outside, single = true, cell }: { sl: { cx: number; cy: number; r: number; rot?: number; fx?: number; fy?: number }; parts: Array<{ sym: string; shade: number }>; cols: string[]; uid: string; edgeMul: number; wMul: number; pMul: number; inside: boolean; outside: boolean; single?: boolean; cell?: string }) {
  const scale = sl.r * 0.95;
  const sphere = parts.some((p) => p.sym.startsWith('sphere'));
  const { all, per } = boundaryEdges(parts);
  const R = 0.775 * 1.25; // the sphere parts are drawn at scale 1.25
  const wedges = backdropWedges(parts, cols);
  // Rings as distance bands from the boundary, in symbol units: inside (positive) and outside.
  const inBands: Array<{ d0: number; d1: number }> = [];
  for (let k = 0; inside && k < 14; k++) {
    const rs = ringSpec(k, edgeMul, wMul, pMul, false);
    if (rs.edge / scale > 0.95) break;
    inBands.push({ d0: rs.edge / scale, d1: (rs.edge + rs.width) / scale });
  }
  const outBands: Array<{ d0: number; d1: number }> = [];
  // Outside lines keep offsetting until they cover the whole tile (the corners too); with several shapes on a tile, a box around this one.
  const clip = single || cell ? { x: -1.53, y: -2.04, w: 51.06, h: 68.08 } : { x: sl.cx - sl.r * 1.5, y: sl.cy - sl.r * 1.5, w: sl.r * 3, h: sl.r * 3 };
  const reach = Math.max(...[[clip.x, clip.y], [clip.x + clip.w, clip.y], [clip.x, clip.y + clip.h], [clip.x + clip.w, clip.y + clip.h]].map(([x, y]) => Math.hypot(x - sl.cx, y - sl.cy))) / Math.min(scale * Math.abs(sl.fx ?? 1), scale * Math.abs(sl.fy ?? 1)) + 0.5;
  for (let k = -1; outside && k >= -200; k--) {
    const rs = ringSpec(k, edgeMul, wMul, pMul, false);
    const hi = -rs.edge / scale;
    outBands.push({ d0: Math.max(0, hi - rs.width / scale), d1: hi });
    if (hi - rs.width / scale > reach) break;
  }
  const strokes = (edges: Array<[number, number, number, number]>, d: number, c: string, keyp: string) =>
    sphere ? <circle key={keyp} r={R} fill="none" stroke={c} strokeWidth={2 * d} /> : edges.map((e, i) => <line key={`${keyp}${i}`} x1={e[0]} y1={e[1]} x2={e[2]} y2={e[3]} stroke={c} strokeWidth={2 * d} strokeLinecap="round" />);
  const region = (c: string, k: string) => parts.map((p, i) => <SymbolUnit key={`${k}${i}`} symbol={p.sym} bg={c} ink={c} solid />);
  const box = { maskUnits: 'userSpaceOnUse' as const, x: -12, y: -12, width: 24, height: 24 };
  const T = `translate(${sl.cx} ${sl.cy}) rotate(${sl.rot ?? 0}) scale(${scale * (sl.fx ?? 1)} ${scale * (sl.fy ?? 1)})`;
  return (
    <>
      <clipPath id={`${uid}c`}>{cell ? <polygon points={cell} /> : <rect x={clip.x} y={clip.y} width={clip.w} height={clip.h} />}</clipPath>
      <g clipPath={`url(#${uid}c)`}>
        <g transform={T}>
          <defs>
            {outBands.map((b, k) => (
              <mask key={`o${k}`} id={`${uid}o${k}`} {...box}>
                {strokes(all, b.d1, '#fff', 'w')}
                {b.d0 > 0 && strokes(all, b.d0, '#000', 'k')}
                {region('#000', 'u')}
              </mask>
            ))}
          </defs>
          {outBands.map((_b, k) => (
            <g key={`o${k}`} mask={`url(#${uid}o${k})`}>
              {sphere ? <SphereBackdrop cols={cols} uid={`${uid}b${k}`} /> : wedges.map((w, i) => <polygon key={i} points={w.pts} fill={w.color} />)}
            </g>
          ))}
        </g>
      </g>
      <g transform={T}>
        <defs>
          {inBands.map((b, k) => (
            <mask key={`i${k}`} id={`${uid}i${k}`} {...box}>
              {strokes(all, b.d1, '#fff', 'w')}
              {b.d0 > 0 && strokes(all, b.d0, '#000', 'k')}
            </mask>
          ))}
        </defs>
        {inBands.map((_b, k) => (
          <g key={`i${k}`} mask={`url(#${uid}i${k})`}>
            {parts.map((p, i) => <SymbolUnit key={i} symbol={p.sym} bg="#fff" ink={cols[p.shade]} solid />)}
          </g>
        ))}
      </g>
    </>
  );
}

function SymbolStyled({ symbol, slot, fillMode, color, uid, styleB, faceOverride, inkOverride, edgeMul = 1, noOutward = false }: { symbol: string; slot: Slot; fillMode: string; color: string; uid: string; styleB: boolean; faceOverride?: string; inkOverride?: string; edgeMul?: number; noOutward?: boolean }) {
  const L = useContext(LookCtx);
  const wide = useContext(WideCtx);
  const scale = slot.r * 0.95;
  const u = 1 / scale;
  const ink = inkOverride ?? L.lineColor ?? COLOR_FILL[color] ?? color;
  const face = faceOverride ?? L.shapeColor ?? faceOf(color);
  const isLine = LINE_TYPE.includes(symbol);
  // The large square's hatch edge line is 5% thinner than the others'.
  const edgeScale = (symbol === 'square_large' ? 0.95 : 1) * edgeMul;
  // A line is too thin to have an outline or hatching of its own, so outlined / hatched lines are drawn thicker (by LINE_GROW on each side).
  const LINE_GROW = isLine && fillMode !== 'filled' ? (symbol === 'swirl' ? 0.09 : 0.3) : 0;
  // The shape's weight is an offset of its own outline: everything below (edge line, rings, hatch boundary) follows it.
  const wtU = (L.weight ?? 0) * u;
  const widen = (m: Mode): Mode => offsetMode(m, LINE_GROW + wtU);
  const sym = (inkColor: string, mode: Mode = PLAIN) => <SymbolUnit symbol={symbol} bg={face} ink={inkColor} mode={widen(mode)} />;
  /** Paint bands of depth into the symbol (depth 0 = its edge), deepest first for filled symbols, shallowest first for line symbols. */
  const innerBands = (bands: Array<{ lo: number; hi: number; c: string }>) => {
    const list = isLine ? bands : [...bands].reverse();
    return list.map((b, i) => (
      <g key={i}>{isLine ? sym(b.c, { kind: 'inner', s: b.lo * u }) : sym(b.c, { kind: 'inner', s: b.hi * u })}</g>
    ));
  };
  /** Mask of the part of the symbol deeper than `depth` (tile units) from its edge. */
  const deepMask = (id: string, depth: number) => (
    <mask id={id} maskUnits="userSpaceOnUse" x={-4} y={-4} width={8} height={8}>
      {isLine ? sym('#fff', { kind: 'inner', s: depth * u }) : (
        <>
          {sym('#fff')}
          {sym('#000', { kind: 'inner', s: depth * u })}
        </>
      )}
    </mask>
  );
  const symMask = (id: string) => (
    <mask id={id} maskUnits="userSpaceOnUse" x={-4} y={-4} width={8} height={8}>
      {sym('#fff')}
    </mask>
  );
  let body: ReactNode = null;
  if (fillMode === 'outlined' && isLine) {
    // A line is drawn as a fully white stroke (the line itself) with the outline around it, so no base color shows inside it.
    const w = OUTLINE_WIDTH * L.outline * edgeMul * u;
    body = (
      <>
        <SymbolUnit symbol={symbol} bg={face} ink={ink} mode={offsetMode({ kind: 'grow', s: LINE_GROW + w }, wtU)} />
        <SymbolUnit symbol={symbol} bg={face} ink={face} mode={offsetMode({ kind: 'grow', s: LINE_GROW }, wtU)} />
      </>
    );
  } else if (fillMode === 'outlined') {
    // A: coloured silhouette with the face colour inside it, leaving an edge line of OUTLINE_WIDTH.
    body = (
      <>
        {sym(ink)}
        {deepMask(`${uid}d`, OUTLINE_WIDTH * L.outline * edgeMul)}
        <g mask={`url(#${uid}d)`}>
          <rect x={-4} y={-4} width={8} height={8} fill={face} />
        </g>
      </>
    );
  } else if (styleB) {
    // B: concentric rings. Outside the symbol: round offsets by growing the silhouette; inside: bands of depth.
    const edgeB = edgeScale * L.outline;
    const outward: Array<{ hi: number; c: string }> = [];
    const centered = !noOutward;
    // A line is its own edge line: its weight follows the edge line thickness, and the rings are offsets of its two sides.
    const lineCore = isLine && centered;
    const g0 = lineCore ? Math.max(-2 * u, ((edgeB - 1) * RING_EDGE_B * u) / 2) : 0;
    const gm = (v: number): Mode => (v >= 0 ? { kind: 'grow', s: v } : { kind: 'inner', s: -v });
    // (the parts of a 3D shape never overlap: their rings stay inside their own part)
    // The outer rings keep offsetting until they cover the whole tile (corners included), however thin or far apart they are.
    const reach = Math.hypot(Math.max(Math.abs(slot.cx + 1.53), Math.abs(slot.cx - 49.53)), Math.max(Math.abs(slot.cy + 2.04), Math.abs(slot.cy - 66.04))) + 1;
    let kMin = -1;
    while (!noOutward && L.hatchOut && kMin > -60 && -ringSpec(kMin, edgeB, L.hatchW, L.hatchPitch, centered).edge - ringSpec(kMin, edgeB, L.hatchW, L.hatchPitch, centered).width < reach) kMin--;
    for (let k = Math.min(kMin, wide ? -18 : -5); !noOutward && L.hatchOut && k <= -1; k++) {
      const rs = ringSpec(k, edgeB, L.hatchW, L.hatchPitch, centered);
      const hi = -rs.edge - (lineCore ? (RING_EDGE_B * edgeB) / 2 : 0);
      outward.push({ hi, c: ink }, { hi: hi - rs.width, c: face });
    }
    if (centered && !lineCore) outward.push({ hi: (RING_EDGE_B * edgeB) / 2, c: ink });
    const inward: Array<{ lo: number; hi: number; c: string }> = [];
    if (!lineCore) {
      let prev = 0;
      for (let k = 0; k <= (L.hatchIn ? 4 : 0); k++) {
        const rs = ringSpec(k, edgeB, L.hatchW, L.hatchPitch, centered);
        if (rs.edge > prev) inward.push({ lo: prev, hi: rs.edge, c: face });
        inward.push({ lo: Math.max(0, rs.edge), hi: rs.edge + rs.width, c: ink });
        prev = rs.edge + rs.width;
      }
      inward.push({ lo: prev, hi: prev + 30, c: isLine ? ink : face });
    }
    body = (
      <>
        {outward.map((b, i) => (
          <g key={i}>{sym(b.c, gm(g0 + b.hi * u))}</g>
        ))}
        {lineCore ? (
          sym(ink, gm(g0))
        ) : (
          <>
            {sym(face)}
            {symMask(`${uid}m`)}
            <g mask={`url(#${uid}m)`}>{innerBands(inward)}</g>
          </>
        )}
      </>
    );
  } else {
    // A hatch: diagonal lines inside the silhouette plus an edge line of BORDER_WIDTH.
    const step = HATCH_PITCH * L.hatchPitch * Math.SQRT2 * u;
    const lines: number[] = [];
    for (let c = -3; c <= 3; c += step) lines.push(c);
    body = (
      <>
        {sym(ink)}
        {deepMask(`${uid}d`, BORDER_WIDTH * L.outline * edgeScale)}
        <g mask={`url(#${uid}d)`}>
          <rect x={-4} y={-4} width={8} height={8} fill={face} />
          {lines.map((c, i) => (
            <path key={i} d={`M-4 ${c + 4} L4 ${c - 4}`} stroke={ink} strokeWidth={HATCH_WIDTH * L.hatchW * u} fill="none" />
          ))}
        </g>
      </>
    );
  }
  return <g transform={`translate(${slot.cx} ${slot.cy}) scale(${scale})`}>{body}</g>;
}

/** Region of the tile closest to slot `i` (the tile rectangle cut by the bisector with every other slot). */
function cellPolygon(slots: Array<{ cx: number; cy: number }>, i: number): string {
  let poly: Array<[number, number]> = [[-3, -3], [51, -3], [51, 67], [-3, 67]];
  const a = slots[i];
  for (let j = 0; j < slots.length; j++) {
    if (j === i) continue;
    const b = slots[j];
    const nx = b.cx - a.cx;
    const ny = b.cy - a.cy;
    const mid = ((a.cx + b.cx) / 2) * nx + ((a.cy + b.cy) / 2) * ny;
    const inside = (p: [number, number]) => p[0] * nx + p[1] * ny <= mid;
    const out: Array<[number, number]> = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k];
      const q = poly[(k + 1) % poly.length];
      const pi = inside(p);
      const qi = inside(q);
      if (pi) out.push(p);
      if (pi !== qi) {
        const dp = p[0] * nx + p[1] * ny - mid;
        const dq = q[0] * nx + q[1] * ny - mid;
        const t = dp / (dp - dq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
    poly = out;
  }
  return poly.map((p) => p.join(',')).join(' ');
}

const VIEWBOX = '-1.53 -2.04 51.06 68.08';

/** Set while the pattern of a hatched border is drawn: the offset rings run all the way out to the tile edges. */
const WideCtx = createContext(false);
export function SketchGlyph({ tile, lookAs, wide = false, hatchMul }: { tile: ModelTile; lookAs?: string; wide?: boolean; hatchMul?: { w: number; p: number } }) {
  const look = useTileLook();
  const L0 = resolveLook(look, lookAs ? { ...tile, specialFill: lookAs } : tile);
  // A hatched border on an ordinary fill: its own line thickness and spacing sliders scale the rings' hatch lines.
  // A special tile's hatched border rings use only the border's own settings: they never pick up the hatch line thickness, spacing, outline or line color of the
  // regular shape's Hatch fill (so the same border hatch scale looks the same on every special).
  const L = hatchMul
    ? tile.special
      ? { ...L0, hatchW: hatchMul.w, hatchPitch: hatchMul.p, outline: 1, lineColor: undefined }
      : { ...L0, hatchW: L0.hatchW * hatchMul.w, hatchPitch: L0.hatchPitch * hatchMul.p }
    : L0;
  return (
    <LookCtx.Provider value={L}>
      <WideCtx.Provider value={wide}>
        <SketchGlyphInner tile={tile} touched={lookTouches(look, tile)} />
      </WideCtx.Provider>
    </LookCtx.Provider>
  );
}

/** The "Shape outline" of a 3D shape (look.solidOut3d): a line along the shape's own outer edge, in the shape's units, drawn UNDER the shape so it never changes the shape's size. Default color = the darkest shade; white when switched on in Tile look. */
function shapeOutline3d(id3: string, tileColor: string, parts: Array<{ sym: string; shade: number }>, cols: string[]): React.ReactNode {
  const so = getTileLook().solidOut3d?.[`${id3}|${tileColor}`];
  if (!so) return null;
  const col = so.color ?? cols[2];
  return parts.some((q) => q.sym.startsWith('sphere')) ? (
    <circle cx={0} cy={0} r={0.775 * 1.25} fill="none" stroke={col} strokeWidth={so.w * 2} />
  ) : (
    <>{boundaryEdges(parts as never).all.map((e, q) => <line key={q} x1={e[0]} y1={e[1]} x2={e[2]} y2={e[3]} stroke={col} strokeWidth={so.w * 2} strokeLinecap="round" />)}</>
  );
}

/** "Inner lines" of a 3D shape (look.inner3d on, look.innerLine3d[shape|color] = thickness + color): the outline of each part of the solid shape, drawn ON TOP of the tile, so the background, border and shape never change. */
function innerLines3d(id3: string, tileColor: string, parts: Array<{ sym: string; shade: number }>, cols: string[]): React.ReactNode {
  if (!getTileLook().inner3d?.[id3]) return null;
  const il = getTileLook().innerLine3d?.[`${id3}|${tileColor}`];
  const w = (il?.w ?? 0.08) * 2;
  const col = il?.color ?? cols[2];
  if (parts.some((q) => q.sym.startsWith('sphere'))) return <circle cx={0} cy={0} r={0.775 * 1.25} fill="none" stroke={col} strokeWidth={w} />;
  return (
    <>
      {parts.map((q, i) => {
        if (!q.sym.startsWith('poly:')) return null;
        const pts = q.sym.slice(5).split(' ').map((c) => c.split(',').map((v) => Number(v) * 1.25).join(',')).join(' ');
        return <polygon key={i} points={pts} fill="none" stroke={col} strokeWidth={w} strokeLinejoin="round" />;
      })}
    </>
  );
}


/** Seeded random numbers: the patterns below are fixed drawings, identical on every copy, size and reload. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FACE = { x0: -4, y0: -5, x1: 52, y1: 69 };
/** The wide area patterns are drawn on when the shape sliders move, turn or scale them (the face is its middle part; grid lines stay anchored at the face corner). */
const BIG = { x0: -124, y0: -125, x1: 172, y1: 189 };
/** Random dots, no overlap, sizes between min and max and at least `gap` apart. Worked out once per setting, then reused by every tile. */
const dotCache = new Map<string, Array<[number, number, number]>>();
type Dot = [number, number, number];
/**
 * Randomness 0..1 (1 = the random layout, 0 = a square grid of equal circles whose size the size bias picks). In between every random circle
 * is moved and resized part of the way to the grid cell it is matched with (nearest cell first, one circle per cell); circles with no cell shrink
 * away toward 0, cells with no circle grow in from nothing, and any that would touch are shrunk until the spacing holds. Continuous in the slider.
 */
function blendToGrid(base: Dot[], nFace: number, rand: number, gap: number, lo: number, hi: number, bias: number | undefined, ext: boolean): Dot[] {
  const g0 = lo + (hi - lo) * Math.min(1, Math.max(0, bias ?? 0.25));
  const step = 2 * g0 + gap;
  const R = ext ? BIG : FACE;
  const cx0 = (FACE.x0 + FACE.x1) / 2;
  const cy0 = (FACE.y0 + FACE.y1) / 2;
  const cells: Array<[number, number]> = [];
  for (let i = Math.ceil((R.x0 - cx0) / step); cx0 + i * step <= R.x1; i++) for (let j = Math.ceil((R.y0 - cy0) / step); cy0 + j * step <= R.y1; j++) cells.push([cx0 + i * step, cy0 + j * step]);
  const inF = (x: number, y: number) => x >= FACE.x0 && x <= FACE.x1 && y >= FACE.y0 && y <= FACE.y1;
  const used = new Array<boolean>(cells.length).fill(false);
  const match = new Array<number>(base.length).fill(-1);
  // face circles take face cells first, so the face does not depend on the wide area
  for (const stage of [0, 1]) {
    const pairs: Array<[number, number, number]> = [];
    base.forEach(([x, y], i) => {
      if ((stage === 0) !== (i < nFace)) return;
      cells.forEach(([cx, cy], k) => { if ((stage === 0) === inF(cx, cy)) pairs.push([Math.hypot(cx - x, cy - y), i, k]); });
    });
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    for (const [, i, k] of pairs) if (match[i] < 0 && !used[k]) { match[i] = k; used[k] = true; }
  }
  const out: Dot[] = base.map(([x, y, r], i) => {
    const k = match[i];
    if (k < 0) return [x, y, r * rand];
    const [cx, cy] = cells[k];
    return [cx + (x - cx) * rand, cy + (y - cy) * rand, g0 + (r - g0) * rand];
  });
  cells.forEach(([cx, cy], k) => { if (!used[k]) out.push([cx, cy, g0 * (1 - rand)]); });
  // keep the spacing: circles that would touch give way (both shrink, in proportion to their size)
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < out.length; i++) {
      if (out[i][2] <= 0) continue;
      for (let j = i + 1; j < out.length; j++) {
        if (out[j][2] <= 0) continue;
        const d = Math.hypot(out[i][0] - out[j][0], out[i][1] - out[j][1]);
        const need = out[i][2] + out[j][2] + gap;
        if (d >= need) continue;
        const ex = need - d;
        const sum = out[i][2] + out[j][2];
        // shrink within the size range first (never below the smallest size); what still touches is dropped below
        out[i][2] = Math.max(Math.min(lo, out[i][2]), out[i][2] - (ex * out[i][2]) / sum);
        out[j][2] = Math.max(Math.min(lo, out[j][2]), out[j][2] - (ex * out[j][2]) / sum);
      }
    }
  }
  const kept: Dot[] = [];
  for (const d of out) {
    if (d[2] <= 0.05) continue;
    if (kept.every((k) => Math.hypot(k[0] - d[0], k[1] - d[1]) >= k[2] + d[2] + gap - 1e-6)) kept.push(d);
  }
  return kept;
}
/**
 * Fill the gaps (Leis, 12-26): after the layout is made, smaller circles go wherever one fits, never below the smallest size and always with the full spacing.
 * Candidate places are fixed (seeded) and each has its own fixed draw u; a place is used when u < randomness, so fillers come in gradually as randomness goes up
 * (none at 0, the grid stays clean). The face is filled first, the wide area after, so the face does not depend on whether the pattern was moved.
 */
function fillGaps(base: Dot[], gap: number, lo: number, hi: number, rand: number, ext: boolean): Dot[] {
  if (rand <= 0) return base;
  const out = base.map((d) => [...d] as Dot);
  const CELL = 14;
  const grid = new Map<string, number[]>();
  const keyOf = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  out.forEach((d, i) => { const k = keyOf(d[0], d[1]); (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); });
  const reach = Math.ceil((hi * 2 + gap) / CELL) + 1;
  const room = (x: number, y: number): number => {
    let best = Infinity;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let gx = cx - reach; gx <= cx + reach; gx++) for (let gy = cy - reach; gy <= cy + reach; gy++) for (const i of grid.get(`${gx},${gy}`) ?? []) { const d = out[i]; best = Math.min(best, Math.hypot(d[0] - x, d[1] - y) - d[2] - gap); }
    return best;
  };
  const stage = (x0: number, y0: number, x1: number, y1: number, step: number, seed: number, skipFace: boolean) => {
    const r = rng(seed);
    const cands: Array<[number, number, number]> = [];
    for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) {
      const px = x + (r() - 0.5) * step, py = y + (r() - 0.5) * step, u = r();
      if (skipFace && px >= FACE.x0 && px <= FACE.x1 && py >= FACE.y0 && py <= FACE.y1) continue;
      cands.push([px, py, u]);
    }
    for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
    for (const [x, y, u] of cands) {
      if (rand < 1 && u >= rand) continue;
      const fit = room(x, y);
      if (fit < lo) continue;
      const rad = Math.min(hi, fit);
      out.push([x, y, rad]);
      const k = keyOf(x, y); (grid.get(k) ?? grid.set(k, []).get(k)!).push(out.length - 1);
    }
  };
  stage(FACE.x0, FACE.y0, FACE.x1, FACE.y1, Math.max(0.8, lo * 0.7), 4242, false);
  if (ext) stage(BIG.x0, BIG.y0, BIG.x1, BIG.y1, Math.max(1.6, lo), 4243, true);
  return out;
}
function dotLayout(gap: number, min: number, max: number, bias?: number, ext?: boolean, rand?: number): Array<[number, number, number]> {
  const key = `F|${gap}|${min}|${max}|${bias ?? ''}|${ext ? 'x' : ''}|${rand ?? ''}`;
  const hit = dotCache.get(key);
  if (hit) return hit;
  const out = fillGaps(dotLayoutRaw(gap, min, max, bias, ext, rand), gap, Math.min(min, max), Math.max(min, max), rand ?? 1, Boolean(ext));
  if (dotCache.size > 40) dotCache.clear();
  dotCache.set(key, out);
  return out;
}
function dotLayoutRaw(gap: number, min: number, max: number, bias?: number, ext?: boolean, rand?: number): Array<[number, number, number]> {
  if (rand !== undefined && rand < 1) {
    const key = `${gap}|${min}|${max}|${bias ?? ''}|${ext ? 'x' : ''}|r${rand}`;
    const hit = dotCache.get(key);
    if (hit) return hit;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const base = dotLayoutRaw(gap, min, max, bias, ext);
    const nFace = base.filter(([x, y]) => x >= FACE.x0 && x <= FACE.x1 && y >= FACE.y0 && y <= FACE.y1).length;
    // face circles first in the list: reorder so index < nFace means "in the face"
    const sorted = [...base.filter(([x, y]) => x >= FACE.x0 && x <= FACE.x1 && y >= FACE.y0 && y <= FACE.y1), ...base.filter(([x, y]) => !(x >= FACE.x0 && x <= FACE.x1 && y >= FACE.y0 && y <= FACE.y1))];
    const out = blendToGrid(sorted, nFace, Math.max(0, rand), gap, lo, hi, bias, Boolean(ext));
    if (dotCache.size > 30) dotCache.clear();
    dotCache.set(key, out);
    return out;
  }
  const key = `${gap}|${min}|${max}|${bias ?? ''}|${ext ? 'x' : ''}`;
  const hit = dotCache.get(key);
  if (hit) return hit;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const r = rng(20261226);
  const out: Array<[number, number, number]> = [];
  for (let tries = 0; tries < 6000 && out.length < 400; tries++) {
    // Size bias: unset = the first look (product of two draws, average 0.25 of the way from smallest to largest); a set value b makes the
    // average share b (0 = nearly all smallest, 1 = nearly all largest, 0.5 = even). Always two draws, so the positions stay the same.
    const r1 = r();
    const r2 = r();
    const b = bias === undefined ? undefined : Math.min(0.98, Math.max(0.02, bias));
    const t = b === undefined ? r1 * r2 : Math.pow(r1, (1 - b) / b);
    const rad = lo + (hi - lo) * t;
    const x = FACE.x0 + r() * (FACE.x1 - FACE.x0);
    const y = FACE.y0 + r() * (FACE.y1 - FACE.y0);
    if (out.every(([cx, cy, cr]) => Math.hypot(cx - x, cy - y) >= cr + rad + gap)) out.push([x, y, rad]);
  }
  if (ext) {
    // Beyond the face (for a turned, shifted or scaled pattern): more circles on the wide area, never inside the face, so the face keeps the same dots.
    const r2 = rng(20261227);
    const inFace = (x: number, y: number) => x >= FACE.x0 && x <= FACE.x1 && y >= FACE.y0 && y <= FACE.y1;
    const grid = new Map<string, number[]>();
    const cellOf = (x: number, y: number) => `${Math.floor(x / 14)},${Math.floor(y / 14)}`;
    out.forEach(([x, y], i) => { const k = cellOf(x, y); (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); });
    for (let tries = 0; tries < 30000 && out.length < 2500; tries++) {
      const rad = (() => { const a = r2(); const c = r2(); const b2 = bias === undefined ? undefined : Math.min(0.98, Math.max(0.02, bias)); return lo + (hi - lo) * (b2 === undefined ? a * c : Math.pow(a, (1 - b2) / b2)); })();
      const x = BIG.x0 + r2() * (BIG.x1 - BIG.x0);
      const y = BIG.y0 + r2() * (BIG.y1 - BIG.y0);
      if (inFace(x, y)) continue;
      const cx0 = Math.floor(x / 14), cy0 = Math.floor(y / 14), reach = Math.ceil((hi * 2 + gap) / 14);
      let ok = true;
      for (let gx = cx0 - reach; gx <= cx0 + reach && ok; gx++) for (let gy = cy0 - reach; gy <= cy0 + reach && ok; gy++) for (const i of grid.get(`${gx},${gy}`) ?? []) { const [ox, oy, orr] = out[i]; if (Math.hypot(ox - x, oy - y) < orr + rad + gap) { ok = false; break; } }
      if (!ok) continue;
      out.push([x, y, rad]);
      const k = cellOf(x, y); (grid.get(k) ?? grid.set(k, []).get(k)!).push(out.length - 1);
    }
  }
  if (dotCache.size > 20) dotCache.clear();
  dotCache.set(key, out);
  return out;
}
/** One fixed scribble: a long smooth random path over the whole face. */
const scribbleCache = new Map<number, string>();
function scribblePath(): string {
  const hit = scribbleCache.get(0);
  if (hit) return hit;
  const r = rng(77123);
  let x = 6;
  let y = 8;
  let d = `M${x} ${y}`;
  for (let i = 0; i < 110; i++) {
    const nx = Math.min(FACE.x1, Math.max(FACE.x0, x + (r() - 0.5) * 30));
    const ny = Math.min(FACE.y1, Math.max(FACE.y0, y + (r() - 0.5) * 30));
    d += ` Q${(x + (r() - 0.5) * 36).toFixed(1)} ${(y + (r() - 0.5) * 36).toFixed(1)} ${nx.toFixed(1)} ${ny.toFixed(1)}`;
    x = nx;
    y = ny;
  }
  scribbleCache.set(0, d);
  return d;
}
/** The whole-face patterns (Full face, Checkerboard, Scribbles, Random dots, Zigzag chevrons): drawn straight on the tile face in viewbox units; the borders are drawn over them. Colors: c1 filled (default the tile's color), c2 empty (default the face), c3 the lines between (default white). */
function FacePattern({ id, color, ink, bg, big }: { id: string; color: string; ink: string; bg: string; big?: boolean }): ReactNode {
  const P = getTileLook().patterns?.[`${id}|${color}`] ?? {};
  const c1 = P.c1 ?? ink;
  const c2 = P.c2 ?? bg;
  const c3 = P.c3 ?? '#FFFFFF';
  const lw = P.lw ?? 0.4;
  // `big`: the pattern is drawn far beyond the face (the caller moves, turns and scales it and clips it to the face); inside the face it is the same drawing.
  const R = big ? BIG : FACE;
  const W = R.x1 - R.x0;
  const H = R.y1 - R.y0;
  if (id === 'fullface') return <rect x={R.x0} y={R.y0} width={W} height={H} fill={c1} />;
  if (id === 'checker') {
    const s = P.size ?? 8;
    const cells: ReactNode[] = [];
    const lines: ReactNode[] = [];
    for (let j = 0; R.y0 + j * s < R.y1; j++) for (let i = 0; R.x0 + i * s < R.x1; i++) if ((i + j) % 2 === 0) cells.push(<rect key={`${i}-${j}`} x={R.x0 + i * s} y={R.y0 + j * s} width={s} height={s} fill={c1} />);
    if (lw > 0) {
      for (let i = 0; R.x0 + i * s <= R.x1; i++) lines.push(<line key={`v${i}`} x1={R.x0 + i * s} y1={R.y0} x2={R.x0 + i * s} y2={R.y1} stroke={c3} strokeWidth={lw} />);
      for (let j = 0; R.y0 + j * s <= R.y1; j++) lines.push(<line key={`h${j}`} x1={R.x0} y1={R.y0 + j * s} x2={R.x1} y2={R.y0 + j * s} stroke={c3} strokeWidth={lw} />);
    }
    const below = P.lb ?? false;
    return <g><rect x={R.x0} y={R.y0} width={W} height={H} fill={c2} />{below ? <>{lines}{cells}</> : <>{cells}{lines}</>}</g>;
  }
  if (id === 'chevron') {
    const fw = P.fw ?? 7;
    const ew = P.ew ?? 7;
    const per = fw + ew;
    const half = 8.4;
    const amp = 6.3;
    const cos = half / Math.hypot(half, amp);
    const rowsAt = (extra: number, col: string): ReactNode[] => {
      const out: ReactNode[] = [];
      for (let k = 0; R.y0 - amp + k * per < R.y1 + amp; k++) {
        const y0 = R.y0 + k * per;
        let pts = '';
        for (let i = 0; R.x0 - half + i * half < R.x1 + half; i++) pts += `${(R.x0 - half + i * half).toFixed(2)},${(y0 + (i % 2 ? amp : 0)).toFixed(2)} `;
        out.push(<polyline key={k} points={pts} fill="none" stroke={col} strokeWidth={(fw + extra) * cos} strokeLinejoin="miter" strokeMiterlimit={6} />);
      }
      return out;
    };
    const below = P.lb ?? false;
    // Lines above (default): centered on the band edge and drawn over the band; below: the bands are on top, so a line shows only on the empty side.
    return <g><rect x={R.x0} y={R.y0} width={W} height={H} fill={c2} />{lw > 0 && rowsAt(below ? 2 * lw : lw, c3)}{rowsAt(below || lw <= 0 ? 0 : -lw, c1)}</g>;
  }
  if (id === 'scribble') {
    return (
      <g>
        <rect x={R.x0} y={R.y0} width={W} height={H} fill={c2} />
        <path d={scribblePath()} fill="none" stroke={c1} strokeWidth={P.thick ?? 1.6} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    );
  }
  const dots = dotLayout(P.gap ?? 0.8, P.min ?? 1.2, P.max ?? 6, P.bias, big, P.rand);
  // "Spread the third color": about half the circles take it, picked once with a fixed shuffle, so every copy matches.
  const second = P.mix ? mixSet(dots.length) : null;
  return (
    <g>
      <rect x={R.x0} y={R.y0} width={W} height={H} fill={c2} />
      {/* Outline: positive = outward under the circles (circles always on top), negative = an inline inside the circle's own edge. */}
      {!second && lw > 0 && (P.lb ?? true) && dots.map(([cx, cy, cr], i) => <circle key={`o${i}`} cx={cx} cy={cy} r={cr + lw} fill={c3} />)}
      {dots.map(([cx, cy, cr], i) => (
        <circle key={i} cx={cx} cy={cy} r={cr} fill={second ? (second.has(i) ? c3 : c1) : !second && lw < 0 ? c3 : c1} />
      ))}
      {!second && lw > 0 && !(P.lb ?? true) && dots.map(([cx, cy, cr], i) => <circle key={`r${i}`} cx={cx} cy={cy} r={cr + lw / 2} fill="none" stroke={c3} strokeWidth={lw} />)}
      {!second && lw < 0 && dots.map(([cx, cy, cr], i) => (cr + lw > 0 ? <circle key={`n${i}`} cx={cx} cy={cy} r={cr + lw} fill={c1} /> : null))}
    </g>
  );
}
const mixCache = new Map<number, Set<number>>();
function mixSet(n: number): Set<number> {
  const hit = mixCache.get(n);
  if (hit) return hit;
  const r = rng(5150);
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const out = new Set(idx.slice(0, Math.floor(n / 2)));
  if (mixCache.size > 20) mixCache.clear();
  mixCache.set(n, out);
  return out;
}

function SketchGlyphInner({ tile, touched }: { tile: ModelTile; touched: boolean }) {
  const L = useContext(LookCtx);
  const hatchId = useId().replace(/:/g, '');
  const styleB = useTileStyle() === 'b';
  const outlineB = styleB && !tile.special && tile.fill === 'outlined';
  const bg = (tile.special ? getTileLook().colors[`sp:${tile.color}`] : undefined) ?? COLOR_FILL[tile.color] ?? tile.color;
  const id3 = tile.special ?? tile.shape;
  // Outline around a flat shape (Leis 12-26): thickness and color per tile (key shape|color), off by default; the 3D tiles have their own.
  const soKey = `${id3}|${tile.color}`;
  const so = THREE_D.includes(id3) || FACE_PATTERNS.includes(id3) ? undefined : getTileLook().shapeOutline?.[soKey];
  const ow = (node: ReactNode): ReactNode =>
    so && so.w > 0 ? (
      <>
        <defs>
          <filter id={`${hatchId}so`} x="-30%" y="-30%" width="160%" height="160%">
            <feMorphology in="SourceAlpha" operator="dilate" radius={so.w} result="grow" />
            <feFlood floodColor={so.color ?? '#FFFFFF'} result="col" />
            <feComposite in="col" in2="grow" operator="in" result="ring" />
            <feMerge><feMergeNode in="ring" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <g filter={`url(#${hatchId}so)`}>{node}</g>
      </>
    ) : (
      node
    );
  if (THREE_D.includes(id3)) {
    // A 3D shape: three flat parts, each in its own shade of the tile color (light from the top right).
    // "Always show the solid shape": the tile keeps its own Fill / Hatch pattern and the solid shape is laid over it.
    const fmReal = tile.special ? tile.specialFill ?? 'filled' : tile.fill;
    if (fmReal === 'none') return <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true" />;
    const solidOn = Boolean(getTileLook().solid3d?.[id3]) && fmReal !== 'filled';
    const fm = solidOn ? fmReal : getTileLook().solid3d?.[id3] ? 'filled' : fmReal;
    const base = (tile.special ? getTileLook().colors[`sp:${tile.color}`] : undefined) ?? getTileLook().colors[tile.color] ?? COLOR_FILL[tile.color] ?? tile.color;
    const cols = shades3d(base, getTileLook(), `${id3}|${tile.color}`);
    const face3 = faceOf(tile.color);
    // The shape's weight grows (or shrinks) its outline: for a 3D shape it grows the whole shape by that much.
    const sl3 = adjustSlots(tile.special ? [{ cx: 24, cy: 32, r: 15 / 0.95 }] : slotsFor(Math.max(1, tile.count)), L).map((x) => ({ ...x, r: Math.max(1, x.r + (L.weight ?? 0) / 0.95) }));
    const rot = getTileLook().rot3d?.[id3] ?? DEFAULT_ROT3[id3];
    const parts: Array<{ sym: string; shade: number }> =
      id3 === 'sphere' ? [0, 1, 2].map((p) => ({ sym: `sphere:${p}`, shade: p })) : solidParts(id3, rot).map((q) => ({ sym: polySymbol(q.pts), shade: q.shade }));
    return (
      <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true">
        {tile.color === 'white' && <rect x={-24} y={-24} width={96} height={112} fill={WHITE_FACE} />}
        {sl3.map((sl, i) => (
          <Fragment key={i}>
          {fm === 'outlined' ? (
            <Outer3D key={i} sl={sl} parts={parts} cols={cols} face={L.shapeColor ?? face3} ink={base} uid={`${hatchId}o${i}`} depth={OUTLINE_WIDTH * L.outline * 0.4} shaded={Boolean(getTileLook().shaded3d?.[id3])} single={sl3.length === 1} cell={sl3.length > 1 ? cellPolygon(sl3, i) : undefined} />
          ) : fm === 'hatched' ? (
            <Hatch3D key={i} sl={sl} parts={parts} cols={cols} uid={`${hatchId}h${i}`} edgeMul={L.outline * 0.4} wMul={L.hatchW * 0.5} pMul={L.hatchPitch * 0.5} inside={getTileLook().hatchIn3d?.[id3] !== false} outside={getTileLook().hatchOut3d?.[id3] !== false} single={sl3.length === 1} cell={sl3.length > 1 ? cellPolygon(sl3, i) : undefined} />
          ) : fm === 'outlined' ? (
            <g key={i} transform={rotG(sl)}>
              {parts.map((part, p) => (
                <SymbolStyled key={p} symbol={part.sym} slot={sl as Slot} fillMode={fm} color={tile.color} uid={`${hatchId}d${i}${p}`} styleB={styleB} faceOverride={fm === 'outlined' && getTileLook().shaded3d?.[id3] ? cols[part.shade] : face3} inkOverride={fm === 'outlined' ? base : cols[part.shade]} edgeMul={0.4} noOutward />
              ))}
            </g>
          ) : (
            <g key={i} transform={`translate(${sl.cx} ${sl.cy}) rotate(${sl.rot}) scale(${sl.r * 0.95 * ((sl as { fx?: number }).fx ?? 1)} ${sl.r * 0.95 * ((sl as { fy?: number }).fy ?? 1)})`}>
              {/* A Solid tile: the shape outline (if set) goes under the shape, so the shape stays on top and keeps its size */}
              {shapeOutline3d(id3, tile.color, parts, cols)}
              {parts.map((part, p) => (
                <SymbolUnit key={p} symbol={part.sym} bg={face3} ink={cols[part.shade]} solid />
              ))}
            </g>
          )}
          {solidOn && (
            <g transform={`translate(${sl.cx} ${sl.cy}) rotate(${sl.rot}) scale(${sl.r * 0.95 * ((sl as { fx?: number }).fx ?? 1)} ${sl.r * 0.95 * ((sl as { fy?: number }).fy ?? 1)})`}>
              {shapeOutline3d(id3, tile.color, parts, cols)}
              {parts.map((part, p) => (
                <SymbolUnit key={p} symbol={part.sym} bg={face3} ink={cols[part.shade]} solid />
              ))}
            </g>
          )}
          {getTileLook().inner3d?.[id3] && (
            <g transform={`translate(${sl.cx} ${sl.cy}) rotate(${sl.rot}) scale(${sl.r * 0.95 * ((sl as { fx?: number }).fx ?? 1)} ${sl.r * 0.95 * ((sl as { fy?: number }).fy ?? 1)})`}>
              {innerLines3d(id3, tile.color, parts, cols)}
            </g>
          )}
          </Fragment>
        ))}
        {fm === 'outlined' && (resolveBorder(getTileLook(), tile).mul ?? 1) > 0 && (
          // A thin face-colored line between the border and the colored background, so the border never blends into the background sections.
          <rect x={-1.53} y={-2.04} width={51.06} height={68.08} rx={3} fill="none" stroke={face3} strokeWidth={2.4} />
        )}
      </svg>
    );
  }
  if (tile.special && FACE_PATTERNS.includes(tile.special)) {
    const pInk = L.shapeColor ?? getTileLook().colors[`sp:${tile.color}`] ?? COLOR_FILL[tile.color] ?? tile.color;
    return (
      <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true">
        {(() => {
          // The shape sliders move the whole pattern: shift, size (lines and all), rotation around the tile middle, mirror. Drawn wide and clipped to the face.
          const moved = L.dx !== 0 || L.dy !== 0 || L.scale !== 1 || L.rotate !== 0 || L.flipX || L.flipY;
          if (!moved) return <FacePattern id={tile.special} color={tile.color} ink={pInk} bg={faceOf(tile.color)} />;
          const cid = `fp${hatchId}`;
          return (
            <>
              <defs><clipPath id={cid}><rect x={FACE.x0} y={FACE.y0} width={FACE.x1 - FACE.x0} height={FACE.y1 - FACE.y0} /></clipPath></defs>
              <g clipPath={`url(#${cid})`}>
                <g transform={`translate(${24 + L.dx} ${32 + L.dy}) rotate(${L.rotate}) scale(${(L.flipX ? -1 : 1) * L.scale} ${(L.flipY ? -1 : 1) * L.scale}) translate(-24 -32)`}>
                  <FacePattern big id={tile.special} color={tile.color} ink={pInk} bg={faceOf(tile.color)} />
                </g>
              </g>
            </>
          );
        })()}
      </svg>
    );
  }
  if (tile.special && (tile.specialFill === 'outlined' || tile.specialFill === 'hatched')) {
    // A special looks exactly like a regular tile with the same fill and settings (style A: colored lines on the face;
    // style B outline: colored tile with a white symbol).
    const sl = adjustSlots([{ cx: 24, cy: 32, r: 15 / 0.95 }], L)[0] as Slot;
    const spOutB = styleB && tile.specialFill === 'outlined';
    return (
      <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true">
        <rect x={-24} y={-24} width={96} height={112} fill={spOutB ? (tile.color === 'white' ? WHITE_FACE : bg) : faceOf(tile.color)} />
        {ow(spOutB ? (
          <g transform={`translate(${sl.cx} ${sl.cy}) rotate(${(sl as { rot?: number }).rot ?? 0}) scale(${sl.r * 0.95})`}>
            <SymbolUnit symbol={tile.special} bg={bg} ink={L.shapeColor ?? SHAPE_WHITE} wt={(L.weight ?? 0) / (sl.r * 0.95)} />
          </g>
        ) : (
          <g transform={rotG(sl)}>
            <SymbolStyled symbol={tile.special} slot={sl} fillMode={tile.specialFill} color={tile.color} uid={`${hatchId}sp`} styleB={styleB} />
          </g>
        ))}
      </svg>
    );
  }
  if (tile.special) {
    // Fill type "filled": the shape is colored on the tile's face (like a regular filled tile). Outline type: colored tile, white shape.
    const filledSp = tile.specialFill === 'filled';
    const spFace = filledSp ? faceOf(tile.color) : bg;
    const spInk = L.shapeColor ?? (filledSp ? (tile.color === 'white' ? SHAPE_WHITE : COLOR_FILL[tile.color] ?? tile.color) : tile.color === 'white' ? INK : CREAM);
    return (
      <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true">
        <rect x={-24} y={-24} width={96} height={112} fill={spFace} />
        {ow(
        <g transform={`translate(${24 + L.dx} ${32 + L.dy}) rotate(${L.rotate}) scale(${15 * L.scale * (L.flipX ? -1 : 1)} ${15 * L.scale * (L.flipY ? -1 : 1)})`}>
          <SymbolUnit symbol={tile.special} bg={spFace} ink={spInk} wt={(L.weight ?? 0) / (15 * L.scale)} mode={tile.specialFill === 'filled' && LINE_TYPE.includes(tile.special) ? { kind: 'grow', s: tile.special === 'swirl' ? 0.09 : 0.3 } : undefined} />
        </g>
        )}
      </svg>
    );
  }
  const faceRect = outlineB
    ? <rect x={-24} y={-24} width={96} height={112} fill={tile.color === 'white' ? WHITE_FACE : bg} />
    : tile.color === 'white' ? <rect x={-24} y={-24} width={96} height={112} fill={WHITE_FACE} /> : null;
  if (tile.count >= 1 && tile.count <= 3 && ['circle', 'triangle', 'square'].includes(tile.shape) && (tile.fill !== 'filled' || !CLASSIC_COLORS.includes(tile.color) || touched)) {
    const basicSlots = adjustSlots(getGlyphSlots(tile.count as 1 | 2 | 3, tile.shape as never), L);
    return (
      <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true">
        {faceRect}
        {ow(basicSlots.map((sl, i) =>
          styleB && tile.fill === 'hatched' && basicSlots.length > 1 ? (
            <g key={i}>
              <clipPath id={`${hatchId}cell${i}`}>
                <polygon points={cellPolygon(basicSlots, i)} />
              </clipPath>
              <g clipPath={`url(#${hatchId}cell${i})`}>
                <g transform={rotG(sl)}>
                  <BasicShape shape={tile.shape} slot={sl} fillMode={tile.fill} color={tile.color} clipId={`${hatchId}c${i}`} styleB />
                </g>
              </g>
            </g>
          ) : (
            <g key={i} transform={rotG(sl)}>
              <BasicShape shape={tile.shape} slot={sl} fillMode={tile.fill} color={tile.color} clipId={`${hatchId}c${i}`} styleB={styleB} />
            </g>
          )
        ))}
      </svg>
    );
  }
  const slots = adjustSlots(slotsFor(Math.max(1, tile.count)), L);
  if (!['circle', 'triangle', 'square'].includes(tile.shape)) {
    // A symbol used as a regular shape. Solid: tile color. Outline / hatch follow the tile style (A / B).
    const ink = L.shapeColor ?? COLOR_FILL[tile.color] ?? tile.color;
    const styled = tile.fill === 'outlined' || tile.fill === 'hatched';
    return (
      <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true">
        {faceRect}
        {ow(slots.map((sl, i) =>
          outlineB ? (
            <g key={i} transform={`translate(${sl.cx} ${sl.cy}) rotate(${sl.rot}) scale(${sl.r * 0.95 * ((sl as { fx?: number }).fx ?? 1)} ${sl.r * 0.95 * ((sl as { fy?: number }).fy ?? 1)})`}>
              <SymbolUnit symbol={tile.shape} bg={bg} ink={L.shapeColor ?? SHAPE_WHITE} wt={(L.weight ?? 0) / (sl.r * 0.95)} />
            </g>
          ) : styled ? (
            <g key={i}>
              {styleB && slots.length > 1 && (
                <clipPath id={`${hatchId}sc${i}`}>
                  <polygon points={cellPolygon(slots, i)} />
                </clipPath>
              )}
              <g clipPath={styleB && slots.length > 1 ? `url(#${hatchId}sc${i})` : undefined}>
                <g transform={rotG(sl)}>
                  <SymbolStyled symbol={tile.shape} slot={sl} fillMode={tile.fill} color={tile.color} uid={`${hatchId}y${i}`} styleB={styleB} />
                </g>
              </g>
            </g>
          ) : (
            <g key={i} transform={`translate(${sl.cx} ${sl.cy}) rotate(${sl.rot}) scale(${sl.r * 0.95 * ((sl as { fx?: number }).fx ?? 1)} ${sl.r * 0.95 * ((sl as { fy?: number }).fy ?? 1)})`}>
              <SymbolUnit symbol={tile.shape} bg={faceOf(tile.color)} ink={ink} solid wt={(L.weight ?? 0) / (sl.r * 0.95)} mode={LINE_TYPE.includes(tile.shape) ? { kind: 'grow', s: tile.shape === 'swirl' ? 0.09 : 0.3 } : undefined} />
            </g>
          )
        ))}
      </svg>
    );
  }
  return (
    <svg viewBox={VIEWBOX} preserveAspectRatio="xMidYMid meet" className="w-full h-full overflow-visible" aria-hidden="true">
      {faceRect}
      {ow(slots.map((s, i) => (
        <g key={i} transform={rotG(s)}>
          <ShapeAt shape={tile.shape} slot={s} fillMode={tile.fill} color={tile.color} hatchId={hatchId} styleB={styleB} />
        </g>
      )))}
    </svg>
  );
}

const CLASSIC_SPECIAL = ['clover', 'moon', 'sun'];
const THREE_D = ['cube', 'sphere', 'pyramid'];
const BASIC_SHAPES = ['circle', 'triangle', 'square'];

export interface SketchTileProps {
  tile: ModelTile | undefined;
  size?: 'dict' | 'xs' | 'sm' | 'rack' | 'md' | 'lg' | 'xl';
  selected?: boolean;
  highlighted?: boolean;
  title?: string;
  onClick?: () => void;
  className?: string;
}

/** A tile of the sketcher's active deck. Standard tiles look like the game's; the extra symbols, numbers above 3 and fill styles are drawn here. */
export function SketchTile({ tile, size = 'md', selected = false, highlighted = false, title, onClick, className = '' }: SketchTileProps) {
  const styleB = useTileStyle() === 'b';
  const look = useTileLook();
  if (!tile) return null;
  const touched = lookTouches(look, tile);
  const bord = resolveBorder(look, tile);
  const ownHex = resolveColor(look, tile.color, Boolean(tile.special)) ?? COLOR_FILL[tile.color] ?? tile.color;
  const defaultBorderColor = tile.special && tile.color === 'white' ? '#1C1C1C' : '#FFFFFF';
  /** While the tile look panel's eye dropper waits, a click on a tile copies from it instead of doing its usual thing. */
  const pickClick = (e: React.SyntheticEvent) => {
    if (handleTilePick({ tile, borderColor: bord.color, borderMul: bord.mul })) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const basic = !tile.special && BASIC_SHAPES.includes(tile.shape) && tile.count >= 1 && tile.count <= 3;
  const classic = tile.special !== undefined && CLASSIC_SPECIAL.includes(tile.special) && !tile.specialFill;
  if (!touched && CLASSIC_COLORS.includes(tile.color) && ((basic && tile.fill !== 'outlined' && tile.fill !== 'hatched') || (classic && CLASSIC_SPECIAL.includes(tile.shape)))) {
    return (
      <span className="contents" onClickCapture={pickClick}>
      <MauveTileView
        tile={{ key: tile.key, color: tile.color as never, count: tile.count as never, shape: tile.shape as never, special: tile.special as never }}
        size={size}
        selected={selected}
        highlighted={highlighted}
        title={title ?? tile.label}
        onClick={onClick}
        className={className}
      />
      </span>
    );
  }
  const isSpecial = Boolean(tile.special);
  const borderB = styleB && !isSpecial && (tile.fill === 'outlined' || tile.fill === 'hatched');
  const border = borderB
    ? size === 'dict' ? 'border-[1.7px]' : size === 'xs' ? 'border-[2.1px] sm:border-[2.6px]' : size === 'sm' ? 'border-[2.6px] sm:border-[3.15px]' : 'border-[3.15px] sm:border-[4.2px]'
    : isSpecial
    ? size === 'dict' ? 'border-[2.3px]' : size === 'xs' ? 'border-[2.8px] sm:border-[3.5px]' : size === 'sm' ? 'border-[3.5px] sm:border-[4.2px]' : 'border-[4.2px] sm:border-[5.6px]'
    : size === 'dict' ? 'border-[1.4px]' : size === 'xs' ? 'border-[1.5px] sm:border-2' : 'border-2 sm:border-[2.5px]';
  const surface = selected
    ? 'mahjong-tile-face-selected -translate-y-2 ring-2 ring-[#C48A3F] border-[#C48A3F]'
    : `mahjong-tile-face ${isSpecial && tile.color === 'white' ? 'border-[#1C1C1C]' : 'border-[#FFFFFF]'} ${highlighted ? 'ring-2 ring-[#C48A3F]' : ''}`;
  const Tag = onClick ? 'button' : 'div';
  const hatchedBasic = false;
  // Border thickness / color chosen in the tile look panel (thickness is a multiple of today's, 0 = none).
  const baseBorder = isSpecial ? (size === 'dict' ? 2.3 : size === 'xs' ? 3.5 : size === 'sm' ? 4.2 : 5.6) : borderB ? (size === 'dict' ? 1.7 : size === 'xs' ? 2.6 : size === 'sm' ? 3.15 : 4.2) : size === 'dict' ? 1.4 : size === 'xs' ? 2 : 2.5;
  // the border's real width now: the look's own thickness, or the class width (smaller below the sm breakpoint)
  const bwNow = bord.mul !== undefined ? baseBorder * bord.mul : typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches ? baseBorder : baseBorder * 0.8;
  // The shape's drawing area is the one a tile with the usual border would have, whatever the border's thickness is (Leis 12-26): it never shrinks or grows with the border.
  const bw0 = typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches ? baseBorder : baseBorder * 0.8;
  const glyphShift = bw0 - bwNow;
  const isPatternTile = Boolean(tile.special && FACE_PATTERNS.includes(tile.special));
  let borderStyle: React.CSSProperties | undefined =
    bord.mul !== undefined || bord.color !== undefined
      ? { ...(bord.mul !== undefined ? { borderWidth: `${(baseBorder * bord.mul).toFixed(2)}px` } : {}), ...(bord.color && !selected ? { borderColor: bord.color === 'self' ? ownHex : bord.color } : {}) }
      : undefined;
  // Hatched border (special fill type): no real border; the outer ring of the tile (border thickness) shows the hatch lines of the shape.
  const isHBFill = Boolean(tile.special) && tile.specialFill === 'hatchborder';
  const isHB = isHBFill || bord.hatch;
  const hbL = isHBFill ? resolveLook(look, tile) : null;
  const hbScale = isHBFill ? hbL?.patScale ?? 1 : bord.hatchS ?? 1;
  const hbScale0 = styleB ? 1 : hbScale; // style A: the stripes scale; style B: the shape rings scale
  const hbWidth = baseBorder * (bord.mul ?? 1);
  if (isHB) borderStyle = { ...(borderStyle ?? {}), borderWidth: 0 };
  const hbInner = hbL?.inner && hbL.inner !== 'none' ? hbL.inner : undefined;
  const glyphTile = isHBFill ? { ...tile, specialFill: hbInner ?? (tile.special && ['cube', 'sphere', 'pyramid'].includes(tile.special) ? 'none' : undefined) } : tile;
  const hbColor = isHBFill ? hbL?.lineColor ?? ownHex : bord.color === 'self' || !bord.color ? ownHex : bord.color;
  const hbStripe = hbScale0 * 2 * (isHBFill ? hbL?.hatchW ?? 1 : bord.hatchW ?? 1);
  const hbPitch = hbStripe + hbScale0 * 3.2 * (isHBFill ? hbL?.hatchPitch ?? 1 : bord.hatchP ?? 1);
  // The pattern's shape rings: a hatched border fill uses its own look; other fills show the tile's own hatched look.
  const hatchedFill = (tile.special ? tile.specialFill : tile.fill) === 'hatched';
  // Only the big 3D objects can reach into the border: they are drawn again on top of it (small flat shapes never touch it, so they are drawn once)
  const useTop = Math.abs(glyphShift) > 0.01 && !isPatternTile && !hatchedBasic && !hatchedFill && ['sphere', 'cube', 'pyramid'].includes(String(tile.special));
  const ringTile = tile.special ? { ...tile, specialFill: 'hatched' } : { ...tile, fill: 'hatched', props: { ...tile.props, fill: 'hatched' } };
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClickCapture={pickClick}
      onClick={onClick}
      title={title ?? tile.label}
      aria-label={tile.label}
      style={useTop ? { ...borderStyle, overflow: 'visible' } : borderStyle}
      className={`relative select-none overflow-hidden inline-flex items-center justify-center ${border} ${SIZE_CLASSES[size]} ${surface} ${onClick ? 'cursor-pointer hover:-translate-y-1 transition-transform duration-150' : ''} ${className}`}
    >
      {bord.sub && (
        <span
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{ borderRadius: `${Math.max(0, TILE_RADIUS[size] - bwNow).toFixed(2)}px`, boxShadow: bord.conc ? subShadowRes(Math.max(1, baseBorder * 0.4), concLines(bord.conc, Math.max(0, TILE_MIN_W[size] / 2 - bwNow), Math.max(1, baseBorder * 0.4)), ownHex) : bord.subRes.length ? subShadowRes(Math.max(1, baseBorder * 0.4), bord.subRes, ownHex) : subShadow(Math.max(1, baseBorder * 0.4) * (bord.subMul ?? 1), bord.subColor === 'self' ? ownHex : bord.subColor ?? '#E9C98F', bord.subLines, ownHex) }}
        />
      )}
      {hatchedBasic ? (
        <MauveTileGlyph color={tile.color as never} count={tile.count as never} form="hatch" shape={tile.shape as never} />
      ) : Math.abs(glyphShift) > 0.01 && isPatternTile ? (
        <span aria-hidden="true" className="absolute flex items-center justify-center pointer-events-none" style={{ inset: `${glyphShift.toFixed(2)}px` }}>
          <SketchGlyph tile={glyphTile} />
        </span>
      ) : Math.abs(glyphShift) > 0.01 ? (
        // Background and hatching stay inside the border (clipped by it, never rescaled); the shape itself is drawn again on top, over the whole tile (rounded like it).
        <>
          <span aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none" style={{ borderRadius: `${Math.max(0, TILE_RADIUS[size] - bwNow).toFixed(2)}px`, contain: 'paint' }}>
            <span className="absolute flex items-center justify-center" style={{ inset: `${glyphShift.toFixed(2)}px` }}>
              <SketchGlyph tile={glyphTile} />
            </span>
          </span>
          {useTop && (
            <span aria-hidden="true" className="shape-top absolute pointer-events-none overflow-hidden" style={{ inset: `${(-bwNow).toFixed(2)}px`, borderRadius: `${TILE_RADIUS[size]}px`, contain: 'paint' }}>
              <span className="absolute flex items-center justify-center" style={{ inset: `${bw0.toFixed(2)}px` }}>
                <SketchGlyph tile={glyphTile} />
              </span>
            </span>
          )}
        </>
      ) : (
        <SketchGlyph tile={glyphTile} />
      )}
      {isHB && hbWidth > 0 && (
        <span
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none rounded-[inherit]"
          style={{
            padding: `${hbWidth.toFixed(2)}px`,
            WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            mask: 'linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)',
            ...(styleB ? {} : { background: `repeating-linear-gradient(45deg, ${hbColor} 0 ${hbStripe.toFixed(2)}px, #F5EFE2 ${hbStripe.toFixed(2)}px ${hbPitch.toFixed(2)}px)` }),
          }}
        >
          {styleB && (
            <span className="absolute inset-0 flex items-center justify-center" style={hbScale !== 1 ? { transform: `scale(${hbScale})` } : undefined}>
              <SketchGlyph tile={ringTile} lookAs={isHBFill ? 'hatchborder' : undefined} wide hatchMul={isHBFill ? undefined : { w: bord.hatchW ?? 1, p: bord.hatchP ?? 1 }} />
            </span>
          )}
        </span>
      )}
    </Tag>
  );
}


/** Does this tile draw its border as a hatched ring (the hatched-border special fill, or the hatched border option)? */
export function tileHasHatchRing(tile: ModelTile): boolean {
  return (Boolean(tile.special) && tile.specialFill === 'hatchborder') || Boolean(resolveBorder(getTileLook(), tile).hatch);
}

/** The face of a deck tile inside the game's own tile frame: the glyph, plus the hatched border ring where the tile has one. */
export function GameTileFace({ tile, size = 'md' }: { tile: ModelTile; size?: string }) {
  const styleB = useTileStyle() === 'b';
  const look = useTileLook();
  const bord = resolveBorder(look, tile);
  const ownHex = resolveColor(look, tile.color, Boolean(tile.special)) ?? COLOR_FILL[tile.color] ?? tile.color;
  const isSpecial = Boolean(tile.special);
  const small = size === 'dict' || size === 'xs' || size === 'ex';
  const borderB = styleB && !isSpecial && (tile.fill === 'outlined' || tile.fill === 'hatched');
  const baseBorder = isSpecial ? (size === 'dict' ? 2.3 : small ? 3.5 : size === 'sm' ? 4.2 : 5.6) : borderB ? (size === 'dict' ? 1.7 : small ? 2.6 : size === 'sm' ? 3.15 : 4.2) : size === 'dict' ? 1.4 : small ? 2 : 2.5;
  const isHBFill = isSpecial && tile.specialFill === 'hatchborder';
  const isHB = isHBFill || Boolean(bord.hatch);
  const hbL = isHBFill ? resolveLook(look, tile) : null;
  const hbScale = isHBFill ? hbL?.patScale ?? 1 : bord.hatchS ?? 1;
  const hbScale0 = styleB ? 1 : hbScale;
  const hbWidth = baseBorder * (bord.mul ?? 1);
  const hbInner = hbL?.inner && hbL.inner !== 'none' ? hbL.inner : undefined;
  const glyphTile = isHBFill ? { ...tile, specialFill: hbInner ?? (tile.special && ['cube', 'sphere', 'pyramid'].includes(tile.special) ? 'none' : undefined) } : tile;
  const hbColor = isHBFill ? hbL?.lineColor ?? ownHex : bord.color === 'self' || !bord.color ? ownHex : bord.color;
  const hbStripe = hbScale0 * 2 * (isHBFill ? hbL?.hatchW ?? 1 : bord.hatchW ?? 1);
  const hbPitch = hbStripe + hbScale0 * 3.2 * (isHBFill ? hbL?.hatchPitch ?? 1 : bord.hatchP ?? 1);
  const ringTile = isSpecial ? { ...tile, specialFill: 'hatched' } : { ...tile, fill: 'hatched', props: { ...tile.props, fill: 'hatched' } };
  return (
    <>
      <SketchGlyph tile={glyphTile} />
      {isHB && hbWidth > 0 && (
        <span
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none rounded-[inherit]"
          style={{
            padding: `${hbWidth.toFixed(2)}px`,
            WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            mask: 'linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)',
            ...(styleB ? {} : { background: `repeating-linear-gradient(45deg, ${hbColor} 0 ${hbStripe.toFixed(2)}px, #F5EFE2 ${hbStripe.toFixed(2)}px ${hbPitch.toFixed(2)}px)` }),
          }}
        >
          {styleB && (
            <span className="absolute inset-0 flex items-center justify-center" style={hbScale !== 1 ? { transform: `scale(${hbScale})` } : undefined}>
              <SketchGlyph tile={ringTile} lookAs={isHBFill ? 'hatchborder' : undefined} wide hatchMul={isHBFill ? undefined : { w: bord.hatchW ?? 1, p: bord.hatchP ?? 1 }} />
            </span>
          )}
        </span>
      )}
    </>
  );
}
