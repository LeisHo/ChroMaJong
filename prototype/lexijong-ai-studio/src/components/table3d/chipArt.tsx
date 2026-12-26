import { useMemo } from 'react';
import type { ModelTile } from '../../../shared/deckConfig.ts';
import { getIdentitySettings, useIdentitySettings } from '../../devpanel/identitySettings.ts';
import { colorHex } from '../IdentityBadge.tsx';
import { SymbolIcon } from '../sketcher/SketchTile.tsx';
import { paintSvg } from './tileArt.tsx';
import type { ChipArt } from './tableScene.ts';
import type { Settings } from './tableSettings.ts';
import { dieFaceArt } from '../DieFaceArt.tsx';
import { VALUE_OPTIONS } from '../../../shared/deckConfig.ts';
import type { DieFace } from '../../../shared/identity.ts';
import type { Sides } from './identityDice.ts';
import { DIE_KINDS, dieValue, sidePanel, type DieKind } from './diceRoll.ts';
import { DEALER_COLORS, DEALER_SIDES } from './dealerDie.ts';

/**
 * The pictures on the four identity chips. Which specials there are and their order around the table come from the Identity & Dealer settings,
 * the color and fill from the deck's own special tiles, so the chips never disagree with the game.
 * Style 1 = the special's icon, 2 = its color and fill, 3 = the special's whole picture. Each style has its own settings.
 */
export interface ChipKind { symbol: string; color: string; fill?: string; key?: string }
export function chipKinds(tiles: ModelTile[], ids = getIdentitySettings(), order: string[] | null = null): ChipKind[] {
  return [ids.dealerSpecial, ...(order ?? ids.seatOrder)].map((symbol, i) => {
    const t = tiles.find((x) => x.special === symbol);
    // The dealer's special stands for no single fill.
    return { symbol, color: t?.color ?? ['green', 'blue', 'red', 'yellow'][i], fill: i && !t?.fillWild ? t?.specialFill ?? t?.props.fill : undefined, key: t?.key };
  });
}

/** Changes whenever the identity settings do. `order` = the specials the players drew, clockwise from the dealer. */
export function useChipKinds(tiles: ModelTile[], order: string[] | null): ChipKind[] {
  const ids = useIdentitySettings();
  const sig = JSON.stringify(chipKinds(tiles, ids, order));
  return useMemo(() => JSON.parse(sig) as ChipKind[], [sig]);
}
/** The icons as the game draws them, kept in a hidden element to paint from. */
export function ChipSource({ kinds, hostRef }: { kinds: ChipKind[]; hostRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={hostRef} aria-hidden="true" data-no-apptext style={{ position: 'absolute', width: 40, height: 40, left: -9999, top: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      {kinds.map((k, i) => <div key={i} data-chip={i}><SymbolIcon symbol={k.symbol} bg="#FFFFFF" /></div>)}
    </div>
  );
}

const SIZE = 512;
interface Look { flip: boolean; outer: number; inner: number; art: number; turn: number }
/** The numbers of one style. Nothing is shared between the styles. */
function lookOf(s: Settings, style: number): Look {
  if (style === 2) return { flip: s.ic2Flip, outer: s.ic2Outer, inner: s.ic2Inner, art: 100, turn: 0 };
  if (style === 3) return { flip: s.ic3Flip, outer: s.ic3Outer, inner: s.ic3Inner, art: s.ic3Art, turn: s.ic3Turn };
  return { flip: s.ic1Flip, outer: s.ic1Outer, inner: s.ic1Inner, art: s.ic1Art, turn: s.ic1Turn };
}

/** The middle of a chip that shows a color and a fill, by fill. `ink` = the chip's color, `r` = the radius that is left inside the borders. */
const PROPERTY: Record<string, (c: CanvasRenderingContext2D, ink: string, r: number, s: Settings, mm: number) => void> = {
  filled: (c, ink, r) => { c.fillStyle = ink; c.fillRect(-r, -r, 2 * r, 2 * r); },
  hatched: (c, ink, r, s, mm) => {
    const step = Math.max(0.2, s.ic2Gap + s.ic2Line) * mm;
    c.rotate((-s.ic2Angle * Math.PI) / 180);
    c.fillStyle = ink;
    for (let y = -Math.ceil((r * 1.5) / step) * step; y < r * 1.5; y += step) c.fillRect(-r * 1.5, y - (s.ic2Line * mm) / 2, r * 3, s.ic2Line * mm);
  },
  outlined: () => undefined, // the chip stays ivory
};

/** An icon in one color, on nothing: the game draws it dark on white, the dark part takes the color and the rest is see-through. */
async function iconIn(svg: SVGSVGElement, ink: string): Promise<HTMLCanvasElement> {
  const m = document.createElement('canvas');
  m.width = m.height = SIZE;
  await paintSvg(m.getContext('2d', { willReadFrequently: true })!, svg, SIZE, SIZE, 1, [-1.2, -1.2, 2.4, 2.4]);
  return tinted(m, ink);
}
function tinted(m: HTMLCanvasElement, ink: string): HTMLCanvasElement {
  const mc = m.getContext('2d')!;
  const px = mc.getImageData(0, 0, SIZE, SIZE), rgb = new Uint8ClampedArray(3);
  const n = parseInt(ink.replace('#', '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3'), 16);
  rgb.set([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  for (let q = 0; q < px.data.length; q += 4) {
    const dark = Math.min(1, (255 - px.data[q]) / 227);
    px.data[q + 3] = px.data[q + 3] * dark;
    px.data[q] = rgb[0]; px.data[q + 1] = rgb[1]; px.data[q + 2] = rgb[2];
  }
  mc.putImageData(px, 0, 0);
  return m;
}

/** `diameter` = of the flat top of the chip, in cm. */
export async function paintChip(kind: ChipKind, i: number, s: Settings, diameter: number, icons: HTMLElement, faces: HTMLElement): Promise<ChipArt> {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  const c = cv.getContext('2d')!;
  const R = SIZE / 2, mm = SIZE / (diameter * 10), style = Math.round(s.icStyle);
  const ink = colorHex(kind.color, true), ivory = s.colFront || '#fdfdfd', L = lookOf(s, style);
  // A chip that stands for no single property (the dealer) shows its icon instead.
  const asIcon = style === 1 || (style === 2 && !(kind.fill && PROPERTY[kind.fill])) || (style === 3 && !kind.key);
  const single = style === 2 && kind.fill === 'outlined';
  // The outer border is always the thicker one.
  const outer = Math.min(R, L.outer * mm), inner = single && !L.flip ? 0 : Math.min(R - outer, Math.min(L.inner, L.outer * 0.95) * mm);
  const disc = (r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(0, 0, Math.max(0, r), 0, Math.PI * 2); c.fill(); };
  c.translate(R, R);
  disc(R, L.flip ? ivory : ink);
  disc(R - outer, L.flip ? ink : ivory);
  const left = R - outer - inner;
  disc(left, ivory);
  c.beginPath(); c.arc(0, 0, Math.max(0, left), 0, Math.PI * 2); c.clip();
  if (asIcon) {
    const svg = icons.querySelector<SVGSVGElement>(`[data-chip="${i}"] svg`);
    if (svg) {
      const m = await iconIn(svg, ink);
      const art = style === 2 ? s.ic2Icon : L.art, w = (2 * left * art) / 100;
      c.rotate((L.turn * Math.PI) / 180);
      c.drawImage(m, -w / 2, -w / 2, w, w);
    }
  } else if (style === 2) PROPERTY[kind.fill!](c, ink, left, s, mm);
  else {
    const svg = faces.querySelector<SVGSVGElement>(`[data-face="${CSS.escape(kind.key!)}"] svg`);
    if (svg) {
      const m = document.createElement('canvas');
      m.width = m.height = SIZE;
      // The tile's own white becomes the ivory of the chip.
      const face = svg.cloneNode(true) as SVGSVGElement;
      face.innerHTML = face.innerHTML.replace(/#FFFDF8|#FFFFFF/gi, ivory);
      await paintSvg(m.getContext('2d')!, face, SIZE, SIZE);
      const w = (2 * left * L.art) / 100;
      c.rotate((L.turn * Math.PI) / 180);
      c.drawImage(m, -w / 2, -w / 2, w, w);
    }
  }
  return { cv, ink };
}

// ---------------------------------------------------------------- the 10 and 12 sided dice

export const faceKey = (f: DieFace): string => (f.kind === 'clover' ? 'clover' : `${f.prop}:${f.value}`);
/** The sides of the die: every color, shape and fill of the deck once, the rest are Clovers. Null if the deck has more values than the die has sides. */
export function identityFaces(tiles: ModelTile[], sides: Sides): DieFace[] | null {
  const lists = ['color', 'shape', 'fill'].map((prop) => {
    const have = new Set(tiles.filter((t) => !t.special && t.props[prop] !== undefined).map((t) => t.props[prop]));
    const known = (VALUE_OPTIONS[prop] ?? []).map((o) => o.value).filter((v) => have.has(v));
    return [...known, ...[...have].filter((v) => !known.includes(v))].map((value): DieFace => ({ kind: 'value', prop, value }));
  });
  // A color, a shape, a fill in turn, so the same kind is spread over the die, and the Clovers among them.
  const mixed = Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_x, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat(), clovers = sides - mixed.length;
  if (clovers < 0) return null;
  const every = Math.ceil(sides / Math.max(1, clovers));
  for (let i = 0; i < clovers; i++) mixed.splice(Math.min(mixed.length, i * every + every - 1), 0, { kind: 'clover' });
  return mixed;
}
/** The Clover and every value of the deck, if the three dice of the wall break can show all of them; otherwise null. */
export function breakFaces(tiles: ModelTile[]): DieFace[] | null {
  const all = identityFaces(tiles, 12);
  if (!all) return null;
  const at = all.flatMap((f) => (f.kind === 'value' ? [`${f.prop} ${dieValue(f.prop as DieKind, f.value)}`] : []));
  if (at.some((x) => x.endsWith('-1')) || new Set(at).size < at.length || DIE_KINDS.some((k) => !at.some((x) => x.startsWith(k)))) return null;
  return [{ kind: 'clover' }, ...all.filter((f) => f.kind === 'value')];
}
export function IdentitySource({ faces, hostRef }: { faces: DieFace[]; hostRef: React.RefObject<HTMLDivElement | null> }) {
  const once = faces.filter((f, i) => faces.findIndex((x) => faceKey(x) === faceKey(f)) === i);
  return (
    <div ref={hostRef} aria-hidden="true" data-no-apptext style={{ position: 'absolute', width: 40, height: 40, left: -9999, top: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      {once.map((f) => <div key={faceKey(f)} data-idface={faceKey(f)}>{dieFaceArt({ kind: 'die', seat: 0, faces: [f], face: 0 }, 0, 40)}</div>)}
    </div>
  );
}
/** One picture as the 2D game's dice have it, on nothing. */
async function facePicture(key: string, size: number, host: HTMLElement): Promise<HTMLCanvasElement> {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const svg = host.querySelector<SVGSVGElement>(`[data-idface="${CSS.escape(key)}"] svg`);
  if (svg) await paintSvg(cv.getContext('2d')!, svg, size, size, 1, (svg.getAttribute('viewBox') ?? '-1 -1 2 2').split(/[ ,]+/).map(Number));
  return cv;
}
/** All sides next to each other, for the die. */
export async function paintDie(faces: DieFace[], s: Settings, host: HTMLElement): Promise<HTMLCanvasElement> {
  const cell = 256, cv = document.createElement('canvas');
  cv.width = cell * faces.length; cv.height = cell;
  const c = cv.getContext('2d')!, w = (cell * s.idArt) / 100;
  await Promise.all(faces.map(async (f, i) => {
    const pic = await facePicture(faceKey(f), cell, host);
    c.save(); c.beginPath(); c.rect(i * cell, 0, cell, cell); c.clip();
    c.drawImage(pic, (i + 0.5) * cell - w / 2, (cell - w) / 2, w, w);
    c.restore();
  }));
  return cv;
}
/** The colors a chip with a shape or a fill can have: those of the tiles, and the green of the Clover. */
export const chipTints = (faces: DieFace[]): string[] => [...new Set([...faces.flatMap((f) => (f.kind === 'value' && f.prop === 'color' ? [f.value] : [])), ...DEALER_COLORS])];
/** The chip of a player who rolled this: the borders of the chip style in use and the picture inside, in the color it stands for. A shape or a fill has none and takes `tint`, the player's. */
export async function paintValueChip(f: DieFace, s: Settings, diameter: number, host: HTMLElement, tint: string): Promise<ChipArt> {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  const c = cv.getContext('2d')!, R = SIZE / 2, mm = SIZE / (diameter * 10), L = lookOf(s, Math.round(s.icStyle)), ivory = s.colFront || '#fdfdfd';
  const ink = f.kind === 'clover' ? colorHex('green', true) : f.prop === 'color' ? colorHex(f.value) : colorHex(tint, tint === 'green');
  const outer = Math.min(R, L.outer * mm), inner = Math.min(R - outer, Math.min(L.inner, L.outer * 0.95) * mm), left = R - outer - inner;
  const disc = (r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(0, 0, Math.max(0, r), 0, Math.PI * 2); c.fill(); };
  c.translate(R, R);
  disc(R, L.flip ? ivory : ink);
  disc(R - outer, L.flip ? ink : ivory);
  disc(left, ivory);
  if (f.kind === 'value' && f.prop === 'color') { disc(left * 0.8, ink); return { cv, ink }; }
  const w = 2 * left * (f.kind === 'clover' ? 0.86 : 0.68);
  const pic = await facePicture(faceKey(f), SIZE, host);
  c.drawImage(f.kind === 'clover' ? pic : tinted(pic, ink), -w / 2, -w / 2, w, w);
  return { cv, ink };
}

// ---------------------------------------------------------------- the dealer die

type Shape = 'dot' | 'line' | 'face';
/** The standard shape that goes with a color; green is always the Clover. */
const DEALER_SHAPES: Record<string, Shape> = { red: 'line', blue: 'dot', yellow: 'face' };
/** For a deck whose specials have no fill of their own. */
const DEALER_FILLS: Record<string, string> = { red: 'filled', blue: 'hatched', yellow: 'outlined' };

function shapeIn(shape: Shape, ink: string): HTMLCanvasElement {
  const m = document.createElement('canvas');
  m.width = m.height = SIZE;
  const c = m.getContext('2d')!;
  c.fillStyle = c.strokeStyle = ink;
  c.beginPath();
  if (shape === 'dot') { c.arc(SIZE / 2, SIZE / 2, SIZE * 0.27, 0, Math.PI * 2); c.fill(); }
  if (shape === 'face') c.fillRect(SIZE * 0.25, SIZE * 0.25, SIZE * 0.5, SIZE * 0.5);
  if (shape === 'line') { c.lineWidth = SIZE * 0.2; c.moveTo(SIZE * 0.22, SIZE * 0.78); c.lineTo(SIZE * 0.78, SIZE * 0.22); c.stroke(); }
  return m;
}
/**
 * All six sides next to each other. Style 1 = plain colors, 2 = with the standard shapes (green: the Clover), 3 = these with fills, 4 = with the specials,
 * 5 = these with fills. The fills are those of the special of the same color, drawn as on the tiles: Solid = a white shape on the color,
 * Fill = a colored shape on white with a border, Hatch = a colored shape on stripes. The Clover has no fill of its own and stays solid.
 */
export async function paintDealerDie(style: number, border: number, kinds: ChipKind[], icons: HTMLElement): Promise<HTMLCanvasElement> {
  const cell = 256, white = '#fbfaf5', cv = document.createElement('canvas');
  cv.width = cell * 6; cv.height = cell;
  const c = cv.getContext('2d')!;
  const sides = await Promise.all(DEALER_SIDES.map(async (seat) => {
    if (seat === null) return null; // blank
    const color = DEALER_COLORS[seat], at = kinds.findIndex((k) => k.color === color), ink = colorHex(color, color === 'green');
    const shape = style === 2 || style === 3 ? DEALER_SHAPES[color] : undefined;
    const svg = style > 1 && !shape ? icons.querySelector<SVGSVGElement>(`[data-chip="${at}"] svg`) : null;
    const fill = (style === 3 || style === 5) && color !== 'green' ? kinds[at]?.fill ?? DEALER_FILLS[color] : 'filled';
    const [light, own] = await Promise.all([white, ink].map(async (tint) => (shape ? shapeIn(shape, tint) : svg ? iconIn(svg, tint) : null)));
    return { ink, fill, light, own };
  }));
  sides.forEach((x, side) => {
    if (!x) return;
    const panel = () => sidePanel(c, cell, border);
    // Inside the border of a Fill there is less room.
    const size = cell * (x.fill === 'outlined' ? 0.64 : 0.78), put = (m: HTMLCanvasElement | null, dx = 0, dy = 0) => { if (m) c.drawImage(m, (cell - size) / 2 + dx, (cell - size) / 2 + dy, size, size); };
    c.save();
    c.translate(side * cell, 0);
    panel(); c.clip();
    c.fillStyle = c.strokeStyle = x.ink;
    if (x.fill === 'filled') { c.fillRect(0, 0, cell, cell); put(x.light); c.restore(); return; }
    if (x.fill === 'hatched') {
      c.lineWidth = cell * 0.045;
      for (let o = -1; o < 1; o += 0.13) { c.beginPath(); c.moveTo(o * cell, cell); c.lineTo((o + 1) * cell, 0); c.stroke(); }
      // White keeps the shape apart from the stripes: an edge, or a disc behind the lines of a special.
      if (style === 5) { c.fillStyle = white; c.beginPath(); c.arc(cell / 2, cell / 2, cell * 0.35, 0, Math.PI * 2); c.fill(); }
      else for (let a = 0; a < 24; a++) put(x.light, Math.cos((a * Math.PI) / 12) * cell * 0.04, Math.sin((a * Math.PI) / 12) * cell * 0.04);
    }
    c.lineWidth = cell * 0.1; panel(); c.stroke();
    put(x.own);
    c.restore();
  });
  return cv;
}
