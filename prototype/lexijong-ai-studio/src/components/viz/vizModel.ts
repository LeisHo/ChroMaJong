import { scoreTileGroups, scoreTileGroupsNeutralSpecials, activeScoring } from '../../../shared/mauveProbability.ts';
import { TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';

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
  /** Where each hand-type marker was dragged to (types never moved keep their default place in the line). */
  markers: Record<string, { x: number; y: number }>;
  /** Hue (0-360) given to each hand type the first time it was seen, so colors never change afterwards. */
  hues: Record<string, number>;
  /** Extrusion length multiplier (1 = 5x the tile thickness). */
  ext: number;
  colSp: number;
  rowSp: number;
  /** Properties in order: 1st = X, 2nd = Y, 3rd = Z (extrusion). */
  axisOrder: string[];
  /** Specials count when linking hands to hand types. */
  specials: boolean;
  /** Also draw (faintly) the hand types a hand meets but that a stricter type replaced. */
  showReplaced: boolean;
}

export const defaultViz = (): VizState => ({ version: 1, hands: [], markers: {}, hues: {}, ext: 1, colSp: 1.7, rowSp: 2.0, axisOrder: ['color', 'shape', 'fill'], specials: true, showReplaced: false });

export function loadViz(): VizState {
  try {
    const v = JSON.parse(localStorage.getItem(VIZ_KEY) ?? 'null') as Partial<VizState> | null;
    if (!v || v.version !== 1) return defaultViz();
    return { ...defaultViz(), ...v, hands: Array.isArray(v.hands) ? v.hands : [], markers: v.markers ?? {}, hues: v.hues ?? {} };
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
    out.push({ id: r.conId, name: r.name || 'Hand type', points: r.points });
  }
  return out.sort((a, b) => a.points - b.points || a.name.localeCompare(b.name));
}

export const isSpecialKey = (k: string): boolean => !!TYPES[TYPE_INDEX[k]]?.special;

export interface Qualification {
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
    return { linked: [...paidFull], replaced: [...matchedFull].filter((id) => !paidFull.has(id)), lost: [] };
  }
  const part = scoreTileGroupsNeutralSpecials(hand.groups, true);
  const paid = new Set(part.paidTypes ?? []);
  const matched = new Set((part.matchedTypes ?? []).map((m) => m.id).filter((x): x is string => !!x));
  return {
    linked: [...paid],
    replaced: [...matched].filter((id) => !paid.has(id)),
    lost: [...paidFull].filter((id) => !paid.has(id)),
  };
}
