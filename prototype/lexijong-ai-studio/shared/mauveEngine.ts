import type {
  MauveComboGroup,
  MauveExposedMeld,
  MauveHandComboOption,
  MauveMeldOption,
  MauvePlayerState,
  MauvePresetId,
  MauveRoomState,
  MauveRuleConfig,
  MauveSetKind,
  MauveSortAxis,
  MauveTile,
  MauveWaitSuggestion,
  SpecialTileShape,
  StandardTileShape,
  TileColor,
  TileCount,
  TileShape,
  TileTypeKey,
} from './mauveTypes.ts';
import { playerLook } from './jackpot.ts';
import {
  MAUVE_SCORING,
  computeMauvePatternBonuses,
  getSetBasePoints,
  isMauveJackpotShape,
  scoreMauveJackpot,
  applyMauvePointCap,
  scoreMauveSetHand,
  type MauveHandScore,
} from './mauveScoring.ts';

import { deckSetName, deckQuadName } from './deckSetNames.ts';
import { hkRuleFor, hkSortRank } from './hkMahjong.ts';
import { groupPoints as deckGroupPoints, createDeckWall, deckClassify, deckEvaluate, deckHandPotential, deckMeldOptions, deckQuadOptions, deckTileFields, activeDeckGame, isDeckMode } from './deckGame.ts';
import { TYPES as DECK_TYPES, TYPE_INDEX as DECK_INDEX, PROPS as DECK_PROPS, activeScoring as deckActiveScoring } from './mauveProbability.ts';
import { VALUE_OPTIONS } from './deckConfig.ts';
import { currentIdentitySettings, identityKeepValue, identityWantsSet, minBonusFor, ruleForPlayer } from './identity.ts';

export { MAUVE_SCORING } from './mauveScoring.ts';

export const TILE_COLORS: TileColor[] = ['red', 'blue', 'yellow'];
export const TILE_COUNTS: TileCount[] = [1, 2, 3];
export const STANDARD_TILE_SHAPES: StandardTileShape[] = ['circle', 'triangle', 'square'];
export const SPECIAL_TILE_SHAPES: SpecialTileShape[] = ['clover', 'moon', 'sun'];
export const TILE_SHAPES: TileShape[] = [...STANDARD_TILE_SHAPES, ...SPECIAL_TILE_SHAPES];

export const COLOR_LABEL: Record<TileColor, string> = {
  red: 'Red',
  blue: 'Blue',
  yellow: 'Yellow',
};

export const SHAPE_LABEL: Record<TileShape, string> = {
  circle: 'Circle',
  triangle: 'Triangle',
  square: 'Square',
  clover: '4-Leaf Clover',
  moon: 'Moon',
  sun: 'Sun',
};

const COLOR_CHAR: Record<TileColor, string> = { red: 'R', blue: 'B', yellow: 'Y' };
const SHAPE_CHAR: Record<TileShape, string> = {
  circle: 'C',
  triangle: 'T',
  square: 'S',
  clover: 'CLV',
  moon: 'MON',
  sun: 'SUN',
};

export interface TileTypeMeta {
  key: TileTypeKey;
  color: TileColor;
  count: TileCount;
  shape: TileShape;
  special?: SpecialTileShape;
  label: string;
  shortCode: string;
}

export function makeTileKey(color: TileColor, count: TileCount, shape: TileShape): TileTypeKey {
  return `${color}_${count}_${shape}`;
}

export const SPECIAL_MAUVE_TILE_TYPES: TileTypeMeta[] = [
  {
    key: 'red_1_clover',
    color: 'red',
    count: 1,
    shape: 'clover',
    special: 'clover',
    label: 'Red 4-Leaf Clover',
    shortCode: 'RCLV',
  },
  {
    key: 'blue_1_moon',
    color: 'blue',
    count: 1,
    shape: 'moon',
    special: 'moon',
    label: 'Blue Moon',
    shortCode: 'BMON',
  },
  {
    key: 'yellow_1_sun',
    color: 'yellow',
    count: 1,
    shape: 'sun',
    special: 'sun',
    label: 'Yellow Sun',
    shortCode: 'YSUN',
  },
];

/** 27 standard types (color x number x shape) followed by the 3 specials. */
export const ALL_MAUVE_TILE_TYPES: TileTypeMeta[] = (() => {
  const list: TileTypeMeta[] = [];
  for (const color of TILE_COLORS) {
    for (const shape of STANDARD_TILE_SHAPES) {
      for (const count of TILE_COUNTS) {
        const key = makeTileKey(color, count, shape);
        list.push({
          key,
          color,
          count,
          shape,
          label: `${count} ${COLOR_LABEL[color]} ${SHAPE_LABEL[shape]}${count > 1 ? 's' : ''}`,
          shortCode: `${count}${COLOR_CHAR[color]}${SHAPE_CHAR[shape]}`,
        });
      }
    }
  }
  list.push(...SPECIAL_MAUVE_TILE_TYPES);
  return list;
})();

const BUILTIN_TILE_META: Record<TileTypeKey, TileTypeMeta> = Object.fromEntries(
  ALL_MAUVE_TILE_TYPES.map((m) => [m.key, m])
) as Record<TileTypeKey, TileTypeMeta>;

/** Tile meta of a deck tile (deck mode): labels and codes come from the sketcher's tile types. */
function deckTileMeta(key: TileTypeKey): TileTypeMeta | undefined {
  const m = DECK_TYPES[DECK_INDEX[key]];
  if (!m) return undefined;
  return { ...deckTileFields(key), label: m.label, shortCode: m.shortCode } as TileTypeMeta;
}

/** Every tile type of the game being played (the active deck's, or the built-in 30). */
export function allMauveTileTypes(): TileTypeMeta[] {
  return isDeckMode() ? DECK_TYPES.map((m) => deckTileMeta(m.key)!) : ALL_MAUVE_TILE_TYPES;
}

export const TILE_META_BY_KEY: Record<TileTypeKey, TileTypeMeta> = new Proxy(BUILTIN_TILE_META, {
  get: (t, k) => (isDeckMode() && typeof k === 'string' ? deckTileMeta(k) ?? (t as Record<string | symbol, unknown>)[k as string] : (t as Record<string | symbol, unknown>)[k as string]),
  has: (t, k) => (isDeckMode() && typeof k === 'string' ? DECK_INDEX[k] !== undefined : k in t),
  ownKeys: (t) => (isDeckMode() ? DECK_TYPES.map((m) => m.key) : Reflect.ownKeys(t)),
  getOwnPropertyDescriptor: (t, k) =>
    isDeckMode() && typeof k === 'string'
      ? DECK_INDEX[k] !== undefined ? { enumerable: true, configurable: true, value: deckTileMeta(k) } : undefined
      : Object.getOwnPropertyDescriptor(t, k),
});

export interface SetRuleInfo {
  kind: MauveSetKind;
  label: string;
  points: number;
  claimScope: 'any_pong' | 'next_only';
  description: string;
}

export const SET_RULES: Record<MauveSetKind, SetRuleInfo> = {
  pure_triple: {
    kind: 'pure_triple',
    label: 'Triple',
    get points() {
      return MAUVE_SCORING.setBasePoints.pure_triple;
    },
    claimScope: 'any_pong',
    description: '3 identical tiles. Any player may claim a discard for it (Pong).',
  },
  set_2same: {
    kind: 'set_2same',
    label: '2-Match',
    get points() {
      return MAUVE_SCORING.setBasePoints.set_2same;
    },
    claimScope: 'next_only',
    description: '2 properties the same, 1 property all different. Next player only.',
  },
  set_1same: {
    kind: 'set_1same',
    label: '1-Match',
    get points() {
      return MAUVE_SCORING.setBasePoints.set_1same;
    },
    claimScope: 'next_only',
    description: '1 property the same, 2 properties all different. Next player only.',
  },
  set_0same: {
    kind: 'set_0same',
    label: 'All Different',
    get points() {
      return MAUVE_SCORING.setBasePoints.set_0same;
    },
    claimScope: 'next_only',
    description: 'Color, number and shape all different. Optional set kind (off by default).',
  },
};

/** Base points for a set kind. With the current brief these are all 0. */
export function getSetRulePoints(
  kind: MauveSetKind,
  _ruleConfig?: Partial<MauveRuleConfig>,
  tiles?: Array<Pick<MauveTile, 'special'>>
): number {
  return getSetBasePoints(kind, tiles);
}

export const SET_RULE_ORDER: MauveSetKind[] = ['set_0same', 'set_1same', 'set_2same', 'pure_triple'];

export const SET_SAMPLE_KEYS: Record<MauveSetKind, [TileTypeKey, TileTypeKey, TileTypeKey]> = {
  pure_triple: ['red_2_circle', 'red_2_circle', 'red_2_circle'],
  set_2same: ['blue_1_square', 'blue_2_square', 'blue_3_square'],
  set_1same: ['yellow_1_circle', 'yellow_2_triangle', 'yellow_3_square'],
  set_0same: ['red_1_circle', 'blue_2_triangle', 'yellow_3_square'],
};

export const SET_EXAMPLE_COMBOS: Record<MauveSetKind, Array<[TileTypeKey, TileTypeKey, TileTypeKey]>> = {
  pure_triple: [
    ['red_2_circle', 'red_2_circle', 'red_2_circle'],
    ['blue_3_triangle', 'blue_3_triangle', 'blue_3_triangle'],
    ['yellow_1_sun', 'yellow_1_sun', 'yellow_1_sun'],
  ],
  set_2same: [
    ['blue_1_square', 'blue_2_square', 'blue_3_square'],
    ['red_2_circle', 'blue_2_circle', 'yellow_2_circle'],
    ['red_1_circle', 'red_1_triangle', 'red_1_square'],
  ],
  set_1same: [
    ['yellow_1_circle', 'yellow_2_triangle', 'yellow_3_square'],
    ['red_2_circle', 'blue_2_triangle', 'yellow_2_square'],
    ['red_1_square', 'blue_2_square', 'yellow_3_square'],
  ],
  set_0same: [
    ['red_1_circle', 'blue_2_triangle', 'yellow_3_square'],
    ['red_2_square', 'blue_3_circle', 'yellow_1_triangle'],
    ['red_3_triangle', 'blue_1_square', 'yellow_2_circle'],
  ],
};

export interface HandBonusRule {
  id: string;
  label: string;
  points: number;
  pointsText: string;
  description: string;
  /** Share of wins in the 2026-12-13/14 simulation (docs/SIM_REPORT.md). */
  simShare: string;
}

const S = MAUVE_SCORING;
export const MAUVE_HAND_BONUS_RULES: HandBonusRule[] = [
  { id: 'base', label: 'Complete hand', points: S.baseWinPoints, pointsText: `${S.baseWinPoints}`, description: 'Every win starts here.', simShare: '100%' },
  { id: 'concealed', label: 'Concealed', points: S.concealed, pointsText: `+${S.concealed}`, description: 'The whole hand is concealed (no claimed sets). Applies to a self-draw win and to a win on a claimed discard. There are no points for individual concealed sets.', simShare: '46%' },
  { id: 'self_draw', label: 'Self-draw', points: S.selfDraw, pointsText: `+${S.selfDraw}`, description: 'You drew the winning tile yourself.', simShare: '24%' },
  { id: 'locked', label: 'Locked hand', points: S.lockedWin, pointsText: `+${S.lockedWin}`, description: 'You locked your hand while one tile from winning (it cannot change afterwards) and then won.', simShare: '-' },
  { id: 'locked_early', label: 'Locked early', points: S.earlyLock, pointsText: `+${S.earlyLock}`, description: `You locked your hand within your first ${S.earlyLockDraws} draws (the lock turn's draw counts) and then won. Added on top of the Locked hand bonus.`, simShare: '-' },
  { id: 'all_one_match', label: 'All 1-match sets', points: S.allOneMatch, pointsText: `+${S.allOneMatch}`, description: 'Every standard set is a 1-match set (special triples are ignored).', simShare: '15%' },
  { id: 'two_values', label: '2 colors, numbers or shapes', points: S.twoValues, pointsText: `+${S.twoValues}`, description: 'e.g. only red and blue tiles. Paid once per hand. Special tiles count toward color only.', simShare: '4.5%' },
  { id: 'special_triple', label: 'Special triple', points: S.specialTripleTiers[1], pointsText: `+${S.specialTripleTiers[1]}`, description: 'At least one Clover, Moon or Sun Triple.', simShare: '4.8%' },
  { id: 'all_two_match', label: 'All 2-match sets', points: S.allTwoMatch, pointsText: `+${S.allTwoMatch}`, description: 'Every standard set is a 2-match set (special triples are ignored).', simShare: '1.2%' },
  { id: 'single_value', label: 'Single value of a property', points: S.singleValue.color, pointsText: `+${S.singleValue.color} / +${S.singleValue.count} / +${S.singleValue.shape}`, description: 'Whole hand one color (+7), one number (+7) or one shape (+8). Stacks per property. Special tiles count toward color only.', simShare: '2.0%' },
  { id: 'two_special', label: '2 special triples', points: S.specialTripleTiers[2], pointsText: `+${S.specialTripleTiers[2]}`, description: 'Two of Clover, Moon and Sun as Triples (replaces the 1-special bonus).', simShare: '0.075%' },
  { id: 'all_pure', label: 'All Triples', points: S.pureTripleTiers.all, pointsText: `+${S.pureTripleTiers.all}`, description: 'Every standard set is a Triple (3 of 4 earns nothing). Special triples are not counted here.', simShare: 'not seen (estimate)' },
  { id: 'all_special', label: 'All 3 special triples', points: S.specialTripleTiers[3], pointsText: `+${S.specialTripleTiers[3]}`, description: 'Clover, Moon and Sun Triples plus one more set.', simShare: 'not seen (estimate)' },
  { id: 'jackpot', label: `Jackpot: ${S.jackpot.label}`, points: S.jackpot.points, pointsText: `${S.jackpot.points} (limit)`, description: `9 different standard tiles with no set among them, 3 of each value in two properties, plus Sun, Moon and Clover. No claimed tiles${S.jackpot.winningTileMustBeSelfDrawn ? '; the winning tile must be self-drawn too' : '; the winning tile may be claimed'}.`, simShare: S.jackpot.winningTileMustBeSelfDrawn ? '1 in 750 wins' : '1 in 162 wins' },
];

export interface BonusExampleHand {
  tag: string;
  sets: Array<[TileTypeKey, TileTypeKey, TileTypeKey]>;
}

const BONUS_EXAMPLE_HANDS: Record<string, BonusExampleHand[]> = {
  all_one_match: [
    {
      tag: 'All 1-match',
      sets: [
        ['yellow_1_circle', 'yellow_2_triangle', 'yellow_3_square'],
        ['red_2_circle', 'blue_2_triangle', 'yellow_2_square'],
        ['red_1_square', 'blue_2_square', 'yellow_3_square'],
        ['red_3_triangle', 'blue_3_square', 'yellow_3_circle'],
      ],
    },
  ],
  all_two_match: [
    {
      tag: 'All 2-match',
      sets: [
        ['blue_1_square', 'blue_2_square', 'blue_3_square'],
        ['red_2_circle', 'blue_2_circle', 'yellow_2_circle'],
        ['red_1_circle', 'red_1_triangle', 'red_1_square'],
        ['yellow_3_circle', 'yellow_3_triangle', 'yellow_3_square'],
      ],
    },
  ],
  two_values: [
    {
      tag: 'Only red and blue',
      sets: [
        ['red_1_circle', 'red_2_circle', 'red_3_circle'],
        ['blue_1_square', 'blue_2_triangle', 'blue_3_circle'],
        ['blue_1_moon', 'blue_1_moon', 'blue_1_moon'],
        ['red_2_square', 'red_2_square', 'red_2_square'],
      ],
    },
  ],
  single_value: [
    {
      tag: 'All red',
      sets: [
        ['red_1_circle', 'red_2_circle', 'red_3_circle'],
        ['red_1_square', 'red_2_triangle', 'red_3_circle'],
        ['red_1_clover', 'red_1_clover', 'red_1_clover'],
        ['red_3_triangle', 'red_3_triangle', 'red_3_triangle'],
      ],
    },
  ],
  special_triple: [
    {
      tag: 'Blue Moon triple',
      sets: [
        ['blue_1_moon', 'blue_1_moon', 'blue_1_moon'],
        ['red_1_circle', 'red_2_circle', 'red_3_circle'],
        ['blue_1_square', 'blue_2_square', 'blue_3_square'],
        ['red_2_triangle', 'blue_2_triangle', 'yellow_2_triangle'],
      ],
    },
  ],
  two_special: [
    {
      tag: 'Sun and Clover triples',
      sets: [
        ['yellow_1_sun', 'yellow_1_sun', 'yellow_1_sun'],
        ['red_1_clover', 'red_1_clover', 'red_1_clover'],
        ['blue_1_square', 'blue_2_square', 'blue_3_square'],
        ['red_2_triangle', 'blue_2_triangle', 'yellow_2_triangle'],
      ],
    },
  ],
  three_pure: [
    {
      tag: '3 Triples',
      sets: [
        ['red_2_circle', 'red_2_circle', 'red_2_circle'],
        ['blue_3_triangle', 'blue_3_triangle', 'blue_3_triangle'],
        ['yellow_1_square', 'yellow_1_square', 'yellow_1_square'],
        ['red_1_square', 'blue_2_square', 'yellow_3_square'],
      ],
    },
  ],
  all_pure: [
    {
      tag: 'All Triples',
      sets: [
        ['red_2_circle', 'red_2_circle', 'red_2_circle'],
        ['blue_3_triangle', 'blue_3_triangle', 'blue_3_triangle'],
        ['yellow_1_square', 'yellow_1_square', 'yellow_1_square'],
        ['blue_1_moon', 'blue_1_moon', 'blue_1_moon'],
      ],
    },
  ],
  all_special: [
    {
      tag: 'Clover, Moon and Sun',
      sets: [
        ['red_1_clover', 'red_1_clover', 'red_1_clover'],
        ['blue_1_moon', 'blue_1_moon', 'blue_1_moon'],
        ['yellow_1_sun', 'yellow_1_sun', 'yellow_1_sun'],
        ['red_1_circle', 'red_2_circle', 'red_3_circle'],
      ],
    },
  ],
  jackpot: [
    {
      tag: 'Truly Bad Hand (not sets: 9 loners + Sun, Moon, Clover)',
      sets: [
        ['red_1_circle', 'red_2_circle', 'red_1_triangle'],
        ['red_2_triangle', 'blue_3_circle', 'blue_3_triangle'],
        ['blue_1_square', 'blue_2_square', 'yellow_3_square'],
        ['red_1_clover', 'blue_1_moon', 'yellow_1_sun'],
      ],
    },
  ],
};

export function getBonusExampleHands(bonusId: string, targetTiles = 12): BonusExampleHand[] {
  const list = BONUS_EXAMPLE_HANDS[bonusId] ?? [];
  const setsPerHand = Math.max(1, Math.round(targetTiles / 3));
  return list.map((ex) => ({
    tag: ex.tag,
    sets: bonusId === 'jackpot' ? ex.sets : ex.sets.slice(0, setsPerHand),
  }));
}

/** Pattern bonuses only (no base, concealed or self-draw). */
export function computeMauveHandBonuses(
  sets: Array<{ setKind: MauveSetKind; tiles: MauveTile[] }>,
  ruleConfig?: Partial<MauveRuleConfig>
): Array<{ label: string; points: number }> {
  return computeMauvePatternBonuses(sets, ruleConfig);
}

export interface SingleSetOdds {
  ways: number;
  totalDraws: number;
  oneIn: number;
  percentText: string;
}

export function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let res = 1;
  for (let i = 1; i <= k; i++) res = (res * (n - i + 1)) / i;
  return res;
}

export function formatOneInOdds(oneIn: number): string {
  if (!Number.isFinite(oneIn) || oneIn <= 0) return '—';
  if (oneIn < 1_000_000) return `1 in ${Math.round(oneIn).toLocaleString()}`;
  if (oneIn < 1e9) return `1 in ${(oneIn / 1e6).toFixed(2)}M`;
  if (oneIn < 1e12) return `1 in ${(oneIn / 1e9).toFixed(2)}B`;
  if (oneIn < 1e15) return `1 in ${(oneIn / 1e12).toFixed(2)}T`;
  return `1 in ${oneIn.toExponential(2)}`;
}

/**
 * Exact chance that 3 random tiles from the full deck form a set of this kind
 * (27 standard types x copiesPerTile + 3 specials x specialCopiesPerTile).
 * Standard 3-tile sets: 27 two-match, 54 one-match, 36 all-different lines.
 */
export function getSingleSetProbability(
  kind: MauveSetKind,
  copiesPerTile = MAUVE_SCORING.copiesPerTile,
  specialCopiesPerTile = MAUVE_SCORING.specialCopiesDefault
): SingleSetOdds {
  const n = 27 * copiesPerTile + 3 * specialCopiesPerTile;
  const totalDraws = comb(n, 3);
  const c3 = copiesPerTile ** 3;
  const ways =
    kind === 'pure_triple'
      ? 27 * comb(copiesPerTile, 3) + 3 * comb(specialCopiesPerTile, 3)
      : kind === 'set_2same'
        ? 27 * c3
        : kind === 'set_1same'
          ? 54 * c3
          : 36 * c3;
  const prob = ways / totalDraws;
  const oneIn = prob > 0 ? totalDraws / ways : 0;
  const pct = prob * 100;
  const percentText = pct >= 0.01 ? `${pct.toFixed(2)}%` : `${pct.toFixed(5)}%`;
  return { ways, totalDraws, oneIn, percentText };
}

export interface HandBonusOdds {
  oneInText: string;
  percentText: string;
}

/** Share of wins with this pattern, from the simulation (see docs/SIM_REPORT.md). */
export function getHandBonusProbability(bonusId: string): HandBonusOdds {
  const rule = MAUVE_HAND_BONUS_RULES.find((r) => r.id === bonusId);
  return { oneInText: rule?.simShare ?? '—', percentText: rule?.simShare ?? '—' };
}

export function getMauveWinThresholdOptions(_presetId?: MauvePresetId): number[] {
  return MAUVE_SCORING.minWinPointsOptions;
}

export function getMauveRuleConfig(
  presetId: MauvePresetId,
  _playerCount: number,
  customMinWinPoints?: number,
  allDifferentNextPlayerOnly = true,
  allDifferentCountsPoints = false,
  specialCopiesPerTile: number = MAUVE_SCORING.specialCopiesDefault,
  maxPoints: number = MAUVE_SCORING.maxPointsDefault
): MauveRuleConfig {
  // 27 standard tile types x 4 copies + 3 specials x specialCopiesPerTile (default 4) = 120 tiles
  const copiesPerTile = MAUVE_SCORING.copiesPerTile;
  const clampedSpec =
    typeof specialCopiesPerTile === 'number' && Number.isFinite(specialCopiesPerTile)
      ? Math.max(0, Math.min(12, Math.round(specialCopiesPerTile)))
      : MAUVE_SCORING.specialCopiesDefault;
  const clampedMin =
    typeof customMinWinPoints === 'number' && Number.isFinite(customMinWinPoints)
      ? Math.max(0, Math.min(36, Math.round(customMinWinPoints)))
      : MAUVE_SCORING.minWinPointsDefault;
  const dg = activeDeckGame();
  return {
    presetId: presetId === 'quick_9' ? 'quick_9' : 'standard_12',
    targetTiles: dg ? dg.dealSize : presetId === 'quick_9' ? 9 : 12,
    minWinPoints: clampedMin,
    maxPoints:
      typeof maxPoints === 'number' && Number.isFinite(maxPoints) ? Math.max(1, Math.min(200, Math.round(maxPoints))) : MAUVE_SCORING.maxPointsDefault,
    copiesPerTile,
    specialCopiesPerTile: clampedSpec,
    allDifferentNextPlayerOnly,
    allDifferentCountsPoints,
  };
}

type TileAttrTuple = Pick<MauveTile, 'color' | 'count' | 'shape' | 'special' | 'key'>;

function thirdAttr<T extends string | number>(a: T, b: T, values: readonly T[]): T {
  if (a === b) return a;
  for (const v of values) {
    if (v !== a && v !== b) return v;
  }
  return a;
}

/**
 * Any two standard tiles (a, b) uniquely determine the third tile of a set.
 * Special tiles (Clover, Moon, Sun) only pair with identical copies to form a Triple.
 */
export function getThirdSetKey(a: TileAttrTuple, b: TileAttrTuple): TileTypeKey | null {
  // Deck mode: a pair can have several thirds, so the callers that need them use the deck functions instead.
  if (isDeckMode()) return null;
  if (a.special || b.special) {
    return a.key === b.key ? a.key : null;
  }
  return makeTileKey(
    thirdAttr(a.color, b.color, TILE_COLORS),
    thirdAttr(a.count, b.count, TILE_COUNTS),
    thirdAttr(a.shape as StandardTileShape, b.shape as StandardTileShape, STANDARD_TILE_SHAPES)
  );
}

export function classifyThreeTiles(
  a: TileAttrTuple,
  b: TileAttrTuple,
  c: TileAttrTuple,
  ruleConfig?: Partial<MauveRuleConfig>
): SetRuleInfo | null {
  if (isDeckMode()) {
    const r = deckClassify([a.key, b.key, c.key]);
    if (!r) return null;
    return { kind: r.kind, label: deckSetName([a.key, b.key, c.key], r.kind, r.label), points: deckGroupPoints([[a.key, b.key, c.key]]), claimScope: r.kind === 'pure_triple' ? 'any_pong' : 'next_only', description: r.label };
  }
  if (a.special || b.special || c.special) {
    if (a.key === b.key && b.key === c.key) {
      return { ...SET_RULES.pure_triple, points: getSetBasePoints('pure_triple', [a, b, c]) };
    }
    return null;
  }

  let sameCount = 0;
  const checks: Array<[boolean, boolean]> = [
    [
      a.color === b.color && b.color === c.color,
      a.color !== b.color && b.color !== c.color && a.color !== c.color,
    ],
    [
      a.count === b.count && b.count === c.count,
      a.count !== b.count && b.count !== c.count && a.count !== c.count,
    ],
    [
      a.shape === b.shape && b.shape === c.shape,
      a.shape !== b.shape && b.shape !== c.shape && a.shape !== c.shape,
    ],
  ];

  for (const [allSame, allDiff] of checks) {
    if (!allSame && !allDiff) return null;
    if (allSame) sameCount++;
  }

  switch (sameCount) {
    case 3:
      return SET_RULES.pure_triple;
    case 2:
      return SET_RULES.set_2same;
    case 1:
      return SET_RULES.set_1same;
    default:
      if (!ruleConfig?.allDifferentCountsPoints) return null;
      return SET_RULES.set_0same;
  }
}

/** Heuristic weight bots and the helper use to prefer one set over another (not scoring). */
export function setHeuristicValue(kind: MauveSetKind): number {
  return kind === 'pure_triple' ? 1.2 : 1;
}

export function normalizeMauveBreaks(breaks: number[], tileCount: number): number[] {
  const set = new Set<number>();
  for (const idx of breaks) {
    if (Number.isInteger(idx) && idx > 0 && idx < tileCount) {
      set.add(idx);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function remapMauveBreaksAfterRemoval(
  breaks: number[],
  oldLength: number,
  removedIndices: Set<number>
): number[] {
  if (breaks.length === 0 || oldLength <= 0) return [];
  const oldBreakSet = new Set(normalizeMauveBreaks(breaks, oldLength));
  const nextBreaks: number[] = [];
  let newPos = 0;
  let pendingBreak = false;

  for (let oldPos = 0; oldPos < oldLength; oldPos++) {
    if (oldBreakSet.has(oldPos)) {
      pendingBreak = true;
    }
    if (removedIndices.has(oldPos)) continue;
    if (pendingBreak && newPos > 0) {
      nextBreaks.push(newPos);
    }
    pendingBreak = false;
    newPos++;
  }

  return nextBreaks;
}

export function createMauveDeck(
  playerCount: number,
  presetId: MauvePresetId = 'standard_12',
  specialCopiesPerTile = 6
): { deck: MauveTile[]; initialCounts: Record<TileTypeKey, number> } {
  const cfg = getMauveRuleConfig(
    presetId,
    playerCount,
    undefined,
    true,
    false,
    specialCopiesPerTile
  );
  if (isDeckMode()) return createDeckWall();
  const deck: MauveTile[] = [];
  const initialCounts = {} as Record<TileTypeKey, number>;

  let seq = 1;
  for (const meta of ALL_MAUVE_TILE_TYPES) {
    const override = MAUVE_SCORING.testDeckCopies;
    const copies = override ? (override[meta.key] ?? 0) : meta.special ? cfg.specialCopiesPerTile : cfg.copiesPerTile;
    initialCounts[meta.key] = copies;
    for (let c = 0; c < copies; c++) {
      deck.push({
        id: `mt_${seq++}`,
        color: meta.color,
        count: meta.count,
        shape: meta.shape,
        special: meta.special,
        key: meta.key,
      });
    }
  }

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return { deck, initialCounts };
}

export interface MauvePartitionResult {
  sets: Array<{
    setKind: MauveSetKind;
    label: string;
    points: number;
    tiles: MauveTile[];
    isExposed: boolean;
  }>;
  tilesBySet: MauveTile[][];
  concealedSetPoints: number;
  exposedSetPoints: number;
  /** Total hand score (base + bonuses) for the best way to read the hand. */
  totalSetPoints: number;
  score: MauveHandScore;
  meetsThreshold: boolean;
  isJackpotWin: boolean;
}

export interface MauveWinContext {
  /**
   * true: the last tile was self-drawn. false: it was claimed from a discard.
   * Left undefined (hints / previews), the jackpot is allowed and self-draw is not counted.
   */
  selfDraw?: boolean;
  /** The winner's hand was locked in (+lockedWin points); 'early' = locked within the first draws (also +earlyLock points). */
  locked?: boolean | 'early';
  /** The hand was complete when dealt: it wins at once for the deck's "Dealt complete" points. */
  dealt?: boolean;
  /** selfDraw is false only because a set was just claimed; the last tile in hand came from the wall (replacement draw), not from a discard. */
  fromWall?: boolean;
}

/**
 * Finds the best-scoring way to read a complete hand: every split of the concealed tiles into
 * sets (plus exposed sets), or the "Truly Bad Hand" jackpot.
 */
export function findWinningMauvePartition(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  ctx: MauveWinContext = {}
): MauvePartitionResult | null {
  const r = findWinningMauvePartitionRaw(concealedTiles, exposedMelds, ruleConfig, ctx);
  if (!r) return null;
  const score = applyMauvePointCap(r.score, ruleConfig, ctx.dealt === true, isDeckMode() ? deckActiveScoring().dealtWin ?? MAUVE_SCORING.dealtWinDefault : undefined);
  if (score === r.score) return r;
  return { ...r, score, totalSetPoints: score.total, meetsThreshold: ctx.dealt === true ? true : r.meetsThreshold };
}

function findWinningMauvePartitionRaw(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  ctx: MauveWinContext = {}
): MauvePartitionResult | null {
  const exposedCount = exposedMelds.reduce((s, m) => s + m.tiles.length, 0);
  if (concealedTiles.length + exposedCount !== ruleConfig.targetTiles + mauveKongCount(exposedMelds)) {
    return null;
  }
  const concealedHand = exposedMelds.every((m) => m.concealedKong);
  const selfDraw = ctx.selfDraw === true;
  if (isDeckMode()) return findDeckWinningPartition(concealedTiles, exposedMelds, ruleConfig, ctx, concealedHand);
  const exposedSetPoints = exposedMelds.reduce((s, m) => s + m.points, 0);
  const exposedSets = exposedMelds.map((m) => ({
    setKind: m.setKind,
    label: m.label,
    points: m.points,
    tiles: m.tiles,
    isExposed: true,
  }));

  // Jackpot: no claimed tiles at all (every tile but possibly the winning one was self-drawn).
  const J = MAUVE_SCORING.jackpot;
  if (
    J.enabled &&
    concealedHand &&
    ruleConfig.targetTiles === 12 &&
    (ctx.selfDraw !== false || !J.winningTileMustBeSelfDrawn) &&
    isMauveJackpotShape(concealedTiles)
  ) {
    const score = scoreMauveJackpot({ concealed: true, selfDraw, locked: ctx.locked });
    const std = concealedTiles.filter((t) => !t.special);
    const spec = concealedTiles.filter((t) => t.special);
    const groups = [std.slice(0, 3), std.slice(3, 6), std.slice(6, 9), spec];
    const sets = groups.map((tiles) => ({
      setKind: 'set_0same' as MauveSetKind,
      label: J.label,
      points: 0,
      tiles,
      isExposed: false,
    }));
    return {
      sets,
      tilesBySet: groups,
      concealedSetPoints: 0,
      exposedSetPoints: 0,
      totalSetPoints: score.total,
      score,
      meetsThreshold: true,
      isJackpotWin: true,
    };
  }

  if (concealedTiles.length % 3 !== 0) {
    return null;
  }

  const sorted = [...concealedTiles].sort((a, b) => a.key.localeCompare(b.key));
  const n = sorted.length;

  interface TripletChoice {
    rule: SetRuleInfo;
    tiles: [MauveTile, MauveTile, MauveTile];
  }

  // Enumerate every distinct partition of the concealed tiles into sets.
  const partitions: TripletChoice[][] = [];
  const search = (usedMask: number, chosen: TripletChoice[]) => {
    if (partitions.length >= 256) return;
    let firstIdx = -1;
    for (let i = 0; i < n; i++) {
      if ((usedMask & (1 << i)) === 0) {
        firstIdx = i;
        break;
      }
    }
    if (firstIdx === -1) {
      partitions.push([...chosen]);
      return;
    }
    const first = sorted[firstIdx];
    const seenPairKeys = new Set<string>();
    for (let j = firstIdx + 1; j < n; j++) {
      if ((usedMask & (1 << j)) !== 0) continue;
      const second = sorted[j];
      const needKey = getThirdSetKey(first, second);
      if (!needKey) continue;
      const pairSig = [second.key, needKey].sort().join('+');
      if (seenPairKeys.has(pairSig)) continue;
      let thirdIdx = -1;
      for (let k = j + 1; k < n; k++) {
        if ((usedMask & (1 << k)) === 0 && sorted[k].key === needKey) {
          thirdIdx = k;
          break;
        }
      }
      if (thirdIdx === -1) continue;
      seenPairKeys.add(pairSig);
      const third = sorted[thirdIdx];
      const rule = classifyThreeTiles(first, second, third, ruleConfig);
      if (!rule) continue;
      chosen.push({ rule, tiles: [first, second, third] });
      search(usedMask | (1 << firstIdx) | (1 << j) | (1 << thirdIdx), chosen);
      chosen.pop();
    }
  };
  search(0, []);
  if (partitions.length === 0) return null;

  let best: { choices: TripletChoice[]; score: MauveHandScore } | null = null;
  for (const choices of partitions) {
    const allSets = [
      ...exposedSets.map((s) => ({ setKind: s.setKind, tiles: s.tiles })),
      ...choices.map((c) => ({ setKind: c.rule.kind, tiles: c.tiles })),
    ];
    const score = scoreMauveSetHand(allSets, { concealed: concealedHand, selfDraw, locked: ctx.locked, ruleConfig });
    if (!best || score.total > best.score.total) best = { choices, score };
  }
  const bestSol = best!;

  const concealedResultSets: MauvePartitionResult['sets'] = bestSol.choices.map((c) => ({
    setKind: c.rule.kind,
    label: c.rule.label,
    points: c.rule.points,
    tiles: c.tiles,
    isExposed: false,
  }));
  const concealedSetPoints = bestSol.choices.reduce((s, c) => s + c.rule.points, 0);
  const allSets = [...exposedSets, ...concealedResultSets];

  return {
    sets: allSets,
    tilesBySet: allSets.map((s) => s.tiles),
    concealedSetPoints,
    exposedSetPoints,
    totalSetPoints: bestSol.score.total,
    score: bestSol.score,
    meetsThreshold: bestSol.score.total >= ruleConfig.minWinPoints,
    isJackpotWin: false,
  };
}

/** Deck mode: win search through the deck's own set and hand rules (triples, fours and a final pair). */
function findDeckWinningPartition(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  ctx: MauveWinContext,
  concealedHand: boolean
): MauvePartitionResult | null {
  const exposedGroups = exposedMelds.map((m) => m.tiles.map((t) => t.key));
  const win = deckEvaluate(concealedTiles.map((t) => t.key), {
    selfDraw: ctx.selfDraw === true,
    locked: ctx.locked,
    concealed: concealedHand,
    exposed: exposedGroups,
    ignoreMin: true,
    hk: ruleConfig.hkSeat,
    look: playerLook(ruleConfig.identityMin?.state, ruleConfig.identityMin?.playerIndex),
    // A win on a claimed discard: the claimed tile is the last one of the hand in every claim path.
    claimKey: ctx.selfDraw === false && !ctx.fromWall && concealedTiles.length > 0 ? concealedTiles[concealedTiles.length - 1].key : undefined,
  });
  if (!win) return null;
  const pool = new Map<string, MauveTile[]>();
  for (const t of concealedTiles) pool.set(t.key, [...(pool.get(t.key) ?? []), t]);
  const exposedCount = exposedMelds.length;
  const sets: MauvePartitionResult['sets'] = win.groups.map((g, i) => {
    const isExposed = i < exposedCount;
    const tiles = isExposed ? exposedMelds[i].tiles : g.map((k) => pool.get(k)!.shift() as MauveTile);
    const c = g.length === 3 ? deckClassify(g) : null;
    const gp = deckGroupPoints([g]);
    return { setKind: (c?.kind ?? (g.length === 2 ? 'pure_triple' : g.length === 4 ? 'pure_triple' : 'set_0same')) as MauveSetKind, label: g.length === 2 ? 'Pair' : g.length === 3 ? deckSetName(g, c?.kind, c?.label ?? 'Set') : c?.label ?? (g.length === 4 ? (activeDeckGame()?.variant === 'hk' ? 'Kong' : '4-tile set') : 'Set'), points: gp, tiles, isExposed };
  });
  const extraLines = win.lines.filter((l) => !['Sets'].includes(l.label));
  const score: MauveHandScore = {
    setPoints: win.lines.find((l) => l.label === 'Sets')?.points ?? 0,
    concealedBonus: win.lines.find((l) => l.label === 'Concealed')?.points ?? 0,
    selfDrawBonus: win.lines.find((l) => l.label === 'Self-draw')?.points ?? 0,
    lockedBonus: win.lines.find((l) => l.label === 'Locked in')?.points ?? 0,
    handBonuses: extraLines.filter((l) => !['Concealed', 'Self-draw', 'Locked in'].includes(l.label)),
    total: win.total,
  };
  return {
    sets,
    tilesBySet: sets.map((x) => x.tiles),
    concealedSetPoints: sets.filter((x) => !x.isExposed).reduce((a, x) => a + x.points, 0),
    exposedSetPoints: sets.filter((x) => x.isExposed).reduce((a, x) => a + x.points, 0),
    totalSetPoints: win.total,
    score,
    meetsThreshold: win.total + minBonusFor(ruleConfig, sets) >= ruleConfig.minWinPoints,
    isJackpotWin: false,
  };
}

export function findValidMauveMeldsForDiscard(
  concealedTiles: MauveTile[],
  discardTile: MauveTile,
  isNextClockwise: boolean,
  ruleConfig?: Partial<MauveRuleConfig>
): MauveMeldOption[] {
  if (concealedTiles.length < 3) return [];
  if (isDeckMode()) {
    const threes = deckMeldOptions(concealedTiles, discardTile, isNextClockwise).map((o) => ({
      setKind: o.kind,
      label: deckSetName([o.hand[0].key, o.hand[1].key, discardTile.key], o.kind, o.label),
      points: o.points,
      claimScope: o.scope === 'any' ? ('any_pong' as const) : ('next_only' as const),
      usedConcealedIds: [o.hand[0].id, o.hand[1].id],
      tiles: [o.hand[0], o.hand[1], discardTile],
    }));
    // Sets of 4 (e.g. 3 identical in hand + the 4th discard): claimed like a triple, then a replacement tile is drawn.
    const fours = deckQuadOptions(concealedTiles, discardTile, isNextClockwise).map((o) => ({
      setKind: o.kind,
      label: deckQuadName([o.hand[0].key, o.hand[1].key, o.hand[2].key, discardTile.key], o.label),
      points: o.points,
      claimScope: o.scope === 'any' ? ('any_pong' as const) : ('next_only' as const),
      usedConcealedIds: [o.hand[0].id, o.hand[1].id, o.hand[2].id],
      tiles: [o.hand[0], o.hand[1], o.hand[2], discardTile],
    }));
    return [...threes, ...fours];
  }

  const options: MauveMeldOption[] = [];
  const seenSignatures = new Set<string>();

  for (let i = 0; i < concealedTiles.length; i++) {
    const a = concealedTiles[i];
    const needKey = getThirdSetKey(a, discardTile);
    if (!needKey) continue;
    for (let j = i + 1; j < concealedTiles.length; j++) {
      const b = concealedTiles[j];
      if (b.key !== needKey) continue;

      const rule = classifyThreeTiles(a, b, discardTile, ruleConfig);
      if (!rule) continue;

      let effectiveScope: MauveMeldOption['claimScope'] = rule.claimScope;
      if (rule.kind === 'set_0same' && ruleConfig && ruleConfig.allDifferentNextPlayerOnly === false) {
        effectiveScope = 'any_all_diff';
      }
      const ov = MAUVE_SCORING.claimOverride?.([a, b, discardTile]);
      if (ov === 'none') continue;
      if (ov === 'any') effectiveScope = 'any_pong';
      else if (ov === 'next') effectiveScope = 'next_only';
      if (effectiveScope === 'next_only' && !isNextClockwise) continue;

      const pairSig = [a.key, b.key].sort().join('+');
      const sig = `${rule.kind}:${pairSig}`;
      if (seenSignatures.has(sig)) continue;
      seenSignatures.add(sig);

      options.push({
        setKind: rule.kind,
        label: rule.label,
        points: rule.points,
        claimScope: effectiveScope,
        usedConcealedIds: [a.id, b.id],
        tiles: [a, b, discardTile],
      });
    }
  }

  return options.sort((a, b) => b.points - a.points || a.label.localeCompare(b.label));
}

export function computeUnseenMauveCounts(
  state: MauveRoomState,
  viewerPlayerId: string
): Record<TileTypeKey, number> {
  const remaining = { ...state.initialTileCounts };

  for (const player of state.players) {
    for (const d of player.discards) {
      if ((remaining[d.key] ?? 0) > 0) remaining[d.key]--;
    }
    for (const meld of player.exposedMelds) {
      for (const t of meld.tiles) {
        if ((remaining[t.key] ?? 0) > 0) remaining[t.key]--;
      }
    }
    for (const t of player.flowers ?? []) {
      if ((remaining[t.key] ?? 0) > 0) remaining[t.key]--;
    }
    if (player.id === viewerPlayerId) {
      for (const t of player.concealedHand) {
        if ((remaining[t.key] ?? 0) > 0) remaining[t.key]--;
      }
    }
  }

  if (state.pendingDiscard) {
    const k = state.pendingDiscard.tile.key;
    if ((remaining[k] ?? 0) > 0) remaining[k]--;
  }

  return remaining;
}

/**
 * Tiles that can be discarded to lock the hand: after the discard the hand is one tile from a
 * winning hand that meets the minimum points. Pass the hand INCLUDING the drawn tile.
 */
export function findMauveLockDiscardIds(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig
): string[] {
  const L = MAUVE_SCORING.lock;
  if (!L.enabled || (L.requiresConcealed && exposedMelds.some((m) => !m.concealedKong))) return [];
  const plenty = Object.fromEntries(allMauveTileTypes().map((t) => [t.key, 99])) as Record<TileTypeKey, number>;
  const byKey = new Map<string, boolean>();
  const ids: string[] = [];
  concealedTiles.forEach((t, i) => {
    let ok = byKey.get(t.key);
    if (ok === undefined) {
      const rest = concealedTiles.filter((_, j) => j !== i);
      ok = findMauveWaitsForHand(rest, exposedMelds, ruleConfig, plenty, { selfDraw: false, locked: true }).some((w) => w.meetsThreshold); // the lock's own points count
      byKey.set(t.key, ok);
    }
    if (ok) ids.push(t.id);
  });
  return ids;
}


/** What locking by discarding each tile would allow. */
export interface MauveLockPlan {
  /** At least one wait reaches the minimum (self-draw point and lock points counted). */
  ok: boolean;
  /** Waits that win on a discard too. */
  discardWaits: string[];
  /** Waits that reach the minimum only when the tile is self-drawn. */
  selfOnlyWaits: string[];
}

/**
 * Lock rule for a human player: a lock is allowed when at least one wait reaches the minimum, counting the self-draw
 * point and the lock's own points. Waits that only get there by self-draw are listed so the table can ask first.
 * `draws` = draws this hand so far (decides "Locked early"). Bots keep findMauveLockDiscardIds.
 */
export function findMauveLockPlans(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  draws: number
): Map<string, MauveLockPlan> {
  const out = new Map<string, MauveLockPlan>();
  const L = MAUVE_SCORING.lock;
  if (!L.enabled || (L.requiresConcealed && exposedMelds.some((m) => !m.concealedKong))) return out;
  const plenty = Object.fromEntries(allMauveTileTypes().map((t) => [t.key, 99])) as Record<TileTypeKey, number>;
  const lockedAs = lockState({ locked: true, lockedDraws: draws });
  const byKey = new Map<string, MauveLockPlan>();
  concealedTiles.forEach((t, i) => {
    let plan = byKey.get(t.key);
    if (!plan) {
      const rest = concealedTiles.filter((_, j) => j !== i);
      plan = { ok: false, discardWaits: [], selfOnlyWaits: [] };
      for (const w of findMauveWaitsForHand(rest, exposedMelds, ruleConfig, plenty)) {
        const virtual: MauveTile = { id: `wait_${w.key}`, color: w.color, count: w.count, shape: w.shape, special: w.special, key: w.key };
        const hand = [...rest, virtual];
        const byDiscard = findWinningMauvePartition(hand, exposedMelds, ruleConfig, { selfDraw: false, locked: lockedAs })?.meetsThreshold;
        if (byDiscard) {
          plan.discardWaits.push(TILE_META_BY_KEY[w.key]?.label ?? w.key);
          continue;
        }
        const bySelf = findWinningMauvePartition(hand, exposedMelds, ruleConfig, { selfDraw: true, locked: lockedAs })?.meetsThreshold;
        if (bySelf) plan.selfOnlyWaits.push(TILE_META_BY_KEY[w.key]?.label ?? w.key);
      }
      plan.ok = plan.discardWaits.length + plan.selfOnlyWaits.length > 0;
      byKey.set(t.key, plan);
    }
    out.set(t.id, plan);
  });
  return out;
}

/** false = not locked, true = locked, 'early' = locked within the first few draws (the draw of the lock turn counts) for an extra bonus. */
export function lockState(p: { locked?: boolean; lockedDraws?: number }): boolean | 'early' {
  if (!p.locked) return false;
  const limit = isDeckMode() ? deckActiveScoring().earlyLockDraws ?? MAUVE_SCORING.earlyLockDraws : MAUVE_SCORING.earlyLockDraws;
  return limit > 0 && p.lockedDraws !== undefined && p.lockedDraws <= limit ? 'early' : true;
}

/** True when discarding `tileId` leaves exactly the hand that was locked. */
export function isLockedHandDiscard(player: Pick<MauvePlayerState, 'concealedHand' | 'lockedKeys'>, tileId: string): boolean {
  if (!player.lockedKeys) return false;
  const rest = player.concealedHand.filter((t) => t.id !== tileId).map((t) => t.key).sort();
  return rest.length === player.lockedKeys.length && rest.every((k, i) => k === player.lockedKeys![i]);
}

/** The tile a locked player must discard. Identical twins: the newly drawn tile is the one that leaves, never its copy in the hand. */
export function lockedDiscardTile(player: Pick<MauvePlayerState, 'concealedHand' | 'lockedKeys' | 'newTileId'>): MauveTile | undefined {
  const fresh = player.newTileId ? player.concealedHand.find((t) => t.id === player.newTileId) : undefined;
  if (fresh && isLockedHandDiscard(player, fresh.id)) return fresh;
  return player.concealedHand.find((t) => isLockedHandDiscard(player, t.id));
}

/** Ascending order for displaying a set: number, then color, then shape; specials last. */
export function compareTilesAscending(
  a: { color: string; count: number; shape: string; special?: string },
  b: { color: string; count: number; shape: string; special?: string }
): number {
  if (!!a.special !== !!b.special) return a.special ? 1 : -1;
  if (a.count !== b.count) return a.count - b.count;
  const ci = (c: string) => Math.max(0, (TILE_COLORS as string[]).indexOf(c));
  if (ci(a.color) !== ci(b.color)) return ci(a.color) - ci(b.color);
  const si = (s: string) => Math.max(0, (TILE_SHAPES as string[]).indexOf(s));
  return si(a.shape) - si(b.shape);
}

export function sortTilesAscending<T extends { color: string; count: number; shape: string; special?: string }>(tiles: T[]): T[] {
  return [...tiles].sort(compareTilesAscending);
}

/** Number of Triples upgraded to 4 tiles (each adds one tile to the hand size). */
export function mauveKongCount(melds: Array<{ tiles: unknown[] }>): number {
  return melds.filter((m) => m.tiles.length > 3).length;
}

export interface MauveKongOption {
  /** Upgrade this exposed Triple, or (null) use three identical concealed tiles. */
  meldId: string | null;
  /** Concealed tiles that join the new tile (3 for a concealed triple, none for an exposed one). */
  tileIds: string[];
  /** The concealed tile that becomes the 4th tile. */
  tileId: string;
}

/** Removes one copy of each key in `used` from `keys`; null if one is missing. */
function removeKeys(keys: string[], used: string[]): string[] | null {
  const rest = [...keys];
  for (const k of used) {
    const i = rest.indexOf(k);
    if (i < 0) return null;
    rest.splice(i, 1);
  }
  return rest;
}

function waitSignature(keys: string[], melds: MauveExposedMeld[], ruleConfig: MauveRuleConfig): string {
  const tiles: MauveTile[] = keys.map((k, i) => {
    const m = TILE_META_BY_KEY[k as TileTypeKey];
    return { id: `lk_${i}`, color: m.color, count: m.count, shape: m.shape, special: m.special, key: m.key } as MauveTile;
  });
  const plenty = Object.fromEntries(allMauveTileTypes().map((t) => [t.key, 99])) as Record<TileTypeKey, number>;
  // Counted as the win check will count it (locked), and told apart: '!' = also wins on a discard.
  const waits = (selfDraw: boolean) => new Set(findMauveWaitsForHand(tiles, melds, ruleConfig, plenty, { selfDraw, locked: true }).filter((w) => w.meetsThreshold).map((w) => w.key));
  const discard = waits(false);
  return [...new Set([...waits(true), ...discard])]
    .map((k) => (discard.has(k) ? `${k}!` : k))
    .sort()
    .join('|');
}

/**
 * A locked hand may still make a quad (exposed or claimed). The lock stays valid only if the winning tiles (the wait)
 * do not change: `usedKeys` are the concealed tiles that leave the locked hand, `afterMelds` the exposed sets afterwards.
 * Returns the new lockedKeys, or null when the quad would change the wait.
 */
export function lockedKeysAfterQuad(
  player: Pick<MauvePlayerState, 'lockedKeys' | 'exposedMelds'>,
  usedKeys: string[],
  afterMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig
): string[] | null {
  if (!player.lockedKeys) return null;
  const rest = removeKeys(player.lockedKeys, usedKeys);
  if (!rest) return null;
  const before = waitSignature(player.lockedKeys, player.exposedMelds, ruleConfig);
  if (!before) return null;
  return waitSignature(rest, afterMelds, ruleConfig) === before ? rest : null;
}

/** Quad claims a locked player may still make from a discard (the wait must stay the same). */
export function findLockedQuadClaims(
  player: MauvePlayerState,
  discardTile: MauveTile,
  isNextClockwise: boolean,
  ruleConfig: MauveRuleConfig
): MauveMeldOption[] {
  return findValidMauveMeldsForDiscard(player.concealedHand, discardTile, isNextClockwise, ruleConfig).filter((m) => {
    if (m.tiles.length < 4) return false;
    const usedKeys = m.usedConcealedIds.map((id) => player.concealedHand.find((t) => t.id === id)!.key);
    const exposed: MauveExposedMeld = { id: 'lk_q', setKind: m.setKind, label: m.label, points: m.points, tiles: m.tiles, claimedKey: discardTile.key, fromPlayerId: '' };
    return lockedKeysAfterQuad(player, usedKeys, [...player.exposedMelds, exposed], ruleConfig) !== null;
  });
}

/**
 * A 4th identical tile can be added to an exposed Triple on any of the player's turns, drawn this turn or held earlier.
 * A concealed Triple only becomes a quad with the tile just drawn.
 * A locked hand may do this only with the tile it just drew and only if its wait stays the same (pass ruleConfig).
 */
export function findMauveKongOption(
  player: Pick<MauvePlayerState, 'concealedHand' | 'exposedMelds' | 'newTileId' | 'locked' | 'lockedKeys'>,
  ruleConfig?: MauveRuleConfig
): MauveKongOption | null {
  if (player.locked) {
    if (!ruleConfig || !player.newTileId) return null;
    const d = player.concealedHand.find((t) => t.id === player.newTileId);
    if (!d) return null;
    const meld = player.exposedMelds.find((m) => m.setKind === 'pure_triple' && m.tiles.length === 3 && m.tiles.every((x) => x.key === d.key));
    if (meld) {
      const after = player.exposedMelds.map((m) => (m.id === meld.id ? { ...m, tiles: [...m.tiles, d] } : m));
      if (lockedKeysAfterQuad(player, [], after, ruleConfig)) return { meldId: meld.id, tileIds: [], tileId: d.id };
    }
    const twins = player.concealedHand.filter((t) => t.id !== d.id && t.key === d.key);
    if (twins.length >= 3) {
      const three = twins.slice(0, 3);
      const q: MauveExposedMeld = { id: 'lk_k', setKind: 'pure_triple', label: SET_RULES.pure_triple.label, points: SET_RULES.pure_triple.points, tiles: [...three, d], claimedKey: d.key, fromPlayerId: '', kong: true, concealedKong: true };
      if (lockedKeysAfterQuad(player, three.map((t) => t.key), [...player.exposedMelds, q], ruleConfig)) {
        return { meldId: null, tileIds: three.map((t) => t.id), tileId: d.id };
      }
    }
    return null;
  }
  // Prefer the newly drawn tile if it fits, else any held tile.
  const ordered = [...player.concealedHand].sort((a, b) => Number(b.id === player.newTileId) - Number(a.id === player.newTileId));
  for (const t of ordered) {
    const meld = player.exposedMelds.find(
      (m) => m.setKind === 'pure_triple' && m.tiles.length === 3 && m.tiles.every((x) => x.key === t.key)
    );
    if (meld) return { meldId: meld.id, tileIds: [], tileId: t.id };
  }
  const drawn = player.newTileId ? player.concealedHand.find((t) => t.id === player.newTileId) : undefined;
  if (!drawn) return null;
  const same = player.concealedHand.filter((t) => t.id !== drawn.id && t.key === drawn.key);
  if (same.length >= 3) return { meldId: null, tileIds: same.slice(0, 3).map((t) => t.id), tileId: drawn.id };
  return null;
}

/** Moves the new tile (and, for a concealed triple, its three twins) into a 4-tile Triple. Returns null if not allowed. */
export function applyMauveKong(
  player: MauvePlayerState,
  makeMeldId: () => string,
  ruleConfig?: MauveRuleConfig
): MauvePlayerState | null {
  const opt = findMauveKongOption(player, ruleConfig);
  if (!opt) return null;
  const drawn = player.concealedHand.find((t) => t.id === opt.tileId)!;
  const used = new Set([drawn.id, ...opt.tileIds]);
  const oldLen = player.concealedHand.length;
  const removed = new Set<number>();
  player.concealedHand.forEach((t, i) => {
    if (used.has(t.id)) removed.add(i);
  });
  const concealedHand = player.concealedHand.filter((t) => !used.has(t.id));
  let exposedMelds: MauveExposedMeld[];
  if (opt.meldId) {
    exposedMelds = player.exposedMelds.map((m) =>
      m.id === opt.meldId ? { ...m, tiles: [...m.tiles, drawn], kong: true } : m
    );
  } else {
    const tiles = [...player.concealedHand.filter((t) => opt.tileIds.includes(t.id)), drawn];
    exposedMelds = [
      ...player.exposedMelds,
      {
        id: makeMeldId(),
        setKind: 'pure_triple',
        label: SET_RULES.pure_triple.label,
        points: SET_RULES.pure_triple.points,
        tiles,
        claimedKey: drawn.key,
        fromPlayerId: player.id,
        kong: true,
        concealedKong: true,
      },
    ];
  }
  return {
    ...player,
    concealedHand,
    concealedCount: concealedHand.length,
    concealedBreaks: remapMauveBreaksAfterRemoval(player.concealedBreaks, oldLen, removed),
    exposedMelds,
    newTileId: null,
    // A locked hand keeps its lock: the three tiles that became a quad leave the locked hand (the wait is unchanged).
    ...(player.locked && player.lockedKeys && opt.tileIds.length
      ? { lockedKeys: removeKeys(player.lockedKeys, player.concealedHand.filter((t) => opt.tileIds.includes(t.id)).map((t) => t.key)) ?? player.lockedKeys }
      : {}),
  };
}

export function findMauveWaitsForHand(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  unseenCounts: Record<TileTypeKey, number>,
  /** How the win would come about (self-drawn, locked), so those points count toward the minimum. */
  ctx: MauveWinContext = {}
): MauveWaitSuggestion[] {
  const exposedCount = exposedMelds.reduce((s, m) => s + m.tiles.length, 0);
  if (concealedTiles.length + exposedCount !== ruleConfig.targetTiles - 1 + mauveKongCount(exposedMelds)) {
    return [];
  }

  // Only candidate keys that complete at least one pair inside concealedTiles can possibly win
  const candidateKeys = new Set<TileTypeKey>();
  if (isDeckMode()) {
    for (const m of DECK_TYPES) candidateKeys.add(m.key);
  }
  for (let i = 0; i < concealedTiles.length && !isDeckMode(); i++) {
    for (let j = i + 1; j < concealedTiles.length; j++) {
      const k = getThirdSetKey(concealedTiles[i], concealedTiles[j]);
      if (k) candidateKeys.add(k);
    }
  }

  const waits: MauveWaitSuggestion[] = [];
  for (const key of candidateKeys) {
    const left = unseenCounts[key] ?? 0;
    if (left <= 0) continue;
    const meta = TILE_META_BY_KEY[key];
    if (!meta) continue;
    const virtualTile: MauveTile = {
      id: `wait_${meta.key}`,
      color: meta.color,
      count: meta.count,
      shape: meta.shape,
      special: meta.special,
      key: meta.key,
    };
    const res = findWinningMauvePartition([...concealedTiles, virtualTile], exposedMelds, ruleConfig, ctx);
    if (res) {
      waits.push({
        key: meta.key,
        color: meta.color,
        count: meta.count,
        shape: meta.shape,
        special: meta.special,
        remainingInUnseen: left,
        bestSetPoints: res.totalSetPoints,
        meetsThreshold: res.meetsThreshold,
        isJackpotWin: res.isJackpotWin,
        sets: res.sets.map((s) => ({
          setKind: s.setKind,
          label: s.label,
          points: s.points,
          tiles: s.tiles,
        })),
      });
    }
  }

  return waits.sort(
    (a, b) =>
      Number(b.meetsThreshold) - Number(a.meetsThreshold) ||
      b.bestSetPoints - a.bestSetPoints ||
      b.remainingInUnseen - a.remainingInUnseen
  );
}

/**
 * Under 4-attribute SET, any pair (a, b) determines ONE unique third tile key (or null for mismatched special tiles).
 */
export function getPairCompletionOptions(
  a: MauveTile,
  b: MauveTile,
  unseenCounts?: Record<TileTypeKey, number>,
  ruleConfig?: Partial<MauveRuleConfig>
): Array<{ key: TileTypeKey; rule: SetRuleInfo; left: number }> {
  const key = getThirdSetKey(a, b);
  if (!key) return [];
  const meta = TILE_META_BY_KEY[key];
  if (!meta) return [];
  const rule = classifyThreeTiles(a, b, meta, ruleConfig);
  if (!rule) return [];
  const left = unseenCounts ? (unseenCounts[key] ?? 0) : 1;
  if (unseenCounts && left <= 0) return [];
  return [{ key, rule, left }];
}

export function detectMauveRackGroups(
  concealedTiles: MauveTile[],
  breaks: number[],
  unseenCounts?: Record<TileTypeKey, number>,
  ruleConfig?: Partial<MauveRuleConfig>
): Array<{
  setKind: MauveSetKind | 'pair_hint';
  label: string;
  points: number;
  tiles: MauveTile[];
  indices: number[];
  isComplete: boolean;
  neededKeys: TileTypeKey[];
}> {
  const breakSet = new Set(normalizeMauveBreaks(breaks, concealedTiles.length));
  const groups: Array<{
    setKind: MauveSetKind | 'pair_hint';
    label: string;
    points: number;
    tiles: MauveTile[];
    indices: number[];
    isComplete: boolean;
    neededKeys: TileTypeKey[];
  }> = [];

  const segments: Array<{ tiles: MauveTile[]; startIdx: number }> = [];
  let cur: MauveTile[] = [];
  let startIdx = 0;
  for (let i = 0; i < concealedTiles.length; i++) {
    if (breakSet.has(i) && cur.length > 0) {
      segments.push({ tiles: cur, startIdx });
      cur = [];
      startIdx = i;
    }
    cur.push(concealedTiles[i]);
  }
  if (cur.length > 0) segments.push({ tiles: cur, startIdx });

  for (const seg of segments) {
    let pos = 0;
    while (pos < seg.tiles.length) {
      if (pos + 2 < seg.tiles.length) {
        const rule = classifyThreeTiles(
          seg.tiles[pos],
          seg.tiles[pos + 1],
          seg.tiles[pos + 2],
          ruleConfig
        );
        if (rule) {
          groups.push({
            setKind: rule.kind,
            label: rule.label,
            points: rule.points,
            tiles: [seg.tiles[pos], seg.tiles[pos + 1], seg.tiles[pos + 2]],
            indices: [seg.startIdx + pos, seg.startIdx + pos + 1, seg.startIdx + pos + 2],
            isComplete: true,
            neededKeys: [],
          });
          pos += 3;
          continue;
        }
      }
      if (seg.tiles.length === 2 && pos === 0) {
        const comp = getPairCompletionOptions(seg.tiles[0], seg.tiles[1], unseenCounts, ruleConfig);
        if (comp.length > 0) {
          groups.push({
            setKind: 'pair_hint',
            label: `2/3 → ${comp[0].rule.label}`,
            points: comp[0].rule.points,
            tiles: [seg.tiles[0], seg.tiles[1]],
            indices: [seg.startIdx, seg.startIdx + 1],
            isComplete: false,
            neededKeys: comp.map((c) => c.key),
          });
          pos += 2;
          continue;
        }
      }
      pos++;
    }
  }

  return groups;
}

function packRemainingIntoPairs(
  pool: MauveTile[],
  unseenCounts?: Record<TileTypeKey, number>,
  ruleConfig?: Partial<MauveRuleConfig>
): { pairGroups: MauveComboGroup[]; leftovers: MauveTile[] } {
  const remaining = [...pool];
  const pairGroups: MauveComboGroup[] = [];

  while (remaining.length >= 2) {
    let bestPair: {
      i: number;
      j: number;
      score: number;
      comp: ReturnType<typeof getPairCompletionOptions>;
    } | null = null;
    for (let i = 0; i < remaining.length; i++) {
      for (let j = i + 1; j < remaining.length; j++) {
        const comp = getPairCompletionOptions(remaining[i], remaining[j], unseenCounts, ruleConfig);
        if (comp.length === 0) continue;
        const bestRule = comp[0];
        const score = setHeuristicValue(bestRule.rule.kind) * 10 + bestRule.left * 3;
        if (!bestPair || score > bestPair.score) {
          bestPair = { i, j, score, comp };
        }
      }
    }
    if (!bestPair) break;

    const tileB = remaining.splice(bestPair.j, 1)[0];
    const tileA = remaining.splice(bestPair.i, 1)[0];
    pairGroups.push({
      setKind: 'pair_hint',
      label: bestPair.comp[0].rule.label,
      points: bestPair.comp[0].rule.points,
      tileIds: [tileA.id, tileB.id],
      isComplete: false,
      neededKeys: bestPair.comp.map((c) => c.key),
    });
  }

  return { pairGroups, leftovers: remaining };
}

export function getRecommendedMauveCombos(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  unseenCounts?: Record<TileTypeKey, number>
): MauveHandComboOption[] {
  const exposedPoints = exposedMelds.reduce((s, m) => s + m.points, 0);
  const n = concealedTiles.length;

  // Build list of all valid index triplets present in concealedTiles (at most C(13,3)=286)
  interface LocalTriplet {
    indices: [number, number, number];
    rule: SetRuleInfo;
    sig: string;
  }

  const localTriplets: LocalTriplet[] = [];
  const seenTripletKeys = new Set<string>();

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const needKey = getThirdSetKey(concealedTiles[i], concealedTiles[j]);
      if (!needKey) continue;
      for (let k = j + 1; k < n; k++) {
        if (concealedTiles[k].key !== needKey) continue;
        const rule = classifyThreeTiles(
          concealedTiles[i],
          concealedTiles[j],
          concealedTiles[k],
          ruleConfig
        );
        if (!rule) continue;
        const sig = [concealedTiles[i].key, concealedTiles[j].key, concealedTiles[k].key]
          .sort()
          .join('+');
        if (seenTripletKeys.has(`${rule.kind}:${sig}:${i}:${j}:${k}`)) continue;
        seenTripletKeys.add(`${rule.kind}:${sig}:${i}:${j}:${k}`);
        localTriplets.push({ indices: [i, j, k], rule, sig: `${rule.kind}:${sig}` });
      }
    }
  }

  localTriplets.sort((a, b) => setHeuristicValue(b.rule.kind) - setHeuristicValue(a.rule.kind));

  // Enumerate distinct disjoint subsets of localTriplets
  const solutions: Array<{ triplets: LocalTriplet[]; points: number }> = [];
  const seenSetSigs = new Set<string>();

  const dfs = (usedMask: number, chosen: LocalTriplet[], pts: number, startIdx: number) => {
    if (chosen.length > 0) {
      const solSig = chosen
        .map((c) => c.sig)
        .sort()
        .join('|');
      if (!seenSetSigs.has(solSig)) {
        seenSetSigs.add(solSig);
        solutions.push({ triplets: [...chosen], points: pts });
      }
    }
    if (chosen.length >= 4 || solutions.length >= 48) return;

    for (let idx = startIdx; idx < localTriplets.length; idx++) {
      const trip = localTriplets[idx];
      const [a, b, c] = trip.indices;
      if ((usedMask & ((1 << a) | (1 << b) | (1 << c))) !== 0) continue;
      dfs(
        usedMask | (1 << a) | (1 << b) | (1 << c),
        [...chosen, trip],
        pts + trip.rule.points,
        idx + 1
      );
    }
  };

  dfs(0, [], 0, 0);

  if (solutions.length === 0) {
    solutions.push({ triplets: [], points: 0 });
  }

  const options: MauveHandComboOption[] = [];

  for (const sol of solutions) {
    const usedIds = new Set<string>();
    const groups: MauveComboGroup[] = [];

    for (const trip of sol.triplets) {
      const tiles = trip.indices.map((idx) => concealedTiles[idx]);
      for (const t of tiles) usedIds.add(t.id);
      groups.push({
        setKind: trip.rule.kind,
        label: trip.rule.label,
        points: trip.rule.points,
        tileIds: tiles.map((t) => t.id),
        isComplete: true,
        neededKeys: [],
      });
    }

    const remainingPool = concealedTiles.filter((t) => !usedIds.has(t.id));
    const { pairGroups, leftovers } = packRemainingIntoPairs(remainingPool, unseenCounts, ruleConfig);
    const allGroups = [...groups, ...pairGroups];
    leftovers.sort((a, b) => a.key.localeCompare(b.key));

    const orderedTileIds: string[] = [];
    const breaks: number[] = [];

    allGroups.forEach((grp, idx) => {
      orderedTileIds.push(...grp.tileIds);
      const hasMore = idx < allGroups.length - 1 || leftovers.length > 0;
      if (hasMore) breaks.push(orderedTileIds.length);
    });
    orderedTileIds.push(...leftovers.map((t) => t.id));

    const isComplete =
      remainingPool.length === 0 &&
      concealedTiles.length + exposedMelds.reduce((s, m) => s + m.tiles.length, 0) ===
        ruleConfig.targetTiles + mauveKongCount(exposedMelds);
    const totalSetPoints = isComplete
      ? scoreMauveSetHand(
          [
            ...exposedMelds.map((m) => ({ setKind: m.setKind, tiles: m.tiles })),
            ...groups.map((g) => ({
              setKind: g.setKind as MauveSetKind,
              tiles: g.tileIds.map((id) => concealedTiles.find((t) => t.id === id)!),
            })),
          ],
          { concealed: exposedMelds.every((m) => m.concealedKong), selfDraw: false, ruleConfig }
        ).total
      : exposedPoints + sol.points;
    options.push({
      groups: allGroups,
      leftoverTileIds: leftovers.map((t) => t.id),
      orderedTileIds,
      breaks: normalizeMauveBreaks(breaks, orderedTileIds.length),
      totalSetPoints,
      matchedCount: groups.length * 3 + pairGroups.length * 2,
      meetsThreshold: isComplete && totalSetPoints >= ruleConfig.minWinPoints,
    });
  }

  const unique = new Map<string, MauveHandComboOption>();
  for (const opt of options) {
    const key = `${opt.groups.map((g) => `${g.setKind}:${g.tileIds.length}:${g.points}`).join('|')}#${opt.breaks.join(',')}`;
    if (!unique.has(key)) unique.set(key, opt);
  }

  return Array.from(unique.values())
    .sort(
      (a, b) =>
        Number(b.meetsThreshold) - Number(a.meetsThreshold) ||
        b.totalSetPoints - a.totalSetPoints ||
        b.matchedCount - a.matchedCount
    )
    .slice(0, 8);
}

// Fast heuristic evaluator for AI bots
function evaluateMauveHandPotential(
  concealedTiles: MauveTile[],
  exposedMelds: MauveExposedMeld[],
  ruleConfig: MauveRuleConfig,
  unseenCounts: Record<TileTypeKey, number>
): number {
  const waits = findMauveWaitsForHand(concealedTiles, exposedMelds, ruleConfig, unseenCounts);
  if (isDeckMode() && waits.length === 0) return deckHandPotential(concealedTiles.map((t) => t.key));
  if (waits.length > 0) {
    const winWaits = waits.filter((w) => w.meetsThreshold);
    if (winWaits.length > 0) {
      const liveCount = winWaits.reduce((s, w) => s + w.remainingInUnseen, 0);
      return 2500 + liveCount * 45 + Math.max(...winWaits.map((w) => w.bestSetPoints)) * 20;
    }
    return 950 + waits.reduce((s, w) => s + w.remainingInUnseen, 0) * 18;
  }

  // Greedily pick best disjoint sets from concealedTiles
  const n = concealedTiles.length;
  let bestCompletePts = 0;
  let bestCompleteTiles = 0;

  const triplets: Array<{ mask: number; points: number }> = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const needKey = getThirdSetKey(concealedTiles[i], concealedTiles[j]);
      if (!needKey) continue;
      for (let k = j + 1; k < n; k++) {
        if (concealedTiles[k].key !== needKey) continue;
        const rule = classifyThreeTiles(
          concealedTiles[i],
          concealedTiles[j],
          concealedTiles[k],
          ruleConfig
        );
        if (rule) {
          triplets.push({ mask: (1 << i) | (1 << j) | (1 << k), points: setHeuristicValue(rule.kind) });
        }
      }
    }
  }
  triplets.sort((a, b) => b.points - a.points);

  const search = (usedMask: number, pts: number, usedCount: number, start: number) => {
    if (pts > bestCompletePts || (pts === bestCompletePts && usedCount > bestCompleteTiles)) {
      bestCompletePts = pts;
      bestCompleteTiles = usedCount;
    }
    for (let idx = start; idx < triplets.length; idx++) {
      const tr = triplets[idx];
      if ((usedMask & tr.mask) !== 0) continue;
      search(usedMask | tr.mask, pts + tr.points, usedCount + 3, idx + 1);
    }
  };
  search(0, 0, 0, 0);

  // Pair strength across remaining tiles (count live pairs)
  let pairScore = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const comp = getPairCompletionOptions(concealedTiles[i], concealedTiles[j], unseenCounts, ruleConfig);
      if (comp.length > 0) {
        pairScore += setHeuristicValue(comp[0].rule.kind) * 3 + comp[0].left * 2;
      }
    }
  }

  const exposedPts = exposedMelds.reduce((s, m) => s + setHeuristicValue(m.setKind), 0);
  return (exposedPts + bestCompletePts) * 90 + bestCompleteTiles * 28 + pairScore;
}

export function chooseMauveBotDiscard(
  bot: MauvePlayerState,
  state: MauveRoomState
): MauveTile {
  const unseen = computeUnseenMauveCounts(state, bot.id);
  const hand = bot.concealedHand;

  let bestTile = hand[0];
  let bestScore = -Infinity;
  // Identity (dev panel): a bot is less willing to throw away tiles that fit its own identity. 0 whenever the system is off.
  const idSettings = currentIdentitySettings();
  const idSeat = state.identity ? state.players.findIndex((p) => p.id === bot.id) : -1;

  for (let i = 0; i < hand.length; i++) {
    const candidate = hand[i];
    const remaining = hand.filter((_, idx) => idx !== i);
    const score =
      evaluateMauveHandPotential(remaining, bot.exposedMelds, state.ruleConfig, unseen) +
      Math.random() * 0.4 -
      (idSeat >= 0 ? identityKeepValue(state.identity, idSeat, candidate.key, idSettings) : 0);
    if (score > bestScore) {
      bestScore = score;
      bestTile = candidate;
    }
  }

  return bestTile;
}

export function decideMauveBotClaim(
  bot: MauvePlayerState,
  discardTile: MauveTile,
  isNextClockwise: boolean,
  state: MauveRoomState
): { action: 'win' } | { action: 'meld'; option: MauveMeldOption } | { action: 'pass' } {
  const botIdx = state.players.findIndex((p) => p.id === bot.id);
  const winCheck = findWinningMauvePartition(
    [...bot.concealedHand, discardTile],
    bot.exposedMelds,
    hkRuleFor(ruleForPlayer(state.ruleConfig, state.identity, botIdx), state.players, botIdx),
    { selfDraw: false, locked: lockState(bot) }
  );
  if (winCheck && winCheck.meetsThreshold) {
    return { action: 'win' };
  }
  // Sets of 4 (a quad or the Specials set) draw a replacement tile after the claim, so they need a tile left in the wall.
  const canDrawReplacement = state.wallCount > 0;
  if (bot.locked) {
    // A locked bot may only claim a quad that keeps its wait (same rule as for the player).
    const q = canDrawReplacement ? findLockedQuadClaims(bot, discardTile, isNextClockwise, state.ruleConfig) : [];
    return q.length > 0 ? { action: 'meld', option: q[0] } : { action: 'pass' };
  }

  const all = findValidMauveMeldsForDiscard(
    bot.concealedHand,
    discardTile,
    isNextClockwise,
    state.ruleConfig
  );
  // Four identical tiles are worth more than the triple they contain (and count as a triple everywhere): always take the quad.
  const identicalQuad = canDrawReplacement ? all.find((m) => m.tiles.length >= 4 && m.tiles.every((t) => t.key === m.tiles[0].key)) : undefined;
  if (identicalQuad) return { action: 'meld', option: identicalQuad };
  const melds = all.filter((m) => m.tiles.length === 3 || (m.tiles.length >= 4 && canDrawReplacement));
  if (melds.length === 0) return { action: 'pass' };

  // A set of the bot's own special (or Clover) is always worth taking when its identity pays for it.
  if (state.identity) {
    const seat = state.players.findIndex((p) => p.id === bot.id);
    const idSettings = currentIdentitySettings();
    const own = melds.find((m) => identityWantsSet(state.identity, seat, m.tiles.map((t) => t.key), idSettings));
    if (own) return { action: 'meld', option: own };
  }
  const unseen = computeUnseenMauveCounts(state, bot.id);
  const currentScore = evaluateMauveHandPotential(
    bot.concealedHand,
    bot.exposedMelds,
    state.ruleConfig,
    unseen
  );

  for (const option of melds) {
    // Bots always expose a Triple
    if (option.setKind === 'pure_triple' && option.tiles.length === 3) {
      return { action: 'meld', option };
    }

    const usedIds = new Set(option.usedConcealedIds);
    const remHand = bot.concealedHand.filter((t) => !usedIds.has(t.id));
    if (remHand.length === 0) continue;

    const fakeExposed: MauveExposedMeld = {
      id: 'sim',
      setKind: option.setKind,
      label: option.label,
      points: option.points,
      tiles: option.tiles,
      claimedKey: discardTile.key,
      fromPlayerId: 'sim',
    };
    let bestPost = -Infinity;
    if (option.tiles.length >= 4) {
      // The replacement draw and the discard cancel out: judge the hand as it stands after the claim.
      bestPost = evaluateMauveHandPotential(remHand, [...bot.exposedMelds, fakeExposed], state.ruleConfig, unseen);
    }
    for (let i = 0; i < remHand.length && option.tiles.length < 4; i++) {
      const afterDiscard = remHand.filter((_, idx) => idx !== i);
      const s = evaluateMauveHandPotential(
        afterDiscard,
        [...bot.exposedMelds, fakeExposed],
        state.ruleConfig,
        unseen
      );
      if (s > bestPost) bestPost = s;
    }

    if (bestPost > currentScore + 25) {
      return { action: 'meld', option };
    }
  }

  return { action: 'pass' };
}

const COLOR_SORT_RANK: Record<TileColor, number> = { red: 0, blue: 1, yellow: 2 };
const SHAPE_SORT_RANK: Record<TileShape, number> = {
  circle: 0,
  triangle: 1,
  square: 2,
  clover: 3,
  moon: 4,
  sun: 5,
};

/** Rank of a tile's special / "no value" group on an axis; always last. */
const SORT_LAST = 1000;

/** A sketcher deck sorts by its own values; the "number" button sorts by fill when the deck has no number. */
function deckAxisRank(tile: MauveTile, axis: MauveSortAxis): number {
  if (activeDeckGame()?.variant === 'hk') return hkSortRank(tile.key, axis);
  const m = DECK_TYPES[DECK_INDEX[tile.key]];
  if (!m) return SORT_LAST;
  const idx = (p: string, v: string | undefined) => {
    const i = v === undefined ? -1 : (VALUE_OPTIONS[p] ?? []).findIndex((o) => o.value === v);
    return i < 0 ? (VALUE_OPTIONS[p]?.length ?? 0) : i;
  };
  if (axis === 'color') return idx('color', m.props.color);
  if (axis === 'shape') return m.special ? SORT_LAST : idx('shape', m.props.shape);
  if (DECK_PROPS.includes('count')) return m.special ? SORT_LAST : idx('count', m.props.count);
  if (m.special) return m.specialFill && !m.fillWild ? idx('fill', m.specialFill) : SORT_LAST;
  return idx('fill', m.props.fill);
}

function staticAxisRank(tile: MauveTile, axis: MauveSortAxis): number {
  if (isDeckMode()) return deckAxisRank(tile, axis);
  if (axis === 'color') return COLOR_SORT_RANK[tile.color];
  if (axis === 'count') return tile.special ? SORT_LAST : tile.count - 1;
  return tile.special ? SORT_LAST : SHAPE_SORT_RANK[tile.shape];
}

/**
 * While a hand is being sorted, value groups of each property are ordered by how many tiles of
 * that value the hand holds (most on the left); ties keep the normal order. Specials stay last
 * on the number and shape axes.
 */
let activeAxisRanks: Record<MauveSortAxis, Map<number, number>> | null = null;

function buildAxisRanks(tiles: MauveTile[]): Record<MauveSortAxis, Map<number, number>> {
  const out = {} as Record<MauveSortAxis, Map<number, number>>;
  for (const axis of ['color', 'count', 'shape'] as MauveSortAxis[]) {
    const counts = new Map<number, number>();
    for (const t of tiles) {
      const r = staticAxisRank(t, axis);
      if (axis !== 'color' && r === SORT_LAST) continue;
      counts.set(r, (counts.get(r) ?? 0) + 1);
    }
    const order = [...counts.keys()].sort((a, b) => (counts.get(b)! - counts.get(a)!) || a - b);
    const map = new Map<number, number>();
    order.forEach((r, i) => map.set(r, i));
    if (axis !== 'color') map.set(SORT_LAST, SORT_LAST);
    out[axis] = map;
  }
  return out;
}

function getAxisRank(tile: MauveTile, axis: MauveSortAxis): number {
  const r = staticAxisRank(tile, axis);
  return activeAxisRanks ? (activeAxisRanks[axis].get(r) ?? r) : r;
}

function compareBySortOrder(
  a: MauveTile,
  b: MauveTile,
  order: readonly [MauveSortAxis, MauveSortAxis, MauveSortAxis]
): number {
  return (
    getAxisRank(a, order[0]) - getAxisRank(b, order[0]) ||
    getAxisRank(a, order[1]) - getAxisRank(b, order[1]) ||
    getAxisRank(a, order[2]) - getAxisRank(b, order[2]) ||
    SHAPE_SORT_RANK[a.shape] - SHAPE_SORT_RANK[b.shape] ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Sorts a player's concealed hand strictly by the priority order of the 3 sort axes
 * (primary -> secondary -> tertiary), while inside each primary bucket optimally packing
 * complete 3-tile SETs and live 2-tile pairs so as few odd tiles are left alone as possible.
 */
export function sortMauveHandByPriority(
  tiles: MauveTile[],
  sortOrder: readonly [MauveSortAxis, MauveSortAxis, MauveSortAxis],
  unseenCounts?: Record<TileTypeKey, number>,
  ruleConfig?: Partial<MauveRuleConfig>
): string[] {
  const prev = activeAxisRanks;
  activeAxisRanks = buildAxisRanks(tiles);
  try {
    return sortMauveHandByPriorityInner(tiles, sortOrder, unseenCounts, ruleConfig);
  } finally {
    activeAxisRanks = prev;
  }
}

function sortMauveHandByPriorityInner(
  tiles: MauveTile[],
  sortOrder: readonly [MauveSortAxis, MauveSortAxis, MauveSortAxis],
  unseenCounts?: Record<TileTypeKey, number>,
  ruleConfig?: Partial<MauveRuleConfig>
): string[] {
  if (tiles.length <= 1) return tiles.map((t) => t.id);

  const [primaryAxis, secondaryAxis, tertiaryAxis] = sortOrder;
  // One bucket per value of the primary axis (a deck can have any number of values), in rank order.
  const bucketMap = new Map<number, MauveTile[]>();
  for (const tile of tiles) {
    const r = getAxisRank(tile, primaryAxis);
    const list = bucketMap.get(r);
    if (list) list.push(tile);
    else bucketMap.set(r, [tile]);
  }
  const buckets = [...bucketMap.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);

  const orderedIds: string[] = [];

  for (const rawBucket of buckets) {
    if (rawBucket.length === 0) continue;
    const bucket = [...rawBucket].sort((a, b) => compareBySortOrder(a, b, sortOrder));
    const m = bucket.length;

    if (m === 1) {
      orderedIds.push(bucket[0].id);
      continue;
    }

    // Collect valid 3-tile sets inside this primary bucket
    interface BucketTriplet {
      mask: number;
      indices: [number, number, number];
      alignScore: number;
    }
    const triplets: BucketTriplet[] = [];
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        const needKey = getThirdSetKey(bucket[i], bucket[j]);
        if (!needKey) continue;
        for (let k = j + 1; k < m; k++) {
          if (bucket[k].key !== needKey) continue;
          const rule = classifyThreeTiles(bucket[i], bucket[j], bucket[k], ruleConfig);
          if (!rule) continue;
          const sameSec =
            getAxisRank(bucket[i], secondaryAxis) === getAxisRank(bucket[j], secondaryAxis) &&
            getAxisRank(bucket[j], secondaryAxis) === getAxisRank(bucket[k], secondaryAxis);
          const sameTer =
            getAxisRank(bucket[i], tertiaryAxis) === getAxisRank(bucket[j], tertiaryAxis) &&
            getAxisRank(bucket[j], tertiaryAxis) === getAxisRank(bucket[k], tertiaryAxis);
          triplets.push({
            mask: (1 << i) | (1 << j) | (1 << k),
            indices: [i, j, k],
            alignScore: (sameSec ? 24 : 0) + (sameTer ? 8 : 0) + setHeuristicValue(rule.kind) * 2,
          });
        }
      }
    }
    triplets.sort((a, b) => b.alignScore - a.alignScore);

    // Collect live 2-tile pairs inside this primary bucket (3rd tile still unseen)
    interface BucketPair {
      mask: number;
      indices: [number, number];
      alignScore: number;
    }
    const pairs: BucketPair[] = [];
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        const comp = getPairCompletionOptions(bucket[i], bucket[j], unseenCounts, ruleConfig);
        if (comp.length === 0) continue;
        const sameSec =
          getAxisRank(bucket[i], secondaryAxis) === getAxisRank(bucket[j], secondaryAxis);
        const sameTer =
          getAxisRank(bucket[i], tertiaryAxis) === getAxisRank(bucket[j], tertiaryAxis);
        pairs.push({
          mask: (1 << i) | (1 << j),
          indices: [i, j],
          alignScore:
            (sameSec ? 20 : 0) +
            (sameTer ? 6 : 0) +
            setHeuristicValue(comp[0].rule.kind) * 2 +
            Math.min(3, comp[0].left),
        });
      }
    }
    pairs.sort((a, b) => b.alignScore - a.alignScore);

    // Collect quick lookup of pairs keyed by lowest index for canonical DP
    const pairByFirstIdx: BucketPair[][] = Array.from({ length: m }, () => []);
    for (const p of pairs) {
      pairByFirstIdx[p.indices[0]].push(p);
    }

    let bestScore = -1;
    let bestTriplets: BucketTriplet[] = [];
    let bestPairs: BucketPair[] = [];

    // Shared DP across the entire bucket: solve(mask) computes optimal live-pair packing
    // for all tiles NOT set in `mask`. Canonical branching on lowest unused index keeps
    // worst-case m=12 under ~0.2ms.
    const pairMemo = new Map<
      number,
      { count: number; align: number; pickedPair: BucketPair | null; skipIdx: number }
    >();

    const solvePairs = (
      mask: number
    ): { count: number; align: number; pickedPair: BucketPair | null; skipIdx: number } => {
      const hit = pairMemo.get(mask);
      if (hit) return hit;

      let firstIdx = -1;
      for (let i = 0; i < m; i++) {
        if ((mask & (1 << i)) === 0) {
          firstIdx = i;
          break;
        }
      }
      if (firstIdx === -1) {
        const empty = { count: 0, align: 0, pickedPair: null, skipIdx: -1 };
        pairMemo.set(mask, empty);
        return empty;
      }

      // Option A: leave firstIdx odd/unpaired
      const skipTail = solvePairs(mask | (1 << firstIdx));
      let best = {
        count: skipTail.count,
        align: skipTail.align,
        pickedPair: null as BucketPair | null,
        skipIdx: firstIdx,
      };

      // Option B: pair firstIdx with an available partner j
      for (const p of pairByFirstIdx[firstIdx]) {
        if ((mask & p.mask) !== 0) continue;
        const tail = solvePairs(mask | p.mask);
        const candCount = 1 + tail.count;
        const candAlign = p.alignScore + tail.align;
        if (candCount > best.count || (candCount === best.count && candAlign > best.align)) {
          best = { count: candCount, align: candAlign, pickedPair: p, skipIdx: -1 };
        }
      }

      pairMemo.set(mask, best);
      return best;
    };

    const extractPairs = (startMask: number): {
      pairCount: number;
      pairAlign: number;
      chosen: BucketPair[];
    } => {
      const chosen: BucketPair[] = [];
      let curMask = startMask;
      while (true) {
        const res = solvePairs(curMask);
        if (res.pickedPair) {
          chosen.push(res.pickedPair);
          curMask |= res.pickedPair.mask;
        } else if (res.skipIdx !== -1) {
          curMask |= 1 << res.skipIdx;
        } else {
          break;
        }
      }
      return {
        pairCount: chosen.length,
        pairAlign: chosen.reduce((s, p) => s + p.alignScore, 0),
        chosen,
      };
    };

    const searchTriplets = (
      usedMask: number,
      chosenTriplets: BucketTriplet[],
      tripletAlign: number,
      startIdx: number
    ) => {
      const pairRes = extractPairs(usedMask);
      const matchedTiles = chosenTriplets.length * 3 + pairRes.pairCount * 2;
      const tripletTiles = chosenTriplets.length * 3;
      const totalScore =
        tripletTiles * 100000 +
        matchedTiles * 1000 +
        tripletAlign +
        pairRes.pairAlign;

      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestTriplets = [...chosenTriplets];
        bestPairs = pairRes.chosen;
      }

      for (let i = startIdx; i < triplets.length; i++) {
        const tr = triplets[i];
        if ((usedMask & tr.mask) !== 0) continue;
        searchTriplets(
          usedMask | tr.mask,
          [...chosenTriplets, tr],
          tripletAlign + tr.alignScore,
          i + 1
        );
      }
    };

    searchTriplets(0, [], 0, 0);

    const usedFinal = new Set<number>();
    const setGroups: MauveTile[][] = bestTriplets.map((tr) => {
      const grp = tr.indices.map((idx) => {
        usedFinal.add(idx);
        return bucket[idx];
      });
      return grp.sort((a, b) => compareBySortOrder(a, b, sortOrder));
    });
    setGroups.sort((a, b) => compareBySortOrder(a[0], b[0], sortOrder));

    const pairGroups: MauveTile[][] = bestPairs.map((pr) => {
      const grp = pr.indices.map((idx) => {
        usedFinal.add(idx);
        return bucket[idx];
      });
      return grp.sort((a, b) => compareBySortOrder(a, b, sortOrder));
    });
    pairGroups.sort((a, b) => compareBySortOrder(a[0], b[0], sortOrder));

    const oddTiles: MauveTile[] = [];
    for (let idx = 0; idx < m; idx++) {
      if (!usedFinal.has(idx)) oddTiles.push(bucket[idx]);
    }
    oddTiles.sort((a, b) => compareBySortOrder(a, b, sortOrder));

    for (const grp of setGroups) {
      for (const t of grp) orderedIds.push(t.id);
    }
    for (const grp of pairGroups) {
      for (const t of grp) orderedIds.push(t.id);
    }
    for (const t of oddTiles) {
      orderedIds.push(t.id);
    }
  }

  return orderedIds;
}

