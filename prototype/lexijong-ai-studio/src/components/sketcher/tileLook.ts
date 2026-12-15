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
  spacing?: number;
}
export interface FillLook {
  /** Multiplier of the outline (outlined tiles) or the edge line (hatched tiles). 1 = as now. */
  outline?: number;
  /** Multiplier of the hatch line thickness. */
  hatchW?: number;
  /** Multiplier of the distance between hatch lines. */
  hatchPitch?: number;
}
export interface TileLook {
  colors: Record<string, string>;
  /** Multiplier of the tile border thickness (1 = as now, 0 = none). */
  borderMul?: number;
  borderColor?: string;
  shapes: Record<string, ShapeLook>;
  fills: Record<string, FillLook>;
}

const KEY = 'mauvejaune.tilelook.v1';
const EMPTY: TileLook = { colors: {}, shapes: {}, fills: {} };
const listeners = new Set<() => void>();

function read(): TileLook {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const p = JSON.parse(raw) as Partial<TileLook>;
    return { colors: p.colors ?? {}, borderMul: p.borderMul, borderColor: p.borderColor, shapes: p.shapes ?? {}, fills: p.fills ?? {} };
  } catch {
    return EMPTY;
  }
}
let current: TileLook = EMPTY;

/** Called with every edit, so the active tile style can keep its look. */
let onCommit: ((look: TileLook) => void) | null = null;
export function setLookPersist(cb: (look: TileLook) => void): void {
  onCommit = cb;
}
/** Switch to another look (a tile style was picked): not an edit, so nothing is saved back. */
export function loadTileLook(look: TileLook): void {
  current = look;
  listeners.forEach((l) => l());
}
/** The look saved before tile styles existed. */
export function legacyTileLook(): TileLook {
  return read();
}
function commit(next: TileLook): void {
  current = next;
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

export const shapeKey = (shape: string, count: number) => `${shape}|${count}`;
export const fillKey = (shape: string, count: number, fill: string) => `${shape}|${count}|${fill}`;

export function setColorLook(color: string, hex: string | undefined): void {
  const colors = { ...current.colors };
  if (hex === undefined) delete colors[color];
  else colors[color] = hex;
  commit({ ...current, colors });
}
export function setBorderLook(patch: { borderMul?: number | null; borderColor?: string | null }): void {
  const next = { ...current };
  if (patch.borderMul !== undefined) next.borderMul = patch.borderMul === null ? undefined : patch.borderMul;
  if (patch.borderColor !== undefined) next.borderColor = patch.borderColor === null ? undefined : patch.borderColor;
  commit(next);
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
export function resetTileLook(): void {
  commit(EMPTY);
}
export const isDefaultLook = (l: TileLook): boolean =>
  Object.keys(l.colors).length === 0 && l.borderMul === undefined && l.borderColor === undefined && Object.keys(l.shapes).length === 0 && Object.keys(l.fills).length === 0;

/** What applies to one tile. */
export interface ResolvedLook {
  dx: number;
  dy: number;
  scale: number;
  spacing: number;
  outline: number;
  hatchW: number;
  hatchPitch: number;
}
export const DEFAULT_RESOLVED: ResolvedLook = { dx: 0, dy: 0, scale: 1, spacing: 1, outline: 1, hatchW: 1, hatchPitch: 1 };
export function resolveLook(look: TileLook, shape: string, count: number, fill: string): ResolvedLook {
  const s = look.shapes[shapeKey(shape, count)] ?? {};
  const f = look.fills[fillKey(shape, count, fill)] ?? {};
  return {
    dx: s.dx ?? 0,
    dy: s.dy ?? 0,
    scale: s.scale ?? 1,
    spacing: s.spacing ?? 1,
    outline: f.outline ?? 1,
    hatchW: f.hatchW ?? 1,
    hatchPitch: f.hatchPitch ?? 1,
  };
}
/** Does anything in the look touch this tile (so it must be drawn by the sketcher's own renderer)? */
export function lookTouches(look: TileLook, color: string, shape: string, count: number, fill: string): boolean {
  return (
    look.colors[color] !== undefined ||
    look.borderMul !== undefined ||
    look.borderColor !== undefined ||
    look.shapes[shapeKey(shape, count)] !== undefined ||
    look.fills[fillKey(shape, count, fill)] !== undefined
  );
}
