/**
 * Scoring rules of one sketcher deck. Defaults copy the game's MAUVE_SCORING (3-property deck);
 * the live game is not affected by edits made here.
 */
import { MAUVE_SCORING } from './mauveScoring.ts';
import type { SlotRule, HandRule } from './mauveProbability.ts';

export interface CustomSetRule {
  id: string;
  name: string;
  /** Points added for every group in a hand that matches this rule. */
  points: number;
  /** Which groups count (size, properties, sequence, specials, ...). */
  slot: SlotRule;
  /** The pattern is also a valid set of its own kind, so hands can use it (even if the standard rules do not accept it). */
  makesSet?: boolean;
  /** Made from a set row in the sketcher (the row's points are the source). */
  rowId?: string;
}

/** Made from a set row: who may claim a discard to complete a set of this pattern. */
export interface ClaimRule {
  id: string;
  name: string;
  slot: SlotRule;
  scope: 'any' | 'next' | 'none';
  rowId: string;
  /** Sets of 4+: after claiming (or exposing) it you draw one more tile, then discard. */
  drawExtra?: boolean;
  /** Sets of 4+: you may expose it on your own turn when you hold all its tiles, then draw a tile. */
  exposeOnTurn?: boolean;
}

/** Made from a hand row with typed points: a hand with groups matching every slot (each by a different group) scores `points` once. */
export interface CustomHandRule {
  id: string;
  name: string;
  points: number;
  slots: SlotRule[];
  rowId?: string;
  /** Made from a hand type (feature 3): the hand has exactly these groups and meets these whole-hand conditions. */
  conId?: string;
  hand?: HandRule;
}

export interface DeckScoring {
  baseWinPoints: number;
  minWinPoints: number;
  /** Most points a hand may score; higher totals are clamped (0 = no limit). */
  maxPoints?: number;
  concealed: number;
  selfDraw: number;
  lockedWin: number;
  /** Extra points for locking within the first `earlyLockDraws` draws (default 1 point, 3 draws). */
  earlyLock?: number;
  earlyLockDraws?: number;
  /** What a hand that is complete when dealt pays, in place of its own points (not set = 50); Max points still caps it. */
  dealtWin?: number;
  /** Flat bonus for a complete hand with no special tile in any set (default 1). */
  noSpecials?: number;
  /** Points per set kind: pure_triple, set_3same, set_2same, set_1same, set_0same. */
  setBasePoints: Record<string, number>;
  specialTripleBaseExtra: number;
  /** Bonus when every set in the hand has this kind (e.g. set_1same = "all 1-match"). */
  allKind: Record<string, number>;
  /** Replacement values when all-different sets are switched on. */
  allDiffOverrides: Record<string, number>;
  twoValues: number;
  /** Bonus when a hand uses a single value of that property. */
  singleValue: Record<string, number>;
  pureTripleTiers: { threeOrMore: number; all: number };
  /** Number of different Triples -> bonus (highest reached tier is paid). */
  specialTripleTiers: Record<number, number>;
  pureAndSpecialTiersStack: boolean;
  jackpot: { enabled: boolean; label: string; points: number; winningTileMustBeSelfDrawn: boolean };
  customSetRules: CustomSetRule[];
  customHandRules?: CustomHandRule[];
  /** Who may claim sets of a pattern (from set rows). */
  claimRules?: ClaimRule[];
}

export function defaultScoring(): DeckScoring {
  const S = MAUVE_SCORING;
  return {
    baseWinPoints: S.baseWinPoints,
    minWinPoints: S.minWinPointsDefault,
    maxPoints: 0,
    concealed: S.concealed,
    selfDraw: S.selfDraw,
    lockedWin: S.lockedWin,
    earlyLock: S.earlyLock,
    earlyLockDraws: S.earlyLockDraws,
    noSpecials: 0,
    setBasePoints: { pure_triple: 0, set_3same: 0, set_2same: 0, set_1same: 0, set_0same: 0 },
    specialTripleBaseExtra: S.specialTripleBaseExtra,
    allKind: { set_3same: 0, set_2same: S.allTwoMatch, set_1same: S.allOneMatch, set_0same: S.allAllDifferent },
    allDiffOverrides: { set_2same: S.allDifferentOnOverrides.allTwoMatch, set_1same: S.allDifferentOnOverrides.allOneMatch, twoValues: S.allDifferentOnOverrides.twoValues },
    twoValues: S.twoValues,
    singleValue: { color: S.singleValue.color, count: S.singleValue.count, shape: S.singleValue.shape, fill: 7 },
    // Leis (2026-12-14): no bonus for 3+ Triples; the bonus is only for a hand of all Triples.
    pureTripleTiers: { threeOrMore: 0, all: S.pureTripleTiers.all },
    specialTripleTiers: { 1: S.specialTripleTiers[1], 2: S.specialTripleTiers[2], 3: S.specialTripleTiers[3] },
    pureAndSpecialTiersStack: S.pureAndSpecialTiersStack,
    jackpot: { enabled: S.jackpot.enabled, label: S.jackpot.label, points: S.jackpot.points, winningTileMustBeSelfDrawn: S.jackpot.winningTileMustBeSelfDrawn },
    customSetRules: [],
    customHandRules: [],
    claimRules: [],
  };
}

/** Fill in anything an older saved deck lacks. */
export function normalizeScoring(s: Partial<DeckScoring> | undefined): DeckScoring {
  const d = defaultScoring();
  if (!s) return d;
  // Decks saved while self-draw and lock were worth 2 each: the defaults are now 1 each.
  const old = s.selfDraw === 2 && s.lockedWin === 2;
  const oldPure = s.pureTripleTiers?.threeOrMore === 10;
  const oldOneMatch = s.allKind?.set_1same === 3;
  return {
    ...d,
    ...s,
    ...(old ? { selfDraw: d.selfDraw, lockedWin: d.lockedWin } : {}),
    setBasePoints: { ...d.setBasePoints, ...(s.setBasePoints ?? {}) },
    allKind: { ...d.allKind, ...(s.allKind ?? {}), ...(oldOneMatch ? { set_1same: 0 } : {}) },
    allDiffOverrides: { ...d.allDiffOverrides, ...(s.allDiffOverrides ?? {}) },
    singleValue: { ...d.singleValue, ...(s.singleValue ?? {}) },
    pureTripleTiers: { ...d.pureTripleTiers, ...(s.pureTripleTiers ?? {}), ...(oldPure ? { threeOrMore: 0 } : {}) },
    specialTripleTiers: { ...d.specialTripleTiers, ...(s.specialTripleTiers ?? {}) },
    jackpot: { ...d.jackpot, ...(s.jackpot ?? {}) },
    customSetRules: s.customSetRules ?? [],
    customHandRules: s.customHandRules ?? [],
    claimRules: s.claimRules ?? [],
  };
}

export function kindLabel(kind: string): string {
  if (kind === 'pure_triple') return 'Triple';
  if (kind === 'set_0same') return 'all-different';
  const m = /^set_(\d+)same$/.exec(kind);
  return m ? `${m[1]}-match` : kind;
}

export interface PatternSum {
  /** Kinds of the standard sets only: special triples are left out. */
  kinds: string[];
  /** Kinds of every set incl. special triples: the "all N-match sets" bonuses need every set to be exactly that kind. */
  allKinds?: string[];
  specialTripleKinds: number;
  distinct: Record<string, number>;
}

export function patternBonusesGeneric(
  sum: PatternSum,
  allDiffOn: boolean,
  S: DeckScoring,
  props: string[]
): Array<{ label: string; points: number }> {
  const out: Array<{ label: string; points: number }> = [];
  const kinds = sum.kinds;
  const ov = allDiffOn ? S.allDiffOverrides : {};
  const exactKinds = sum.allKinds ?? kinds;
  for (const [k, pts] of Object.entries(S.allKind)) {
    if (exactKinds.length > 0 && exactKinds.every((x) => x === k) && (k !== 'set_0same' || allDiffOn)) {
      if ((ov[k] ?? pts) !== 0) out.push({ label: `All ${kindLabel(k)} sets`, points: ov[k] ?? pts });
    }
  }
  const pureCount = kinds.filter((k) => k === 'pure_triple').length;
  let pureBonus: { label: string; points: number } | null = null;
  if (kinds.length > 0 && pureCount === kinds.length) pureBonus = { label: 'All Triples', points: S.pureTripleTiers.all };
  else if (pureCount >= 3 && S.pureTripleTiers.threeOrMore !== 0) pureBonus = { label: '3+ Triples', points: S.pureTripleTiers.threeOrMore };
  let specialBonus: { label: string; points: number } | null = null;
  if (sum.specialTripleKinds > 0) {
    const tiers = Object.keys(S.specialTripleTiers).map(Number).sort((a, b) => a - b);
    const reached = tiers.filter((t) => t <= sum.specialTripleKinds).pop();
    if (reached !== undefined) {
      specialBonus = { label: reached === 1 ? 'Special triple' : `${reached} special triples`, points: S.specialTripleTiers[reached] };
    }
  }
  if (S.pureAndSpecialTiersStack) {
    if (pureBonus) out.push(pureBonus);
    if (specialBonus) out.push(specialBonus);
  } else {
    const pick = [pureBonus, specialBonus].filter((b): b is { label: string; points: number } => Boolean(b)).sort((a, b) => b.points - a.points)[0];
    if (pick) out.push(pick);
  }
  const twoProps: string[] = [];
  for (const p of props) {
    const n = sum.distinct[p] ?? 0;
    if (n === 0) continue;
    if (n === 1) {
      const names: Record<string, string> = { color: 'Single Color', count: 'Single Number', shape: 'Single Shape', fill: 'Single Fill' };
      out.push({ label: names[p] ?? `Single ${p}`, points: S.singleValue[p] ?? 0 });
    } else if (n === 2) {
      const two: Record<string, string> = { color: '2 Colors', count: '2 Numbers', shape: '2 Shapes', fill: '2 Fills' };
      twoProps.push(two[p] ?? `2 ${p}`);
    }
  }
  if (twoProps.length > 0) out.push({ label: twoProps.join(' + '), points: ov.twoValues ?? S.twoValues });
  return out;
}
