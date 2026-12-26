import { useSyncExternalStore } from 'react';
import { COLOR_HEX } from '../../../shared/deckConfig.ts';

/**
 * Visual tweaks to the sketcher's tiles, kept in the browser (not in a deck). Scopes, as asked:
 *  - colors: one base color per color value (all tiles of that color)
 *  - border: thickness and color, the same for every tile
 *  - shapes[shape|number]: shift, scale and spacing for that shape at that number of shapes
 *  - fills[shape|number|fill]: outline thickness, hatch line thickness and hatch spacing for that shape, number and fill
 */
export interface ShapeLook {
  dx?: number;
  dy?: number;
  scale?: number;
  /** Weight of the shape: a true offset of its outline (tile units), out (+) or in (-), not a scale. */
  weight?: number;
  spacing?: number;
  /** Rotation of every shape, in degrees. */
  rotate?: number;
  /** Extra rotation added for each next shape of a numbered tile, in degrees. */
  rotateStep?: number;
  /** Mirror every shape left to right / top to bottom. */
  flipX?: boolean;
  flipY?: boolean;
}
export interface FillLook {
  /** Multiplier of the outline (outlined tiles) or the edge line (hatched tiles). 1 = as now. */
  outline?: number;
  /** Multiplier of the hatch line thickness. */
  hatchW?: number;
  /** Multiplier of the distance between hatch lines. */
  hatchPitch?: number;
  /** Color of the shape itself: the solid fill, or the background behind hatch / outline lines. Blank = the base color (solid) or the usual face. */
  shapeColor?: string;
  /** Color of the hatch lines and the outline. Blank = the base color. */
  lineColor?: string;
  /** Hatched-border specials only: the fill inside the border ('none' = just the border). */
  /** Style B hatch: offset lines inside / outside the edge line (both on unless stored false). */
  hatchIn?: boolean;
  hatchOut?: boolean;
  inner?: string;
  /** Hatched-border specials only: scale of the hatch pattern's shape, apart from the symbol's own scale. */
  patScale?: number;
}
export interface BorderLook {
  /** Multiplier of the tile border thickness (1 = as now, 0 = none). */
  mul?: number;
  /** A color, or 'self' = the color of the tile itself. Blank = the usual border color. */
  color?: string;
  /** A thinner second border inside the main one (off by default). */
  sub?: boolean;
  /** Multiplier of the subborder thickness (1 = a bit under half the main border). */
  subMul?: number;
  subColor?: string;
  /** Several thin lines inside the main border instead of one (Leis 12-26, the 3D specials): their colors from the outside in ('self' = the tile's own color), each of the subborder's thickness. Replaces sub / subColor when set. */
  subLines?: string[];
  /** The list of added borders, outside in (Tile look "Add border", Leis 12-26): c = its own color (blank = like the line above; 'self' = the tile's color), w = its own thickness (blank = like the line above; a multiplier like subMul). Replaces sub / subMul / subColor / subLines when set. */
  subList?: Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }>;
  /** The tile color that `color`, `subColor` and `subLines` were picked on (their tone is carried to the other tile colors); unset = worked out from the hue. */
  cs?: string;
  /** FULLY CONCENTRIC (Leis 12-26): borders fill the tile down to the middle, as many as fit, each inside the last. concW = thickness of every generated line (multiplier like a list line's w); concOv = lines changed by hand, by index; grad = color stops (p 0..1) when gradOn. */
  conc?: boolean;
  concW?: number;
  concOv?: Record<string, { c?: string; w?: number; s?: string; o?: Record<string, string> }>;
  gradOn?: boolean;
  grad?: Array<{ p: number; c: string; s?: string }>;
  /** "Alternate with white": every second added border is white, the others in the tile's color (a line's own color still wins). */
  subAlt?: boolean;
  /** Visual only: the border ring shows hatch lines (for fills other than the special "hatched border" fill). */
  hatch?: boolean;
  hatchW?: number;
  hatchP?: number;
  /** Scale of the hatch pattern's shape (1 = the symbol's size). */
  hatchS?: number;
}
export interface EdgeGradient {
  on: boolean;
  angle: number;
  stops: Array<{ pos: number; color: string }>;
}
export interface TileLook {
  /** Color of the 3D edge (the thickness shown at the bottom and right of every tile). One setting for all tiles. Blank = the usual tan. */
  edgeColor?: string;
  /** Thickness of the 3D edge in px (bottom and right together). Blank = 3. */
  edgeDepth?: number;
  /** Direction of the 3D edge in degrees: 90 = straight down, 45 = down and right (default), 0 = right, 180 = left, 270 = up. Full circle, 0 to 360. */
  edgeAngle?: number;
  /** Gradient fill for the 3D edge of ordinary tiles. `angle` is CSS style (0 = up, 90 = right, 180 = down); stops run 0 to 1 and the gradient spans the whole tile. */
  edgeGrad?: EdgeGradient;
  /** Base colors by color value. A key starting with "sp:" is for special tiles of that color only. */
  colors: Record<string, string>;
  /** Border by fill ("filled", "outlined", "hatched"; special tiles: "sp:" + fill, or "sp:none" without a fill). */
  borders?: Record<string, BorderLook>;
  /** Older single border settings (before borders were kept per fill). Used where a fill has none of its own. */
  borderMul?: number;
  /** Color decks (Leis 12-26): standard Solid tiles get the white border plus a thin second line in the tile's own color. Per deck; a border set by hand on the Solid fill wins. */
  solidRing?: boolean;
  borderColor?: string;
  /** Colors of the three parts of the 3D shapes: lightest (top right), middle, darkest (bottom left). Blank = shaded from the tile's own color. */
  shade3d?: Array<string | undefined>;
  /** Set once the COLOR EXPANDED tile look was merged into this style (expandedDeck.ts); never redone. */
  expandedSeeded?: boolean;
  /** The three shades of each 3D tile (shape|color) on its own; legacy `shade3d` is migrated into it once (Leis, 12-26). */
  shade3dBy?: Record<string, Array<string | undefined>>;
  /** Angles of the 3D shapes (x, y, z in degrees) by shape id. */
  rot3d?: Record<string, [number, number, number]>;
  /** 3D shapes (by shape id) shown as their solid three-shade shape whatever the tile's fill. */
  solid3d?: Record<string, boolean>;
  /** "Shape outline" on the solid shape shown over a Fill / Hatch tile: present = on. w in symbol units, color default = third (darkest) shade. */
  solidOut3d?: Record<string, { w: number; color?: string }>;
  /** Outline around a flat shape (Leis 12-26), key shape|color of the tile: w in tile units (0 / unset = none), color (white by default). */
  shapeOutline?: Record<string, { w: number; color?: string }>;
  /** 3D shapes (by shape id) whose outline mode draws only the outer outline, none between the parts. */
  outer3d?: Record<string, boolean>;
  /** 3D outline mode: also draw the outlines of the parts between them. */
  inner3d?: Record<string, boolean>;
  /** Settings of the whole-face patterns, by tile (key symbol|color): each tile keeps its own. */
  patterns?: Record<string, PatternLook>;
  /** Thickness and color of the inner lines of one 3D tile (key shape|color). */
  innerLine3d?: Record<string, { w: number; color?: string }>;
  /** 3D hatch mode: offset lines inside (default on, stored as false when off) and outside (default off) the shape. */
  hatchIn3d?: Record<string, boolean>;
  hatchOut3d?: Record<string, boolean>;
  /** 3D outline mode: fill the parts with their three shades (otherwise the inside is plain white). */
  shaded3d?: Record<string, boolean>;
  /** shape|number (special tiles: sp:shape|number) */
  shapes: Record<string, ShapeLook>;
  /** shape|number|fill (special tiles: sp:shape|number|fill) */
  fills: Record<string, FillLook>;
}

/** The parts of a tile the look depends on. */
export interface LookTile {
  shape: string;
  count: number;
  fill: string;
  color?: string;
  special?: string;
  specialFill?: string;
}
/** Fill name used in keys: for a special tile its own fill, or "none". */
export const fillName = (t: LookTile): string => (t.special ? t.specialFill ?? 'none' : t.fill);
/** Shape and number used in keys: a special tile is its symbol, once. */
const shapeOf = (t: LookTile): string => t.special ?? t.shape;
const countOf = (t: LookTile): number => (t.special ? 1 : t.count);

const KEY = 'mauvejaune.tilelook.v1';
const EMPTY: TileLook = { colors: {}, shapes: {}, fills: {} };
const listeners = new Set<() => void>();

function read(): TileLook {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const p = JSON.parse(raw) as Partial<TileLook>;
    return { edgeColor: p.edgeColor, edgeDepth: p.edgeDepth, edgeAngle: p.edgeAngle, edgeGrad: p.edgeGrad, colors: p.colors ?? {}, shade3d: p.shade3d, rot3d: p.rot3d, borders: p.borders, borderMul: p.borderMul, borderColor: p.borderColor, shapes: p.shapes ?? {}, fills: p.fills ?? {} };
  } catch {
    return EMPTY;
  }
}
let current: TileLook = EMPTY;

/** The 3D edge color reaches every tile through one CSS variable (see .mahjong-tile-face in index.css). */
function applyEdgeColor(look: TileLook): void {
  if (typeof document === 'undefined') return;
  const st = document.documentElement.style;
  if (look.edgeColor === undefined && look.edgeDepth === undefined && look.edgeAngle === undefined && !look.edgeGrad?.on) {
    document.documentElement.classList.remove('edge-gradient');
    document.getElementById('tile-edge-defs')?.remove();
    ['--tile-sh-face', '--tile-sh-selected', '--tile-sh-locked', '--tile-mr', '--tile-ml', '--tile-mt', '--tile-mb'].forEach((k) => st.removeProperty(k));
    return;
  }
  const depth = Math.max(0, look.edgeDepth ?? 3);
  const a = ((look.edgeAngle ?? 45) * Math.PI) / 180;
  // depth is the length along each axis at 45 degrees, so the default (3 px down and 3 px right) is today's look.
  const dx = Math.round(depth * Math.SQRT2 * Math.cos(a) * 100) / 100;
  const dy = Math.round(depth * Math.SQRT2 * Math.sin(a) * 100) / 100;
  /** The edge: layers stepped along the direction (so rounded corners join cleanly), then a dark line a little farther out. */
  const stack = (edge: string, line: string, extra: number): string => {
    const reach = Math.max(Math.abs(dx), Math.abs(dy));
    const n = Math.max(1, Math.ceil(reach));
    const out: string[] = [];
    for (let i = 1; i <= n; i++) out.push(`${(dx * i) / n}px ${(dy * i) / n}px 0 ${edge}`);
    const k = reach > 0 ? (reach + extra) / reach : 1;
    for (let i = 1; i <= n; i++) out.push(`${(dx * i * k) / n}px ${(dy * i * k) / n}px 0 ${line}`);
    if (reach === 0) out.push(`0 ${extra}px 0 ${line}`);
    return out.join(', ');
  };
  const edge = look.edgeColor ?? '#cfc1a8';
  st.setProperty('--tile-sh-face', `${stack(edge, '#1f5f4b', 1)}, 0 ${Math.max(0, dy) + 3}px 10px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.9)`);
  st.setProperty('--tile-sh-selected', `${stack('#d9a74a', '#9d6b16', 2)}, 0 10px 18px rgba(230,167,53,.32), inset 0 1px 0 rgba(255,255,255,.95)`);
  st.setProperty('--tile-sh-locked', `${stack('#b8dac8', '#1a5c45', 1)}, 0 3px 6px rgba(0,0,0,.25), inset 0 1px 0 rgba(255,255,255,.9)`);
  // Room for the edge on whichever sides it reaches (the default, 3 px down and right, needs only the right margin, as before).
  st.setProperty('--tile-mr', dx > 0 ? `${dx + 1}px` : '0px');
  st.setProperty('--tile-ml', dx < 0 ? `${-dx + 1}px` : '0px');
  st.setProperty('--tile-mt', dy < 0 ? `${-dy + 1}px` : '0px');
  st.setProperty('--tile-mb', `${Math.max(0, dy - 4)}px`);
  applyEdgeGradient(look.edgeGrad, dx, dy);
}

/** Darker version of a #rrggbb color (default second stop of the gradient). */
export function darkenHex(hex: string, k = 0.35): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = (v: number) => Math.round(v * (1 - k)).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}
export const defaultEdgeGrad = (edgeColor?: string): EdgeGradient => ({
  on: true,
  angle: 90,
  stops: [{ pos: 0, color: edgeColor ?? '#cfc1a8' }, { pos: 1, color: darkenHex(edgeColor ?? '#cfc1a8') }],
});

/**
 * Gradient edge. A box-shadow cannot hold a gradient, so ordinary tiles get an SVG filter instead: the tile's own shape is copied along the edge direction,
 * the copies are filled with a linear gradient picture and drawn behind the tile. Everything is in fractions of the tile (primitiveUnits objectBoundingBox),
 * so the gradient and the edge depth scale with the tile and every tile looks the same at any size. (A reference tile of 50 x 64 px gives the px depth.)
 */
function applyEdgeGradient(g: EdgeGradient | undefined, dx: number, dy: number): void {
  const root = document.documentElement;
  let host = document.getElementById('tile-edge-defs');
  if (!g?.on || g.stops.length < 2) {
    root.classList.remove('edge-gradient');
    host?.remove();
    return;
  }
  if (!host) {
    host = document.createElement('div');
    host.id = 'tile-edge-defs';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(host);
  }
  const R = 0.4; // filter region margin around the tile, in tile fractions
  const SPAN = 1 + 2 * R;
  const fx = dx / 50;
  const fy = dy / 64;
  const reach = Math.max(Math.abs(dx), Math.abs(dy));
  const n = Math.min(14, Math.max(1, Math.ceil(reach)));
  const k = reach > 0 ? (reach + 1) / reach : 1;
  const offs = (m: number, pre: string) =>
    Array.from({ length: n }, (_x, i) => `<feOffset in="SourceAlpha" dx="${((fx * (i + 1) * m) / n).toFixed(4)}" dy="${((fy * (i + 1) * m) / n).toFixed(4)}" result="${pre}${i}"/>`).join('');
  const nodes = (pre: string) => Array.from({ length: n }, (_x, i) => `<feMergeNode in="${pre}${i}"/>`).join('');
  // gradient line through the tile centre, CSS angle convention (0 = to the top, 90 = to the right)
  const a = (g.angle * Math.PI) / 180;
  const ux = Math.sin(a);
  const uy = -Math.cos(a);
  const half = (Math.abs(ux) + Math.abs(uy)) / 2;
  const c = R + 0.5;
  const stops = [...g.stops].sort((p, q) => p.pos - q.pos).map((st) => `<stop offset="${st.pos}" stop-color="${st.color}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SPAN} ${SPAN}" preserveAspectRatio="none"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${(c - ux * half).toFixed(4)}" y1="${(c - uy * half).toFixed(4)}" x2="${(c + ux * half).toFixed(4)}" y2="${(c + uy * half).toFixed(4)}">${stops}</linearGradient></defs><rect width="${SPAN}" height="${SPAN}" fill="url(#g)"/></svg>`;
  const href = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  const glowDy = (Math.max(0, dy) + 3) / 64;
  host.innerHTML = `<svg width="0" height="0"><defs><filter id="tile-edge-grad" x="${-R}" y="${-R}" width="${SPAN}" height="${SPAN}" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
${offs(1, 'e')}<feMerge result="ext">${nodes('e')}</feMerge>
${offs(k, 'l')}<feMerge result="lext">${nodes('l')}</feMerge>
<feOffset in="SourceAlpha" dx="0" dy="${glowDy.toFixed(4)}" result="gs"/><feGaussianBlur in="gs" stdDeviation="0.09" result="gb"/>
<feFlood flood-color="#000" flood-opacity="0.35" result="gf"/><feComposite in="gf" in2="gb" operator="in" result="glow"/>
<feFlood flood-color="#1f5f4b" result="lf"/><feComposite in="lf" in2="lext" operator="in" result="line"/>
<feImage href="${href}" x="${-R}" y="${-R}" width="${SPAN}" height="${SPAN}" preserveAspectRatio="none" result="img"/>
<feComposite in="img" in2="ext" operator="in" result="edge"/>
<feMerge><feMergeNode in="glow"/><feMergeNode in="line"/><feMergeNode in="edge"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter></defs></svg>`;
  root.classList.add('edge-gradient');
}

/** Called with every edit, so the active tile style can keep its look. */
let onCommit: ((look: TileLook) => void) | null = null;
export function setLookPersist(cb: (look: TileLook) => void): void {
  onCommit = cb;
}
/** Switch to another look (a tile style was picked): not an edit, so nothing is saved back. */
export function loadTileLook(look0: TileLook): void {
  const look = migrate3d(look0);
  current = look;
  applyEdgeColor(look);
  listeners.forEach((l) => l());
}
/** The look saved before tile styles existed. */
export function legacyTileLook(): TileLook {
  return read();
}
/** Per-deck tile look (Leis, 12-26): while a deck is being edited, tile look edits go to that deck (workspace.tileLook) through this sink, never into a named style. */
let deckSink: ((look: TileLook) => void) | null = null;
export function setDeckLookSink(fn: ((look: TileLook) => void) | null): void {
  deckSink = fn;
}
export const hasDeckLookSink = (): boolean => deckSink !== null;
/** Show a deck's own look; a deck that has none yet shows the picked style's look, and its first edit gives it one. */
let styleLookFallback: (() => TileLook) | null = null;
export function setStyleLookFallback(fn: () => TileLook): void {
  styleLookFallback = fn;
}
export function commitLookToDeck(look: TileLook): void {
  commit(look);
}
export function showDeckLook(look: TileLook | undefined): void {
  loadTileLook(look ?? styleLookFallback?.() ?? EMPTY);
}
function commit(next: TileLook): void {
  current = next;
  applyEdgeColor(next);
  if (deckSink) deckSink(next);
  else onCommit?.(next);
  listeners.forEach((l) => l());
}
export const getTileLook = (): TileLook => current;
export function subscribeTileLook(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function useTileLook(): TileLook {
  return useSyncExternalStore(subscribeTileLook, getTileLook, () => EMPTY);
}

const clean = <T extends object>(o: T): T | undefined => {
  const out = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  return Object.keys(out).length ? out : undefined;
};

const sp = (special: boolean) => (special ? 'sp:' : '');
export const shapeKey = (shape: string, count: number, special = false) => `${sp(special)}${shape}|${count}`;
export const fillKey = (shape: string, count: number, fill: string, special = false) => `${sp(special)}${shape}|${count}|${fill}`;
/** Border settings of a special tile are kept per shape and fill (sp:shape|fill); the older shared key sp:fill is only a fallback. */
export const borderKey = (fill: string, special = false, shape?: string) => (special && shape ? `sp:${shape}|${fill}` : `${sp(special)}${fill}`);
export const colorKey = (color: string, special = false) => `${sp(special)}${color}`;

export function setColorLook(key: string, hex: string | undefined): void {
  const colors = { ...current.colors };
  if (hex === undefined) delete colors[key];
  else colors[key] = hex;
  commit({ ...current, colors });
}
export function setSolidRing(on: boolean): void {
  commit({ ...current, solidRing: on || undefined });
}
export function setShapeOutline(key: string, v: { w: number; color?: string } | undefined): void {
  const o = { ...current.shapeOutline };
  if (v && v.w > 0) o[key] = v; else delete o[key];
  commit({ ...current, shapeOutline: Object.keys(o).length ? o : undefined });
}
export function setBorderEntry(key: string, patch: BorderLook): void {
  const merged = clean({ ...current.borders?.[key], ...patch });
  const borders = { ...current.borders };
  if (merged) borders[key] = merged;
  else delete borders[key];
  commit({ ...current, borders });
}
export function setRot3d(id: string, rot: [number, number, number] | undefined): void {
  const rot3d = { ...current.rot3d };
  if (rot === undefined) delete rot3d[id];
  else rot3d[id] = rot;
  commit({ ...current, rot3d: Object.keys(rot3d).length ? rot3d : undefined });
}
export function setSolid3d(id: string, on: boolean): void {
  const solid3d = { ...current.solid3d };
  if (on) solid3d[id] = true;
  else delete solid3d[id];
  commit({ ...current, solid3d: Object.keys(solid3d).length ? solid3d : undefined });
}
export function setSolidOut3d(id: string, v: { w: number; color?: string } | undefined): void {
  const o = { ...current.solidOut3d };
  if (v) o[id] = v;
  else delete o[id];
  commit({ ...current, solidOut3d: Object.keys(o).length ? o : undefined });
}
export function setInnerLine3d(key: string, v: { w: number; color?: string } | undefined): void {
  const o = { ...current.innerLine3d };
  if (v) o[key] = v;
  else delete o[key];
  commit({ ...current, innerLine3d: Object.keys(o).length ? o : undefined });
}
/** Whole-face pattern settings of one tile. c1 = filled, c2 = empty, c3 = the lines between; lw = line thickness; fw / ew = filled / empty band thickness (chevrons). */
export interface PatternLook { size?: number; thick?: number; gap?: number; min?: number; max?: number; c1?: string; c2?: string; c3?: string; lw?: number; fw?: number; ew?: number; mix?: boolean; bias?: number; lb?: boolean; rand?: number }
export function setPattern(id: string, v: PatternLook | undefined): void {
  const o = { ...current.patterns };
  if (v && Object.keys(v).length) o[id] = v;
  else delete o[id];
  commit({ ...current, patterns: Object.keys(o).length ? o : undefined });
}
export function setOuter3d(id: string, on: boolean): void {
  const outer3d = { ...current.outer3d };
  // Outer outline only is the default; the box being off is stored as false.
  if (on) delete outer3d[id];
  else outer3d[id] = false;
  commit({ ...current, outer3d: Object.keys(outer3d).length ? outer3d : undefined });
}
export function setInner3d(id: string, on: boolean): void {
  const m = { ...current.inner3d };
  if (on) m[id] = true;
  else delete m[id];
  commit({ ...current, inner3d: Object.keys(m).length ? m : undefined });
}
export function setShaded3d(id: string, on: boolean): void {
  const m = { ...current.shaded3d };
  if (on) m[id] = true;
  else delete m[id];
  commit({ ...current, shaded3d: Object.keys(m).length ? m : undefined });
}
export function setHatchIn3d(id: string, on: boolean): void {
  const m = { ...current.hatchIn3d };
  if (on) delete m[id];
  else m[id] = false;
  commit({ ...current, hatchIn3d: Object.keys(m).length ? m : undefined });
}
export function setHatchOut3d(id: string, on: boolean): void {
  const m = { ...current.hatchOut3d };
  if (on) delete m[id];
  else m[id] = false;
  commit({ ...current, hatchOut3d: Object.keys(m).length ? m : undefined });
}
/** The 3D tiles of the deck: their own key (shape|color) holds their shades and shape outline. */
const THREE_D_TILES: Array<[string, string]> = [['sphere', 'yellow'], ['cube', 'red'], ['pyramid', 'blue']];
const COLOR_OF_HEX: Record<string, string> = { blue: '#2563eb', red: '#dc2626', yellow: '#eab308', green: '#16a34a' };
/** Old looks: one global shade list and one outline per shape. The saved shades go only to the 3D tile whose color they match, the outline to that shape's 3D tile; others fall back to automatic. */
export function migrate3d(look: TileLook): TileLook {
  let out = look;
  const legacy = look.shade3d;
  if (legacy && legacy.some((x) => x !== undefined)) {
    const mid = (legacy[1] ?? legacy[0] ?? legacy[2] ?? '').toLowerCase();
    const rgb = hexRgb(mid);
    let best: string | null = null;
    if (rgb) {
      let d = 1e9;
      for (const [, c] of THREE_D_TILES) {
        const t = hexRgb(COLOR_OF_HEX[c]);
        if (!t) continue;
        const dist = Math.abs(t[0] - rgb[0]) + Math.abs(t[1] - rgb[1]) + Math.abs(t[2] - rgb[2]);
        if (dist < d) { d = dist; best = c; }
      }
    }
    const tile = THREE_D_TILES.find(([, c]) => c === best);
    const by = { ...(look.shade3dBy ?? {}) };
    if (tile && !by[`${tile[0]}|${tile[1]}`]) by[`${tile[0]}|${tile[1]}`] = [...legacy];
    out = { ...out, shade3d: undefined, shade3dBy: by };
  }
  const so = out.solidOut3d;
  if (so && THREE_D_TILES.some(([sh]) => so[sh])) {
    const n = { ...so };
    for (const [sh, c] of THREE_D_TILES) if (n[sh]) { if (!n[`${sh}|${c}`]) n[`${sh}|${c}`] = n[sh]; delete n[sh]; }
    out = { ...out, solidOut3d: n };
  }
  return out;
}
export function setShade3d(i: number, hex: string | undefined, key: string): void {
  const by = { ...(current.shade3dBy ?? {}) };
  const arr = [...(by[key] ?? [undefined, undefined, undefined])];
  arr[i] = hex;
  if (arr.every((x) => x === undefined)) delete by[key];
  else by[key] = arr;
  commit({ ...current, shade3dBy: Object.keys(by).length ? by : undefined });
}
const hexRgb = (h: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mixHex = (a: string, b: string, t: number): string => {
  const x = hexRgb(a);
  const y = hexRgb(b);
  if (!x || !y) return a;
  return '#' + [0, 1, 2].map((k) => Math.round(x[k] + (y[k] - x[k]) * t).toString(16).padStart(2, '0')).join('');
};
/** Colors of the three parts of a 3D shape: lightest, middle, darkest. Chosen colors win; the rest are shaded from the tile color. */
export function shades3d(base: string, look: TileLook, key?: string): [string, string, string] {
  const o = (key ? look.shade3dBy?.[key] : undefined) ?? [];
  return [o[0] ?? mixHex(base, '#FFFFFF', 0.4), o[1] ?? base, o[2] ?? mixHex(base, '#000000', 0.35)];
}
export function setShapeLook(key: string, patch: ShapeLook): void {
  const merged = clean({ ...current.shapes[key], ...patch });
  const shapes = { ...current.shapes };
  if (merged) shapes[key] = merged;
  else delete shapes[key];
  commit({ ...current, shapes });
}
export function setFillLook(key: string, patch: FillLook): void {
  const merged = clean({ ...current.fills[key], ...patch });
  const fills = { ...current.fills };
  if (merged) fills[key] = merged;
  else delete fills[key];
  commit({ ...current, fills });
}
export function setEdgeColor(hex: string | undefined): void {
  commit({ ...current, edgeColor: hex });
}
export function setEdgeGrad(g: EdgeGradient | undefined): void {
  commit({ ...current, edgeGrad: g });
}
export function setEdgeAngle(deg: number | undefined): void {
  commit({ ...current, edgeAngle: deg });
}
export function setEdgeDepth(px: number | undefined): void {
  commit({ ...current, edgeDepth: px });
}
export function resetTileLook(): void {
  commit(EMPTY);
}
export const isDefaultLook = (l: TileLook): boolean =>
  Object.keys(l.rot3d ?? {}).length === 0 &&
  Object.keys(l.solid3d ?? {}).length === 0 &&
  Object.keys(l.solidOut3d ?? {}).length === 0 &&
  Object.keys(l.outer3d ?? {}).length === 0 &&
  Object.keys(l.inner3d ?? {}).length === 0 &&
  Object.keys(l.innerLine3d ?? {}).length === 0 &&
  Object.keys(l.patterns ?? {}).length === 0 &&
  Object.keys(l.hatchIn3d ?? {}).length === 0 &&
  Object.keys(l.hatchOut3d ?? {}).length === 0 &&
  Object.keys(l.shaded3d ?? {}).length === 0 &&
  !(l.shade3d ?? []).some((x) => x !== undefined) &&
  Object.keys(l.shade3dBy ?? {}).length === 0 &&
  Object.keys(l.colors).length === 0 &&
  Object.keys(l.borders ?? {}).length === 0 &&
  l.borderMul === undefined &&
  l.edgeColor === undefined &&
  l.edgeDepth === undefined &&
  l.edgeAngle === undefined &&
  l.edgeGrad === undefined &&
  l.borderColor === undefined &&
  Object.keys(l.shapes).length === 0 &&
  Object.keys(l.fills).length === 0;

/** What applies to one tile. A special tile uses its own settings and, where it has none, the ones of regular tiles. */
export interface ResolvedLook {
  dx: number;
  dy: number;
  scale: number;
  weight: number;
  spacing: number;
  rotate: number;
  rotateStep: number;
  flipX: boolean;
  flipY: boolean;
  outline: number;
  hatchW: number;
  hatchPitch: number;
  shapeColor?: string;
  lineColor?: string;
  inner?: string;
  patScale?: number;
  hatchIn: boolean;
  hatchOut: boolean;
}
export const DEFAULT_RESOLVED: ResolvedLook = { dx: 0, dy: 0, scale: 1, weight: 0, spacing: 1, rotate: 0, rotateStep: 0, flipX: false, flipY: false, outline: 1, hatchW: 1, hatchPitch: 1, hatchIn: true, hatchOut: true };
/** Fill settings (edge line, hatch) of a shape: its own count's entry, else the nearest other count's, so one setting reaches 1, 2 and 3 shapes alike. */
function fillEntry(look: TileLook, sh: string, n: number, fn: string, special: boolean): FillLook | undefined {
  const own = look.fills[fillKey(sh, n, fn, special)];
  if (own || special) return own;
  for (const m of [1, 2, 3]) {
    const e = m === n ? undefined : look.fills[fillKey(sh, m, fn)];
    if (e) return e;
  }
  return undefined;
}
export function resolveLook(look: TileLook, t: LookTile): ResolvedLook {
  const isSp = Boolean(t.special);
  const fn = fillName(t);
  const sh = shapeOf(t);
  const n = countOf(t);
  const sOwn = isSp ? look.shapes[shapeKey(sh, n, true)] : undefined;
  const sReg = look.shapes[shapeKey(sh, n)];
  const fOwn = isSp ? look.fills[fillKey(sh, n, fn, true)] : undefined;
  const fReg = fillEntry(look, sh, n, fn, false);
  return {
    dx: sOwn?.dx ?? sReg?.dx ?? 0,
    dy: sOwn?.dy ?? sReg?.dy ?? 0,
    scale: sOwn?.scale ?? sReg?.scale ?? 1,
    weight: sOwn?.weight ?? sReg?.weight ?? 0,
    spacing: sOwn?.spacing ?? sReg?.spacing ?? 1,
    rotate: sOwn?.rotate ?? sReg?.rotate ?? 0,
    rotateStep: sOwn?.rotateStep ?? sReg?.rotateStep ?? 0,
    flipX: sOwn?.flipX ?? sReg?.flipX ?? false,
    flipY: sOwn?.flipY ?? sReg?.flipY ?? false,
    outline: fOwn?.outline ?? fReg?.outline ?? 1,
    hatchW: fOwn?.hatchW ?? fReg?.hatchW ?? 1,
    hatchPitch: fOwn?.hatchPitch ?? fReg?.hatchPitch ?? 1,
    shapeColor: fOwn?.shapeColor ?? fReg?.shapeColor,
    lineColor: fOwn?.lineColor ?? fReg?.lineColor,
    inner: fOwn?.inner ?? fReg?.inner,
    patScale: fOwn?.patScale ?? fReg?.patScale,
    hatchIn: (fOwn?.hatchIn ?? fReg?.hatchIn) !== false,
    hatchOut: (fOwn?.hatchOut ?? fReg?.hatchOut) !== false,
  };
}
/** One added border with everything resolved: its color ('self' = the tile's own) and thickness multiplier. */
export interface SubRes { c: string; m: number; s?: string; o?: Record<string, string> }
/** The added borders of a border entry as an editable list: the new list, or the old subborder / sublines turned into one (same look). */
export function subListOf(e: BorderLook | undefined): Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }> {
  if (!e) return [];
  if (e.subList?.length) return e.subList;
  if (e.subLines?.length) return e.subLines.map((c, i) => ({ c, ...(i === 0 && e.subMul !== undefined ? { w: e.subMul } : {}) }));
  if (e.sub) return [{ c: e.subColor ?? '#E9C98F', ...(e.subMul !== undefined ? { w: e.subMul } : {}) }];
  return [];
}
/** Colors and thicknesses of the list, each line following the one above where it has none of its own. */
export function resolveSubList(list: Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }>, alt: boolean): SubRes[] {
  const out: SubRes[] = [];
  list.forEach((l, i) => {
    const m = l.w ?? (i ? out[i - 1].m : 1);
    // `a`: the color was only copied from the line above when this line was added, so while "Alternate" is on the position decides; a color set by hand always wins.
    const own = l.c !== undefined && !l.a ? l.c : undefined;
    const c = alt ? own ?? (i % 2 ? '#FFFFFF' : 'self') : l.c ?? (i ? out[i - 1].c : 'self');
    out.push({ c, m, s: l.s ?? (l.c === undefined && i ? out[i - 1].s : undefined), o: l.o });
  });
  return out;
}

// ---- Border colors follow the tile color (Leis, 12-26) ----
const FLAT_SHAPE_3D = ['sphere', 'cube', 'pyramid'];
const lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
const gam = (x: number) => Math.round(255 * Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055)));
/** OKLCH: lightness, chroma, hue in degrees (tones look equally light in this space). */
function toOklch(rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(a, bb), (Math.atan2(bb, a) * 180) / Math.PI];
}
function fromOklch(L: number, C: number, H: number): string {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  const r = gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
/** The tile color a border color was most likely picked on, from its hue (undefined: gray, white, black or none of the deck's colors). */
export function inferSourceColor(hex: string): string | undefined {
  const rgb = hexRgb(hex);
  if (!rgb) return undefined;
  const [, C, H] = toOklch(rgb);
  if (C < 0.04) return undefined;
  let best: string | undefined;
  let bd = 40;
  for (const k of Object.keys(COLOR_HEX)) {
    const base = hexRgb(COLOR_HEX[k]);
    if (!base) continue;
    const d = hueGap(H, toOklch(base)[2]);
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

/** What a tile needs to draw a fully concentric border (colors already carried to the tile's color). */
export interface ConcSpec { w: number; alt: boolean; stops?: Array<{ p: number; c: string }>; ov: Record<string, { c?: string; w?: number }> }
const lerpHex = (a: string, b: string, k: number): string => {
  const x = hexRgb(a), y = hexRgb(b);
  if (!x || !y) return a;
  return `#${((1 << 24) | (Math.round(x[0] + (y[0] - x[0]) * k) << 16) | (Math.round(x[1] + (y[1] - x[1]) * k) << 8) | Math.round(x[2] + (y[2] - x[2]) * k)).toString(16).slice(1)}`;
};
/** The color of a gradient at position p (0..1) from its stops. */
export function gradientAt(stops: Array<{ p: number; c: string }>, p: number): string {
  const s = [...stops].sort((a, b) => a.p - b.p);
  if (!s.length) return '#FFFFFF';
  if (p <= s[0].p) return s[0].c;
  for (let i = 1; i < s.length; i++) if (p <= s[i].p) return lerpHex(s[i - 1].c, s[i].c, (p - s[i - 1].p) / Math.max(1e-6, s[i].p - s[i - 1].p));
  return s[s.length - 1].c;
}
/** The generated lines of a fully concentric border: thickness `w * unit` px each (or the line's own), until `depth` px are filled; never more than 60 and none thinner than half a pixel. */
export function concLines(c: ConcSpec, depth: number, unit: number): SubRes[] {
  const ws: number[] = [];
  let cum = 0;
  while (cum < depth && ws.length < 60) {
    const m = Math.max(0.5 / Math.max(unit, 0.01), c.ov[ws.length]?.w ?? c.w);
    ws.push(m);
    cum += m * unit;
  }
  const n = ws.length;
  return ws.map((m, i) => {
    const own = c.ov[i]?.c;
    const auto = c.alt && i % 2 === 1 ? '#FFFFFF' : c.stops?.length ? gradientAt(c.stops, n > 1 ? i / (n - 1) : 0) : 'self';
    return { c: own ?? auto, m };
  });
}
/** The deck's base color of a tile color. */
const baseOf = (look: TileLook, color: string, special: boolean): string | undefined => (special ? look.colors[`sp:${color}`] : undefined) ?? look.colors[color] ?? COLOR_HEX[color];
/** A border color picked on tile color `from`, carried to tile color `to`: same hue difference, same lightness and chroma relation, in OKLCH. Gray, white and black stay. */
export function shiftTone(hex: string, fromBase: string, toBase: string): string {
  const c = hexRgb(hex), f = hexRgb(fromBase), t = hexRgb(toBase);
  if (!c || !f || !t) return hex;
  const [L, C, H] = toOklch(c);
  if (C < 0.03) return hex;
  const [Lf, Cf, Hf] = toOklch(f);
  const [Lt, Ct, Ht] = toOklch(t);
  const ratio = Cf > 0.02 ? Ct / Cf : 1;
  return fromOklch(Math.min(0.98, Math.max(0.05, L - Lf + Lt)), Math.min(0.37, C * ratio), (H - Hf + Ht + 360) % 360);
}
/** A border color as it shows on this tile: 'self' and neutral colors stay, a color of another tile color's tone is shifted; 3D tiles keep their own colors. */
function toneFor(look: TileLook, t: LookTile, c: string | undefined, src?: string, infer = false): string | undefined {
  if (!c || c === 'self' || src === 'fixed' || !t.color || (t.special && FLAT_SHAPE_3D.includes(t.special))) return c;
  // Only a color with a stored source tile color shifts, except in the Add border list, where older colors are placed by their hue.
  const from = src ?? (infer ? inferSourceColor(c) : undefined);
  if (!from || from === t.color) return c;
  const fb = baseOf(look, from, Boolean(t.special));
  const tb = baseOf(look, t.color, Boolean(t.special));
  return fb && tb ? shiftTone(c, fb, tb) : c;
}
function ringOf(look: TileLook, t: LookTile, own: BorderLook | undefined, reg: BorderLook | undefined): Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }> | undefined {
  if (!look.solidRing || t.special || fillName(t) !== 'filled') return undefined;
  const e = { ...reg, ...own };
  if (e.sub || e.subColor || e.subLines?.length || e.subList?.length || e.conc) return undefined; // set by hand: it wins
  return SOLID_RING_LINE;
}
/** The thin second line of a standard Solid tile in a color deck: the thickness of the thin colored line on the red Plus (about 4.5 px on the big tile), as a list line. */
const SOLID_RING_LINE = [{ c: 'self', w: 2, s: 'fixed' }];
export function resolveBorder(look: TileLook, t: LookTile): { mul: number | undefined; color: string | undefined; sub: boolean; subMul: number | undefined; subColor: string | undefined; subLines: string[] | undefined; subList: Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }>; subAlt: boolean; subRes: SubRes[]; stored: boolean; conc: ConcSpec | undefined; hatch: boolean; hatchW: number | undefined; hatchP: number | undefined; hatchS: number | undefined } {
  const fn = fillName(t);
  const ownShape = t.special ? look.borders?.[borderKey(fn, true, shapeOf(t))] : undefined;
  const ownOld = t.special ? look.borders?.[borderKey(fn, true)] : undefined;
  const own: BorderLook | undefined = ownShape || ownOld ? { ...ownOld, ...ownShape } : undefined;
  const reg = look.borders?.[borderKey(fn)];
  return {
    mul: own?.mul ?? reg?.mul ?? look.borderMul,
    color: toneFor(look, t, own?.color ?? reg?.color, (own?.color !== undefined ? own?.cs : reg?.cs)) ?? look.borderColor,
    sub: Boolean(ringOf(look, t, own, reg)) || Boolean(own?.conc ?? reg?.conc) || Boolean(own?.sub ?? reg?.sub) || Boolean((own?.subLines ?? reg?.subLines)?.length) || Boolean((own?.subList ?? reg?.subList)?.length),
    subMul: own?.subMul ?? reg?.subMul,
    subColor: toneFor(look, t, own?.subColor ?? reg?.subColor, own?.subColor !== undefined ? own?.cs : reg?.cs),
    subLines: (own?.subLines ?? reg?.subLines)?.map((c) => toneFor(look, t, c, own?.subLines ? own?.cs : reg?.cs) ?? c),
    subList: ringOf(look, t, own, reg) ?? subListOf({ ...reg, ...own }),
    subAlt: Boolean(own?.subAlt ?? reg?.subAlt),
    subRes: resolveSubList(ringOf(look, t, own, reg) ?? subListOf({ ...reg, ...own }), Boolean(own?.subAlt ?? reg?.subAlt)).map((r) => ({ ...r, c: (t.color && r.o?.[t.color]) || (toneFor(look, t, r.c, r.s, Boolean((own?.subList ?? reg?.subList)?.length)) ?? r.c) })),
    stored: Boolean((own?.subList ?? reg?.subList)?.length),
    conc: (() => {
      const e = { ...reg, ...own };
      if (!e.conc) return undefined;
      const ov: Record<string, { c?: string; w?: number }> = {};
      for (const [k, v] of Object.entries(e.concOv ?? {})) ov[k] = { w: v.w, c: (t.color && v.o?.[t.color]) || toneFor(look, t, v.c, v.s) };
      return { w: e.concW ?? 1, alt: Boolean(e.subAlt), stops: e.gradOn && e.grad?.length ? e.grad.map((g) => ({ p: g.p, c: toneFor(look, t, g.c, g.s) ?? g.c })) : undefined, ov };
    })(),
    hatch: Boolean(own?.hatch ?? reg?.hatch),
    hatchW: own?.hatchW ?? reg?.hatchW,
    hatchP: own?.hatchP ?? reg?.hatchP,
    hatchS: own?.hatchS ?? reg?.hatchS,
  };
}
/** Base color chosen for this tile's color (special tiles: their own, else the regular one). */
export function resolveColor(look: TileLook, color: string, special: boolean): string | undefined {
  return (special ? look.colors[colorKey(color, true)] : undefined) ?? look.colors[color];
}
/** Does anything in the look touch this tile (so it must be drawn by the sketcher's own renderer)? */
export function lookTouches(look: TileLook, t: LookTile & { color: string }): boolean {
  const isSp = Boolean(t.special);
  const fn = fillName(t);
  const sh = shapeOf(t);
  const n = countOf(t);
  const b = resolveBorder(look, t);
  return (
    resolveColor(look, t.color, isSp) !== undefined ||
    b.mul !== undefined ||
    b.color !== undefined ||
    b.sub ||
    b.hatch ||
    look.shapes[shapeKey(sh, n)] !== undefined ||
    fillEntry(look, sh, n, fn, false) !== undefined ||
    (isSp && (look.shapes[shapeKey(sh, n, true)] !== undefined || look.fills[fillKey(sh, n, fn, true)] !== undefined))
  );
}

// ---- Back to saved ----
/**
 * "Saved" is the last dev panel Save: it stores the tile styles (with their looks) in the saved dev settings (extra.visuals). Null when
 * nothing was saved for this style yet (the built-in default is used then).
 */
export function savedLookOf(styleId: string): TileLook | null {
  try {
    const j = JSON.parse(localStorage.getItem('chromajong.devpanel.v1') ?? '{}') as { extra?: { visuals?: Record<string, string> } };
    const raw = j.extra?.visuals?.['mauvejaune.tilestyles.v1'];
    if (!raw) return null;
    const st = (JSON.parse(raw) as { styles?: Array<{ id: string; look?: TileLook }> }).styles?.find((x) => x.id === styleId);
    return st?.look ?? null;
  } catch {
    return null;
  }
}
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function leafDiff(a: unknown, b: unknown, path: string[] = [], out: string[][] = []): string[][] {
  if (isObj(a) || isObj(b)) {
    const x = isObj(a) ? a : {};
    const y = isObj(b) ? b : {};
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) leafDiff(x[k], y[k], [...path, k], out);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(path);
  return out;
}
const getAt = (o: unknown, path: string[]): unknown => path.reduce<unknown>((v, k) => (isObj(v) ? v[k] : undefined), o);
function setAt(o: Record<string, unknown>, path: string[], val: unknown): void {
  let cur = o;
  for (let i = 0; i < path.length - 1; i++) {
    if (!isObj(cur[path[i]])) cur[path[i]] = {};
    cur = cur[path[i]] as Record<string, unknown>;
  }
  cur[path[path.length - 1]] = val;
}
/**
 * Runs a reset (which sets one setting to its built-in default), then puts the setting back to the value of the last Save, if there was one.
 * Returns the look from before, so the reset can be undone.
 */
export function resetToSaved(run: () => void, saved: TileLook | null): TileLook {
  const prev = current;
  run();
  if (!saved) return prev;
  const after = current;
  const next = JSON.parse(JSON.stringify(after)) as Record<string, unknown>;
  let changed = false;
  for (const p of leafDiff(prev, after)) {
    const v = getAt(saved, p);
    if (v !== undefined) {
      setAt(next, p, JSON.parse(JSON.stringify(v)));
      changed = true;
    }
  }
  if (changed) commit(next as unknown as TileLook);
  return prev;
}
/** The whole look back to the saved one (or the default when nothing was saved). Returns the look from before, for undo. */
export function replaceTileLook(look: TileLook | null): TileLook {
  const prev = current;
  commit(look ? (JSON.parse(JSON.stringify(look)) as TileLook) : EMPTY);
  return prev;
}
