/**
 * MauveJaune scoring, payment and jackpot rules.
 *
 * Everything tunable lives in MAUVE_SCORING below, so the open questions in
 * docs/MECHANICS_AND_SCORING_BRIEF.md can be changed in one place.
 * Values follow the brief (2026-12-14): +1 point each time a pattern gets half as
 * likely as an ordinary win, whole numbers, bonuses add up.
 */
import type {
  MauvePlayerState,
  MauveRuleConfig,
  MauveSetKind,
  MauveTile,
  MauveWinBreakdown,
  SpecialTileShape,
} from './mauveTypes.ts';

type ScoredTile = Pick<MauveTile, 'color' | 'count' | 'shape' | 'special' | 'key'>;

export const MAUVE_SCORING = {
  /** Copies of each standard tile type (27 types). */
  copiesPerTile: 4,
  /** Set only while a sketcher deck is test-played: copies of each game tile key (missing key = 0). */
  testDeckCopies: null as Record<string, number> | null,
  /** Set only while a sketcher deck is test-played: who may claim a discard for a set of these 3 tiles. */
  claimOverride: null as null | ((tiles: ScoredTile[]) => 'any' | 'next' | 'none' | undefined),
  /** Set only while a sketcher deck is test-played: extra bonuses (custom rules) for a scored hand. */
  extraBonuses: null as null | ((sets: Array<{ tiles: ScoredTile[] }>) => Array<{ label: string; points: number }>),
  /** Copies of each special tile (Red Clover, Blue Moon, Yellow Sun). Brief: 4 (undecided). */
  specialCopiesDefault: 4,
  specialCopiesOptions: [0, 2, 3, 4, 5, 6, 8],

  /**
   * Points every win starts with. Winning alone earns nothing (Leis, 2026-12-14): bonuses are the
   * only source of points. Set to 1 to make an ordinary win worth 1.
   */
  baseWinPoints: 0,
  /** Minimum total points to declare a win. Leis set the default to 4 (2026-12-14); the lobby can change it. */
  minWinPointsDefault: 4,
  /** Default for the gameplay-setup "max points": the cap on any win (and, without a deck, the value of a hand dealt complete). */
  maxPointsDefault: 20,
  /** What a hand dealt complete pays in a deck that has no number of its own (Leis, 12-26: 50). Flat: it replaces the hand's own points. */
  dealtWinDefault: 50,
  minWinPointsOptions: [0, 1, 2, 3, 4, 6],

  /** Base points per set (brief open question 3). 0 = everything comes from the pattern table. */
  setBasePoints: {
    pure_triple: 0,
    set_2same: 0,
    set_1same: 0,
    set_0same: 0,
  } as Record<MauveSetKind, number>,
  /** Extra base points for a special (Clover/Moon/Sun) Triple, on top of setBasePoints. */
  specialTripleBaseExtra: 0,

  /** Self-drawn 4th tile added to a Triple (the player then draws a replacement tile). Per 4-tile set. */
  kongBonus: 1,
  /** Whole hand concealed (no claimed sets), whether won by self-draw or on a claimed discard. No per-set concealed points. */
  concealed: 1,
  selfDraw: 1,
  /** Winning with a locked hand (see `lock`). Stacks with every other bonus. */
  lockedWin: 1,
  /** Extra points when the hand was locked within the first `earlyLockDraws` draws (the draw of the lock turn counts). */
  earlyLock: 1,
  earlyLockDraws: 3,
  allOneMatch: 0, // Leis (2026-12-14): all 1-match sets is worth nothing
  allTwoMatch: 6,
  /** Only reachable when all-different sets are switched on. */
  allAllDifferent: 7,
  /** Exactly 2 values in at least one property (awarded once per hand). */
  twoValues: 4,
  /** Single value of a property, per property (they stack if a hand is single in two). */
  singleValue: { color: 7, count: 7, shape: 8 },
  /** Triple tiers: only the highest tier reached is paid. "all" = every set is a Triple. */
  pureTripleTiers: { threeOrMore: 0, all: 14 },
  /** Triple tiers by how many of Clover/Moon/Sun triples the hand holds (highest only). */
  specialTripleTiers: { 1: 4, 2: 10, 3: 16 } as Record<1 | 2 | 3, number>,
  /**
   * false: a hand gets only the larger of its Triple tier and its special-triple tier
   * (both measure "lots of identical triples", so stacking would double count).
   */
  pureAndSpecialTiersStack: false,

  /**
   * Lock-in (like a riichi declaration): when the hand is one tile from winning, a player may lock it with
   * their discard. A locked hand cannot change: every drawn tile that does not win is discarded at once,
   * and melds cannot be claimed (a winning claim is still allowed).
   */
  lock: {
    enabled: true,
    /** false: any hand one tile from a (min-points) win may lock; true: only fully concealed hands. */
    requiresConcealed: false,
  },

  /** When all-different sets are on, these values replace the ones above (sim, brief section 7.5). */
  allDifferentOnOverrides: { allOneMatch: 5, allTwoMatch: 8, twoValues: 6 },

  jackpot: {
    enabled: true,
    label: 'Truly Bad Hand',
    /** Brief: +7 if the winning tile may be claimed, +10 if it must also be self-drawn. */
    points: 10,
    /** All other tiles are always self-drawn (no claimed sets). This controls the winning tile. */
    winningTileMustBeSelfDrawn: false,
    /** true: the jackpot is a limit hand and pays exactly `points`, nothing else is added. */
    isLimitHand: true,
    /** Properties that must show exactly 3/3/3 among the 9 standard tiles (balanced version). */
    balancedPropertiesRequired: 2,
  },
};

export type MauveScoringConfig = typeof MAUVE_SCORING;

export interface MauveHandScore {
  setPoints: number;
  concealedBonus: number;
  selfDrawBonus: number;
  lockedBonus: number;
  handBonuses: Array<{ label: string; points: number }>;
  total: number;
}

export function getSetBasePoints(
  kind: MauveSetKind,
  tiles?: Array<Pick<MauveTile, 'special'>>
): number {
  const base = MAUVE_SCORING.setBasePoints[kind] ?? 0;
  if (kind === 'pure_triple' && tiles?.some((t) => Boolean(t.special))) {
    return base + MAUVE_SCORING.specialTripleBaseExtra;
  }
  return base;
}

const PROPERTY_LABELS = {
  color: { single: 'Single Color', two: '2 Colors' },
  count: { single: 'Single Number', two: '2 Numbers' },
  shape: { single: 'Single Shape', two: '2 Shapes' },
} as const;

/** Property value of a tile. Special tiles only take part in color patterns (Leis, 2026-12-14): callers skip them for number and shape. */
function propertyValue(t: ScoredTile, prop: 'color' | 'count' | 'shape'): string {
  return String(t[prop]);
}

/** Everything the pattern bonuses depend on, so they can be computed without tile objects. */
export interface PatternSummary {
  /** Kinds of every set, special triples included: "all 1-/2-match sets" must be exact, so one special triple among them breaks it. */
  allKinds?: string[];
  /** Kind of every scored standard set (special triples are left out: they only count in the special tiers and in color). */
  kinds: MauveSetKind[];
  /** How many different special (Clover/Moon/Sun) Triples are among the sets (0-3). */
  specialTripleKinds: number;
  /** Distinct values of each property across the tiles of the scored sets. Color includes special tiles; number and shape count standard tiles only. */
  distinct: { color: number; count: number; shape: number };
}

export function patternBonusesFromSummary(
  sum: PatternSummary,
  allDiffOn = false
): Array<{ label: string; points: number }> {
  const S = MAUVE_SCORING;
  const allOneMatch = allDiffOn ? S.allDifferentOnOverrides.allOneMatch : S.allOneMatch;
  const allTwoMatch = allDiffOn ? S.allDifferentOnOverrides.allTwoMatch : S.allTwoMatch;
  const twoValues = allDiffOn ? S.allDifferentOnOverrides.twoValues : S.twoValues;

  const bonuses: Array<{ label: string; points: number }> = [];
  const kinds = sum.kinds;
  const exact = sum.allKinds ?? kinds;

  if (exact.length > 0) {
    if (allOneMatch !== 0 && exact.every((k) => k === 'set_1same')) bonuses.push({ label: 'All 1-match sets', points: allOneMatch });
    if (exact.every((k) => k === 'set_2same')) bonuses.push({ label: 'All 2-match sets', points: allTwoMatch });
    if (exact.every((k) => k === 'set_0same')) bonuses.push({ label: 'All all-different sets', points: S.allAllDifferent });
  }

  const pureCount = kinds.filter((k) => k === 'pure_triple').length;
  let pureBonus: { label: string; points: number } | null = null;
  if (kinds.length > 0 && pureCount === kinds.length) {
    pureBonus = { label: 'All Triples', points: S.pureTripleTiers.all };
  }
  // Only a hand made entirely of Triples scores a pure bonus (3 of 4 earns nothing).

  const nSpecial = Math.min(3, sum.specialTripleKinds);
  let specialBonus: { label: string; points: number } | null = null;
  if (nSpecial > 0) {
    const label =
      nSpecial === 3 ? 'All 3 special triples' : nSpecial === 2 ? '2 special triples' : 'Special triple';
    specialBonus = { label, points: S.specialTripleTiers[nSpecial as 1 | 2 | 3] };
  }
  if (S.pureAndSpecialTiersStack) {
    if (pureBonus) bonuses.push(pureBonus);
    if (specialBonus) bonuses.push(specialBonus);
  } else {
    const pick = [pureBonus, specialBonus]
      .filter((b): b is { label: string; points: number } => Boolean(b))
      .sort((a, b) => b.points - a.points)[0];
    if (pick) bonuses.push(pick);
  }

  const twoProps: string[] = [];
  for (const prop of ['color', 'count', 'shape'] as const) {
    const n = sum.distinct[prop];
    if (n === 0) continue;
    if (n === 1) bonuses.push({ label: PROPERTY_LABELS[prop].single, points: S.singleValue[prop] });
    else if (n === 2) twoProps.push(PROPERTY_LABELS[prop].two);
  }
  if (twoProps.length > 0) bonuses.push({ label: twoProps.join(' + '), points: twoValues });

  return bonuses;
}

/** While a sketcher deck is the game's deck, its own scoring (the deck's properties, e.g. no number) replaces the built-in pattern bonuses. */
let deckBonusHook: null | ((sets: Array<{ tiles: ScoredTile[] }>) => Array<{ label: string; points: number }>) = null;
export function setDeckBonusHook(fn: typeof deckBonusHook): void {
  deckBonusHook = fn;
}

/** Pattern bonuses for a set of scored sets (a complete hand, or only some of its sets; not the jackpot). */
export function computeMauvePatternBonuses(
  sets: Array<{ setKind: MauveSetKind; tiles: ScoredTile[] }>,
  ruleConfig?: Partial<MauveRuleConfig>
): Array<{ label: string; points: number }> {
  if (sets.length === 0) return [];
  if (deckBonusHook) return deckBonusHook(sets);
  const specialKinds = new Set<SpecialTileShape>();
  for (const s of sets) {
    if (s.setKind === 'pure_triple' && s.tiles[0]?.special) specialKinds.add(s.tiles[0].special);
  }
  const allTiles = sets.flatMap((s) => s.tiles);
  const stdTiles = allTiles.filter((t) => !t.special);
  const stdSets = sets.filter((s) => !s.tiles.some((t) => t.special));
  const distinct = {
    color: new Set(allTiles.map((t) => propertyValue(t, 'color'))).size,
    count: new Set(stdTiles.map((t) => propertyValue(t, 'count'))).size,
    shape: new Set(stdTiles.map((t) => propertyValue(t, 'shape'))).size,
  };
  const out = patternBonusesFromSummary(
    { kinds: stdSets.map((s) => s.setKind), allKinds: sets.map((s) => s.setKind), specialTripleKinds: specialKinds.size, distinct },
    Boolean(ruleConfig?.allDifferentCountsPoints)
  );
  const extra = MAUVE_SCORING.extraBonuses;
  return extra ? [...out, ...extra(sets)] : out;
}

export function scoreMauveSetHand(
  sets: Array<{ setKind: MauveSetKind; tiles: ScoredTile[]; points?: number }>,
  opts: { concealed: boolean; selfDraw: boolean; locked?: boolean | 'early'; ruleConfig?: Partial<MauveRuleConfig> }
): MauveHandScore {
  const setPoints = sets.reduce((s, x) => s + getSetBasePoints(x.setKind, x.tiles), 0);
  const concealedBonus = opts.concealed ? MAUVE_SCORING.concealed : 0;
  const selfDrawBonus = opts.selfDraw ? MAUVE_SCORING.selfDraw : 0;
  const lockedBonus = opts.locked ? MAUVE_SCORING.lockedWin : 0;
  const handBonuses: Array<{ label: string; points: number }> = [];
  if (opts.locked === 'early' && MAUVE_SCORING.earlyLock) handBonuses.push({ label: 'Locked early', points: MAUVE_SCORING.earlyLock });
  if (MAUVE_SCORING.baseWinPoints) handBonuses.push({ label: 'Win', points: MAUVE_SCORING.baseWinPoints });
  handBonuses.push(...computeMauvePatternBonuses(sets, opts.ruleConfig));
  const kongs = sets.filter((x) => x.tiles.length > 3).length;
  if (kongs > 0 && MAUVE_SCORING.kongBonus && !deckBonusHook) {
    handBonuses.push({ label: kongs > 1 ? `4th tile added x${kongs}` : '4th tile added', points: MAUVE_SCORING.kongBonus * kongs });
  }
  const total =
    setPoints + concealedBonus + selfDrawBonus + lockedBonus + handBonuses.reduce((s, b) => s + b.points, 0);
  return { setPoints, concealedBonus, selfDrawBonus, lockedBonus, handBonuses, total };
}

export function scoreMauveJackpot(opts: { concealed: boolean; selfDraw: boolean; locked?: boolean | 'early' }): MauveHandScore {
  const J = MAUVE_SCORING.jackpot;
  const handBonuses = [{ label: J.label, points: J.points }];
  if (J.isLimitHand) {
    return { setPoints: 0, concealedBonus: 0, selfDrawBonus: 0, lockedBonus: 0, handBonuses, total: J.points };
  }
  const concealedBonus = opts.concealed ? MAUVE_SCORING.concealed : 0;
  const selfDrawBonus = opts.selfDraw ? MAUVE_SCORING.selfDraw : 0;
  const lockedBonus = opts.locked ? MAUVE_SCORING.lockedWin : 0;
  if (opts.locked === 'early' && MAUVE_SCORING.earlyLock) handBonuses.push({ label: 'Locked early', points: MAUVE_SCORING.earlyLock });
  return { setPoints: 0, concealedBonus, selfDrawBonus, lockedBonus, handBonuses, total: J.points + concealedBonus + selfDrawBonus + lockedBonus + (opts.locked === 'early' ? MAUVE_SCORING.earlyLock : 0) };
}

// ---------------------------------------------------------------------------
// Jackpot: "Truly Bad Hand" (balanced version, official 2026-12-14)
// ---------------------------------------------------------------------------

function isAnySetStd(a: ScoredTile, b: ScoredTile, c: ScoredTile): boolean {
  for (const prop of ['color', 'count', 'shape'] as const) {
    const x = a[prop];
    const y = b[prop];
    const z = c[prop];
    const same = x === y && y === z;
    const diff = x !== y && y !== z && x !== z;
    if (!same && !diff) return false;
  }
  return true;
}

/**
 * True when `tiles` is exactly the jackpot shape:
 * 9 distinct standard types, no three of them forming any set (all-different included),
 * exactly 3 of each value in at least two properties, plus one Sun, one Moon and one Clover.
 * Claim rules (no exposed sets, winning tile) are checked by the caller.
 */
export function isMauveJackpotShape(tiles: ScoredTile[]): boolean {
  if (tiles.length !== 12) return false;
  const specials = tiles.filter((t) => t.special);
  const std = tiles.filter((t) => !t.special);
  if (specials.length !== 3 || std.length !== 9) return false;
  const sk = new Set(specials.map((t) => t.special));
  if (!(sk.has('clover') && sk.has('moon') && sk.has('sun'))) return false;
  if (new Set(std.map((t) => t.key)).size !== 9) return false;
  for (let i = 0; i < 9; i++)
    for (let j = i + 1; j < 9; j++)
      for (let k = j + 1; k < 9; k++) if (isAnySetStd(std[i], std[j], std[k])) return false;
  let balanced = 0;
  for (const prop of ['color', 'count', 'shape'] as const) {
    const counts = new Map<string, number>();
    for (const t of std) counts.set(String(t[prop]), (counts.get(String(t[prop])) ?? 0) + 1);
    if (counts.size === 3 && [...counts.values()].every((v) => v === 3)) balanced++;
  }
  return balanced >= MAUVE_SCORING.jackpot.balancedPropertiesRequired;
}

// ---------------------------------------------------------------------------
// Payment
// ---------------------------------------------------------------------------

/**
 * Self-draw win: every other player pays an equal share of the total.
 * Win on a claimed discard: the discarder pays the whole total.
 */
export function computeMauvePayments(
  players: Array<Pick<MauvePlayerState, 'id' | 'name'>>,
  winnerId: string,
  winType: 'self_draw' | 'claim_win',
  total: number,
  dealtByPlayerId?: string
): Array<{ playerId: string; playerName: string; amount: number }> {
  if (winType === 'claim_win' && dealtByPlayerId) {
    const payer = players.find((p) => p.id === dealtByPlayerId);
    return payer ? [{ playerId: payer.id, playerName: payer.name, amount: total }] : [];
  }
  const others = players.filter((p) => p.id !== winnerId);
  if (others.length === 0) return [];
  const share = Math.round((total / others.length) * 100) / 100;
  return others.map((p) => ({ playerId: p.id, playerName: p.name, amount: share }));
}

/** Builds the full win breakdown (score + payments). Shared by the server and the local game. */
export function buildMauveWinBreakdown(args: {
  players: Array<Pick<MauvePlayerState, 'id' | 'name'>>;
  winner: Pick<MauvePlayerState, 'id' | 'name'>;
  sets: MauveWinBreakdown['sets'];
  score: MauveHandScore;
  winType: 'self_draw' | 'claim_win';
  dealtBy?: Pick<MauvePlayerState, 'id' | 'name'>;
  isJackpotWin?: boolean;
}): MauveWinBreakdown {
  const { players, winner, sets, score, winType, dealtBy, isJackpotWin } = args;
  return {
    winnerId: winner.id,
    winnerName: winner.name,
    sets,
    winType,
    dealtByPlayerId: dealtBy?.id,
    dealtByPlayerName: dealtBy?.name,
    setPoints: score.setPoints,
    concealedBonus: score.concealedBonus,
    selfDrawBonus: score.selfDrawBonus,
    lockedBonus: score.lockedBonus,
    handBonuses: score.handBonuses,
    isJackpotWin: Boolean(isJackpotWin),
    totalAwarded: score.total,
    payments: computeMauvePayments(players, winner.id, winType, score.total, dealtBy?.id),
  };
}

/** Applies a breakdown to player scores: winner gains the total, payers lose their share. */
export function applyMauvePayments<T extends Pick<MauvePlayerState, 'id' | 'score'>>(
  players: T[],
  breakdown: MauveWinBreakdown
): T[] {
  const paid = new Map((breakdown.payments ?? []).map((p) => [p.playerId, p.amount]));
  return players.map((p) => {
    if (p.id === breakdown.winnerId) return { ...p, score: round2(p.score + breakdown.totalAwarded) };
    const amt = paid.get(p.id);
    return amt ? { ...p, score: round2(p.score - amt) } : p;
  });
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/**
 * Max points rule: any win is clamped to `maxPoints`. A hand dealt complete (`dealt`) is worth exactly `dealtPoints` (the deck's number, still under the cap), or `maxPoints` without a deck.
 * The difference shows as its own bonus line so the parts still add up to the total.
 */
export function applyMauvePointCap(score: MauveHandScore, ruleConfig: Partial<MauveRuleConfig> | undefined, dealt = false, dealtPoints?: number): MauveHandScore {
  const max = ruleConfig?.maxPoints;
  const capped = typeof max === 'number' && max > 0;
  if (dealt && (dealtPoints !== undefined || capped)) {
    const pays = dealtPoints === undefined ? (max as number) : capped ? Math.min(dealtPoints, max) : dealtPoints;
    return { ...score, handBonuses: [...score.handBonuses, { label: 'Dealt a winning hand', points: pays - score.total }], total: pays };
  }
  if (!capped) return score;
  if (score.total <= max) return score;
  return { ...score, handBonuses: [...score.handBonuses, { label: `Capped at ${max}`, points: max - score.total }], total: max };
}

/** Score a finished win from its sets (or as the jackpot). */
export function scoreMauveWin(
  sets: Array<{ setKind: MauveSetKind; tiles: ScoredTile[] }>,
  opts: { concealed: boolean; selfDraw: boolean; locked?: boolean | 'early'; isJackpotWin?: boolean; dealt?: boolean; ruleConfig?: Partial<MauveRuleConfig> }
): MauveHandScore {
  const raw = opts.isJackpotWin ? scoreMauveJackpot(opts) : scoreMauveSetHand(sets, opts);
  return applyMauvePointCap(raw, opts.ruleConfig, opts.dealt);
}

/** " (Mei pays 6)" / " (each other player pays 2.33)" for logs. */
export function describePayers(b: MauveWinBreakdown): string {
  const pays = b.payments ?? [];
  if (pays.length === 0) return '';
  if (pays.length === 1) return ` (${pays[0].playerName} pays ${pays[0].amount})`;
  return ` (each other player pays ${pays[0].amount})`;
}
