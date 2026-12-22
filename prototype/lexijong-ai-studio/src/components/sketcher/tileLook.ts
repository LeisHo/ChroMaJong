import { useSyncExternalStore } from 'react';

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
  /** Visual only: the border ring shows hatch lines (for fills other than the special "hatched border" fill). */
  hatch?: boolean;
  hatchW?: number;
  hatchP?: number;
  /** Scale of the hatch pattern's shape (1 = the symbol's size). */
  hatchS?: number;
}
export interface TileLook {
  /** Color of the 3D edge (the thickness shown at the bottom and right of every tile). One setting for all tiles. Blank = the usual tan. */
  edgeColor?: string;
  /** Thickness of the 3D edge in px (bottom and right together). Blank = 3. */
  edgeDepth?: number;
  /** Direction of the 3D edge in degrees: 90 = straight down, 45 = down and right (default), 0 = right, 180 = left, 270 = up. Full circle, 0 to 360. */
  edgeAngle?: number;
  /** Base colors by color value. A key starting with "sp:" is for special tiles of that color only. */
  colors: Record<string, string>;
  /** Border by fill ("filled", "outlined", "hatched"; special tiles: "sp:" + fill, or "sp:none" without a fill). */
  borders?: Record<string, BorderLook>;
  /** Older single border settings (before borders were kept per fill). Used where a fill has none of its own. */
  borderMul?: number;
  borderColor?: string;
  /** Colors of the three parts of the 3D shapes: lightest (top right), middle, darkest (bottom left). Blank = shaded from the tile's own color. */
  shade3d?: Array<string | undefined>;
  /** Angles of the 3D shapes (x, y, z in degrees) by shape id. */
  rot3d?: Record<string, [number, number, number]>;
  /** 3D shapes (by shape id) shown as their solid three-shade shape whatever the tile's fill. */
  solid3d?: Record<string, boolean>;
  /** 3D shapes (by shape id) whose outline mode draws only the outer outline, none between the parts. */
  outer3d?: Record<string, boolean>;
  /** 3D outline mode: also draw the outlines of the parts between them. */
  inner3d?: Record<string, boolean>;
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
    return { edgeColor: p.edgeColor, edgeDepth: p.edgeDepth, edgeAngle: p.edgeAngle, colors: p.colors ?? {}, shade3d: p.shade3d, rot3d: p.rot3d, borders: p.borders, borderMul: p.borderMul, borderColor: p.borderColor, shapes: p.shapes ?? {}, fills: p.fills ?? {} };
  } catch {
    return EMPTY;
  }
}
let current: TileLook = EMPTY;

/** The 3D edge color reaches every tile through one CSS variable (see .mahjong-tile-face in index.css). */
function applyEdgeColor(look: TileLook): void {
  if (typeof document === 'undefined') return;
  const st = document.documentElement.style;
  if (look.edgeColor === undefined && look.edgeDepth === undefined && look.edgeAngle === undefined) {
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
}

/** Called with every edit, so the active tile style can keep its look. */
let onCommit: ((look: TileLook) => void) | null = null;
export function setLookPersist(cb: (look: TileLook) => void): void {
  onCommit = cb;
}
/** Switch to another look (a tile style was picked): not an edit, so nothing is saved back. */
export function loadTileLook(look: TileLook): void {
  current = look;
  applyEdgeColor(look);
  listeners.forEach((l) => l());
}
/** The look saved before tile styles existed. */
export function legacyTileLook(): TileLook {
  return read();
}
function commit(next: TileLook): void {
  current = next;
  applyEdgeColor(next);
  onCommit?.(next);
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
  if (on) m[id] = true;
  else delete m[id];
  commit({ ...current, hatchOut3d: Object.keys(m).length ? m : undefined });
}
export function setShade3d(i: number, hex: string | undefined): void {
  const arr = [...(current.shade3d ?? [undefined, undefined, undefined])];
  arr[i] = hex;
  commit({ ...current, shade3d: arr.every((x) => x === undefined) ? undefined : arr });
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
export function shades3d(base: string, look: TileLook): [string, string, string] {
  const o = look.shade3d ?? [];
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
  Object.keys(l.outer3d ?? {}).length === 0 &&
  Object.keys(l.inner3d ?? {}).length === 0 &&
  Object.keys(l.hatchIn3d ?? {}).length === 0 &&
  Object.keys(l.hatchOut3d ?? {}).length === 0 &&
  Object.keys(l.shaded3d ?? {}).length === 0 &&
  !(l.shade3d ?? []).some((x) => x !== undefined) &&
  Object.keys(l.colors).length === 0 &&
  Object.keys(l.borders ?? {}).length === 0 &&
  l.borderMul === undefined &&
  l.edgeColor === undefined &&
  l.edgeDepth === undefined &&
  l.edgeAngle === undefined &&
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
export function resolveBorder(look: TileLook, t: LookTile): { mul: number | undefined; color: string | undefined; sub: boolean; subMul: number | undefined; subColor: string | undefined; hatch: boolean; hatchW: number | undefined; hatchP: number | undefined; hatchS: number | undefined } {
  const fn = fillName(t);
  const ownShape = t.special ? look.borders?.[borderKey(fn, true, shapeOf(t))] : undefined;
  const ownOld = t.special ? look.borders?.[borderKey(fn, true)] : undefined;
  const own: BorderLook | undefined = ownShape || ownOld ? { ...ownOld, ...ownShape } : undefined;
  const reg = look.borders?.[borderKey(fn)];
  return {
    mul: own?.mul ?? reg?.mul ?? look.borderMul,
    color: own?.color ?? reg?.color ?? look.borderColor,
    sub: Boolean(own?.sub ?? reg?.sub),
    subMul: own?.subMul ?? reg?.subMul,
    subColor: own?.subColor ?? reg?.subColor,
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
