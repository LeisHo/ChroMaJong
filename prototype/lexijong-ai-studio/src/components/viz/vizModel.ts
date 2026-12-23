import { scoreTileGroups, scoreTileGroupsNeutralSpecials, activeScoring } from '../../../shared/mauveProbability.ts';
import { TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import type { DeckGameDef } from '../../../shared/deckGame.ts';
import type { CustomHandRule, DeckScoring } from '../../../shared/deckScoring.ts';

/** A 0-point hand type is switched off as a scoring rule; the visualizer still wants its markers, so they get this token value (never shown: points are rounded). */
const ZERO_EPS = 0.001;
/** The deck's scoring plus its 0-point hand types as near-zero rules, for the visualizer only (the game's scoring is untouched). */
export function vizScoring(deck: DeckGameDef): DeckScoring {
  const have = new Set((deck.scoring.customHandRules ?? []).map((r) => r.conId));
  const extra: CustomHandRule[] = (deck.studies ?? [])
    .filter((c) => (c.kind ?? 'hand') === 'hand' && !c.off && !c.points && !have.has(c.id) && c.spec?.slots?.[0])
    .map((c) => ({
      id: `hcon:${c.id}`,
      name: c.name || 'Hand type',
      points: ZERO_EPS,
      slots: c.spec.uniform ? Array.from({ length: c.spec.numSets }, () => c.spec.slots[0]) : c.spec.slots.slice(0, c.spec.numSets),
      conId: c.id,
      hand: c.spec.hand,
    }));
  return extra.length ? { ...deck.scoring, customHandRules: [...(deck.scoring.customHandRules ?? []), ...extra] } : deck.scoring;
}

/** Everything the hand visualizer keeps. It lives in one save key, so it syncs to GitHub like every other save. */
export const VIZ_KEY = 'chromajong.handviz.v1';

export interface VizHand {
  id: string;
  title: string;
  /** Sets and the pair as lists of tile keys. */
  groups: string[][];
  left: string[];
}
export interface VizState {
  version: 1;
  hands: VizHand[];
  /** Where each hand-type marker was dragged to, as fractions of the marker band (types never moved keep their default place). */
  mpos: Record<string, { x: number; y: number }>;
  /** Most hands that may belong to one hand type; a hand that qualifies for a full type is not shown. */
  maxPer: number;
  /** Hue (0-360) given to each hand type the first time it was seen, so colors never change afterwards. */
  hues: Record<string, number>;
  /** Gaps between the hand units: columns (x), rows (y), layers (z, a multiple of the column gap). */
  colSp: number;
  rowSp: number;
  ext: number;
  /** Hands are ordered by the value they mostly use of each property, first property first. */
  axisOrder: string[];
  /** Specials count when linking hands to hand types. */
  specials: boolean;
  /** Also draw (faintly) the hand types a hand meets but that a stricter type replaced. */
  /** Include the lesser hand types a hand meets but that are not scored (outranked by, or not stacking with, a scored type). */
  lesser: boolean;
  /** Gap between units (x1), gap between property groups (x1). */
  unitSp: number;
  groupSp: number;
  /** Hand types switched on (highlighted). null = nothing highlighted yet, everything shows normally. */
  active: string[] | null;
  /** Most units per row / most rows inside a property block (0 = automatic). */
  maxCols: number;
  maxRows: number;
  unitSize: number;
  /** Hue (0-360) of the first and last hand type in the gradient, and colors picked per hand type (right-click a marker). */
  /** Thickness of the hand type outline on the units (pixels). */
  outlineW: number;
  /** Opacity of the connecting lines (0-1). */
  lineOpacity: number;
  /** How strongly busy hand types' lines are thinned out so they look as clear as sparse ones (0 = off). */
  lineBalance: number;
  /** Sideways offset of each block of units (matrix, outside, none), set by dragging them. */
  blockX: Record<string, number>;
  /** Deck whose hand types are shown ('' = the main deck). */
  deckId: string;
  /** Hand types unticked in the Filters panel ('__none' = hands with no type): their units and lines are not shown. */
  hiddenTypes: string[];
  /** Hand-type groups opened in the hands list (all start closed). */
  openGroups: string[];
  /** Minimum desired units for every combination of the three sort properties (a color/shape/fill group); 0 = off. Never hides units: it only picks hands for thin groups first. */
  minCell: number;
  /** Filters (highlight the matching units): points range, number-of-hand-types range (null = off) and hand contents. */
  /** Floating panels: where each was dragged to and whether it is collapsed. */
  panels: Record<string, { x?: number; y?: number; w?: number; collapsed?: boolean }>;
  fPts: [number, number] | null;
  fTypes: [number, number] | null;
  fTriple: boolean;
  fQuad: boolean;
  fSp3: boolean;
  fSp2: boolean;
  fClover: boolean;
  gradFrom: number;
  gradTo: number;
  typeColors: Record<string, string>;
}

export const defaultViz = (): VizState => ({ version: 1, hands: [], mpos: {}, maxPer: 30, hues: {}, ext: 1, colSp: 1.8, rowSp: 1.8, axisOrder: ['color', 'shape', 'fill'], specials: true, lesser: true, unitSp: 1, groupSp: 1, active: null, maxCols: 0, maxRows: 0, unitSize: 1, outlineW: 2.4, lineOpacity: 1, lineBalance: 0.75,
    blockX: {}, deckId: '', hiddenTypes: [], openGroups: [], minCell: 0, panels: {}, fPts: null, fTypes: null, fTriple: false, fQuad: false, fSp3: false, fSp2: false, fClover: false, gradFrom: 215, gradTo: 0, typeColors: {} });

export function loadViz(): VizState {
  try {
    const v = JSON.parse(localStorage.getItem(VIZ_KEY) ?? 'null') as Partial<VizState> | null;
    if (!v || v.version !== 1) return defaultViz();
    return { ...defaultViz(), ...v, hands: Array.isArray(v.hands) ? v.hands : [], mpos: v.mpos ?? {}, hues: v.hues ?? {}, typeColors: v.typeColors ?? {}, panels: v.panels ?? {} };
  } catch {
    return defaultViz();
  }
}
export function saveViz(v: VizState): void {
  try {
    localStorage.setItem(VIZ_KEY, JSON.stringify(v));
  } catch {
    /* storage full: the hands stay for this visit */
  }
}

let uidN = 0;
export const vizUid = () => `vh${Date.now().toString(36)}${(uidN++).toString(36)}`;

export interface HandTypeInfo {
  id: string;
  name: string;
  points: number;
}
/** Every hand type of the active deck (switched-off ones are not in the deck's rules). */
export function handTypesOfDeck(): HandTypeInfo[] {
  const seen = new Set<string>();
  const out: HandTypeInfo[] = [];
  for (const r of activeScoring().customHandRules ?? []) {
    if (!r.conId || seen.has(r.conId) || !r.points || r.slots.length === 0) continue;
    seen.add(r.conId);
    out.push({ id: r.conId, name: r.name || 'Hand type', points: Math.round(r.points) });
  }
  return out.sort((a, b) => a.points - b.points || a.name.localeCompare(b.name));
}

/** The value of a property a hand uses most (special tiles have none for most properties). */
export function dominantValue(hand: VizHand, prop: string): string {
  const n = new Map<string, number>();
  for (const k of [...hand.groups.flat(), ...hand.left]) {
    const t = TYPES[TYPE_INDEX[k]];
    const v = t && !t.special ? String(t.props[prop] ?? '') : '';
    if (v) n.set(v, (n.get(v) ?? 0) + 1);
  }
  let c = 0;
  for (const k of n.values()) if (k > c) c = k;
  // Equal counts: pick one of the tied values by a hash of the hand, not the first tile's value (that always favoured the
  // value that sorts first, i.e. red).
  const tied = [...n.entries()].filter(([, k]) => k === c).map(([v]) => v).sort();
  if (tied.length <= 1) return tied[0] ?? '';
  let hsh = 7;
  for (const ch of [...hand.groups.flat(), ...hand.left].join(',')) hsh = (hsh * 31 + ch.charCodeAt(0)) | 0;
  return tied[Math.abs(hsh) % tied.length];
}

export const isSpecialKey = (k: string): boolean => !!TYPES[TYPE_INDEX[k]]?.special;

export interface Qualification {
  /** Points the hand scores with the deck's rules (cached here so the page never scores a hand twice). */
  total: number;
  /** Hand types linked with the current Specials setting. */
  linked: string[];
  /** Met, but a stricter type replaced them (only when "show replaced" is on). */
  replaced: string[];
  /** Linked while specials count, gone with specials off (drawn grey). */
  lost: string[];
}

/**
 * Which hand types a hand pays, by the deck's own scoring (stacking and "stricter type replaces looser" included).
 * With Specials off the special tiles still count as sets/pairs, but give no color or fill to the whole-hand conditions
 * (like the "w/o Special Tiles" variants): a type that only holds because of their color or fill disconnects.
 */
export function qualify(hand: VizHand, specials: boolean): Qualification {
  const full = scoreTileGroups(hand.groups, true);
  const paidFull = new Set(full.paidTypes ?? []);
  const matchedFull = new Set((full.matchedTypes ?? []).map((m) => m.id).filter((x): x is string => !!x));
  const hasSpecial = hand.groups.some((g) => g.some(isSpecialKey));
  if (specials || !hasSpecial) {
    return { total: Math.round(full.total), linked: [...paidFull], replaced: [...matchedFull].filter((id) => !paidFull.has(id)), lost: [] };
  }
  const part = scoreTileGroupsNeutralSpecials(hand.groups, true);
  const paid = new Set(part.paidTypes ?? []);
  const matched = new Set((part.matchedTypes ?? []).map((m) => m.id).filter((x): x is string => !!x));
  return {
    total: Math.round(full.total),
    linked: [...paid],
    replaced: [...matched].filter((id) => !paid.has(id)),
    lost: [...paidFull].filter((id) => !paid.has(id)),
  };
}

/** What a hand contains, for the filter checkboxes. Triple/quad = identical tiles (3 / 4); specials sets = every tile special; clover set = 3+ clover tiles. */
export function handFacts(h: VizHand): { triple: boolean; quad: boolean; sp3: boolean; sp2: boolean; clover: boolean } {
  const f = { triple: false, quad: false, sp3: false, sp2: false, clover: false };
  for (const g of h.groups) {
    const same = g.length > 0 && g.every((k) => k === g[0]);
    const allSpecial = g.length > 0 && g.every(isSpecialKey);
    if (same && g.length === 3) f.triple = true;
    if (g.length >= 4 && same) f.quad = true;
    if (allSpecial && g.length === 3) f.sp3 = true;
    if (allSpecial && g.length === 2) f.sp2 = true;
    if (g.length >= 3 && g.every((k) => k.includes('clover'))) f.clover = true;
  }
  return f;
}
