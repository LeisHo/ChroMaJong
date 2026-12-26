/**
 * Exact combinatorics for the MauveJaune deck (no simulation).
 *
 * Deck: 27 standard types x copiesPerTile + 3 specials x specialCopies (120 tiles by default).
 * A dealt hand is an unordered draw without replacement, so the chance of a specific multiset
 * {type_i: k_i} in a K-tile draw is  prod C(c_i, k_i) / C(N, K).
 * Counting is done with BigInt so large hands stay exact; only the final ratio is a float.
 */
import type { TileTypeKey } from './mauveTypes.ts';
import { jackpotFits } from './jackpot.ts';
import { CURVED_SHAPES, PROP_NAME, TYPES, TYPE_INDEX, PROPS, VALUE_OPTIONS, applyConfig, DEFAULT_CONFIG, CLASSIC_SPECIALS, specialGroupOf, type DeckConfig, type ModelTile } from './deckConfig.ts';
import { defaultScoring, patternBonusesGeneric, type CustomHandRule, type CustomSetRule, type DeckScoring } from './deckScoring.ts';

export { TYPES, TYPE_INDEX, PROPS, VALUE_OPTIONS };
type MauveSetKind = string;
type TileTypeMeta = ModelTile;

/** The deck rules and scoring rules the engine currently works with (set by activateDeck). */
let ACTIVE_SCORING: DeckScoring = defaultScoring();
let ACTIVE_CONFIG_REF: DeckConfig = DEFAULT_CONFIG;
let SET_TYPES_CACHE: SetType[] | null = null;
let SET_GROUPS: GroupType[] | null = null;
let JACKPOT_PATTERNS: number[][] | null = null;
let VAL_ID_CACHE: Record<string, number[]> | null = null;
/**
 * NO MIXING (Leis 12-25/26, test, off by default, set by the game only): for each listed property ('color', 'shape', 'fill') every set of
 * 3 or more tiles must have ONE value of it. Sets that mix it are not sets, so set types and hand types that need them can never be made.
 */
let NO_MIX: string[] = [];
let GAME_NO_MIX: string[] = []; // set by the game (setNoMixing)
let CFG_NO_MIX: string[] = []; // saved with the deck (DeckConfig.noMix), set by activateDeck
let CFG_ONE_PROP = false; // saved with the deck (DeckConfig.oneProperty), set by activateDeck
let CFG_ALLOW: string[] = []; // saved with the deck (DeckConfig.noMixAllow): groups that may still mix (see mixedColor)
function applyNoMix(): void {
  const next = [...new Set([...GAME_NO_MIX, ...CFG_NO_MIX])].sort();
  if (next.join() === NO_MIX.join()) return;
  NO_MIX = next;
  SET_TYPES_CACHE = null;
  SET_GROUPS = null;
  JACKPOT_PATTERNS = null;
  MIX_SEEN = false;
}
export function setNoMixing(props: string[]): void {
  GAME_NO_MIX = [...props];
  applyNoMix();
}
/** ONE PROPERTY (deck rule): is the deck's winning hand limited to one color, one shape or one fill? */
export const onePropertyWin = (): boolean => CFG_ONE_PROP;
/** Do the regular tiles in the counts `v` (specials ignored) all share one color, or one shape, or one fill? */
export function onePropertyHolds(v: number[]): boolean {
  for (const p of ['color', 'shape', 'fill'] as const) {
    if (!PROPS.includes(p)) continue;
    let val: string | undefined;
    let same = true;
    for (let i = 0; i < TYPES.length; i++) {
      if (!v[i] || TYPES[i].special) continue;
      const x = TYPES[i].props[p] ?? '';
      if (val === undefined) val = x;
      else if (val !== x) { same = false; break; }
    }
    // A hand of nothing but specials commits to nothing, so it needs at least one regular tile.
    if (same && val !== undefined) return true;
  }
  return false;
}
export function onePropertyKeysOk(keys: TileTypeKey[]): boolean {
  const v = new Array<number>(TYPES.length).fill(0);
  for (const k of keys) { const i = TYPE_INDEX[k]; if (i !== undefined) v[i]++; }
  return onePropertyHolds(v);
}
export const noMixing = (): string[] => NO_MIX;
export const setSingleColorSets = (on: boolean): void => setNoMixing(on ? ['color'] : []);
export const singleColorSets = (): boolean => NO_MIX.includes('color');
/** Does a group of 3+ tiles break a no-mixing rule (a listed property that is not the same on every tile)? */
const mixedColor = (rel: Record<string, 'same' | 'diff' | 'mixed'>, size = 3, allSpecial = false): boolean => {
  if (!NO_MIX.some((p) => PROPS.includes(p) && rel[p] !== 'same')) return false;
  // Exceptions (DeckConfig.noMixAllow): only a group where EVERY property differs. 3 tiles = the P0 set; 4+ special tiles = the Specials set.
  if (CFG_ALLOW.length > 0 && PROPS.every((p) => rel[p] === 'diff')) {
    if (size === 3 && CFG_ALLOW.includes('p0')) return false;
    if (size >= 4 && allSpecial && CFG_ALLOW.includes('specials')) return false;
  }
  return true;
};

/**
 * "Sets can be mixed colors": slots (of the deck's set types and hand types, and of the type being counted) that are exempt from the no-mixing rule.
 * While any exists, the set universe also holds the groups that break the rule; every slot-less reader then drops them again (see setKindOf),
 * and each slot rejects them in groupMatchesSlot unless it carries the flag. With no flagged slot anywhere nothing changes.
 */
/** The deck's legacy exceptions (DeckConfig.noMixAllow) are edited as the "Sets can be mixed colors" tick on the All Different set type (P0) and on the Specials set. */
export function mixExceptionKind(sl: SlotRule | undefined): 'p0' | 'specials' | null {
  if (!sl || !PROPS.every((p) => sl.props?.[p]?.rel === 'diff')) return null;
  const size = slotSize(sl);
  if (size === 3 && sl.specials !== 'only') return 'p0';
  if (size >= 4 && sl.specials === 'only') return 'specials';
  return null;
}
let MIX_SCORING_REF: DeckScoring | null = null;
let MIX_SCORING_SLOTS: SlotRule[] = [];
let MIX_EXTRA = false; // the type being counted has a flagged slot (useSpecMix)
function flaggedSlots(): SlotRule[] {
  if (MIX_SCORING_REF === ACTIVE_SCORING) return MIX_SCORING_SLOTS;
  const out: SlotRule[] = [];
  for (const r of ACTIVE_SCORING.customSetRules ?? []) if (r.slot?.mixColors) out.push(r.slot);
  for (const r of ACTIVE_SCORING.customHandRules ?? []) for (const sl of r.slots ?? []) if (sl.mixColors) out.push(sl);
  MIX_SCORING_REF = ACTIVE_SCORING;
  MIX_SCORING_SLOTS = out;
  return out;
}
const mixAny = (): boolean => NO_MIX.length > 0 && (MIX_EXTRA || flaggedSlots().length > 0);
let MIX_SEEN = false;
function mixCacheCheck(): void {
  const now = mixAny();
  if (now !== MIX_SEEN) {
    MIX_SEEN = now;
    SET_TYPES_CACHE = null;
    SET_GROUPS = null;
  }
}
/** Called with the type about to be counted or checked: a flagged slot in it opens the set universe to mixed groups. */
export function useSpecMix(spec: { slots: SlotRule[] } | undefined): void {
  MIX_EXTRA = !!spec?.slots.some((sl) => sl.mixColors);
  mixCacheCheck();
}
/** Does a flagged slot of the deck's rules accept this (mixed) group? Slot-less readers (claims, wins, hints) use this. */
function mixAccepted(g: GroupType): boolean {
  return flaggedSlots().some((sl) => groupMatchesSlot(g, sl));
}

/** "Specials don't count" only means something when specials are allowed in some group; with every group leaving them out, the box is ignored. */
function normHand<T extends { slots: SlotRule[]; hand?: HandRule }>(r: T): T {
  if (!r.hand?.specialsFree || r.slots.some((sl) => sl.specials !== 'exclude')) return r;
  return { ...r, hand: { ...r.hand, specialsFree: false } };
}

/**
 * A quad (4 identical tiles) always stands in for its triple in a hand type of several groups: there is no switch for it any more.
 * The counting reads the (hidden) quadsAsTriples flag, so it is switched on here wherever a group of 3 exists. Hand types that never take a
 * triple (Nico's pairs, Quads) are returned unchanged, so their saved results keep their key.
 */
export function quadsOn<T extends { numSets: number; uniform: boolean; slots: SlotRule[]; hand: HandRule }>(r: T): T {
  if (r.numSets <= 1) return r;
  // A Jackpot is judged by its own rule (shared/jackpot.ts): its sets are exactly as written, no quad / Specials-set stand-ins.
  if (r.hand.jackpot) return r.hand.specialsSet ? r : { ...r, hand: { ...r.hand, specialsSet: true } };
  const used = r.uniform ? [r.slots[0]] : r.slots.slice(0, r.numSets);
  let out = r;
  if (!out.hand.quadsAsTriples && used.some((sl) => sl && slotSize(sl) === 3)) out = { ...out, hand: { ...out.hand, quadsAsTriples: true } };
  // The Specials set (4 different specials) is ignored when a hand qualifies, unless the type disallows specials: it may take the place of a group of 3 or 4.
  if (!out.hand.specialsSet && used.some((sl) => sl && (slotSize(sl) === 3 || slotSize(sl) === 4)) && specialsSetWaved(used, out.hand)) out = { ...out, hand: { ...out.hand, specialsSet: true } };
  // A hand of nothing but identical pairs (seven pairs) also earns the whole-hand value types (see pairsHandEarns): the counts include those hands.
  if (!out.hand.sevenPairs && sevenPairsApply(r.uniform ? Array.from({ length: r.numSets }, () => r.slots[0]) : r.slots.slice(0, r.numSets), r.hand)) out = { ...out, hand: { ...out.hand, sevenPairs: true } };
  return out;
}

/** Can a hand of nothing but identical pairs qualify for a type with these groups and whole-hand rule? (A type about sets, or one that is itself all pairs, cannot / needs no extra count.) */
export function sevenPairsApply(slots: SlotRule[], h: HandRule | undefined): boolean {
  if (!h || slots.length < 2 || slots.some((x) => !x)) return false;
  const tiles = slots.reduce((n, x) => n + slotSize(x), 0);
  if (tiles % 2 !== 0 || tiles < 4 || slots.every((x) => slotSize(x) === 2)) return false;
  const valueRule = PROPS.some((p) => (h.props[p] ?? 'any') !== 'any') || !!h.family;
  const setRule = h.pureMin > 0 || h.specialTriplesMin > 0 || h.distinctSets || h.noRepeats || sharedNeed(h) > 0 || h.matchTypes || h.matchValues || (h.repeatSets ?? 0) > 1 || h.rainbow || h.allSpecials || h.specialsRepresented;
  if (!valueRule || setRule) return false;
  return handRuleLevels({ slots, hand: h } as unknown as CustomHandRule).sets === undefined; // a type that fixes how every set matches is about the sets
}

let LAST_SCORING_REF: DeckScoring | null = null;

/** Switch the engine to another deck (and its scoring). Cheap when nothing changed. */
export function activateDeck(cfg: DeckConfig, scoring: DeckScoring): void {
  if (cfg !== ACTIVE_CONFIG_REF) {
    ACTIVE_CONFIG_REF = cfg;
    applyConfig(cfg);
    CFG_NO_MIX = cfg.noMix ?? [];
    CFG_ALLOW = cfg.noMixAllow ?? [];
    CFG_ONE_PROP = !!cfg.oneProperty;
    applyNoMix();
    SET_TYPES_CACHE = null;
    SET_GROUPS = null;
    JACKPOT_PATTERNS = null;
    VAL_ID_CACHE = null;
  }
  if (scoring !== LAST_SCORING_REF) {
    LAST_SCORING_REF = scoring;
    const oldSig = customSetSignature(ACTIVE_SCORING);
    ACTIVE_SCORING = scoring.customHandRules?.some((r) => r.hand?.specialsFree) ? { ...scoring, customHandRules: scoring.customHandRules.map((r) => normHand(r)) } : scoring;
    SET_GROUPS = null; // groups cache their custom-rule points
    if (oldSig !== customSetSignature(scoring)) SET_TYPES_CACHE = null; // custom rules can make new kinds of sets
  }
  mixCacheCheck();
}
/** The custom rules that create new kinds of sets (a change to them changes which groups are sets). */
function customSetSignature(sc: DeckScoring | undefined): string {
  return JSON.stringify((sc?.customSetRules ?? []).filter((r) => r.makesSet).map((r) => [r.id, r.slot]));
}
export function activeScoring(): DeckScoring {
  return ACTIVE_SCORING;
}

export interface DeckSpec {
  copiesPerTile: number;
  specialCopies: number;
  /** Per-tile overrides (tile key -> copies), set by right-clicking a tile in the sketcher. */
  perTile?: Record<string, number>;
}

export const DEFAULT_DECK: DeckSpec = { copiesPerTile: 4, specialCopies: 4 };


export function copiesOf(i: number, deck: DeckSpec): number {
  const o = deck.perTile?.[TYPES[i].key];
  if (o !== undefined) return o;
  return TYPES[i].special ? deck.specialCopies : deck.copiesPerTile;
}
/** Default copies of a tile type if it had no override. */
export function defaultCopiesOf(i: number, deck: DeckSpec): number {
  return TYPES[i].special ? deck.specialCopies : deck.copiesPerTile;
}
export function deckSize(deck: DeckSpec): number {
  return TYPES.reduce((s, _t, i) => s + copiesOf(i, deck), 0);
}

// ---------------------------------------------------------------------------
// BigInt helpers
// ---------------------------------------------------------------------------

const binomCache = new Map<string, bigint>();
export function binom(n: number, k: number): bigint {
  if (k < 0 || n < 0 || k > n) return 0n;
  const key = `${n},${k}`;
  const hit = binomCache.get(key);
  if (hit !== undefined) return hit;
  let r = 1n;
  const kk = Math.min(k, n - k);
  for (let i = 1; i <= kk; i++) r = (r * BigInt(n - kk + i)) / BigInt(i);
  binomCache.set(key, r);
  return r;
}

/** num/den as a float, accurate even when both are huge or the ratio is tiny. */
export function ratio(num: bigint, den: bigint): number {
  if (num === 0n || den === 0n) return 0;
  const shift = Math.max(0, den.toString().length - num.toString().length) + 20;
  const scaled = (num * 10n ** BigInt(shift)) / den;
  return Number(scaled) / 10 ** shift;
}

export interface Odds {
  /** Favourable unordered draws. */
  ways: bigint;
  /** All unordered draws of this size. */
  total: bigint;
  p: number;
}

export function formatOdds(p: number): { oneIn: string; pct: string } {
  if (!(p > 0)) return { oneIn: 'impossible', pct: '0%' };
  const inv = 1 / p;
  let oneIn: string;
  if (inv < 1.005) oneIn = 'certain';
  else if (inv < 100) oneIn = `1 in ${inv.toFixed(inv < 10 ? 2 : 1)}`;
  else if (inv < 1e6) oneIn = `1 in ${Math.round(inv).toLocaleString()}`;
  else if (inv < 1e9) oneIn = `1 in ${(inv / 1e6).toFixed(2)} million`;
  else if (inv < 1e12) oneIn = `1 in ${(inv / 1e9).toFixed(2)} billion`;
  else if (inv < 1e15) oneIn = `1 in ${(inv / 1e12).toFixed(2)} trillion`;
  else oneIn = `1 in ${inv.toExponential(2)}`;
  const pc = p * 100;
  const pct =
    pc >= 1 ? `${pc.toFixed(2)}%` : pc >= 0.001 ? `${pc.toPrecision(3)}%` : `${pc.toExponential(2)}%`;
  return { oneIn, pct };
}

// ---------------------------------------------------------------------------
// Specific tile multisets (feature 2 rows)
// ---------------------------------------------------------------------------

export function countVector(keys: TileTypeKey[]): number[] {
  const v = new Array(TYPES.length).fill(0);
  for (const k of keys) {
    const i = TYPE_INDEX[k];
    if (i !== undefined) v[i]++;
  }
  return v;
}

/** Ways to pick exactly this multiset (prod C(c_i, k_i)). 0 if a type exceeds its copies. */
export function multisetWays(v: number[], deck: DeckSpec): bigint {
  let w = 1n;
  for (let i = 0; i < TYPES.length; i++) if (v[i]) w *= binom(copiesOf(i, deck), v[i]);
  return w;
}

/** Chance that K random tiles (K = the row's size) are exactly this multiset. */
export function oddsExactDraw(keys: TileTypeKey[], deck: DeckSpec): Odds {
  const v = countVector(keys);
  const ways = multisetWays(v, deck);
  const total = binom(deckSize(deck), keys.length);
  return { ways, total, p: ratio(ways, total) };
}

/**
 * Chance that a dealt hand of `handSize` tiles contains at least these tiles
 * (at least k_i copies of each type in the row). Exact: polynomial product over the involved types.
 */
export function oddsContainedInDeal(keys: TileTypeKey[], handSize: number, deck: DeckSpec): Odds {
  const v = countVector(keys);
  const N = deckSize(deck);
  const total = binom(N, handSize);
  if (keys.length > handSize) return { ways: 0n, total, p: 0 };
  // dp[t] = ways to choose t tiles from the involved types, each with >= k_i copies
  let dp: bigint[] = [1n];
  let involvedCopies = 0;
  for (let i = 0; i < TYPES.length; i++) {
    if (!v[i]) continue;
    const c = copiesOf(i, deck);
    involvedCopies += c;
    const next: bigint[] = new Array(Math.min(handSize, dp.length - 1 + c) + 1).fill(0n);
    for (let t = 0; t < dp.length; t++) {
      if (!dp[t]) continue;
      for (let j = v[i]; j <= c && t + j <= handSize; j++) next[t + j] += dp[t] * binom(c, j);
    }
    dp = next;
  }
  const rest = N - involvedCopies;
  let ways = 0n;
  for (let t = 0; t < dp.length; t++) if (dp[t]) ways += dp[t] * binom(rest, handSize - t);
  return { ways, total, p: ratio(ways, total) };
}

// ---------------------------------------------------------------------------
// Set types
// ---------------------------------------------------------------------------

export type PropName = string;

/** Set kind from how many properties the three tiles share: all = Triple, otherwise set_<n>same. */
export function kindOfShared(shared: number): MauveSetKind {
  return shared >= PROPS.length ? 'pure_triple' : `set_${shared}same`;
}

export interface SetType {
  /** Type indices, sorted (repeats for Triples). */
  tiles: [number, number, number];
  kind: MauveSetKind;
  special: boolean;
  /** Per property: 'same' or 'diff'. */
  rel: Record<PropName, 'same' | 'diff'>;
}

/** Does this tile take part in patterns of property p? Specials: color, and fill when they were given one. */
function tileHas(t: TileTypeMeta, p: PropName): boolean {
  return !t.special || p === 'color' || (p === 'fill' && !!t.specialFill);
}
function propVal(t: TileTypeMeta, p: PropName): string {
  return t.props[p] ?? '';
}

/** Every 3-tile set in the deck (Triples, then sets sharing N properties, then all-different). */
export function allSetTypes(): SetType[] {
  if (SET_TYPES_CACHE) return SET_TYPES_CACHE;
  const out: SetType[] = [];
  for (let i = 0; i < TYPES.length; i++) {
    if (TYPES[i].special && !TYPES[i].triple) continue; // specials without rules form no sets
    const rel = {} as Record<PropName, 'same' | 'diff'>;
    for (const p of PROPS) rel[p] = 'same';
    out.push({ tiles: [i, i, i], kind: 'pure_triple', special: Boolean(TYPES[i].special), rel });
  }
  const std = TYPES.map((t, i) => ({ t, i })).filter((x) => !x.t.special);
  for (let a = 0; a < std.length; a++)
    for (let b = a + 1; b < std.length; b++)
      for (let c = b + 1; c < std.length; c++) {
        const ts = [std[a].t, std[b].t, std[c].t];
        const rel = {} as Record<PropName, 'same' | 'diff'>;
        let ok = true;
        let same = 0;
        const mixes = NO_MIX.some((q) => PROPS.includes(q) && !(propVal(ts[0], q) === propVal(ts[1], q) && propVal(ts[1], q) === propVal(ts[2], q)));
        for (const p of PROPS) {
          const [x, y, z] = ts.map((t) => propVal(t, p));
          if (x === y && y === z) {
            rel[p] = 'same';
            same++;
          } else if (x !== y && y !== z && x !== z) rel[p] = 'diff';
          else ok = false;
        }
        if (!ok) continue;
        if (mixes && !(CFG_ALLOW.includes('p0') && same === 0) && !mixAny()) continue; // no mixing, except the all-different set when the deck allows it, or a flagged set type
        const kind: MauveSetKind = kindOfShared(same);
        out.push({ tiles: [std[a].i, std[b].i, std[c].i], kind, special: false, rel });
      }
  // Custom rules that make their own kind of set (a pattern the standard rules do not accept).
  const makers = ACTIVE_SCORING.customSetRules.filter((r) => r.makesSet && slotSize(r.slot) === 3);
  if (makers.length > 0) {
    const have = new Set(out.map((x) => x.tiles.join('.')));
    for (let a = 0; a < TYPES.length; a++)
      for (let b = a; b < TYPES.length; b++)
        for (let c = b; c < TYPES.length; c++) {
          if (have.has(`${a}.${b}.${c}`)) continue;
          const g = makeGroup([a, b, c]);
          if (mixedColor(g.rel, g.size, g.allSpecial) && !mixAny()) continue;
          if (!makers.some((r) => groupMatchesSlot(g, r.slot))) continue;
          have.add(`${a}.${b}.${c}`);
          const rel = {} as Record<PropName, 'same' | 'diff'>;
          for (const p of PROPS) rel[p] = g.rel[p] === 'diff' ? 'diff' : 'same';
          out.push({ tiles: [a, b, c], kind: 'custom' as MauveSetKind, special: g.allSpecial, rel });
        }
  }
  SET_TYPES_CACHE = out;
  return out;
}

// ---------------------------------------------------------------------------
// Constructor (feature 3)
// ---------------------------------------------------------------------------

export type RelMode = 'any' | 'same' | 'diff' | 'mixed';
export const MAX_GROUP_SIZE = 5;

export interface PropRule {
  rel: RelMode;
  /** Allowed values (e.g. ['red']). Empty = any value. Specials use 'clover'/'moon'/'sun' as shape. */
  values: string[];
}

/** Rule for one group of tiles in a hand (a set of 3, a pair, a single tile, ...). */
export interface SlotRule {
  /** Tiles in the group (default 3). Groups of 3 must be valid sets. */
  size?: number;
  /** Set kinds allowed (groups of 3 only). */
  kinds: MauveSetKind[];
  specials: 'allow' | 'exclude' | 'only';
  /** With specials 'only': the special groups (DeckConfig.groups ids) the tiles must come from. Unset / empty = any group (as before). */
  specialGroups?: string[];
  props: Record<PropName, PropRule>;
  /** Numbers must run in sequence (1-2-3, 3-4-5, ...). Needs the Number property. */
  sequence?: boolean;
  /**
   * Allowed numbers of properties that are the same across the whole group (0-3). Empty = any.
   * For a pair: 3 = identical pair, 2 = share two properties, and so on.
   */
  sharedCounts?: number[];
  /**
   * "Sets can be mixed colors" (needs the deck's no-mixing rule on): this rule's sets of 3 or more tiles are exempt from DeckConfig.noMix.
   * Off / unset = the deck rule applies.
   */
  mixColors?: boolean;
  /**
   * "Must Be an Existing Tile" (groups of 1 or 2 tiles): the exact tile(s) of the group must also be in one of the hand's sets of 3 or 4.
   * The setting applies to every group of that size in the hand type.
   */
  mustExist?: boolean;
  /**
   * "Must Match Identity" (hand types): every tile of this group must match the player's own color / shape / fill (all ticked ones).
   * A player without that property cannot make the group. Odds, examples and the sketcher have no player: see identityOk.
   */
  matchIdentity?: { color?: boolean; shape?: boolean; fill?: boolean };
}

export type HandPropMode = 'any' | 'single' | 'two' | 'max_two' | 'three' | 'four' | 'not_single';

export interface HandRule {
  props: Record<PropName, HandPropMode>;
  /** Min / max number of Triples in the hand. */
  pureMin: number;
  pureMax: number;
  /** Min number of Triples. */
  specialTriplesMin: number;
  /** Every group in the hand must be different. */
  distinctSets: boolean;
  /** true: the property conditions are alternatives (any one is enough). false/absent: all must hold. */
  propsOr?: boolean;
  /** At least this many of the property conditions must hold (overrides propsOr; absent = all of them). */
  propsMin?: number;
  /** Triples (Clover, Moon, Sun) may replace any group and are ignored by the whole-hand conditions. */
  specialsFree?: boolean;
  /** Specials Scored types only: false = the Specials set (the four Flat specials) does not count, its tiles must fit the type's property matches like every other special. Unset = it counts (is ignored when qualifying), as before. */
  specialsSetCounts?: boolean;
  /** Every shape in the hand is made only of straight lines ('straight') or only of curves ('curved'). */
  family?: 'straight' | 'curved';
  /**
   * At least `min` sets of 3 are each one value of the property (all red / all blue / all yellow ...), every such set a different value.
   * prop 'any' = any single property will do (the same one for all those sets). Other properties are ignored.
   */
  rainbow?: { prop: PropName | 'any'; min: number };
  /** At least this many identical sets (same tiles, groups of 3 or more) in the hand. */
  repeatSets?: number;
  /** Every set (group of 3 or more) matches on one property, and it is the same property in every set (the values may differ). Pairs are ignored. */
  sameProp?: boolean;
  /** Every set (3+ tiles) matches on at least this many properties that all sets share (1-3; values may differ between sets). 1 = the same as `sameProp`. */
  sharedProps?: number;
  /** 'same': the properties each set matches on are the same properties in every set (e.g. every set matches on color and shape). */
  matchTypes?: 'same';
  /** Values of the matched properties across the sets: 'one' = one value, 'two' = exactly two, 'max_two' = one or two, 'diff' = three or more. */
  matchValues?: 'one' | 'two' | 'max_two' | 'diff';
  /** The hand holds every special tile (Clover, Moon, Sun...) in a group of any size ('any'), but never as the pair ('notPair'). */
  allSpecials?: 'any' | 'notPair';
  /** With allSpecials: the Specials set (4 different specials in one group) does not count; each special must sit in its own group (a Triple, a Quad, or the pair). */
  allSpecialsOwn?: boolean;
  /**
   * Leis 12-26 (Kind of Special, Very Special): every special of the named groups (ids from the deck's special groups) must be the tile of its own group of identical tiles: a Triple or a Quad of it, or
   * (pairCounts) the pair. The Specials set (4 different specials) never counts. Other specials may be anywhere.
   */
  specialsRepresented?: { groups: string[]; pairCounts?: boolean };
  /** Types with the same stack group never stack with each other: the one paying the most is paid. */
  stackGroup?: string;
  /** Never stacks: pays alone (its points or the other types' normal total, whichever is higher); Quads hand types still add (Leis, 12-26). */
  noStack?: boolean;
  /** No tile appears twice anywhere in the hand, except the two identical tiles of a pair (the pair's tile still can't appear elsewhere). */
  noRepeats?: boolean;
  /**
   * "Pairs count" (hand types, Whole hand section). Absent = the rules as they were before this option existed (the pair counts in the property / family / specials /
   * no-repeat / different-groups conditions and is ignored by the same-property, match-value, repeat and rainbow conditions).
   * true: the pair must also satisfy every whole-hand condition (the match-value conditions include the pair's tile too).
   * false: the pair is ignored by every whole-hand condition (as if the hand were only its sets).
   */
  pairsCount?: boolean;
  /** A quad (4 identical tiles) counts as a Triple: a hand of quads and triples still counts as all triples. */
  quadsAsTriples?: boolean;
  /** Hidden, set by quadsOn: the Specials set (4 different specials) may stand in for a group of 3 or 4 (it is ignored when qualifying). */
  specialsSet?: boolean;
  /** Jackpot hand type (shared/jackpot.ts): Specials set + a P1 set in every regular color + one 14th tile; nothing exposed; pays a fixed amount. extra = the rule for the 14th tile. */
  jackpot?: { extra: 'special' | 'color' | 'any'; concealed?: boolean; kind?: 'jp' | 'jp7' | 'jj7'; pair?: 'special' | 'own' | 'color' | 'any' | 'plain' | 'identity'; second?: string[]; secondGroup?: string; claimAny?: boolean };
  /** Hidden, set by quadsOn: seven-pair hands (nothing but identical pairs) also qualify for this type, so the counts include them. */
  sevenPairs?: boolean;
}

export interface ConstructorSpec {
  /** Number of groups (named numSets for saved studies made before groups could differ in size). */
  numSets: number;
  /** true: one rule (and size) for every group. false: one rule per group (slots), in any order. */
  uniform: boolean;
  slots: SlotRule[];
  hand: HandRule;
  /** Editor only (the counting ignores it): groups of the same size share one rule, edited together. */
  bySize?: boolean;
  /**
   * Editor only: one rule (`shared`) for every group whatever its size; `slots` is derived from it (deriveSharedSlots)
   * so the counting sees ordinary per-group rules.
   */
  sharedAll?: boolean;
  shared?: SlotRule;
  /** With sharedAll: extra conditions per group size, e.g. { "2": { identical: true } } = pairs must be identical. */
  sizeExtras?: Record<string, { identical?: boolean }>;
}

export function slotSize(slot: SlotRule | undefined): number {
  return Math.max(1, Math.min(MAX_GROUP_SIZE, Math.round(slot?.size ?? 3)));
}
/** Total tiles the constructor pattern describes. */
export function specTileCount(spec: ConstructorSpec): number {
  if (spec.uniform) return spec.numSets * slotSize(spec.slots[0]);
  return spec.slots.slice(0, spec.numSets).reduce((s, x) => s + slotSize(x), 0);
}

export function defaultPropRule(): PropRule {
  return { rel: 'any', values: [] };
}
export function defaultSlot(size = 3): SlotRule {
  return {
    size,
    kinds: ['pure_triple', 'set_2same', 'set_1same'],
    specials: 'exclude',
    props: { color: defaultPropRule(), count: defaultPropRule(), shape: defaultPropRule(), fill: defaultPropRule() },
    sequence: false,
    sharedCounts: [],
  };
}

const kindCount = (k: MauveSetKind): number => (k === 'pure_triple' ? PROPS.length : Number(/^set_(\d)same$/.exec(k)?.[1] ?? -1));
const kindOfCount = (n: number): MauveSetKind | undefined => (n === PROPS.length ? 'pure_triple' : n >= 0 && n < PROPS.length ? (`set_${n}same` as MauveSetKind) : undefined);

/**
 * The same rule written for another group size. A triple's set kinds become "same in N properties" for other sizes (a pair: 3 =
 * identical, 2 = share two, ...) and back. Conditions that cannot hold for the size are dropped and named in `dropped`.
 */
export function adaptSlotToSize(rule: SlotRule, size: number): { rule: SlotRule; dropped: string[] } {
  const from = slotSize(rule);
  const dropped: string[] = [];
  const out: SlotRule = JSON.parse(JSON.stringify(rule));
  out.size = size;
  if (from !== size) {
    const all = [...Array(PROPS.length + 1).keys()];
    let counts: number[];
    if (from === 3) {
      const ks = rule.kinds.map(kindCount).filter((n) => n >= 0);
      counts = ks.length >= all.length ? [] : [...new Set(ks)].sort();
    } else counts = [...(rule.sharedCounts ?? [])];
    if (size === 3) {
      out.sharedCounts = [];
      const kinds = counts.map(kindOfCount).filter((k): k is MauveSetKind => !!k);
      out.kinds = kinds.length ? kinds : defaultSlot(3).kinds;
    } else if (size === 1) {
      out.sharedCounts = [];
      if (counts.length) dropped.push('"same in N properties" (a single tile has nothing to match)');
    } else if (size === 2) {
      out.sharedCounts = []; // a pair is always identical and skips the set rules
      out.sequence = false;
    } else out.sharedCounts = counts;
  }
  if (size === 2) {
    for (const p of PROPS) if (out.props[p] && out.props[p].rel !== 'any') out.props[p] = { ...out.props[p], rel: 'any' };
    out.sharedCounts = [];
    out.sequence = false;
  } else if (size <= 2) {
    for (const p of PROPS) {
      if (out.props[p] && out.props[p].rel === 'mixed') {
        out.props[p] = { ...out.props[p], rel: 'any' };
        dropped.push(`"mixed ${p}" (needs 3+ tiles)`);
      }
    }
    if (size === 2 && out.sequence === undefined) out.sequence = false;
  }
  return { rule: out, dropped };
}

/** One group of this size must be made of identical tiles: replaces its match-type condition (the shared rule's other conditions stay). */
export function identicalSlot(rule: SlotRule, size: number): SlotRule {
  const r: SlotRule = JSON.parse(JSON.stringify(rule));
  r.size = size;
  if (size === 3) {
    r.kinds = ['pure_triple'];
    r.sharedCounts = [];
  } else if (size >= 2) r.sharedCounts = [PROPS.length];
  return r;
}

/** The per-group rules of a spec in "same for all groups" mode with mixed sizes. */
export function deriveSharedSlots(spec: ConstructorSpec): SlotRule[] {
  const base = spec.shared ?? spec.slots[0] ?? defaultSlot(3);
  const sizes = spec.slots.slice(0, spec.numSets).map((x) => slotSize(x));
  return sizes.map((z) => {
    const { rule } = adaptSlotToSize(base, z);
    return spec.sizeExtras?.[String(z)]?.identical ? identicalSlot(rule, z) : rule;
  });
}
export function defaultHandRule(): HandRule {
  return {
    props: { color: 'any', count: 'any', shape: 'any', fill: 'any' },
    pureMin: 0,
    pureMax: 6,
    specialTriplesMin: 0,
    distinctSets: false,
  };
}

// ---------------------------------------------------------------------------
// Group types (any size)
// ---------------------------------------------------------------------------

export interface GroupType {
  /** Type indices, sorted (repeats allowed). */
  tiles: number[];
  size: number;
  /** Set kind (groups of 3 only). */
  kind?: MauveSetKind;
  /** Every tile is a special. */
  allSpecial: boolean;
  anySpecial: boolean;
  rel: Record<PropName, 'same' | 'diff' | 'mixed'>;
  /** Number of properties that are the same across the group. */
  shared: number;
  /** Numbers are consecutive and all different (1-2-3). */
  seq: boolean;
  /** Points added by the deck's custom set rules. */
  cust: number;
  uniq: number[];
  mult: number[];
  key: string;
}

export function makeGroup(tiles: number[], kind?: MauveSetKind): GroupType {
  const sorted = [...tiles].sort((a, b) => a - b);
  const rel = {} as Record<PropName, 'same' | 'diff' | 'mixed'>;
  let shared = 0;
  for (const p of PROPS) {
    const vals = sorted.map((i) => propVal(TYPES[i], p));
    const n = new Set(vals).size;
    rel[p] = n === 1 ? 'same' : n === vals.length ? 'diff' : 'mixed';
    if (n === 1) shared++;
  }
  const uniq: number[] = [];
  const mult: number[] = [];
  for (const t of sorted) {
    if (uniq[uniq.length - 1] === t) mult[mult.length - 1]++;
    else {
      uniq.push(t);
      mult.push(1);
    }
  }
  let seq = false;
  if (PROPS.includes('count') && sorted.length >= 2 && !sorted.some((i) => TYPES[i].special)) {
    const ns = sorted.map((i) => Number(propVal(TYPES[i], 'count'))).sort((a, b) => a - b);
    seq = ns.every((n, k) => k === 0 || n === ns[k - 1] + 1);
  }
  const g: GroupType = {
    tiles: sorted,
    size: sorted.length,
    kind,
    allSpecial: sorted.every((i) => TYPES[i].special),
    anySpecial: sorted.some((i) => TYPES[i].special),
    rel,
    shared,
    seq,
    cust: 0,
    uniq,
    mult,
    key: sorted.join('.'),
  };
  for (const r of ACTIVE_SCORING.customSetRules) if (r.points && slotSize(r.slot) === g.size && groupMatchesSlot(g, r.slot)) g.cust += r.points;
  for (const r of tripleRowsOfQuad(g)) g.cust += r.points;
  return g;
}

/** A group of tiles with its set kind filled in (Triple, 2-match, ...), the way the deck's own set list has it. Hand rules count triples by that kind. */
function kindedGroup(ix: number[]): GroupType {
  const g = makeGroup(ix);
  if (g.size === 3) {
    const k = setKindOf(g);
    if (k === 'pure_triple' || k === 'set_2same' || k === 'set_1same' || k === 'set_0same') g.kind = k;
  }
  return g;
}

function setGroups(): GroupType[] {
  if (!SET_GROUPS) SET_GROUPS = allSetTypes().map((s) => makeGroup(s.tiles, s.kind));
  return SET_GROUPS;
}

const propRule = (slot: SlotRule, p: PropName): PropRule => slot.props[p] ?? defaultPropRule();

function groupFitsDeck(g: GroupType, deck: DeckSpec): boolean {
  for (let k = 0; k < g.uniq.length; k++) if (copiesOf(g.uniq[k], deck) < g.mult[k]) return false;
  return true;
}

export function tileInFamily(ti: number, family: 'straight' | 'curved' | undefined): boolean {
  if (!family) return true;
  const curved = CURVED_SHAPES.includes(TYPES[ti].shape);
  return family === 'curved' ? curved : !curved;
}

/**
 * Four identical tiles also pay the set rows of 3 tiles that their first three tiles match (a quad of Clovers pays the Clovers row as well as
 * the 4-tile row), each once: the points are what the same three tiles would pay as a Triple.
 */
function tripleRowsOfQuad(g: GroupType): CustomSetRule[] {
  if (g.size !== 4 || g.uniq.length !== 1) return [];
  const t3 = makeGroup([g.tiles[0], g.tiles[0], g.tiles[0]]);
  return ACTIVE_SCORING.customSetRules.filter((r) => r.points && slotSize(r.slot) === 3 && groupMatchesSlot(t3, r.slot));
}

/** What a player's identity says (same shape as PlayerLook in jackpot.ts). */
export interface IdLook {
  colors: string[];
  symbols: string[];
  shapes: string[];
  fills: string[];
}
/**
 * The player whose hand is being read (undefined = nobody: odds, examples, the sketcher). The game sets it around a hand evaluation (deckEvaluate).
 * With a player, "Must Match Identity" means every tile of the group matches that player; null = a player with no identity, who cannot make such a group.
 * With nobody, it means the group is made of ONE value of each ticked property (the identity is left open), so odds and examples are those of a
 * player whose identity fits: the real chance for one player is lower, roughly that divided by the number of values.
 */
let PLAYER_LOOK: IdLook | null | undefined;
export function setPlayerLook(look: IdLook | null | undefined): void {
  PLAYER_LOOK = look;
}
function identityOk(g: GroupType, slot: SlotRule): boolean {
  const mi = slot.matchIdentity;
  if (!mi || (!mi.color && !mi.shape && !mi.fill)) return true;
  const props: Array<'color' | 'shape' | 'fill'> = [];
  if (mi.color) props.push('color');
  if (mi.shape) props.push('shape');
  if (mi.fill) props.push('fill');
  // The value a tile shows for a property; null = matches anything (a Clover's fill).
  const valOf = (t: TileTypeMeta, p: 'color' | 'shape' | 'fill'): string | null => {
    if (p === 'color') return t.color;
    if (p === 'shape') return t.special ? `special:${t.special}` : t.props.shape ?? '';
    if (t.special) return t.fillWild ? null : t.specialFill ?? null;
    return t.props.fill ?? '';
  };
  const metas = g.tiles.map((ti) => TYPES[ti]);
  if (PLAYER_LOOK === undefined) {
    for (const p of props) {
      const vals = new Set<string>();
      for (const t of metas) {
        const v = valOf(t, p);
        if (v !== null) vals.add(v);
      }
      if (vals.size > 1) return false;
    }
    return true;
  }
  const look = PLAYER_LOOK;
  if (!look) return false;
  for (const t of metas) {
    if (mi.color && !look.colors.includes(t.color)) return false;
    if (mi.shape && !(t.special ? look.symbols.includes(t.special) : look.shapes.includes(t.props.shape ?? ''))) return false;
    if (mi.fill) {
      const hit = t.special ? (!!t.fillWild && look.fills.length > 0) || (!!t.specialFill && look.fills.includes(t.specialFill)) : look.fills.includes('*') || look.fills.includes(t.props.fill ?? '');
      if (!hit) return false;
    }
  }
  return true;
}

/** Group id of every special tile type in the active deck (for rules that name special groups). */
let TYPE_GROUP: Array<string | undefined> = [];
let TYPE_GROUP_CFG: DeckConfig | null = null;
export function typeGroupOf(i: number): string | undefined {
  if (TYPE_GROUP_CFG !== ACTIVE_CONFIG_REF || TYPE_GROUP.length !== TYPES.length) {
    TYPE_GROUP_CFG = ACTIVE_CONFIG_REF;
    TYPE_GROUP = TYPES.map((t) => (t.special ? specialGroupOf(ACTIVE_CONFIG_REF, t.special, t.color, t.specialFill, t.fillWild) : undefined));
  }
  return TYPE_GROUP[i];
}
/** "Specials only" from chosen special groups: every tile must be a special of one of them. No choice = any group. */
function tileInSlotGroups(i: number, slot: SlotRule): boolean {
  if (slot.specials !== 'only' || !slot.specialGroups?.length) return true;
  const g = typeGroupOf(i);
  return g !== undefined && slot.specialGroups.includes(g);
}
/** The special tiles (type indexes) of the named groups that are not the tile of an identical group (Triple/Quad, or the pair when it counts) in these groups. */
export function specialsRepMissing(rep: { groups: string[]; pairCounts?: boolean }, gs: GroupType[]): number[] {
  const miss: number[] = [];
  for (let i = 0; i < TYPES.length; i++) {
    if (!TYPES[i].special) continue;
    const gid = typeGroupOf(i);
    if (gid === undefined || !rep.groups.includes(gid)) continue;
    if (!gs.some((g) => g.tiles.every((t) => t === i) && (g.size >= 3 || (rep.pairCounts && g.size === 2)))) miss.push(i);
  }
  return miss;
}
export function groupMatchesSlot(g: GroupType, slot: SlotRule): boolean {
  if (slot.matchIdentity && !identityOk(g, slot)) return false;
  if (g.size >= 3 && !slot.mixColors && mixedColor(g.rel, g.size, g.allSpecial)) return false;
  // A valid triple with no set kind (all-different while that set is switched off) still has the kind its matching properties give it.
  const gk = g.kind ?? (g.size === 3 && PROPS.every((q) => g.rel[q] !== 'mixed') ? (g.shared >= PROPS.length ? 'pure_triple' : (`set_${g.shared}same` as MauveSetKind)) : undefined);
  if (g.size === 3 && gk && gk !== ('custom' as MauveSetKind) && !slot.kinds.includes(gk)) return false;
  if (slot.specials === 'exclude' && g.anySpecial) return false;
  if (slot.specials === 'only' && (!g.allSpecial || !g.tiles.every((t) => tileInSlotGroups(t, slot)))) return false;
  if (slot.sharedCounts && slot.sharedCounts.length > 0 && !slot.sharedCounts.includes(g.shared)) return false;
  if (slot.sequence && !g.seq) return false;
  for (const p of PROPS) {
    const r = propRule(slot, p);
    if (r.rel !== 'any' && g.rel[p] !== r.rel) return false;
    if (r.values.length > 0) {
      for (const ti of g.tiles) if (!r.values.includes(propVal(TYPES[ti], p))) return false;
    }
  }
  return true;
}

/** Every distinct group of the slot's size that fits the slot rule and the deck. */
export function generateGroups(slot: SlotRule, deck: DeckSpec): GroupType[] {
  const size = slotSize(slot);
  // A set of specials of one named group (a different special of each: the Jackpot's 3D set) is not among the ordinary set types: built from the tiles themselves.
  if (size === 3 && !(slot.specials === 'only' && slot.specialGroups?.length)) return setGroups().filter((g) => groupFitsDeck(g, deck) && groupMatchesSlot(g, slot));
  // A pair is always two identical tiles. The set-level rules (how many properties match, mixed, sequence) do not apply to it;
  // only which tiles may be used (values, specials) does. Its tiles still count in whole-hand conditions.
  if (size === 2) {
    const pairs: GroupType[] = [];
    for (let i = 0; i < TYPES.length; i++) {
      if (copiesOf(i, deck) < 2) continue;
      if (slot.specials === 'exclude' && TYPES[i].special) continue;
      if (slot.specials === 'only' && (!TYPES[i].special || !tileInSlotGroups(i, slot))) continue;
      if (PROPS.some((p) => { const vals = propRule(slot, p).values; return vals.length > 0 && !vals.includes(propVal(TYPES[i], p)); })) continue;
      const pg = makeGroup([i, i]);
      if (slot.matchIdentity && !identityOk(pg, slot)) continue;
      pairs.push(pg);
    }
    return pairs;
  }
  // Candidate tile types first (values / specials filters), then multisets of `size` of them.
  const cand: number[] = [];
  for (let i = 0; i < TYPES.length; i++) {
    if (copiesOf(i, deck) < 1) continue;
    if (slot.sequence && TYPES[i].special) continue;
    if (slot.specials === 'exclude' && TYPES[i].special) continue;
    if (slot.specials === 'only' && (!TYPES[i].special || !tileInSlotGroups(i, slot))) continue;
    let ok = true;
    for (const p of PROPS) {
      const vals = propRule(slot, p).values;
      if (vals.length > 0 && !vals.includes(propVal(TYPES[i], p))) ok = false;
    }
    if (ok) cand.push(i);
  }
  const out: GroupType[] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (cur.length === size) {
      const g = makeGroup(cur);
      if (groupMatchesSlot(g, slot)) out.push(g);
      return;
    }
    for (let k = start; k < cand.length; k++) {
      const t = cand[k];
      let used = 0;
      for (const c of cur) if (c === t) used++;
      if (used + 1 > copiesOf(t, deck)) continue;
      cur.push(t);
      rec(k);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

/** Compatibility helper kept for the older SetType-based callers. */
export function setMatchesSlot(s: SetType, slot: SlotRule): boolean {
  return groupMatchesSlot(makeGroup(s.tiles, s.kind), slot);
}

// ---------------------------------------------------------------------------
// Jackpot ("Truly Bad Hand", balanced) under any deck
// ---------------------------------------------------------------------------

/** The 486 balanced set-free 9-tile patterns (type indices). Only defined for 3-property decks that hold the Clover, Moon and Sun. */
export function jackpotPatterns(): number[][] {
  if (JACKPOT_PATTERNS) return JACKPOT_PATTERNS;
  // The jackpot is only defined for 3 properties with exactly 3 values each (and Clover, Moon, Sun).
  const threeValues = PROPS.every((p) => new Set(TYPES.filter((t) => !t.special).map((t) => propVal(t, p))).size === 3);
  if (PROPS.length !== 3 || !threeValues || jackpotSpecialIdx().length !== 3) return (JACKPOT_PATTERNS = []);
  const std = TYPES.map((t, i) => ({ t, i })).filter((x) => !x.t.special).map((x) => x.i);
  const isSet3 = (a: number, b: number, c: number) =>
    PROPS.every((p) => {
      const x = propVal(TYPES[a], p);
      const y = propVal(TYPES[b], p);
      const z = propVal(TYPES[c], p);
      return (x === y && y === z) || (x !== y && y !== z && x !== z);
    });
  const out: number[][] = [];
  const chosen: number[] = [];
  const rec = (start: number) => {
    if (chosen.length === 9) {
      let balanced = 0;
      for (const p of PROPS) {
        const counts = new Map<string, number>();
        for (const i of chosen) counts.set(propVal(TYPES[i], p), (counts.get(propVal(TYPES[i], p)) ?? 0) + 1);
        if (counts.size === 3 && [...counts.values()].every((n) => n === 3)) balanced++;
      }
      if (balanced >= 2) out.push([...chosen]);
      return;
    }
    for (let k = start; k < std.length; k++) {
      const t = std[k];
      let bad = false;
      for (let a = 0; a < chosen.length && !bad; a++)
        for (let b = a + 1; b < chosen.length; b++) if (isSet3(chosen[a], chosen[b], t)) { bad = true; break; }
      if (bad) continue;
      chosen.push(t);
      rec(k + 1);
      chosen.pop();
    }
  };
  rec(0);
  JACKPOT_PATTERNS = out;
  return out;
}

/** Type indices of the Clover, Moon and Sun that the jackpot hand needs (empty if the deck lacks one). */
export function jackpotSpecialIdx(): number[] {
  const out: number[] = [];
  for (const sym of CLASSIC_SPECIALS) {
    const i = TYPES.findIndex((t) => t.special === sym);
    if (i >= 0) out.push(i);
  }
  return out.length === 3 ? out : [];
}

/** Draws of 12 tiles that form the jackpot hand under this deck (per-tile copies respected). */
export function jackpotWays(deck: DeckSpec): bigint {
  let specials = 1n;
  for (const i of jackpotSpecialIdx()) specials *= BigInt(copiesOf(i, deck));
  let sum = 0n;
  for (const pat of jackpotPatterns()) {
    let w = 1n;
    for (const i of pat) w *= BigInt(copiesOf(i, deck));
    sum += w;
  }
  return sum * specials;
}

// ---------------------------------------------------------------------------
// Points for groups of tiles (any combination, also incomplete hands)
// ---------------------------------------------------------------------------

export interface HandPoints {
  /** Number of groups that are valid sets and were scored. */
  scoredSets: number;
  setPoints: number;
  bonuses: Array<{ label: string; points: number }>;
  /** Set points + pattern bonuses (no base win, concealed, self-draw or lock). */
  total: number;
  /** Ids of the hand types (from the type cards) that were actually paid. */
  paidTypes?: string[];
  /** Every hand type whose rules the hand met (paid or not), for reports. */
  matchedTypes?: Array<{ id?: string; name: string; points: number }>;
}

/**
 * Points for any combination of tile groups: only groups of 3 that are valid sets are scored,
 * and the hand patterns (all 1-match, single color, ...) are measured over those sets.
 * Pass `allDiff` to treat all-different triples as sets.
 */
const balanceKeys = (ti: number): string[] => {
  const m = TYPES[ti];
  if (m.special) return ['sp:' + m.special];
  return PROPS.map((p) => p + ':' + m.props[p]);
};
/** Identity of an example (its groups and tiles, order ignored), so the same example is not shown twice. */
const exampleSig = (groups: TileTypeKey[][]): string => 'ex:' + groups.map((g) => [...g].sort().join('+')).sort().join('|');
/** Add the tiles of these examples to a value tally (used to balance colors, shapes and fills across examples). */
export function tallyExamples(tally: Record<string, number>, examples: TileTypeKey[][][]): void {
  for (const ex of examples) {
    const sig = exampleSig(ex);
    tally[sig] = (tally[sig] ?? 0) + 1;
    for (const g of ex) for (const k of g) {
      const ti = TYPE_INDEX[k];
      if (ti === undefined) continue;
      for (const key of balanceKeys(ti)) tally[key] = (tally[key] ?? 0) + 1;
    }
  }
}
/** Pick n hands from the pool, each time taking the one whose tile values are least shown so far (the tally is updated). */
function balancedPick(pool: GroupType[][], n: number, tally: Record<string, number>): GroupType[][] {
  // The same example (any order) twice in the pool counts once; one already shown on another card is a last resort.
  const seenSig = new Set<string>();
  const left = pool
    .map((h, i) => ({ h, i, keys: h.flatMap((g) => g.tiles.flatMap(balanceKeys)), sig: exampleSig(h.map((g) => g.tiles.map((ti) => TYPES[ti].key))) }))
    .filter((x) => (seenSig.has(x.sig) ? false : (seenSig.add(x.sig), true)));
  const out: GroupType[][] = [];
  while (out.length < n && left.length > 0) {
    let best = 0;
    let bestScore = Infinity;
    for (let x = 0; x < left.length; x++) {
      let sc = 0;
      for (const k of left[x].keys) sc += tally[k] ?? 0;
      sc = sc / Math.max(1, left[x].keys.length) + 1e6 * (tally[left[x].sig] ?? 0);
      if (sc < bestScore - 1e-9) {
        bestScore = sc;
        best = x;
      }
    }
    const c = left.splice(best, 1)[0];
    for (const k of c.keys) tally[k] = (tally[k] ?? 0) + 1;
    tally[c.sig] = (tally[c.sig] ?? 0) + 1;
    out.push(c.h);
  }
  return out;
}

/** Who may claim a discard for a set of these tiles, from the set rows' claim settings (undefined = game default). */
export function claimScopeFor(keys: TileTypeKey[]): 'any' | 'next' | 'none' | undefined {
  const rules = ACTIVE_SCORING.claimRules;
  if (!rules || rules.length === 0 || keys.length !== 3) return undefined;
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((i) => i === undefined)) return undefined;
  const g = makeGroup(ix);
  return rules.find((r) => slotSize(r.slot) === 3 && groupMatchesSlot(g, r.slot))?.scope;
}

/** Only the points from custom set and hand rules (rows and types) for a hand of groups. */
export function customRuleBonuses(groups: TileTypeKey[][]): Array<{ label: string; points: number }> {
  const all = scoreTileGroups(groups, false);
  const baseLabels = new Set<string>();
  const base = scoreTileGroups(groups, false, true);
  for (const b of base.bonuses) baseLabels.add(b.label + '|' + b.points);
  return all.bonuses.filter((b) => !baseLabels.has(b.label + '|' + b.points));
}

/**
 * Does a hand of identical pairs (seven pairs) earn this hand type? Only types whose rule is about the tiles' properties do: a value
 * rule on color / shape / fill, or all curves / all straight lines. Types about the sets (triples, repeated sets, how sets match,
 * every special ...) never pay just because the hand has no sets to fail them. Every pair is checked, and the type's specials setting
 * is respected: none allowed = a special tile fails it, Not Scored = special pairs are skipped.
 */
function pairsHandEarns(hr: CustomHandRule, gts: GroupType[]): boolean {
  const h = hr.hand;
  if (!h || !hr.conId || !sevenPairsApply(hr.slots, h)) return false;
  if (gts.length * 2 !== hr.slots.reduce((n, x) => n + slotSize(x), 0)) return false; // as many pairs as the type has tiles / 2
  if (disallowsSpecials(hr.slots) && gts.some((g) => g.anySpecial)) return false;
  const v = new Array<number>(TYPES.length).fill(0);
  for (const g of gts) for (const t of g.tiles) v[t]++;
  return handOk(v, gts, { numSets: hr.slots.length, uniform: false, slots: hr.slots, hand: { ...h, pairsCount: true } });
}

/** noJackpots: leave out the Jackpot types. They have their own rule (shared/jackpot.ts: what is claimed, repeats, the last tile); their groups alone don't earn them. */
export function scoreTileGroups(groups: TileTypeKey[][], allDiff = false, noCustom = false, noJackpots = false): HandPoints {
  const kinds: MauveSetKind[] = [];
  const idxGroups: number[][] = [];
  let custom = 0;
  let quadCust = 0;
  const quadLabels: Array<{ label: string; points: number }> = [];
  const customLabels: Array<{ label: string; points: number }> = [];
  for (const g of groups) {
    const ix = g.map((k) => TYPE_INDEX[k]);
    if (ix.length === 0 || ix.some((i) => i === undefined)) continue;
    const gt = makeGroup(ix);
    if (gt.cust) custom += gt.cust;
    if (gt.cust && gt.size >= 4) quadCust += gt.cust;
    const hits = noCustom ? [] : ACTIVE_SCORING.customSetRules.filter((r) => r.points && slotSize(r.slot) === gt.size && groupMatchesSlot(gt, r.slot));
    for (const r of hits) {
      // A stricter set rule (its sets are a subset of another's) replaces the looser one.
      if (hits.some((o) => o !== r && setRuleReplaces(o, r))) continue;
      customLabels.push({ label: r.name || 'Custom rule', points: r.points });
      if (gt.size >= 4) quadLabels.push(customLabels[customLabels.length - 1]);
    }
    // Four identical tiles also pay the matching rows of 3 tiles (Clovers on top of Q).
    if (!noCustom) for (const r of tripleRowsOfQuad(gt).filter((x, _i, all) => !all.some((o) => o !== x && setRuleReplaces(o, x)))) {
      customLabels.push({ label: r.name || 'Custom rule', points: r.points });
      quadLabels.push(customLabels[customLabels.length - 1]);
    }
    if (g.length !== 3) continue;
    const kind = setKindOf(gt);
    if (!kind) continue;
    if (kind === 'set_0same' && !allDiff) continue;
    kinds.push(kind);
    idxGroups.push(gt.tiles);
  }
  const base = scoreKinds(kinds, idxGroups, allDiff);
  // Hand rules: every slot of the rule needs its own matching group in the hand.
  const matchedHand: CustomHandRule[] = [];
  for (const hr of noCustom ? [] : ACTIVE_SCORING.customHandRules ?? []) {
    if (!hr.points || hr.slots.length === 0 || (noJackpots && hr.hand?.jackpot)) continue;
    if (CFG_ONE_PROP && !onePropertyKeysOk(groups.flat())) continue; // one-property deck: a hand of mixed properties earns no hand type
    const gts = groups.map((g) => g.map((k) => TYPE_INDEX[k])).filter((ix) => ix.length > 0 && ix.every((i) => i !== undefined)).map((ix) => kindedGroup(ix));
    // A hand of nothing but pairs (seven pairs) also earns the whole-hand types that only look at the tiles' properties.
    if (gts.length >= 2 && gts.every((g) => g.size === 2 && g.tiles[0] === g.tiles[1]) && !hr.slots.every((sl) => slotSize(sl) === 2)) {
      if (pairsHandEarns(hr, gts)) matchedHand.push(hr);
      continue;
    }
    const used = new Set<number>();
    // With "Quads count as Triples", a quad of identical tiles fills a 3-tile slot as the triple of that tile.
    const qt = true; // a quad is a better triple: it always fills a triple slot
    const fitsSlot = (g: GroupType, sl: SlotRule): boolean =>
      (g.size === slotSize(sl) && groupMatchesSlot(g, sl)) ||
      (qt && g.size === 4 && slotSize(sl) === 3 && g.tiles.every((t) => t === g.tiles[0]) && groupMatchesSlot(makeGroup([g.tiles[0], g.tiles[0], g.tiles[0]]), sl));
    const fit = (si: number): boolean => {
      if (si === hr.slots.length) return true;
      const sl = hr.slots[si];
      for (let gi = 0; gi < gts.length; gi++) {
        if (used.has(gi) || !fitsSlot(gts[gi], sl)) continue;
        used.add(gi);
        if (fit(si + 1)) return true;
        used.delete(gi);
      }
      return false;
    };
    let ok: boolean;
    const specialsSetFree = !!hr.conId && specialsSetWaved(hr.slots, hr.hand) && gts.some(isSpecialsSet);
    // Specials "Not Scored" (/ S): a special triple is simply ignored, whatever the set level (also for 1-/2-match sets), as the odds count it.
    const tripleFree = !!(hr.conId && hr.hand?.specialsFree);
    if (tripleFree || specialsSetFree) {
      // Special triples (Not Scored) and the Specials set stand in for any group: the other groups must each match a different slot.
      const nonSp = gts.filter((g) => !(tripleFree ? isSpecialTriple(g) : isSpecialsSet(g)));
      const usedSlots = new Set<number>();
      const place = (gi: number): boolean => {
        if (gi === nonSp.length) return true;
        for (let si = 0; si < hr.slots.length; si++) {
          if (usedSlots.has(si) || !fitsSlot(nonSp[gi], hr.slots[si])) continue;
          usedSlots.add(si);
          if (place(gi + 1)) return true;
          usedSlots.delete(si);
        }
        return false;
      };
      ok = gts.length === hr.slots.length && place(0);
    } else ok = fit(0);
    if (ok && hr.conId) {
      const v = new Array<number>(TYPES.length).fill(0);
      for (const g of gts) for (const t of g.tiles) v[t]++;
      ok = ok && gts.length === hr.slots.length && !!hr.hand && handOk(v, gts, { numSets: hr.slots.length, uniform: false, slots: hr.slots, hand: hr.hand });
    }
    if (ok) matchedHand.push(hr);
  }
  // Hand types stack unless their rules contradict each other (1 property vs 2 properties vs triples vs quads).
  // Highest first: each type is paid unless it conflicts with one already paid.
  const paidTypes: string[] = [];
  let quadPaid = false;
  if (matchedHand.length > 0) {
    const paid: CustomHandRule[] = [];
    // Priority comes from what each type requires, never from its name.
    // 1) A type that by definition includes another matched type (every hand it accepts the other accepts too) pays alone:
    //    the rarer one's points count, the less rare one's don't.
    // 2) A type with whole-hand property conditions (one value of color / shape / ..., any N of them) replaces a type that only
    //    states how each set matches (all 1-match sets, all pure triples...): the whole-hand one is the more specific claim.
    // 3) An all-curves hand replaces a type with a whole-hand condition on shape (it already fixes the shape).
    const noStackOf = (r: CustomHandRule): boolean => !!r.hand?.noStack || !!r.hand?.stackGroup;
    const pickPaid = (matchedHand: CustomHandRule[]): CustomHandRule[] => {
    const wholeProp = (r: CustomHandRule) => !!r.hand && PROPS.some((p) => (r.hand!.props[p] ?? 'any') !== 'any');
    const setLevelOnly = (r: CustomHandRule) => !wholeProp(r) && !r.hand?.family && !sharedNeed(r.hand) && !r.hand?.matchTypes && !r.hand?.matchValues && !specialsContent(r) && handRuleLevels(r).sets !== undefined;
    const wholePropMatched = matchedHand.some(wholeProp);
    const curvesMatched = matchedHand.some((r) => r.hand?.family === 'curved');
    const shapeCond = (r: CustomHandRule) => (r.hand?.props.shape ?? 'any') !== 'any' && !r.hand?.family;
    // Across-hand types stack only when the properties that actually match in this hand are different ones.
    const gAll = groups.map((g) => g.map((k) => TYPE_INDEX[k])).filter((ix) => ix.length > 0 && ix.every((i) => i !== undefined)).map((ix) => kindedGroup(ix));
    const vAll = new Array<number>(TYPES.length).fill(0);
    for (const g of gAll) for (const t of g.tiles) vAll[t]++;
    const mpCache = new Map<CustomHandRule, PropName[]>();
    const matchedProps = (r: CustomHandRule): PropName[] => {
      let hit = mpCache.get(r);
      if (hit) return hit;
      let ve = vAll;
      const freeG = r.hand?.specialsFree ? isSpecialTriple : specialsSetWaved(r.slots, r.hand) ? isSpecialsSet : null;
      if (freeG) {
        ve = [...vAll];
        for (const g of gAll) if (freeG(g)) for (const t of g.tiles) ve[t]--;
      }
      hit = r.hand ? PROPS.filter((p) => (r.hand!.props[p] ?? 'any') !== 'any' && propPass(r.hand!.props[p], p, ve)) : [];
      mpCache.set(r, hit);
      return hit;
    };
    const overlap = (a: CustomHandRule, b: CustomHandRule): boolean => {
      const pa = matchedProps(a);
      return matchedProps(b).some((p) => pa.includes(p));
    };
    // ---- Which matched types pay (Leis, 12-23). Decided from each type's settings only. ----
    // Two kinds of type: A = how the sets are built (all 1-/2-match sets, pure triples, quads, "same properties in every set", seven pairs ...)
    //                    B = what the whole hand shares (one / two values of some properties, all curves).
    // Everything else (special-content, rainbow, repeat, no-repeat ... types) is paid as before: unless a stricter matched type replaces it or it contradicts a paid one.
    const isB = (r: CustomHandRule) => wholeProp(r) || !!r.hand?.family;
    const isOther = (r: CustomHandRule) => !isB(r) && (specialsContent(r) || !!r.hand?.stackGroup || !!r.hand?.noStack || !!r.hand?.rainbow || !!r.hand?.repeatSets || !!r.hand?.matchValues || !!r.hand?.matchTypes || !!r.hand?.noRepeats || !!r.hand?.distinctSets);
    const bTypes = matchedHand.filter(isB).filter((r) => !matchedHand.some((o) => o !== r && handRuleTieStricter(o, r)));
    const aTypes = matchedHand.filter((r) => !isB(r) && !isOther(r));
    // Types of one stack group (Kind of Special, Very Special, Only Specials) never stack: the one paying the most stays (a tie goes to the stricter, then the first).
    const groupLoser = (r: CustomHandRule): boolean => !!r.hand?.stackGroup && matchedHand.some((o) => o !== r && o.hand?.stackGroup === r.hand!.stackGroup && (o.points > r.points || (o.points === r.points && (handRuleReplaces(o, r) || (!handRuleReplaces(r, o) && matchedHand.indexOf(o) < matchedHand.indexOf(r))))));
    const otherTypes = matchedHand.filter(isOther).filter((r) => !groupLoser(r));
    // The properties a whole-hand type is about (the ones whose condition holds in this hand); an all-curves hand is about shape.
    const bProps = (r: CustomHandRule): PropName[] => (r.hand?.family ? (['shape'] as PropName[]) : matchedProps(r));
    // Properties every set of the hand matches on (values may differ).
    const setsOnly = gAll.filter((g) => g.size >= 3 && !isSpecialTriple(g) && !isSpecialsSet(g));
    const sharedHere: PropName[] = setsOnly.length ? PROPS.filter((q) => setsOnly.every((g) => groupSameOn(g, q))) : [];
    const multi = (r: CustomHandRule) => !!r.hand && PROPS.filter((q) => (r.hand!.props[q] ?? 'any') !== 'any').length >= 2;
    const bCompatible = (x: CustomHandRule, y: CustomHandRule): boolean => {
      if (multi(x) && multi(y)) return false; // never one two-property type on top of another
      const px = bProps(x);
      return !bProps(y).some((q) => px.includes(q));
    };
    // Every allowed set of whole-hand types (they pay together only when about different properties).
    const bSubsets: CustomHandRule[][] = [[]];
    for (const r of bTypes) {
      const n = bSubsets.length;
      for (let i = 0; i < n; i++) if (bSubsets[i].every((o) => bCompatible(o, r))) bSubsets.push([...bSubsets[i], r]);
    }
    let bestPick: { total: number; b: CustomHandRule[]; a: CustomHandRule | undefined } | null = null;
    for (const bs of bSubsets) {
      const covered = new Set<PropName>();
      for (const r of bs) for (const q of bProps(r)) covered.add(q);
      // "Same properties in every set" types pay only for a property that no paid whole-hand type already has.
      const cand = aTypes.filter((r) => sharedNeed(r.hand) === 0 || sharedHere.some((q) => !covered.has(q)));
      const pool = cand.filter((r) => !cand.some((o) => o !== r && handRuleReplaces(o, r)) && !matchedHand.some((o) => o !== r && handRuleTieStricter(o, r)));
      let bestA: CustomHandRule | undefined;
      for (const r of pool) {
        if (!bestA || r.points > bestA.points || (r.points === bestA.points && (handRuleLevels(r).sets ?? 0) > (handRuleLevels(bestA).sets ?? 0))) bestA = r;
      }
      const total = bs.reduce((n, r) => n + r.points, 0) + (bestA?.points ?? 0);
      if (!bestPick || total > bestPick.total || (total === bestPick.total && bs.length + (bestA ? 1 : 0) > bestPick.b.length + (bestPick.a ? 1 : 0))) bestPick = { total, b: bs, a: bestA };
    }
    const toPay: CustomHandRule[] = [...(bestPick?.a ? [bestPick.a] : []), ...(bestPick?.b ?? [])];
    for (const r of otherTypes) {
      if (matchedHand.some((o) => o !== r && (handRuleReplaces(o, r) || handRuleTieStricter(o, r)))) continue;
      if (toPay.some((o) => handRulesConflict(o, r, overlap))) continue;
      toPay.push(r);
    }
    return toPay;
    };
    // Leis, 12-26: a type with "Never stacks" pays alone: the special type's points or the other types' normal total, whichever is higher. Quad hand types still add to it.
    const solo = matchedHand.filter(noStackOf);
    let toPay: CustomHandRule[] = pickPaid(matchedHand.filter((r) => !noStackOf(r)));
    if (solo.length > 0) {
      const best = solo.reduce((x, y) => (y.points > x.points || (y.points === x.points && handRuleReplaces(y, x)) ? y : x));
      const quadTypes = toPay.filter((r) => handRuleLevels(r).size === '4' && r.slots.every((sl) => slotSize(sl) === 4 || slotSize(sl) === 2));
      const soloPay = [best, ...quadTypes];
      const sum = (l: CustomHandRule[]) => l.reduce((n, r) => n + r.points, 0);
      if (sum(soloPay) >= sum(toPay)) toPay = soloPay;
    }
    for (const r of toPay) {
      paid.push(r);
      if (r.conId) paidTypes.push(r.conId);
      if (handRuleLevels(r).size.split(',').includes('4')) quadPaid = true;
      customLabels.push({ label: r.name || 'Hand rule', points: r.points });
      custom += r.points;
    }
  }
  // A quad hand type is just a quad hand: it doesn't also pay the points of the quad set types.
  if (quadPaid) {
    custom -= quadCust;
    for (const l of quadLabels) { const i = customLabels.indexOf(l); if (i >= 0) customLabels.splice(i, 1); }
  }
  // The built-in hand patterns (all pure, single color, ...) are not used here: only the deck's own hand types score.
  if (!noCustom) {
    // A complete hand with no set that holds a special tile gets a flat bonus (set in the rules; default +1).
    const noSp = ACTIVE_SCORING.noSpecials ?? 0;
    if (noSp !== 0 && groups.reduce((n, g) => n + g.length, 0) >= 12 && !groups.some((g) => g.some((k) => TYPES[TYPE_INDEX[k]]?.special))) {
      customLabels.push({ label: 'No specials', points: noSp });
      custom += noSp;
    }
    const raw = base.setPoints + custom;
    const max = ACTIVE_SCORING.maxPoints ?? 0;
    if (max > 0 && raw > max) return { ...base, bonuses: [...customLabels, { label: `Capped at ${max}`, points: max - raw }], total: max, paidTypes, matchedTypes: matchedHand.map((r) => ({ id: r.conId, name: r.name, points: r.points })) };
    return { ...base, bonuses: customLabels, total: raw, paidTypes, matchedTypes: matchedHand.map((r) => ({ id: r.conId, name: r.name, points: r.points })) };
  }
  if (customLabels.length === 0) return base;
  return { ...base, bonuses: [...base.bonuses, ...customLabels], total: base.total + custom };
}

/** How many properties each group must share (3 = Triple, 2, 1), when a rule fixes it the same for every group; the group size of its groups. */
function handRuleLevels(r: CustomHandRule): { sets: number | undefined; size: string; props: number; need: number } {
  let sets: number | undefined;
  let mixed = false;
  const sizes = new Set<number>();
  for (const sl of r.slots) {
    sizes.add(slotSize(sl));
    if (slotSize(sl) < 3) continue; // a pair says nothing about set levels
    let c: number | undefined;
    if (sl.sharedCounts && sl.sharedCounts.length === 1) c = sl.sharedCounts[0];
    else if (sl.kinds.length === 1) c = kindCount(sl.kinds[0]);
    if (c === undefined) { mixed = true; continue; }
    if (sets === undefined) sets = c;
    else if (sets !== c) mixed = true;
  }
  const props = r.hand ? PROPS.filter((p) => (r.hand!.props[p] ?? 'any') === 'single').length : 0;
  // How many of those whole-hand conditions must hold: "Any 1 property" and "Any 2 properties" are different levels.
  const h = r.hand;
  const need = !h || props === 0 ? 0 : h.propsMin !== undefined ? Math.min(h.propsMin, props) : h.propsOr ? 1 : props;
  return { sets: mixed ? undefined : sets, size: [...sizes].filter((n) => n >= 3).sort().join(','), props, need };
}
/** The type is about which special tiles the hand holds (every special / at least N special triples), not about how its sets match. */
const specialsContent = (r: CustomHandRule): boolean => !!r.hand && (!!r.hand.allSpecials || !!r.hand.specialsRepresented || r.hand.specialTriplesMin > 0);
/** Two hand types contradict each other when they need different set levels (1 / 2 properties, triples), different group sizes (triples vs quads), or a different number of whole-hand single-value properties. */
function handRulesConflict(a: CustomHandRule, b: CustomHandRule, overlap?: (a: CustomHandRule, b: CustomHandRule) => boolean): boolean {
  const x = handRuleLevels(a);
  const y = handRuleLevels(b);
  if (x.sets !== undefined && y.sets !== undefined && x.sets !== y.sets) return true;
  // Triples vs quads only contradict when both fix the set level; a whole-hand property type (no fixed set level) stacks with either.
  if (x.sets !== undefined && y.sets !== undefined && x.size && y.size && x.size !== y.size) return true;
  if (x.props > 0 && y.props > 0 && (overlap ? overlap(a, b) : x.props !== y.props || x.need !== y.need)) return true;
  // An all-curves / all-straights hand already fixes the shape, so it can't stack with a one-shape whole-hand type.
  // All triples / all quads DO stack with the whole-hand property types they also satisfy (Leis, 12-15).
  const fam = (r: CustomHandRule) => Boolean(r.hand?.family);
  const shapeSingle = (r: CustomHandRule) => (r.hand?.props.shape ?? 'any') !== 'any';
  if ((fam(a) && shapeSingle(b)) || (fam(b) && shapeSingle(a))) return true;
  return false;
}

const replCache = new Map<string, boolean>();
/** Set rule `hi` matches only sets that `lo` also matches, and fewer of them: hi replaces lo. */
function setRuleReplaces(hi: CustomSetRule, lo: CustomSetRule): boolean {
  if (slotSize(hi.slot) !== 3 || slotSize(lo.slot) !== 3) return false;
  const key = TYPES.length + '|' + JSON.stringify(hi.slot) + '|' + JSON.stringify(lo.slot);
  let v = replCache.get(key);
  if (v === undefined) {
    let hiN = 0, loN = 0, sub = true;
    for (const g of setGroups()) {
      const h = groupMatchesSlot(g, hi.slot), l = groupMatchesSlot(g, lo.slot);
      if (h) hiN++;
      if (l) loN++;
      if (h && !l) { sub = false; break; }
    }
    v = sub && hiN > 0 && hiN < loN;
    if (replCache.size > 500) replCache.clear();
    replCache.set(key, v);
  }
  return v;
}

function handConds(h: HandRule): { props: PropName[]; need: number } {
  const props = (Object.keys(h.props) as PropName[]).filter((p) => h.props[p] !== 'any');
  const need = h.propsMin !== undefined ? Math.min(h.propsMin, props.length) : h.propsOr ? 1 : props.length;
  return { props, need };
}
/** Slot `a` matches only groups that slot `b` also matches. eq: and the other way round too. */
function slotCompare(a: SlotRule, b: SlotRule): { sub: boolean; eq: boolean } {
  if (slotSize(a) !== slotSize(b)) return { sub: false, eq: false };
  if (JSON.stringify(a) === JSON.stringify(b)) return { sub: true, eq: true };
  if (slotSize(a) !== 3) {
    // Pairs and quads: identical apart from the specials setting; keeping specials out is the stricter one.
    const { specials: sa, ...ra } = a as SlotRule & { specials?: string };
    const { specials: sb, ...rb } = b as SlotRule & { specials?: string };
    if (JSON.stringify(ra) !== JSON.stringify(rb)) return { sub: false, eq: false };
    const sub = sa === sb || (sa === 'exclude' && sb !== 'exclude');
    return { sub, eq: sa === sb };
  }
  const key = TYPES.length + '|S|' + JSON.stringify(a) + '|' + JSON.stringify(b);
  let v = slotCache.get(key);
  if (!v) {
    let sub = true, eq = true;
    for (const g of setGroups()) {
      const x = groupMatchesSlot(g, a), y = groupMatchesSlot(g, b);
      if (x && !y) sub = false;
      if (x !== y) eq = false;
      if (!sub) break;
    }
    v = { sub, eq: sub && eq };
    if (slotCache.size > 500) slotCache.clear();
    slotCache.set(key, v);
  }
  return v;
}
const slotCache = new Map<string, { sub: boolean; eq: boolean }>();

/**
 * How a hand rule really treats its pair. An unset "Pairs Count" is the legacy behaviour (the pair counts in the property / family / specials / no-repeat /
 * different-groups conditions, and is ignored by the same-property / match-value / repeat / rainbow ones); this folds it and an explicit setting that acts the same
 * into one value, so versions of one type (e.g. "- S" and "/ S") are not told apart by a box that changes nothing.
 */
export function effectivePairs(h: HandRule): 'none' | 'on' | 'off' | 'legacy' {
  const legacyCounts = Object.values(h.props ?? {}).some((m) => m && m !== 'any') || Boolean(h.family) || Boolean(h.allSpecials) || Boolean(h.specialsRepresented) || Boolean(h.noRepeats) || Boolean(h.distinctSets);
  const newOnly = sharedNeed(h) > 0 || Boolean(h.matchValues) || Boolean(h.matchTypes) || (h.repeatSets ?? 0) > 0 || Boolean(h.rainbow);
  if (!legacyCounts && !newOnly) return 'none';
  if (h.pairsCount === true) return 'on';
  if (h.pairsCount === false) return 'off';
  if (legacyCounts && newOnly) return 'legacy';
  return legacyCounts ? 'on' : 'off';
}
/**
 * Tie rule (Leis 12-26): two hand types that pay the same points and one of them accepts only hands the other accepts: the stricter (rarer) one is the one that pays and
 * shows its name; the total paid is unchanged. Decided from the settings only (containment), never from odds. The only case handRuleReplaces leaves open is the pair box
 * ("+ Pair"): whether the pair counts for the whole-hand condition makes a type stricter when the condition is "few values" (single / two) and looser when it is "all values"
 * (three / four), because a pair adds tiles.
 */
function pairDirection(h: HandRule): 'up' | 'down' | null {
  const m = Object.values(h.props ?? {}).filter((x) => x && x !== 'any');
  if (m.length === 0 || h.family || h.allSpecials || h.noRepeats || h.distinctSets || sharedNeed(h) > 0 || h.matchValues || h.matchTypes || h.rainbow) return null;
  if (m.every((x) => x === 'three' || x === 'four')) return 'up';
  if (m.every((x) => x === 'single' || x === 'two' || x === 'max_two')) return 'down';
  return null;
}
export function activeHandRule(id: string): CustomHandRule | undefined { return (ACTIVE_SCORING.customHandRules ?? []).find((r) => r.conId === id); }
export function handRuleTieStricter(hi: CustomHandRule, lo: CustomHandRule): boolean {
  if (!hi.hand || !lo.hand || hi.points !== lo.points) return false;
  const pa = effectivePairs(hi.hand), pb = effectivePairs(lo.hand);
  let h2 = hi;
  if (pa !== pb) {
    const d = pairDirection(hi.hand);
    if (!d || d !== pairDirection(lo.hand) || !((d === 'down' && pa === 'on') || (d === 'up' && pb === 'on'))) return false;
    h2 = { ...hi, hand: { ...hi.hand, pairsCount: lo.hand.pairsCount } };
  }
  return handRuleReplaces(h2, lo, true) && !handRuleReplaces(lo, hi, true);
}
/** Hand rule `hi` is a stricter version of `lo` (same number of groups; each group rule and the whole-hand conditions of hi imply lo's): it replaces lo instead of adding to it. */
export function handRuleReplaces(hi: CustomHandRule, lo: CustomHandRule, containment = false): boolean {
  if (!hi.conId || !lo.conId || !hi.hand || !lo.hand) return false;
  const a = hi.hand, b = lo.hand;
  if (hi.slots.length !== lo.slots.length) return false;
  // "Same property in every set" overlaps the whole-hand value-count types (one value / two values of some properties): when both match, the value-count type pays alone.
  if (!containment && sharedNeed(b) > 0 && sharedNeed(a) === 0 && Object.values(a.props).some((m) => m === 'single' || m === 'two' || m === 'max_two')) return true;
  const wsOverPlain = !containment && sharedNeed(a) > 0 && sharedNeed(b) === 0 && effectivePairs(b) === 'none';
  let slotsEq = true;
  for (let i = 0; i < hi.slots.length; i++) {
    let c = slotCompare(hi.slots[i], lo.slots[i]);
    // WS= over the plain type: hands without specials that fit both pay the WS= one only, so a difference in the specials box of a slot doesn't matter.
    if (!c.sub && wsOverPlain && hi.slots[i].specials !== lo.slots[i].specials) c = slotCompare({ ...hi.slots[i], specials: lo.slots[i].specials }, lo.slots[i]);
    // A 2-tile group is always an identical pair: the set kinds ticked on its slot change nothing (set-level rules ignore pairs).
    if (!c.sub && slotSize(hi.slots[i]) === 2 && slotSize(lo.slots[i]) === 2 && (hi.slots[i].specials === lo.slots[i].specials || wsOverPlain)) c = { sub: true, eq: false };
    // A quad slot against a triple slot of a type that lets quads stand in for triples: every quad it takes is a triple the other takes.
    if (!c.sub && slotSize(hi.slots[i]) === 4 && slotSize(lo.slots[i]) === 3) {
      let any = false, all = true;
      for (let t = 0; t < TYPES.length; t++) {
        if (!groupMatchesSlot(makeGroup([t, t, t, t]), hi.slots[i])) continue;
        any = true;
        if (!groupMatchesSlot(makeGroup([t, t, t]), lo.slots[i])) { all = false; break; }
      }
      c = { sub: any && all, eq: false };
    }
    if (!c.sub) return false;
    if (!c.eq) slotsEq = false;
  }
  if (a.pureMin < b.pureMin || a.pureMax > b.pureMax || a.specialTriplesMin < b.specialTriplesMin) return false;
  if (b.distinctSets && !a.distinctSets) return false;
  if (b.noRepeats && !a.noRepeats) return false;
  // Different pair handling: no replacing, unless the looser type has no whole-hand condition at all (then how it treats the pair changes nothing for it, and the
  // stricter type's own pair handling only narrows the stricter one). An unset box and an explicit one that act the same are the same.
  const pa = effectivePairs(a), pb = effectivePairs(b);
  if (pa !== pb && pb !== 'none') return false;
  // Specials: a type that keeps specials out of its sets and doesn't wave them through is stricter than one that does.
  // Specials, strictest first: not allowed at all (every group leaves them out) < "Specials too" (they must fit the rules like any tile)
  // < "+ Specials" (they are free extras and ignored). A stricter type replaces a looser one; none of them stack.
  const spMode = (r: CustomHandRule): number => (r.hand?.specialsFree ? 2 : r.slots.every((sl) => sl.specials === 'exclude') ? 0 : 1);
  // A "same properties in every set" type never stacks with the plain 1-/2-match type of the same level, whatever its specials setting (a hand that fits both pays the WS= one only).
  if (spMode(hi) > spMode(lo) && !wsOverPlain) return false;
  if (b.specialsRepresented) {
    // hi must need at least the specials lo needs, and not count the pair where lo does not
    if (!a.specialsRepresented || !b.specialsRepresented.groups.every((g) => a.specialsRepresented!.groups.includes(g)) || (a.specialsRepresented.pairCounts && !b.specialsRepresented.pairCounts)) return false;
  }
  if ((a.family ?? '') !== (b.family ?? '')) return false;
  if (JSON.stringify(a.rainbow ?? null) !== JSON.stringify(b.rainbow ?? null)) return false;
  if ((a.repeatSets ?? 0) !== (b.repeatSets ?? 0)) return false;
  if (sharedNeed(b) > sharedNeed(a)) return false;
  if ((b.matchTypes && !a.matchTypes) || (b.matchValues && a.matchValues !== b.matchValues)) return false;
  // Holding every special (never as the pair) is stricter than holding every special, which is stricter than no condition.
  const spRank = (x: HandRule) => (x.allSpecials === 'notPair' ? 2 : x.allSpecials ? 1 : 0);
  if (spRank(a) < spRank(b)) return false;
  // Letting quads stand in for triples accepts more hands, so it can't be the stricter type.
  if (a.quadsAsTriples && !b.quadsAsTriples) return false;
  const implies = (x: HandRule, y: HandRule) => {
    const cx = handConds(x), cy = handConds(y);
    if (cy.need <= 0) return true;
    if (cy.props.some((p) => !cx.props.includes(p) || x.props[p] !== y.props[p])) return false;
    return cx.need - (cx.props.length - cy.props.length) >= cy.need;
  };
  if (!implies(a, b)) return false;
  const extrasEqual = a.pureMin === b.pureMin && a.pureMax === b.pureMax && a.specialTriplesMin === b.specialTriplesMin && !!a.distinctSets === !!b.distinctSets && !!a.noRepeats === !!b.noRepeats && spRank(a) === spRank(b) && !!a.quadsAsTriples === !!b.quadsAsTriples && spMode(hi) === spMode(lo) && sharedNeed(a) === sharedNeed(b) && a.matchTypes === b.matchTypes && a.matchValues === b.matchValues;
  // Same hand type twice: no replacing. (For containment, "hi accepts only hands lo accepts" is all that is asked, so equal types count too.)
  if (containment) return true;
  return !(slotsEq && implies(b, a) && extrasEqual);
}

/** The first custom rule that turns this group of 3 into a set of its own kind. */
function customMakerOf(g: GroupType): CustomSetRule | undefined {
  return ACTIVE_SCORING.customSetRules.find((r) => r.makesSet && slotSize(r.slot) === 3 && groupMatchesSlot(g, r.slot));
}
function setKindOf(g: GroupType): MauveSetKind | null {
  if (g.size !== 3) return null;
  if (mixedColor(g.rel, g.size, g.allSpecial) && !(mixAny() && mixAccepted(g))) return null;
  if (g.kind) return g.kind;
  let std: MauveSetKind | null;
  if (g.anySpecial) std = g.tiles[0] === g.tiles[1] && g.tiles[1] === g.tiles[2] && TYPES[g.tiles[0]].triple ? 'pure_triple' : null;
  else if (PROPS.some((p) => g.rel[p] === 'mixed')) std = null;
  else std = kindOfShared(g.shared);
  if (std) return std;
  return customMakerOf(g) ? ('custom' as MauveSetKind) : null;
}

function scoreKinds(kinds: MauveSetKind[], idxGroups: number[][], allDiff: boolean): HandPoints {
  const S = ACTIVE_SCORING;
  const specialKinds = new Set<number>();
  let specialTriples = 0;
  const stdKinds: MauveSetKind[] = [];
  idxGroups.forEach((g, i) => {
    if (kinds[i] === 'pure_triple' && TYPES[g[0]].special) {
      specialKinds.add(g[0]);
      specialTriples++;
    } else stdKinds.push(kinds[i]);
  });
  // Special tiles only count toward color patterns; every other property ignores them.
  const distinct: Record<string, number> = {};
  for (const p of PROPS) {
    distinct[p] = new Set(idxGroups.flat().filter((i) => tileHas(TYPES[i], p)).map((i) => propVal(TYPES[i], p))).size;
  }
  const bonuses = patternBonusesGeneric({ kinds: stdKinds, allKinds: kinds, specialTripleKinds: specialKinds.size, distinct }, allDiff, S, PROPS);
  const setPoints =
    kinds.reduce((s, k) => s + (S.setBasePoints[k] ?? 0), 0) + specialTriples * S.specialTripleBaseExtra;
  return {
    scoredSets: kinds.length,
    setPoints,
    bonuses,
    total: setPoints + bonuses.reduce((s, b) => s + b.points, 0),
  };
}

export interface ConstructorResult {
  /** Distinct tile combinations (multisets) that qualify. */
  combos: number;
  /** Favourable draws of `tiles` tiles. */
  ways: bigint;
  total: bigint;
  /** Chance that `tiles` random tiles are exactly a qualifying combination. */
  p: number;
  /** Tiles in the pattern (sum of group sizes). */
  tiles: number;
  /** For a single group: expected number of distinct qualifying groups fully inside a dealt hand. */
  expectedInDeal?: number;
  /** Single group: chance that a dealt hand holds at least one qualifying group (Monte Carlo estimate with its standard error). */
  inDealAtLeastOne?: { p: number; se: number; trials: number };
  /** When the exact count hit its limit: odds of a dealt hand qualifying, found by checking many random deals (with its standard error). */
  sampled?: { p: number; se: number; hits: number; samples: number };
  /** Candidate group types per slot (after slot filters). */
  setTypesPerSlot: number[];
  /** A few qualifying combinations to show, as type keys grouped by group. */
  examples: TileTypeKey[][][];
  /** The qualifying hand with the most variety (distinct values and tile types), so free properties look free. */
  diverseExample?: TileTypeKey[][];
  /** The examples were checked to be paid under this very hand type (older saved results were not). */
  exChecked?: boolean;
  /** Split of the favourable draws by group-kind pattern, e.g. "1-match x3 + Pure x1". */
  byKindPattern: Array<{ label: string; combos: number; p: number }>;
  /** Hand points (set points + pattern bonuses; only groups of 3 that are sets are scored). */
  points: {
    min: number;
    max: number;
    mean: number;
    byPoints: Array<{ points: number; combos: number; p: number; share: number }>;
  } | null;
  truncated: boolean;
  enumerated: number;
}

const KIND_SHORT: Record<string, string> = {
  pure_triple: 'Pure',
  set_3same: '3-match',
  set_2same: '2-match',
  set_1same: '1-match',
  set_0same: 'All-diff',
};
function groupShort(g: GroupType): string {
  if (g.size === 3 && g.kind) return KIND_SHORT[g.kind];
  return g.size === 1 ? 'Single' : g.size === 2 ? 'Pair' : `${g.size}-group`;
}

export const MAX_ENUMERATION = 50_000_000;

/** Small integer id for every value of every property, for fast distinct-value counting. */
function valIds(): Record<string, number[]> {
  if (VAL_ID_CACHE) return VAL_ID_CACHE;
  const out: Record<string, number[]> = {};
  for (const p of PROPS) {
    const ids = new Map<string, number>();
    out[p] = TYPES.map((t) => {
      const k = propVal(t, p);
      if (!ids.has(k)) ids.set(k, ids.size);
      return ids.get(k)!;
    });
  }
  VAL_ID_CACHE = out;
  return out;
}

/** How many group combinations the constructor would need to look at. */
export function estimateEnumeration(spec: ConstructorSpec, deck: DeckSpec): number {
  const lists = slotLists(spec, deck);
  if (spec.uniform) {
    const n = lists[0].length;
    return Number(binom(n + spec.numSets - 1, spec.numSets));
  }
  return lists.reduce((p, l) => p * l.length, 1);
}

/** Why a pattern has no qualifying hand, in plain words (null when no clear reason is found). */
export function explainImpossible(spec: ConstructorSpec, deck: DeckSpec, dealSize: number): string {
  const total = specTileCount(spec);
  const quads = (spec.uniform ? [spec.slots[0]] : spec.slots.slice(0, spec.numSets)).some((s) => slotSize(s) >= 4);
  if (!quads && total > dealSize) return `The number of tiles doesn't add up: the groups need ${total} tiles but the deal is ${dealSize} (and no group draws an extra tile after exposing).`;
  const lists = slotLists(spec, deck);
  const m = spec.uniform ? spec.numSets : Math.min(spec.numSets, spec.slots.length);
  for (let i = 0; i < Math.min(m, lists.length); i++) {
    if (lists[i].length === 0) {
      const sz = slotSize(spec.uniform ? spec.slots[0] : spec.slots[i]);
      return `Group ${i + 1} (${sz} tiles) has no tile combination in this deck that fits its rule. Not enough tile types or duplicates: a pair needs 2 copies of one tile and a quad needs 4.`;
    }
  }
  // Whole-hand "same value" conditions: how many tiles of the deck can share the required properties?
  const h = spec.hand;
  const conds = (Object.keys(h.props) as PropName[]).filter((p) => (h.props[p] ?? 'any') === 'single');
  if (conds.length > 0) {
    const need = h.propsMin !== undefined ? Math.min(h.propsMin, conds.length) : h.propsOr ? 1 : conds.length;
    const excludeSpecials = (spec.uniform ? [spec.slots[0]] : spec.slots.slice(0, m)).every((s) => s.specials === 'exclude') || h.specialsFree;
    const subsets = (arr: PropName[], k: number): PropName[][] => (k === 0 ? [[]] : arr.flatMap((x, i) => subsets(arr.slice(i + 1), k - 1).map((r) => [x, ...r])));
    let best = 0;
    for (const sub of subsets(conds, need)) {
      const byClass = new Map<string, number>();
      for (let i = 0; i < TYPES.length; i++) {
        if (TYPES[i].special && (excludeSpecials || sub.some((p) => !tileHas(TYPES[i], p)))) continue;
        const key = sub.map((p) => propVal(TYPES[i], p)).join('|');
        byClass.set(key, (byClass.get(key) ?? 0) + copiesOf(i, deck));
      }
      for (const n of byClass.values()) best = Math.max(best, n);
    }
    if (best < total) return `Not enough tiles: at most ${best} tiles in the deck share ${need === 1 ? 'a property' : `${need} properties`} as the whole-hand rule requires, but the hand needs ${total}.`;
  }
  return 'Not enough tile duplicates to fulfil these rules together (the groups would need more copies of the same tiles than the deck has), or the group and whole-hand rules contradict each other.';
}

function slotLists(spec: ConstructorSpec, deck: DeckSpec): GroupType[][] {
  const slots = spec.uniform ? [spec.slots[0]] : spec.slots.slice(0, spec.numSets);
  return slots.map((slot) => {
    let list = generateGroups(slot, deck);
    if (spec.hand.quadsAsTriples && slotSize(slot) === 3) {
      // A quad of one tile stands in for its triple.
      const quads = list.filter((g) => g.kind === 'pure_triple' && copiesOf(g.tiles[0], deck) >= 4).map((g) => makeGroup([g.tiles[0], g.tiles[0], g.tiles[0], g.tiles[0]]));
      list = [...list, ...quads];
    }
    if (spec.hand.specialsSet && (slotSize(slot) === 4 || (slotSize(slot) === 3 && !spec.hand.jackpot))) {
      const haveS = new Set(list.map((g) => g.key));
      list = [...list, ...specialsSetGroups(deck).filter((g) => !haveS.has(g.key))];
    }
    if (spec.hand.specialsFree && slotSize(slot) === 2) {
      const haveP = new Set(list.map((g) => g.key));
      const pairs: GroupType[] = [];
      for (let i = 0; i < TYPES.length; i++) if (TYPES[i].special && copiesOf(i, deck) >= 2) pairs.push(makeGroup([i, i]));
      return [...list, ...pairs.filter((g) => !haveP.has(g.key))];
    }
    if (!spec.hand.specialsFree || slotSize(slot) !== 3) return list;
    const have = new Set(list.map((g) => g.key));
    const extra = setGroups().filter((g) => g.kind === 'pure_triple' && g.anySpecial && !have.has(g.key) && groupFitsDeck(g, deck));
    return [...list, ...extra];
  });
}

/** A special triple or identical special pair: with "specials don't count" it completes the hand without being part of the property matches. */
/** All tiles of a group share one value of property p (a special tile has no shape, fill or number, so it only ever shares its color). */
/** How many properties every set must have in common (0 = no such rule). */
export function sharedNeed(h: HandRule | undefined): number {
  return Math.max(h?.sharedProps ?? 0, h?.sameProp ? 1 : 0);
}
function sharedCount(sets: GroupType[]): number {
  return PROPS.filter((p) => sets.every((g) => groupSameOn(g, p))).length;
}
function groupSameOn(g: GroupType, p: PropName): boolean {
  const first = TYPES[g.tiles[0]];
  if (!tileHas(first, p)) return false;
  const v = propVal(first, p);
  return g.tiles.every((t) => tileHas(TYPES[t], p) && propVal(TYPES[t], p) === v);
}

/**
 * A "special set" that a "+ Specials" hand type waves through: a Triple of one special, an identical special pair,
 * or a bigger set made only of special tiles (e.g. ALL SPECIALS, 4 different specials).
 */
const isSpecialTriple = (g: GroupType) =>
  g.anySpecial && (g.kind === 'pure_triple' || (g.size === 2 && g.tiles[0] === g.tiles[1]) || (g.size >= 4 && g.tiles.every((t) => TYPES[t].special) && (isSpecialsSet(g) || g.tiles.every((t) => t === g.tiles[0]))));

/**
 * The Specials set (Leis 12-26): one each of the four original Flat specials, Plus, Swirl, Squiggle and Clover, and nothing else. It is tied to those four
 * tiles, not to the group they are shown in. A deck that does not hold all four keeps the old meaning (4 or more different special tiles).
 */
const SPECIALS_SET_SYMBOLS = ['plus', 'swirl', 'squiggle', 'clover'];
let SS_CFG: DeckConfig | null = null;
let SS_N = -1;
let SS_TILES: number[] | null = null;
function specialsSetTiles(): number[] | null {
  if (SS_CFG !== ACTIVE_CONFIG_REF || SS_N !== TYPES.length) {
    SS_CFG = ACTIVE_CONFIG_REF;
    SS_N = TYPES.length;
    const idx = SPECIALS_SET_SYMBOLS.map((sym) => { const hits = TYPES.map((t, i) => (t.special === sym ? i : -1)).filter((i) => i >= 0); return hits.length === 1 ? hits[0] : -1; });
    SS_TILES = idx.every((i) => i >= 0) ? idx.sort((a, b) => a - b) : null;
  }
  return SS_TILES;
}
/** The Specials set: one of each of the four Flat specials (or, in a deck without them, 4 or more DIFFERENT special tiles). */
export const isSpecialsSet = (g: GroupType): boolean => {
  if (!(g.size >= 4 && g.anySpecial && g.tiles.every((t) => TYPES[t].special) && new Set(g.tiles).size === g.tiles.length)) return false;
  const ss = specialsSetTiles();
  return !ss || (g.size === 4 && [...g.tiles].sort((a, b) => a - b).every((t, k) => t === ss[k]));
};
/**
 * Scored specials with "Specials set counts" unticked (HandRule.specialsSetCounts === false, today's +* S types): every special in the hand has to fit the type's
 * property matches, so the Specials set is not waved through. Everything else keeps the old rule that the Specials set is ignored; Not Allowed rejects specials.
 */
const specialsScored = (slots: SlotRule[], h: HandRule | undefined): boolean => h?.specialsSetCounts === false && !h?.specialsFree && slots.length > 0 && slots.every((x) => x.specials === 'allow');
/** Is the Specials set left out when this hand type qualifies a hand? */
export const specialsSetWaved = (slots: SlotRule[], h: HandRule | undefined): boolean => !disallowsSpecials(slots) && !specialsScored(slots, h);
/**
 * A hand type that excludes specials from every set of 3 or more tiles rejects the Specials set; every other hand type ignores it when
 * checking whether a hand qualifies (it takes one group's place, like a quad, and the other groups must meet the rules).
 */
const disallowsSpecials = (slots: SlotRule[]): boolean => {
  const big = slots.filter((x) => slotSize(x) >= 3);
  return big.length > 0 && big.every((x) => x.specials === 'exclude');
};
/** Every Specials set the deck can make: 4 different special tiles as one group. */
export function specialsSetGroups(deck: DeckSpec): GroupType[] {
  const sp: number[] = [];
  for (let i = 0; i < TYPES.length; i++) if (TYPES[i].special && copiesOf(i, deck) >= 1) sp.push(i);
  const out: GroupType[] = [];
  if (sp.length < 4 || sp.length > 10) return out;
  const ssT = specialsSetTiles();
  if (ssT) { if (ssT.every((t) => sp.includes(t))) out.push(makeGroup([...ssT])); return out; }
  const rec = (start: number, cur: number[]) => {
    if (cur.length === 4) { out.push(makeGroup([...cur])); return; }
    for (let i = start; i < sp.length; i++) { cur.push(sp[i]); rec(i + 1, cur); cur.pop(); }
  };
  rec(0, []);
  return out;
}
const specSlotsOf = (spec: ConstructorSpec): SlotRule[] => (spec.uniform ? spec.slots.slice(0, 1) : spec.slots.slice(0, spec.numSets));

/** Does the whole hand `v` meet the single-property condition `mode` on property p? (Specials have only a color: for any other property they add two extra values.) */
/** Visualizer "Specials off": special tiles give no color or fill to the whole-hand property conditions (and a type that needs specials fails). */
let NEUTRAL_SPECIALS = false;
export function scoreTileGroupsNeutralSpecials(groups: TileTypeKey[][], allDiff = false): HandPoints {
  NEUTRAL_SPECIALS = true;
  try {
    return scoreTileGroups(groups, allDiff);
  } finally {
    NEUTRAL_SPECIALS = false;
  }
}

function propPass(mode: HandPropMode, p: PropName, v: number[]): boolean {
  const vals = new Set<string>();
  for (let i = 0; i < TYPES.length; i++) {
    if (!v[i]) continue;
    if (p === 'fill' && TYPES[i].special && TYPES[i].fillWild) continue;
    if (tileHas(TYPES[i], p) && !(NEUTRAL_SPECIALS && TYPES[i].special)) vals.add(propVal(TYPES[i], p));
    else {
      vals.add('\u2205a');
      vals.add('\u2205b');
    }
  }
  const n = vals.size;
  return mode === 'single' ? n === 1 : mode === 'two' ? n === 2 : mode === 'max_two' ? n <= 2 : mode === 'three' ? n >= 3 : mode === 'four' ? n >= 4 : mode === 'not_single' ? n !== 1 : true;
}

/** The whole-hand property conditions (one value of color / shape / ..., any N of them) hold for the tile counts `v`. */
function wholePropsHold(v: number[], h: HandRule): boolean {
  let checked = 0;
  let passed = 0;
  for (const p of PROPS) {
    const mode = h.props[p] ?? 'any';
    if (mode === 'any') continue;
    const vals = new Set<string>();
    // A special tile only has a color. For any other property it counts as two extra values ("none"),
    // so a special triple never fits a hand that must be one value of it, and only helps "3 or more values".
    // (With "Triples don't count" on, the special triples were already taken out of v.)
    for (let i = 0; i < TYPES.length; i++) {
      if (!v[i]) continue;
      if (p === 'fill' && TYPES[i].special && TYPES[i].fillWild && !NEUTRAL_SPECIALS) continue; // fits any fill
      if (tileHas(TYPES[i], p) && !(NEUTRAL_SPECIALS && TYPES[i].special)) vals.add(propVal(TYPES[i], p));
      else {
        vals.add('\u2205a');
        vals.add('\u2205b'); // never "one value": a special has no shape / number / fill to share
      }
    }
    const n = vals.size;
    const ok =
      mode === 'single' ? n === 1 : mode === 'two' ? n === 2 : mode === 'max_two' ? n <= 2 : mode === 'three' ? n >= 3 : mode === 'four' ? n >= 4 : mode === 'not_single' ? n !== 1 : true;
    checked++;
    if (ok) passed++;
  }
  if (checked > 0) {
    const need = h.propsMin !== undefined ? Math.min(h.propsMin, checked) : h.propsOr ? 1 : checked;
    if (passed < need) return false;
  }
  return true;
}


/** The sets' match levels across the hand (same properties match in every set; the values of those properties). Returns why not, or null when fine. */
function matchLevelProblem(h: HandRule, groups: GroupType[]): string | null {
  if (!h.matchTypes && !h.matchValues) return null;
  const sets = groups.filter((g) => g.size >= 3 && !(h.specialsFree && isSpecialTriple(g)));
  if (sets.length === 0) return null;
  const ms = sets.map((g) => PROPS.filter((p) => groupSameOn(g, p)));
  if (h.matchTypes === 'same') {
    const k = ms[0].join(',');
    if (!ms.every((m) => m.join(',') === k)) return 'The sets do not all match on the same properties.';
  }
  if (h.matchValues) {
    for (const p of PROPS) {
      const vals = new Set<string>();
      sets.forEach((g, i) => {
        if (ms[i].includes(p)) vals.add(String(propVal(TYPES[g.tiles[0]], p)));
      });
      if (vals.size > 0 && h.pairsCount === true) for (const g of groups) if (g.size === 2 && !(h.specialsFree && isSpecialTriple(g))) vals.add(String(propVal(TYPES[g.tiles[0]], p)));
      const n = vals.size;
      if (n === 0) continue;
      const ok = h.matchValues === 'one' ? n === 1 : h.matchValues === 'two' ? n === 2 : h.matchValues === 'max_two' ? n <= 2 : n >= 3;
      if (!ok) return `The matched ${PROP_NAME[p] ?? p} values do not fit (${n} different).`;
    }
  }
  return null;
}

/** In a Scored ("+* S") type without "+ Pair", does a pair of specials count for the type's one-/two-value conditions? */
export const SCORED_SPECIAL_PAIR_COUNTS = true;
function handOk(vIn: number[], groupsIn: GroupType[], spec: ConstructorSpec): boolean {
  const h = spec.hand;
  let v = vIn;
  let groups = groupsIn;
  if (h.pairsCount === false && groups.some((g) => g.size === 2)) {
    // "Pairs count" off: the pair is left out of every whole-hand condition.
    v = [...vIn];
    // In a Scored ("+* S") type the pair counts like any set where it can meet the condition (Leis, 12-26 9:40 AM EST), so "+* S" and "+* S + Pair" are the same rule.
    // Only where a pair can break or meet the condition (one color, two shapes ...: pairDirection 'down'); types that need sets of different tiles, or all values, do not count the pair (Leis, 12-26).
    // Switch: SCORED_SPECIAL_PAIR_COUNTS (false = the pair is left out of every such type again).
    const scoredMode = SCORED_SPECIAL_PAIR_COUNTS && !h.specialsFree && specSlotsOf(spec).every((sl) => sl.specials === 'allow') && pairDirection(h) === 'down';
    for (const g of groups) if (g.size === 2) for (const t of g.tiles) if (!scoredMode) v[t]--;
    groups = groups.filter((g) => g.size !== 2);
  }
  // The Specials set (4 different specials) is ignored by every whole-hand condition, unless this type disallows specials.
  if (groups.some((g) => g.size >= 4 && isSpecialsSet(g)) && specialsSetWaved(specSlotsOf(spec), h)) {
    v = [...v];
    const keep: GroupType[] = [];
    for (const g of groups) if (isSpecialsSet(g)) { for (const t of g.tiles) v[t]--; } else keep.push(g);
    groups = keep;
  }
  if (h.specialsFree) {
    v = [...v];
    for (const g of groups) if (isSpecialTriple(g)) for (const t of g.tiles) v[t]--;
  }
  if (h.family) {
    for (let i = 0; i < TYPES.length; i++) if (v[i] > 0 && !tileInFamily(i, h.family)) return false;
  }
  if (!wholePropsHold(v, h)) return false;
  if (h.jackpot) {
    // The real jackpot rule decides (shared/jackpot.ts). The identity versions count a hand when SOME identity makes it a win (the best identity), so their odds are an upper bound.
    if (!jackpotFits(h.jackpot, groupsIn.map((g) => g.tiles.map((t) => TYPES[t].key as string)))) return false;
  }
  if (h.specialsRepresented && specialsRepMissing(h.specialsRepresented, groupsIn).length) return false;
  if (h.allSpecials && NEUTRAL_SPECIALS) return false;
  if (h.allSpecials) {
    const have = new Set<number>();
    for (const g of groupsIn) { if (h.allSpecialsOwn && isSpecialsSet(g)) continue; for (const t of g.tiles) if (TYPES[t].special) have.add(t); }
    for (let i = 0; i < TYPES.length; i++) if (TYPES[i].special && !have.has(i)) return false;
    if (h.allSpecials === 'notPair' && groups.some((g) => g.size === 2 && g.tiles.some((t) => TYPES[t].special))) return false;
  }
  let pure = 0;
  const specialKinds = new Set<number>();
  for (const g of groups) {
    const quadTriple = g.size === 4 && g.tiles.every((t) => t === g.tiles[0]);
    if (g.kind === 'pure_triple' || quadTriple) {
      if (TYPES[g.tiles[0]].special && (g.anySpecial || quadTriple)) specialKinds.add(g.tiles[0]);
      else pure++;
    }
  }
  if (pure < h.pureMin || pure > h.pureMax) return false;
  if (specialKinds.size < h.specialTriplesMin) return false;
  if (h.distinctSets && new Set(groups.map((g) => g.key)).size !== groups.length) return false;
  // "Must Be an Existing Tile": the tiles of every group of a flagged size (1 or 2 tiles) are also in one of the hand's sets of 3 or 4.
  const mustSizes = new Set(specSlotsOf(spec).filter((sl) => sl.mustExist && slotSize(sl) <= 2).map((sl) => slotSize(sl)));
  if (mustSizes.size > 0) {
    const inSets = new Set<number>();
    for (const g of groupsIn) if (g.size >= 3) for (const t of g.tiles) inSets.add(t);
    for (const g of groupsIn) if (mustSizes.has(g.size) && g.tiles.some((t) => !inSets.has(t))) return false;
  }
  if (h.noRepeats) {
    // The two identical tiles of a pair are allowed; every other tile (and the pair's tile too) may appear only once in the hand.
    const seenT = new Set<number>();
    for (const g of groups) for (const t of g.size === 2 ? g.tiles.slice(0, 1) : g.tiles) {
      if (h.specialsFree && isSpecialTriple(g)) break; // specials are ignored: a group of special tiles may repeat
      if (seenT.has(t)) return false;
      seenT.add(t);
    }
  }
  if (h.repeatSets && h.repeatSets > 1) {
    const cnt = new Map<string, number>();
    let best = 0;
    for (const g of groups) {
      if (g.size < 3) continue;
      const n = (cnt.get(g.key) ?? 0) + 1;
      cnt.set(g.key, n);
      if (n > best) best = n;
    }
    if (best < h.repeatSets) return false;
  }
  if (sharedNeed(h) > 0) {
    const sets = groups.filter((g) => g.size >= 3 && !(h.specialsFree && isSpecialTriple(g)));
    if (sets.length > 0 && sharedCount(sets) < sharedNeed(h)) return false;
  }
  if (matchLevelProblem(h, groups)) return false;
  if (h.rainbow && h.rainbow.min > 0) {
    const props = h.rainbow.prop === 'any' ? PROPS : [h.rainbow.prop];
    let okAny = false;
    for (const p of props) {
      const vals = new Set<string>();
      for (const g of groups) {
        if (g.size !== 3 || g.anySpecial) continue;
        const first = propVal(TYPES[g.tiles[0]], p);
        if (g.tiles.every((t) => propVal(TYPES[t], p) === first)) vals.add(first);
      }
      if (vals.size >= h.rainbow.min) { okAny = true; break; }
    }
    if (!okAny) return false;
  }
  return true;
}

/**
 * Exact count of qualifying hands. A hand (tile multiset) counts once even if it can be split
 * into qualifying groups in more than one way: each hand is counted only at its lexicographically
 * smallest qualifying split, so no memory is needed for de-duplication.
 * `onProgress` is called with a 0..1 fraction.
 */
export function runConstructor(
  specIn: ConstructorSpec,
  deck: DeckSpec,
  onProgress?: (f: number) => void,
  opts: { maxExamples?: number; allDiff?: boolean; dealSize?: number; balance?: Record<string, number>; studyId?: string } = {}
): ConstructorResult {
  const spec = quadsOn(normHand(specIn));
  useSpecMix(spec);
  const TY = TYPES;
  const NT = TY.length;
  const maxExamples = opts.maxExamples ?? 8;
  const allDiff = Boolean(opts.allDiff);
  const dealSize = opts.dealSize ?? 12;
  const VAL_ID = valIds();
  const lists = slotLists(spec, deck);
  const m = spec.uniform ? spec.numSets : Math.min(spec.numSets, spec.slots.length);
  const tileCount = specTileCount(spec);
  const caps = TY.map((_t, i) => copiesOf(i, deck));
  const v = new Array(NT).fill(0);
  const v3 = new Array(NT).fill(0); // tiles inside groups of 3 (the scored sets)
  const chosen: GroupType[] = [];
  const chosenPos: number[] = [];
  let enumerated = 0;
  let truncated = false;
  const estimate = Math.max(1, estimateEnumeration(spec, deck));
  const handRuleIsDefault =
    PROPS.every((p) => (spec.hand.props[p] ?? 'any') === 'any') &&
    spec.hand.pureMin <= 0 &&
    spec.hand.pureMax >= m &&
    spec.hand.specialTriplesMin <= 0 &&
    !spec.hand.distinctSets &&
    !spec.hand.noRepeats &&
    !spec.hand.rainbow &&
    !sharedNeed(spec.hand) &&
    !spec.hand.matchTypes &&
    !spec.hand.matchValues &&
    !(spec.hand.repeatSets && spec.hand.repeatSets > 1) &&
    !spec.hand.family &&
    !spec.hand.allSpecials &&
    !spec.hand.specialsRepresented &&
    !spec.hand.jackpot &&
    !spec.slots.some((sl) => sl.mustExist);
  let curLists = lists;
  const listFor = (depth: number) => (spec.uniform ? curLists[0] : curLists[depth]);
  const maxMult = Math.max(1, ...caps);
  const ways1 = TY.map((_t, i) =>
    Array.from({ length: Math.max(12, maxMult) }, (_x, k) => Number(binom(caps[i], k + 1)))
  );

  // Accumulators (number partial sums flushed into BigInt to stay exact)
  let partial = 0;
  let waysBig = 0n;
  let combos = 0;
  let interC = 0;
  let interPartial = 0;
  let interBig = 0n;
  const byTiles = new Map<number, bigint>(); // quads as triples: hands of different sizes, each judged against hands of its own size
  const patterns = new Map<string, { combos: number; partial: number; big: bigint }>();
  const pointsMap = new Map<number, { combos: number; partial: number; big: bigint }>();
  const pointsCache = new Map<number, number>();
  const examplesRaw: GroupType[][] = [];
  let exampleStride = 1;
  let bestVariety = -1;
  let bestDiverse: GroupType[] | null = null;
  // Examples with special sets (the hand type allows specials) and, when specials are free, ones where a special
  // triple breaks the rules it would have to follow if specials counted.
  const slotsArr = spec.uniform ? [spec.slots[0]] : spec.slots.slice(0, m);
  const allowSpecials = Boolean(spec.hand.specialsFree) || slotsArr.some((sl) => slotSize(sl) === 3 && sl.specials !== 'exclude');
  const specNoFree: ConstructorSpec = { ...spec, hand: { ...spec.hand, specialsFree: false } };
  const specialRaw: GroupType[][] = [];
  let specialStride = 1;
  let specialSeen = 0;
  let bestSpecialVariety = -1;
  let bestSpecial: GroupType[] | null = null;
  let bestContraVariety = -1;
  let bestContra: GroupType[] | null = null;
  const varietyOf = (): number => {
    // Specials only count against an example (they would look like part of the rule) unless the rule needs them.
    let types = 0;
    let vals = 0;
    let specials = 0;
    for (const p of PROPS) {
      let seen = 0;
      for (let i = 0; i < NT; i++) {
        if (!v[i] || TY[i].special) continue;
        seen |= 1 << VAL_ID[p][i];
      }
      for (let b = seen; b; b &= b - 1) vals++;
    }
    for (let i = 0; i < NT; i++) {
      if (!v[i]) continue;
      types++;
      if (TY[i].special) specials++;
    }
    return vals * 1000 + types * 10 - specials * 5000;
  };

  const scratchC: number[] = [0, 0, 0, 0, 0, 0];
  const scratchSeen: number[] = [];
  const pointsOfChosen = (): number => {
    // Everything the pattern bonuses depend on, packed into one number for caching.
    let cust = 0;
    let sig = 0;
    const c = scratchC;
    c.fill(0);
    let spKinds = 0;
    let spTriples = 0;
    const seenSpecial = scratchSeen;
    seenSpecial.length = 0;
    for (const g of chosen) {
      cust += g.cust;
      if (g.kind === undefined) continue;
      if (g.kind === 'pure_triple' && g.anySpecial) {
        spTriples++;
        if (!seenSpecial.includes(g.tiles[0])) {
          seenSpecial.push(g.tiles[0]);
          spKinds++;
        }
        continue;
      }
      c[g.kind === 'pure_triple' ? 0 : g.kind === 'set_3same' ? 5 : g.kind === 'set_2same' ? 1 : g.kind === 'set_1same' ? 2 : 3]++;
    }
    for (const x of c) sig = sig * 16 + x;
    sig = (sig * 16 + spKinds) * 16 + spTriples;
    for (const p of PROPS) {
      let seen = 0;
      let n = 0;
      for (let i = 0; i < NT; i++) {
        if (!v3[i] || !tileHas(TY[i], p)) continue;
        const bit = 1 << VAL_ID[p][i];
        if (!(seen & bit)) {
          seen |= bit;
          n++;
        }
      }
      sig = sig * 16 + n;
    }
    const hit = pointsCache.get(sig);
    if (hit !== undefined) return hit + cust;
    const kinds = chosen.filter((g) => g.kind !== undefined).map((g) => g.kind!);
    const groups = chosen.filter((g) => g.kind !== undefined).map((g) => g.tiles);
    const pts = scoreKinds(kinds, groups, allDiff).total;
    pointsCache.set(sig, pts);
    return pts + cust;
  };

  const contains = (g: GroupType) => {
    for (let k = 0; k < g.uniq.length; k++) if (v[g.uniq[k]] < g.mult[k]) return false;
    return true;
  };
  const take = (g: GroupType, d: number) => {
    for (const ti of g.tiles) v[ti] -= d;
  };

  // Is `chosen` the smallest qualifying split of the current hand? Explore only smaller tuples.
  const alt: GroupType[] = [];
  const smallerExists = (depth: number, startPos: number, prefixEqual: boolean): boolean => {
    if (depth === m) {
      if (prefixEqual) return false; // reached `chosen` itself
      return handRuleIsDefault || handOk(vFull, alt, spec);
    }
    const list = listFor(depth);
    const limit = prefixEqual ? chosenPos[depth] : list.length - 1;
    for (let pos = spec.uniform ? startPos : 0; pos <= limit; pos++) {
      const g = list[pos];
      if (!contains(g)) continue;
      take(g, 1);
      alt.push(g);
      const found = smallerExists(depth + 1, pos, prefixEqual && pos === chosenPos[depth]);
      alt.pop();
      take(g, -1);
      if (found) return true;
    }
    return false;
  };
  let vFull: number[] = v;
  // Examples must be hands this type is actually paid for: one that is paid under a more specific / higher type is no example of it.
  const ownRule = opts.studyId ? (ACTIVE_SCORING.customHandRules ?? []).find((r) => r.conId === opts.studyId && r.points) : undefined;
  let exCache: boolean | null = null;
  const exOk = (): boolean => {
    if (!ownRule) return true;
    if (exCache === null) {
      exCache = (scoreTileGroups(chosen.map((g) => g.tiles.map((t) => TY[t].key)), allDiff).paidTypes ?? []).includes(opts.studyId!);
    }
    return exCache;
  };
  let variant: { accepts: (vv: number[]) => boolean } | null = null;

  const record = () => {
    enumerated++;
    if ((enumerated & 0x3ffff) === 0 && onProgress) onProgress(Math.min(1, enumerated / estimate));
    if (CFG_ONE_PROP && !onePropertyHolds(v)) return;
    if (!handRuleIsDefault && !handOk(v, chosen, spec)) return;
    if (variant && !variant.accepts(v)) return;
    vFull = [...v];
    const isDup = smallerExists(0, 0, true);
    if (isDup) return;
    let w = 1;
    for (let i = 0; i < NT; i++) if (v[i]) w *= ways1[i][v[i] - 1];
    combos++;
    if (spec.hand.sevenPairs) {
      // Hands that are also a seven-pairs hand (every tile count even) were already counted: remembered so they are not counted twice.
      let tl = 0;
      for (const g of chosen) tl += g.size;
      let even = tl === tileCount;
      for (let i = 0; even && i < NT; i++) if (v[i] % 2 !== 0) even = false;
      if (even) {
        interC++;
        interPartial += w;
        if (interPartial > 4e15) { interBig += BigInt(interPartial); interPartial = 0; }
      }
    }
    if (spec.hand.quadsAsTriples) {
      let tl = 0;
      for (const g of chosen) tl += g.size;
      byTiles.set(tl, (byTiles.get(tl) ?? 0n) + BigInt(w));
    }
    partial += w;
    if (partial > 4e15) {
      waysBig += BigInt(partial);
      partial = 0;
    }
    const pattern = chosen
      .map(groupShort)
      .sort()
      .join(' + ');
    let pe = patterns.get(pattern);
    if (!pe) {
      pe = { combos: 0, partial: 0, big: 0n };
      patterns.set(pattern, pe);
    }
    pe.combos++;
    pe.partial += w;
    if (pe.partial > 4e15) {
      pe.big += BigInt(pe.partial);
      pe.partial = 0;
    }
    const variety = varietyOf();
    exCache = null;
    if (variety > bestVariety && exOk()) {
      bestVariety = variety;
      bestDiverse = [...chosen];
    }
    if (allowSpecials && chosen.some((g) => g.anySpecial) && exOk()) {
      if (variety > bestSpecialVariety) {
        bestSpecialVariety = variety;
        bestSpecial = [...chosen];
      }
      if (spec.hand.specialsFree && variety > bestContraVariety) {
        const contra =
          chosen.some((g) => isSpecialTriple(g) && !slotsArr.some((sl) => groupMatchesSlot(g, sl))) ||
          (!handRuleIsDefault && !handOk(v, chosen, specNoFree));
        if (contra) {
          bestContraVariety = variety;
          bestContra = [...chosen];
        }
      }
      if (specialSeen++ % specialStride === 0) {
        specialRaw.push([...chosen]);
        if (specialRaw.length >= 24) {
          for (let i = specialRaw.length - 1; i >= 0; i -= 2) specialRaw.splice(i, 1);
          specialStride *= 2;
        }
      }
    }
    const pts = pointsOfChosen();
    let pp = pointsMap.get(pts);
    if (!pp) {
      pp = { combos: 0, partial: 0, big: 0n };
      pointsMap.set(pts, pp);
    }
    pp.combos++;
    pp.partial += w;
    if (pp.partial > 4e15) {
      pp.big += BigInt(pp.partial);
      pp.partial = 0;
    }
    if (combos % exampleStride === 0 && exOk()) {
      examplesRaw.push([...chosen]);
      if (examplesRaw.length >= maxExamples * 24) {
        // keep every other one so examples stay spread across the whole result
        for (let i = examplesRaw.length - 1; i >= 0; i -= 2) examplesRaw.splice(i, 1);
        exampleStride *= 2;
      }
    }
  };

  // Whole-hand "one value / two values" conditions can only get harder as groups are added (a hand never loses a value),
  // so a half-built hand that already has too many values of enough properties can't finish as a qualifying hand: skip all its completions.
  const pruneProps: Array<{ p: PropName; max: number }> = [];
  // (not with "Pairs count" off: these shortcuts look at every tile of the half-built hand, the pair included)
  if (!handRuleIsDefault && spec.hand.pairsCount !== false && !spec.hand.specialsSet) {
    for (const p of PROPS) {
      const mode = spec.hand.props[p] ?? 'any';
      if (mode === 'single') pruneProps.push({ p, max: 1 });
      else if (mode === 'two' || mode === 'max_two') pruneProps.push({ p, max: 2 });
    }
  }
  const checkedAll = PROPS.filter((p) => (spec.hand.props[p] ?? 'any') !== 'any').length;
  const needAll = checkedAll === 0 ? 0 : spec.hand.propsMin !== undefined ? Math.min(spec.hand.propsMin, checkedAll) : spec.hand.propsOr ? 1 : checkedAll;
  const vsp = new Array(NT).fill(0); // tiles inside special triples chosen so far (left out when specials are free)
  const stillPossible = (): boolean => {
    if (pruneProps.length === 0) return true;
    let dead = 0;
    for (const { p, max } of pruneProps) {
      let seen = 0;
      let none = false;
      for (let i = 0; i < NT; i++) {
        const c = spec.hand.specialsFree ? v[i] - vsp[i] : v[i];
        if (c <= 0) continue;
        if (p === 'fill' && TY[i].special && TY[i].fillWild) continue;
        if (tileHas(TY[i], p)) seen |= 1 << VAL_ID[p][i];
        else none = true;
      }
      let n = none ? 2 : 0;
      for (let b = seen; b; b &= b - 1) n++;
      if (n > max) dead++;
    }
    return checkedAll - dead >= needAll;
  };

  const rec = (depth: number, start: number) => {
    if (truncated) return;
    if (depth === m) {
      record();
      return;
    }
    const list = listFor(depth);
    for (let pos = spec.uniform ? start : 0; pos < list.length; pos++) {
      const g = list[pos];
      let ok = true;
      for (const ti of g.tiles) {
        v[ti]++;
        if (v[ti] > caps[ti]) ok = false;
      }
      if (g.size === 3) for (const ti of g.tiles) v3[ti]++;
      const spT = isSpecialTriple(g);
      if (spT) for (const ti of g.tiles) vsp[ti]++;
      if (ok && depth + 1 < m && !stillPossible()) ok = false;
      if (ok) {
        chosen.push(g);
        chosenPos.push(pos);
        rec(depth + 1, pos);
        chosen.pop();
        chosenPos.pop();
      }
      if (g.size === 3) for (const ti of g.tiles) v3[ti]--;
      if (spT) for (const ti of g.tiles) vsp[ti]--;
      for (const ti of g.tiles) v[ti]--;
      if (enumerated > MAX_ENUMERATION) {
        truncated = true;
        return;
      }
    }
  };
  // Exact counting for whole-hand "one / two values" conditions: instead of walking every group combination of the whole deck,
  // pick which property is the one that qualifies and which values it may take, keep only groups made of those values, and
  // count each hand once, under the first qualifying property and its exact set of values.
  const lim = PROPS.filter((p) => ['single', 'two', 'max_two'].includes(spec.hand.props[p] ?? 'any'));
  const sizeOf = (mode: HandPropMode, n: number): number[] => (mode === 'single' ? [1] : mode === 'two' ? [2] : n >= 2 ? [1, 2] : [1]);
  const variants: Array<{ p: PropName; S: Set<string> }> = [];
  const everyLimited = PROPS.every((p) => (spec.hand.props[p] ?? 'any') === 'any' || lim.includes(p));
  if (!handRuleIsDefault && spec.hand.pairsCount !== false && !spec.hand.specialsSet && lim.length > 0 && everyLimited && (spec.hand.propsOr || spec.hand.propsMin !== undefined)) {
    for (const p of lim) {
      const mode = spec.hand.props[p] as HandPropMode;
      const vals = [...new Set(TY.filter((t) => !t.special && tileHas(t, p)).map((t) => propVal(t, p)))];
      for (const k of sizeOf(mode, vals.length)) {
        const pick = (from: number, left: number, acc: string[]) => {
          if (left === 0) variants.push({ p, S: new Set(acc) });
          else for (let i = from; i < vals.length; i++) pick(i + 1, left - 1, [...acc, vals[i]]);
        };
        pick(0, k, []);
      }
    }
  }
  // Every property condition must hold ("one / two values" of every checked property): pick the exact set of values each property takes, keep only
  // groups made of those values and count each hand under its own sets, so very rare types are counted exactly instead of walking the whole deck.
  const andVariants: Array<Array<{ p: PropName; S: Set<string> }>> = [];
  if (!handRuleIsDefault && spec.hand.pairsCount !== false && !spec.hand.specialsSet && lim.length > 0 && everyLimited && !(spec.hand.propsOr || spec.hand.propsMin !== undefined)) {
    const perProp = lim.map((p) => {
      const mode = spec.hand.props[p] as HandPropMode;
      const vals = [...new Set(TY.filter((t) => !t.special && tileHas(t, p)).map((t) => propVal(t, p)))];
      const sets: Array<{ p: PropName; S: Set<string> }> = [];
      for (const k of sizeOf(mode, vals.length)) {
        const pick = (from: number, left: number, acc: string[]) => {
          if (left === 0) sets.push({ p, S: new Set(acc) });
          else for (let i = from; i < vals.length; i++) pick(i + 1, left - 1, [...acc, vals[i]]);
        };
        pick(0, k, []);
      }
      return sets;
    });
    if (perProp.every((l) => l.length > 0) && perProp.reduce((a, l) => a * l.length, 1) <= 5000) {
      const cross = (i: number, acc: Array<{ p: PropName; S: Set<string> }>) => {
        if (i === perProp.length) andVariants.push(acc);
        else for (const o of perProp[i]) cross(i + 1, [...acc, o]);
      };
      cross(0, []);
    }
  }
  if (m > 0 && lists.every((l) => l.length > 0)) {
    if (andVariants.length > 0) {
      for (const vr of andVariants) {
        if (truncated) break;
        const allow = (ti: number): boolean => {
          const t = TY[ti];
          return vr.every(({ p, S }) => (p === 'fill' && t.special && t.fillWild) || (tileHas(t, p) && S.has(propVal(t, p))));
        };
        curLists = lists.map((l) => l.filter((g) => (spec.hand.specialsFree && isSpecialTriple(g)) || g.tiles.every(allow)));
        variant = {
          accepts: (vv: number[]) => {
            let ve = vv;
            if (spec.hand.specialsFree) {
              ve = [...vv];
              for (const g of chosen) if (isSpecialTriple(g)) for (const t of g.tiles) ve[t]--;
            }
            for (const { p, S } of vr) {
              if (!propPass(spec.hand.props[p] as HandPropMode, p, ve)) return false;
              const have = new Set<string>();
              for (let i = 0; i < NT; i++) if (ve[i] > 0 && tileHas(TY[i], p)) have.add(propVal(TY[i], p));
              if (have.size !== S.size || ![...have].every((x) => S.has(x))) return false;
            }
            return true;
          },
        };
        if (curLists.every((l) => l.length > 0)) rec(0, 0);
      }
      curLists = lists;
      variant = null;
    } else if (variants.length === 0) rec(0, 0);
    else {
      for (const vr of variants) {
        if (truncated) break;
        const allow = (ti: number): boolean => {
          const t = TY[ti];
          if (vr.p === 'fill' && t.special && t.fillWild) return true;
          return tileHas(t, vr.p) && vr.S.has(propVal(t, vr.p));
        };
        curLists = lists.map((l) => l.filter((g) => (spec.hand.specialsFree && isSpecialTriple(g)) || g.tiles.every(allow)));
        const order = lim;
        variant = {
          accepts: (vv: number[]) => {
            // The hand must be counted here only if this is the first property that passes, with exactly this set of values.
            let ve = vv;
            if (spec.hand.specialsFree) {
              ve = [...vv];
              for (const g of chosen) if (isSpecialTriple(g)) for (const t of g.tiles) ve[t]--;
            }
            for (const p of order) {
              if (!propPass(spec.hand.props[p] as HandPropMode, p, ve)) continue;
              if (p !== vr.p) return false;
              const have = new Set<string>();
              for (let i = 0; i < NT; i++) if (ve[i] > 0 && tileHas(TY[i], p)) have.add(propVal(TY[i], p));
              return have.size === vr.S.size && [...have].every((x) => vr.S.has(x));
            }
            return false;
          },
        };
        if (curLists.every((l) => l.length > 0)) rec(0, 0);
      }
      curLists = lists;
      variant = null;
    }
  }

  // Seven-pairs hands (nothing but identical pairs) that also qualify for this type: counted once, after the hands made of its groups.
  if (spec.hand.sevenPairs && !truncated && combos >= 0) {
    const slotsUsed = spec.uniform ? Array.from({ length: m }, () => spec.slots[0]) : spec.slots.slice(0, m);
    const noSp = disallowsSpecials(slotsUsed);
    const nPairs = tileCount / 2;
    const pairG = TY.map((_t, i) => makeGroup([i, i]));
    const hB = { ...spec.hand, pairsCount: true };
    const specB = { ...spec, hand: hB };
    const maxPairs = TY.map((t, i) => (noSp && t.special ? 0 : Math.floor(caps[i] / 2)));
    const suffix = new Array(NT + 1).fill(0);
    for (let i = NT - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + maxPairs[i];
    const vB = new Array(NT).fill(0);
    const pickedT: number[] = [];
    const condP = PROPS.filter((p) => (hB.props[p] ?? 'any') !== 'any');
    const needB = condP.length === 0 ? 0 : hB.propsMin !== undefined ? Math.min(hB.propsMin, condP.length) : hB.propsOr ? 1 : condP.length;
    const maxVals = (p: PropName) => { const md = hB.props[p] ?? 'any'; return md === 'single' ? 1 : md === 'two' || md === 'max_two' ? 2 : 99; };
    let bC = 0;
    let bPartial = 0;
    let bBig = 0n;
    const alive = (): boolean => {
      // A half-built hand with too many values of enough properties can never come back (values only get added).
      let dead = 0;
      for (const p of condP) {
        const lim = maxVals(p);
        if (lim >= 99) continue;
        const vals = new Set<string>();
        let none = false;
        for (const t of pickedT) {
          if (hB.specialsFree && TY[t].special) continue;
          if (p === 'fill' && TY[t].special && TY[t].fillWild) continue;
          if (tileHas(TY[t], p)) vals.add(propVal(TY[t], p));
          else none = true;
        }
        if (vals.size + (none ? 2 : 0) > lim) dead++;
      }
      return condP.length - dead >= needB;
    };
    const rec = (i: number, left: number, w: number): void => {
      if (left === 0) {
        const groups: GroupType[] = [];
        for (const t of pickedT) for (let k = 0; k < vB[t] / 2; k++) groups.push(pairG[t]);
        if (handOk(vB, groups, specB)) {
          bC++;
          bPartial += w;
          if (bPartial > 4e15) { bBig += BigInt(bPartial); bPartial = 0; }
        }
        return;
      }
      if (i >= NT || suffix[i] < left) return;
      for (let c = Math.min(maxPairs[i], left); c >= 0; c--) {
        if (c > 0) {
          vB[i] = 2 * c;
          pickedT.push(i);
          if (!alive()) { pickedT.pop(); vB[i] = 0; continue; }
          rec(i + 1, left - c, w * Number(binom(caps[i], 2 * c)));
          pickedT.pop();
          vB[i] = 0;
        } else rec(i + 1, left, w);
      }
    };
    rec(0, nPairs, 1);
    const extraC = bC - interC;
    const extraW = bBig + BigInt(bPartial) - (interBig + BigInt(interPartial));
    if (extraC > 0) {
      combos += extraC;
      waysBig += extraW;
      if (spec.hand.quadsAsTriples) byTiles.set(tileCount, (byTiles.get(tileCount) ?? 0n) + extraW);
      patterns.set('Seven pairs', { combos: extraC, partial: 0, big: extraW });
      const p0 = pointsMap.get(0) ?? { combos: 0, partial: 0, big: 0n };
      p0.combos += extraC;
      p0.big += extraW;
      pointsMap.set(0, p0);
    }
  }

  const ways = waysBig + BigInt(partial);
  const total = binom(deckSize(deck), tileCount);

  const tally: Record<string, number> = { ...(opts.balance ?? {}) };
  const pick = balancedPick(examplesRaw, maxExamples, tally);
  // When specials are allowed, at least 3 of the listed examples hold a special set: interleave them with the plain ones.
  const plain = pick.filter((g) => !g.some((x) => x.anySpecial));
  const spread = balancedPick(specialRaw, 3, tally);
  const mixed: GroupType[][] = [];
  if (spread.length > 0) {
    const rest = pick.filter((g) => g.some((x) => x.anySpecial) && !spread.includes(g));
    for (let i = 0; i < Math.max(plain.length, spread.length); i++) {
      if (i < plain.length) mixed.push(plain[i]);
      if (i < spread.length) mixed.push(spread[i]);
    }
    mixed.push(...rest);
  }
  const finalPick = spread.length > 0 ? mixed : pick;
  const examples: TileTypeKey[][][] = finalPick
    .slice(0, maxExamples)
    .map((gs) => gs.map((g) => g.tiles.map((ti) => TY[ti].key)));

  let expectedInDeal: number | undefined;
  let inDealAtLeastOne: ConstructorResult['inDealAtLeastOne'];
  if (m === 1) {
    // Linearity of expectation over every qualifying group (exact).
    let e = 0;
    for (const g of lists[0]) {
      v.fill(0);
      for (const ti of g.tiles) v[ti]++;
      if (!handRuleIsDefault && !handOk(v, [g], spec)) continue;
      e += oddsContainedInDeal(g.tiles.map((ti) => TY[ti].key), dealSize, deck).p;
    }
    expectedInDeal = e;
    inDealAtLeastOne = estimateAtLeastOne(lists[0], deck, dealSize, (g) => {
      v.fill(0);
      for (const ti of g.tiles) v[ti]++;
      return handRuleIsDefault || handOk(v, [g], spec);
    });
  }

  let points: ConstructorResult['points'] = null;
  if (combos > 0) {
    const rows = [...pointsMap.entries()]
      .map(([pts, x]) => ({ points: pts, combos: x.combos, p: ratio(x.big + BigInt(x.partial), total), w: x.big + BigInt(x.partial) }))
      .sort((a, b) => a.points - b.points);
    const denom = rows.reduce((s, r) => s + r.w, 0n);
    points = {
      min: rows[0].points,
      max: rows[rows.length - 1].points,
      mean: rows.reduce((s, r) => s + r.points * ratio(r.w, denom), 0),
      byPoints: rows.map((r) => ({ points: r.points, combos: r.combos, p: r.p, share: ratio(r.w, denom) })),
    };
  }

  onProgress?.(1);
  return {
    combos,
    ways,
    total,
    p: spec.hand.quadsAsTriples && byTiles.size > 0 ? [...byTiles.entries()].reduce((s, [t, wy]) => s + ratio(wy, binom(deckSize(deck), t)), 0) : ratio(ways, total),
    tiles: tileCount,
    expectedInDeal,
    inDealAtLeastOne,
    setTypesPerSlot: lists.map((l) => l.length),
    examples,
    exChecked: !!ownRule,
    diverseExample: (() => {
      const main = (spec.hand.specialsFree ? bestContra ?? bestSpecial : bestSpecial) ?? bestDiverse;
      return main ? (main as GroupType[]).map((g) => g.tiles.map((ti) => TY[ti].key)) : undefined;
    })(),
    byKindPattern: [...patterns.entries()]
      .map(([label, x]) => ({ label, combos: x.combos, p: ratio(x.big + BigInt(x.partial), total) }))
      .sort((a, b) => b.p - a.p),
    points,
    truncated,
    enumerated,
  };
}

/** Is this group of 3 tile types a set under the active deck? Returns its kind and a readable label. */
export function classifyTriple(keys: string[], allDiff: boolean): { kind: MauveSetKind; label: string } | null {
  if (keys.length !== 3) return null;
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((i) => i === undefined)) return null;
  const g = makeGroup(ix);
  const kind = setKindOf(g);
  if (!kind) return null;
  if (kind === 'set_0same' && !allDiff) return null;
  if (kind === ('custom' as MauveSetKind)) return { kind, label: customMakerOf(g)?.name || 'Custom set' };
  const base = kind === 'pure_triple' ? (g.anySpecial ? 'Triple' : 'Triple') : kind === 'set_0same' ? 'All-different set' : `${kind.replace(/\D/g, '')}-match set`;
  return { kind, label: g.seq ? `${base} (sequence)` : base };
}

let JACKPOT_ID_SET: Set<string> | null = null;
/** Do these 12 tile types form the jackpot hand (set-free balanced 9 + Clover, Moon, Sun)? */
export function isJackpotTypeKeys(keys: string[]): boolean {
  if (keys.length !== 12) return false;
  if (!JACKPOT_ID_SET || JACKPOT_VERSION !== ACTIVE_CONFIG_REF) {
    JACKPOT_VERSION = ACTIVE_CONFIG_REF;
    const sp = jackpotSpecialIdx();
    JACKPOT_ID_SET = new Set(jackpotPatterns().map((pat) => [...pat, ...sp].map((i) => TYPES[i].key).sort().join('+')));
  }
  return JACKPOT_ID_SET.has([...keys].sort().join('+'));
}
let JACKPOT_VERSION: DeckConfig | null = null;

/** Chance a random deal of `dealSize` tiles contains at least one of the groups (fixed-seed Monte Carlo, so the number is stable). */
function estimateAtLeastOne(groups: GroupType[], deck: DeckSpec, dealSize: number, accept: (g: GroupType) => boolean): { p: number; se: number; trials: number } {
  const NTY = TYPES.length;
  const keys = new Set<number>();
  let size = 0;
  for (const g of groups) {
    if (!accept(g)) continue;
    size = g.size;
    let k = 0;
    for (const t of g.tiles) k = k * NTY + t;
    keys.add(k);
  }
  const trials = 100_000;
  if (keys.size === 0 || size === 0) return { p: 0, se: 0, trials };
  const bag: number[] = [];
  for (let i = 0; i < NTY; i++) for (let c = 0; c < copiesOf(i, deck); c++) bag.push(i);
  if (bag.length < dealSize) return { p: 0, se: 0, trials };
  let seed = 123456789;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const hand = new Array<number>(dealSize);
  let hits = 0;
  const combos = (start: number, depth: number, acc: number): boolean => {
    if (depth === size) return keys.has(acc);
    for (let i = start; i < dealSize; i++) if (combos(i + 1, depth + 1, acc * NTY + hand[i])) return true;
    return false;
  };
  for (let n = 0; n < trials; n++) {
    for (let i = 0; i < dealSize; i++) {
      const j = i + Math.floor(rnd() * (bag.length - i));
      const tmp = bag[i];
      bag[i] = bag[j];
      bag[j] = tmp;
      hand[i] = bag[i];
    }
    hand.sort((a, b) => a - b);
    if (combos(0, 0, 0)) hits++;
  }
  const p = hits / trials;
  return { p, se: Math.sqrt((p * (1 - p)) / trials), trials };
}

/**
 * Estimate of the dealt-hand odds of a hand type by sampling random deals (for types too big to count exactly).
 * Each sampled hand is checked exactly: it counts when some split into the type's groups meets its whole-hand rules.
 * Returns the share of deals that qualify and its standard error; null when the type needs a hand size other than the deal.
 */
/** Checks whole dealt hands (tile counts) against a hand type: true when some split into the type's groups meets its whole-hand rules. `v` is the hand's counts (fill it, then call check). */
export function makeDealCheck(specIn: ConstructorSpec, deck: DeckSpec, dealSize: number): { v: number[]; pool: number[]; check: () => boolean; hand: HandRule; pairSlotsOk: boolean; slowSearch: () => boolean; fastSearch: () => boolean } | null {
  let spec = specIn;
  spec = quadsOn(spec);
  useSpecMix(spec);
  const NT = TYPES.length;
  const m = spec.uniform ? spec.numSets : Math.min(spec.numSets, spec.slots.length);
  if (specTileCount(spec) !== dealSize || m <= 0) return null;
  const lists = slotLists(spec, deck);
  if (lists.some((l) => l.length === 0)) return null;
  const pool: number[] = [];
  for (let i = 0; i < NT; i++) for (let k = 0; k < copiesOf(i, deck); k++) pool.push(i);
  const h = spec.hand;
  const conds = PROPS.filter((p) => (h.props[p] ?? 'any') !== 'any');
  const need = conds.length === 0 ? 0 : h.propsMin !== undefined ? Math.min(h.propsMin, conds.length) : h.propsOr ? 1 : conds.length;
  const v = new Array(NT).fill(0);
  const vSnap = new Array(NT).fill(0);
  // Cheap pre-check of the whole-hand conditions (specials are ignored when they are free, since their triples will be left out).
  const pre = (): boolean => {
    if (conds.length === 0 || h.pairsCount === false || h.specialsSet) return true;
    let passed = 0;
    for (const p of conds) {
      const mode = h.props[p] ?? 'any';
      const vals = new Set<string>();
      let none = false;
      for (let i = 0; i < NT; i++) {
        if (!v[i]) continue;
        if (TYPES[i].special && h.specialsFree && v[i] >= 3) continue; // three or more of a special: a Triple of them leaves the whole-hand check
        if (p === 'fill' && TYPES[i].special && TYPES[i].fillWild) continue;
        if (tileHas(TYPES[i], p)) vals.add(propVal(TYPES[i], p));
        else none = true;
      }
      const n = vals.size + (none ? 2 : 0);
      const ok = mode === 'single' ? n === 1 : mode === 'two' ? n === 2 : mode === 'max_two' ? n <= 2 : mode === 'three' ? n >= 3 : mode === 'four' ? n >= 4 : mode === 'not_single' ? n !== 1 : true;
      if (ok) passed++;
    }
    return passed >= need;
  };
  const chosen: GroupType[] = [];
  const pairSlots = spec.uniform ? Array.from({ length: m }, () => spec.slots[0]) : spec.slots.slice(0, m);
  const pairsDealOk = (): boolean => {
    const groups: GroupType[] = [];
    for (let i = 0; i < NT; i++) {
      if (vSnap[i] % 2 !== 0) return false;
      if (vSnap[i] > 0 && TYPES[i].special && disallowsSpecials(pairSlots)) return false;
      for (let k = 0; k < vSnap[i] / 2; k++) groups.push(makeGroup([i, i]));
    }
    return handOk(vSnap, groups, { ...spec, hand: { ...h, pairsCount: true } });
  };
  const contains = (g: GroupType) => {
    for (let k = 0; k < g.uniq.length; k++) if (v[g.uniq[k]] < g.mult[k]) return false;
    return true;
  };
  const search = (depth: number, start: number): boolean => {
    if (depth === m) return handOk(vSnap, chosen, spec);
    const list = spec.uniform ? lists[0] : lists[depth];
    for (let pos = spec.uniform ? start : 0; pos < list.length; pos++) {
      const g = list[pos];
      if (!contains(g)) continue;
      for (const t of g.tiles) v[t]--;
      chosen.push(g);
      const found = search(depth + 1, pos);
      chosen.pop();
      for (const t of g.tiles) v[t]++;
      if (found) return true;
    }
    return false;
  };
  // Faster split search: always place the lowest tile still unplaced, trying only groups that start with it (and one slot per kind of slot).
  const slotKeys = Array.from({ length: m }, (_x, d) => (spec.uniform ? 'u' : JSON.stringify(spec.slots[d])));
  const classOf: number[] = [];
  const classKeys: string[] = [];
  for (let d = 0; d < m; d++) {
    let c = classKeys.indexOf(slotKeys[d]);
    if (c < 0) { c = classKeys.length; classKeys.push(slotKeys[d]); }
    classOf.push(c);
  }
  const nCls = classKeys.length;
  const clsLeft = new Array(nCls).fill(0);
  const clsByMin: GroupType[][][] = [];
  for (let c = 0; c < nCls; c++) {
    const d = classOf.indexOf(c);
    clsLeft[c] = classOf.filter((x) => x === c).length;
    const byMin: GroupType[][] = Array.from({ length: NT }, () => []);
    for (const g of spec.uniform ? lists[0] : lists[d]) {
      let mn = NT;
      for (const t of g.uniq) if (t < mn) mn = t;
      byMin[mn].push(g);
    }
    clsByMin.push(byMin);
  }
  const clsLeft0 = clsLeft.slice();
  const fastSearch = (): boolean => {
    for (let c = 0; c < nCls; c++) clsLeft[c] = clsLeft0[c];
    chosen.length = 0;
    const go = (placed: number): boolean => {
      if (placed === m) return handOk(vSnap, chosen, spec);
      let t = 0;
      while (t < NT && v[t] === 0) t++;
      if (t >= NT) return false;
      for (let c = 0; c < nCls; c++) {
        if (clsLeft[c] === 0) continue;
        const list = clsByMin[c][t];
        for (let k = 0; k < list.length; k++) {
          const g = list[k];
          if (!contains(g)) continue;
          for (const x of g.tiles) v[x]--;
          chosen.push(g);
          clsLeft[c]--;
          const found = go(placed + 1);
          clsLeft[c]++;
          chosen.pop();
          for (const x of g.tiles) v[x]++;
          if (found) return true;
        }
      }
      return false;
    };
    const ok = go(0);
    return ok;
  };
  const check = (): boolean => {
    if (CFG_ONE_PROP && !onePropertyHolds(v)) return false;
    if (!pre()) {
      if (h.sevenPairs) {
        let even = true;
        for (let i = 0; i < NT; i++) if (v[i] % 2 !== 0) { even = false; break; }
        if (even) {
          for (let i = 0; i < NT; i++) vSnap[i] = v[i];
          if (pairsDealOk()) return true;
        }
      }
      return false;
    }
    for (let i = 0; i < NT; i++) vSnap[i] = v[i];
    if (fastSearch()) return true;
    return Boolean(h.sevenPairs && pairsDealOk()); // a hand of identical pairs counts too (see sevenPairsApply)
  };
  return { v, pool, check, hand: h, pairSlotsOk: true, slowSearch: () => { for (let i = 0; i < NT; i++) vSnap[i] = v[i]; return search(0, 0); }, fastSearch: () => { for (let i = 0; i < NT; i++) vSnap[i] = v[i]; return fastSearch(); } };
}

export function estimateByDeals(
  spec: ConstructorSpec,
  deck: DeckSpec,
  dealSize: number,
  samples: number,
  seed = 12345,
  limits: { maxMs?: number; onProgress?: (f: number) => void } = {}
): { p: number; se: number; hits: number; samples: number } | null {
  const dc = makeDealCheck(spec, deck, dealSize);
  if (!dc) return null;
  const { v, pool, check } = dc;
  const NT = TYPES.length;
  let rng = seed >>> 0;
  const rnd = () => {
    rng = (rng + 0x6d2b79f5) >>> 0;
    let t = rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const idx = pool.slice();
  let hits = 0;
  let done = samples;
  const t0 = Date.now();
  for (let s = 0; s < samples; s++) {
    if ((s & 2047) === 0 && s > 0) {
      limits.onProgress?.(s / samples);
      if (limits.maxMs && Date.now() - t0 > limits.maxMs) {
        done = s;
        break;
      }
    }
    v.fill(0);
    for (let k = 0; k < dealSize; k++) {
      const j = k + Math.floor(rnd() * (idx.length - k));
      const tmp = idx[k];
      idx[k] = idx[j];
      idx[j] = tmp;
      v[idx[k]]++;
    }
    if (check()) hits++;
  }
  const p = hits / done;
  return { p, se: Math.sqrt(Math.max(p * (1 - p), 1e-30) / done), hits, samples: done };
}

/**
 * Exact odds of a hand type by walking every possible hand (how many of each tile) instead of every way to group it: each distinct hand is checked once
 * (some split into the type's groups meets its whole-hand rules) and weighted by the number of draws that give it. Half-built hands that already hold too
 * many values of enough properties (one / two values conditions) are skipped, so rare types stay small. Returns null when it needs more than `maxMs`
 * or `maxLeaves` hands, or when the type needs a hand size other than the deal.
 */
export function countDealsExact(
  spec: ConstructorSpec,
  deck: DeckSpec,
  dealSize: number,
  limits: { maxMs?: number; maxLeaves?: number; onProgress?: (f: number) => void } = {}
): { ways: bigint; total: bigint; p: number; hands: number; leaves: number } | null {
  const dc = makeDealCheck(spec, deck, dealSize);
  if (!dc) return null;
  const { v, check, hand: h } = dc;
  const NT = TYPES.length;
  const specQ = quadsOn(spec);
  const mQ = specQ.uniform ? specQ.numSets : Math.min(specQ.numSets, specQ.slots.length);
  const noSp = disallowsSpecials(specQ.uniform ? Array.from({ length: mQ }, () => specQ.slots[0]) : specQ.slots.slice(0, mQ));
  const caps = TYPES.map((t, i) => (noSp && t.special ? 0 : h.family && !t.special && !tileInFamily(i, h.family) ? 0 : copiesOf(i, deck)));
  // How many copies of a tile a hand can hold: sums of what the groups the type allows take of it (a pure-triples hand never holds one single copy).
  const lists = slotLists(specQ, deck);
  const allowedCount: boolean[][] = TYPES.map((_t, i) => {
    const mults = new Set<number>();
    for (const l of lists) for (const g of l) for (let k = 0; k < g.uniq.length; k++) if (g.uniq[k] === i) mults.add(g.mult[k]);
    const ok = new Array<boolean>(caps[i] + 1).fill(false);
    ok[0] = true;
    let layer = new Set<number>([0]);
    for (let step = 0; step < Math.max(1, mQ); step++) {
      const nxt = new Set<number>(layer);
      for (const c of layer) for (const mu of mults) if (c + mu <= caps[i]) nxt.add(c + mu);
      layer = nxt;
    }
    for (const c of layer) ok[c] = true;
    if (h.sevenPairs) for (let c = 0; c <= caps[i]; c += 2) ok[c] = true;
    if (h.specialsFree || h.specialsSet) if (TYPES[i].special) ok.fill(true);
    return ok;
  });
  // Non-special tile types first, specials last, so a special's count is final when the half-built hand is judged.
  const order = [...Array(NT).keys()].sort((a, b) => Number(TYPES[a].special) - Number(TYPES[b].special) || a - b);
  const suffix = new Array(NT + 1).fill(0);
  for (let k = NT - 1; k >= 0; k--) suffix[k] = suffix[k + 1] + caps[order[k]];
  const conds = PROPS.filter((q) => (h.props[q] ?? 'any') !== 'any');
  const need = conds.length === 0 ? 0 : h.propsMin !== undefined ? Math.min(h.propsMin, conds.length) : h.propsOr ? 1 : conds.length;
  const maxOf = (q: PropName): number => {
    const md = h.props[q] ?? 'any';
    return md === 'single' ? 1 : md === 'two' || md === 'max_two' ? 2 : 99;
  };
  const canPrune = conds.length > 0 && h.pairsCount !== false;
  const alive = (): boolean => {
    if (!canPrune) return true;
    let dead = 0;
    for (const q of conds) {
      const lim = maxOf(q);
      if (lim >= 99) continue;
      const vals = new Set<string>();
      let none = false;
      for (let i = 0; i < NT; i++) {
        if (!v[i]) continue;
        if (TYPES[i].special && ((h.specialsFree && v[i] >= 3) || h.specialsSet)) continue; // free triples and the Specials set leave the whole-hand count
        if (q === 'fill' && TYPES[i].special && TYPES[i].fillWild) continue;
        if (tileHas(TYPES[i], q)) vals.add(propVal(TYPES[i], q));
        else none = true;
      }
      if (vals.size + (none ? 2 : 0) > lim) dead++;
    }
    return conds.length - dead >= need;
  };
  // A special that is still short of a free triple could reach one later only within its own type, whose count is final here, so judging after each type is exact.
  let total = 0n;
  const ways1 = TYPES.map((_t, i) => Array.from({ length: caps[i] + 1 }, (_x, k) => Number(binom(caps[i], k))));
  let partial = 0;
  let big = 0n;
  let hands = 0;
  let leaves = 0;
  let stop = false;
  const t0 = Date.now();
  const rec = (k: number, left: number, w: number): void => {
    if (stop) return;
    if (left === 0) {
      leaves++;
      if ((leaves & 0x3fff) === 0) {
        if ((limits.maxMs && Date.now() - t0 > limits.maxMs) || (limits.maxLeaves && leaves > limits.maxLeaves)) { stop = true; return; }
        limits.onProgress?.(Math.min(0.99, (Date.now() - t0) / (limits.maxMs ?? 60_000)));
      }
      if (check()) {
        hands++;
        partial += w;
        if (partial > 4e15) { big += BigInt(partial); partial = 0; }
      }
      return;
    }
    if (k >= NT || suffix[k] < left) return;
    const t = order[k];
    const hi = Math.min(caps[t], left);
    for (let c = 0; c <= hi; c++) {
      v[t] = c;
      if (!allowedCount[t][c]) continue;
      if (c > 0 && !alive()) {
        if (TYPES[t].special && h.specialsFree) continue; // three or more of a special become a free triple and leave the count
        break; // more of this type only adds values
      }
      rec(k + 1, left - c, w * ways1[t][c]);
      if (stop) break;
    }
    v[t] = 0;
  };
  rec(0, dealSize, 1);
  if (stop) return null;
  let tot = 1n;
  let poolN = 0;
  for (let i = 0; i < NT; i++) poolN += copiesOf(i, deck);
  // C(poolN, dealSize)
  for (let i = 0; i < dealSize; i++) tot = (tot * BigInt(poolN - i)) / BigInt(i + 1);
  total = tot;
  const ways = big + BigInt(partial);
  return { ways, total, p: Number(ways) / Number(total), hands, leaves };
}

const KIND_LABEL: Record<string, string> = { pure_triple: 'Triple', set_2same: '2 Property', set_1same: '1 Property', set_0same: 'All Properties Different', set_3same: 'Triple' };

/** Why a group does not fit a group rule (first reason found). */
function slotMismatch(g: GroupType, slot: SlotRule): string {
  if (g.size !== slotSize(slot)) return `it has ${g.size} tiles, the rule wants ${slotSize(slot)}`;
  const gk = g.kind ?? (g.size === 3 && PROPS.every((q) => g.rel[q] !== 'mixed') ? (g.shared >= PROPS.length ? 'pure_triple' : (`set_${g.shared}same` as MauveSetKind)) : undefined);
  if (g.size === 3 && gk && gk !== ('custom' as MauveSetKind) && !slot.kinds.includes(gk)) return `it is a ${KIND_LABEL[gk] ?? gk} set, the rule allows ${slot.kinds.map((k) => KIND_LABEL[k] ?? k).join(' / ')}`;
  if (slot.specials === 'exclude' && g.anySpecial) return 'it holds a special tile, which the rule leaves out';
  if (slot.specials === 'only' && !g.allSpecial) return 'it must be all specials';
  if (slot.specials === 'only' && !g.tiles.every((t) => tileInSlotGroups(t, slot))) return 'its specials must come from the special groups this rule names';
  if (slot.sharedCounts && slot.sharedCounts.length > 0 && !slot.sharedCounts.includes(g.shared)) return `it shares ${g.shared} properties, the rule wants ${slot.sharedCounts.join(' or ')}`;
  if (slot.sequence && !g.seq) return 'the numbers are not in sequence';
  for (const p of PROPS) {
    const r = propRule(slot, p);
    if (r.rel !== 'any' && g.rel[p] !== r.rel) return `${PROP_NAME[p] ?? p} must be ${r.rel === 'same' ? 'the same' : 'all different'}`;
    if (r.values.length > 0 && g.tiles.some((ti) => !r.values.includes(propVal(TYPES[ti], p)))) return `${PROP_NAME[p] ?? p} must be ${r.values.join(' / ')}`;
  }
  return 'it does not fit';
}

/**
 * True when a hand is a hand of this type by its rules alone (group count and sizes, group rules, whole-hand conditions), whether or not the type has points.
 * (explainHandMismatch also asks whether the hand is paid under the type; a type with no points or switched off is never paid, so that part is left out here.)
 */
/** A hand example is always a whole hand: every group of the type (sets and the pair), or seven pairs. Never one set or a hand missing its pair. */
export function isCompleteHand(spec: ConstructorSpec, groups: string[][]): boolean {
  if (groups.length === spec.numSets && groups.every((g) => g.length >= 2)) return true;
  // The Jackpot's 14th tile stands alone (1-tile group).
  if (spec.hand?.jackpot && groups.length === spec.numSets && groups.every((g) => g.length >= 1)) return true;
  // Seven pairs is a whole hand only for a type made of pairs alone (Nico). Other types count such hands in their odds but never show them as examples.
  return groups.length === 7 && groups.every((g) => g.length === 2) && spec.numSets >= 5 && isPairsOnlyType(spec);
}
/** Examples without the seven-pairs hands, unless the type is itself made of pairs (Nico). Nothing is deleted: callers only choose what to show. */
export function withoutSevenPairs<T extends string[][]>(spec: ConstructorSpec, examples: T[]): T[] {
  if (isPairsOnlyType(spec)) return examples;
  return examples.filter((e) => !(e.length >= 7 && e.every((g) => g.length === 2)));
}
/** A hand type made of pairs only (every group is a pair): seven pairs. */
export function isPairsOnlyType(spec: ConstructorSpec): boolean {
  const m = spec.uniform ? spec.numSets : Math.min(spec.numSets, spec.slots.length);
  const slots = spec.uniform ? Array.from({ length: m }, () => spec.slots[0]) : spec.slots.slice(0, m);
  return slots.length > 0 && slots.every((sl) => slotSize(sl) === 2);
}
export function handFitsType(spec: ConstructorSpec, groups: string[][]): boolean {
  // Jackpot types are judged by their own rule (shared/jackpot.ts), never by the set rules next to it.
  if (spec.hand?.jackpot) return jackpotFits(spec.hand.jackpot, groups);
  if (!isCompleteHand(spec, groups)) return false;
  const why = explainHandMismatch(spec, groups, '__no_such_type__');
  return why === null || why.startsWith('This hand fits the type');
}

/**
 * Why a hand someone built is not a hand of this hand type (null when it is one and is paid under it).
 * `studyId` is the hand type's id, used to see whether another type is paid instead.
 */
export function explainHandMismatch(specIn: ConstructorSpec, groupsIn: string[][], studyId: string): string | null {
  const spec = quadsOn(normHand(specIn));
  useSpecMix(spec);
  const groups = groupsIn.filter((g) => g.length > 0);
  if (groups.some((g) => g.some((k) => TYPE_INDEX[k] === undefined))) return 'The hand holds a tile that is not in this deck.';
  const gts = groups.map((g) => kindedGroup(g.map((k) => TYPE_INDEX[k])));
  const m = spec.uniform ? spec.numSets : Math.min(spec.numSets, spec.slots.length);
  const slots = spec.uniform ? Array.from({ length: m }, () => spec.slots[0]) : spec.slots.slice(0, m);
  const sizes = slots.map((s) => slotSize(s));
  const qt = true;
  if (gts.length !== m) return `This type needs ${m} groups (${sizes.join(' + ')} tiles); the example has ${gts.length} (${gts.map((g) => g.size).join(' + ')}).`;
  const fits = (g: GroupType, sl: SlotRule) =>
    (g.size === slotSize(sl) && groupMatchesSlot(g, sl)) ||
    (qt && g.size === 4 && slotSize(sl) === 3 && g.tiles.every((t) => t === g.tiles[0]) && groupMatchesSlot(makeGroup([g.tiles[0], g.tiles[0], g.tiles[0]]), sl));
  const free = spec.hand.specialsFree;
  // The Specials set (4 different specials) is ignored by every check here, unless this type disallows specials.
  const ssFree = specialsSetWaved(specSlotsOf(spec), spec.hand);
  const isFree = (g: GroupType): boolean => (free && isSpecialTriple(g)) || (ssFree && isSpecialsSet(g));
  const used = new Set<number>();
  const assign = (gi: number): boolean => {
    if (gi === gts.length) return true;
    if (isFree(gts[gi])) return assign(gi + 1); // a special triple stands in for any group
    for (let si = 0; si < slots.length; si++) {
      if (used.has(si) || !fits(gts[gi], slots[si])) continue;
      used.add(si);
      if (assign(gi + 1)) return true;
      used.delete(si);
    }
    return false;
  };
  if (!assign(0)) {
    // Name the first group that fits no group rule at all, else say the rules clash.
    for (let gi = 0; gi < gts.length; gi++) {
      if (isFree(gts[gi])) continue;
      if (slots.some((sl) => fits(gts[gi], sl))) continue;
      const same = slots.findIndex((sl) => slotSize(sl) === gts[gi].size);
      const why = same >= 0 ? slotMismatch(gts[gi], slots[same]) : `no group rule takes ${gts[gi].size} tiles`;
      return `Group ${gi + 1} (${groups[gi].length} tiles) fits no group rule: ${why}.`;
    }
    return 'The groups can not be matched one-to-one to this type\'s group rules (each rule takes one group).';
  }
  // Whole-hand conditions.
  const h = spec.hand;
  const wg0 = h.pairsCount === false ? gts.filter((g) => g.size !== 2) : gts; // "Pairs count" off: the pair is left out of every whole-hand condition
  const wg = ssFree ? wg0.filter((g) => !isSpecialsSet(g)) : wg0; // the Specials set is left out too
  const v = new Array<number>(TYPES.length).fill(0);
  for (const g of wg) if (!(free && isSpecialTriple(g))) for (const t of g.tiles) v[t]++;
  const notes: string[] = [];
  const conds = PROPS.filter((p) => (h.props[p] ?? 'any') !== 'any');
  let passed = 0;
  for (const p of conds) {
    const mode = h.props[p] as HandPropMode;
    if (propPass(mode, p, v)) passed++;
    else {
      const vals = new Set<string>();
      for (let i = 0; i < TYPES.length; i++) if (v[i] > 0 && tileHas(TYPES[i], p)) vals.add(propVal(TYPES[i], p));
      const want = mode === 'single' ? 'one value' : mode === 'two' ? 'exactly two values' : mode === 'max_two' ? 'at most two values' : mode === 'three' ? 'three or more values' : mode === 'four' ? 'four or more values' : 'more than one value';
      notes.push(`${(PROP_NAME[p] ?? p).toLowerCase()} has ${vals.size} value${vals.size === 1 ? '' : 's'} (wants ${want})`);
    }
  }
  if (conds.length > 0) {
    const need = h.propsMin !== undefined ? Math.min(h.propsMin, conds.length) : h.propsOr ? 1 : conds.length;
    if (passed < need) return `Whole hand: ${notes.join('; ')}${need < conds.length ? ` (at least ${need} of ${conds.length} must hold)` : ''}.`;
  }
  let pure = 0;
  const spKinds = new Set<number>();
  for (const g of wg) {
    const quadTriple = qt && g.size === 4 && g.tiles.every((t) => t === g.tiles[0]);
    if (g.kind === 'pure_triple' || quadTriple) {
      if (TYPES[g.tiles[0]].special && (g.anySpecial || quadTriple)) spKinds.add(g.tiles[0]);
      else pure++;
    }
  }
  if (pure < h.pureMin) return `Needs at least ${h.pureMin} triples; the hand has ${pure}.`;
  if (pure > h.pureMax) return `Needs at most ${h.pureMax} triples; the hand has ${pure}.`;
  if (spKinds.size < h.specialTriplesMin) return `Needs at least ${h.specialTriplesMin} special triples; the hand has ${spKinds.size}.`;
  if (h.distinctSets && new Set(wg.map((g) => g.key)).size !== wg.length) return 'No group may repeat; two groups are the same.';
  if (h.noRepeats) {
    const seenT = new Set<number>();
    for (const g of wg) for (const t of g.size === 2 ? g.tiles.slice(0, 1) : g.tiles) {
      if (h.specialsFree && isSpecialTriple(g)) break; // specials are ignored: a group of special tiles may repeat
      if (seenT.has(t)) return 'No tile may repeat (a pair is allowed, but its tile can not appear anywhere else).';
      seenT.add(t);
    }
  }
  if (sharedNeed(h) > 0) {
    const sets = wg.filter((g) => g.size >= 3 && !(h.specialsFree && isSpecialTriple(g)));
    const need = sharedNeed(h);
    if (sets.length > 0 && sharedCount(sets) < need) return need === 1 ? 'The sets do not all match on the same property.' : `The sets share ${sharedCount(sets)} matching ${sharedCount(sets) === 1 ? 'property' : 'properties'}; ${need} needed.`;
  }
  {
    const why = matchLevelProblem(h, wg);
    if (why) return why;
  }
  if (h.specialsRepresented) {
    const miss = specialsRepMissing(h.specialsRepresented, wg0);
    if (miss.length) return `Needs a Triple (or Quad${h.specialsRepresented.pairCounts ? ', or the pair' : ''}) of every special of the group; missing ${miss.length}.`;
  }
  if (h.allSpecials) {
    const have = new Set<number>();
    for (const g of wg0) { if (h.allSpecialsOwn && isSpecialsSet(g)) continue; for (const t of g.tiles) if (TYPES[t].special) have.add(t); }
    const miss = TYPES.map((t, i) => i).filter((i) => TYPES[i].special && !have.has(i));
    if (miss.length) return `Needs every special in the hand; missing ${miss.length}.`;
    if (h.allSpecials === 'notPair' && wg.some((g) => g.size === 2 && g.tiles.some((t) => TYPES[t].special))) return 'A special is the pair; this type wants none as the pair.';
  }
  if (h.family) {
    for (let i = 0; i < TYPES.length; i++) if (v[i] > 0 && !tileInFamily(i, h.family)) return `Not every shape is ${h.family === 'curved' ? 'a curve' : 'straight lines'}.`;
  }
  if (!handOk(v.map((_x, i) => gts.reduce((s, g) => s + g.tiles.filter((t) => t === i).length, 0)), gts, spec)) return 'The hand does not meet this type\'s whole-hand conditions.';
  // It is a hand of this type: is it paid under it?
  const hp = scoreTileGroups(groups, false);
  if ((hp.paidTypes ?? []).includes(studyId)) return null;
  const mine = (ACTIVE_SCORING.customHandRules ?? []).find((r) => r.conId === studyId);
  if (!mine || !mine.points) return 'This hand fits the type, but the type has no points set (or is switched off).';
  const others = (ACTIVE_SCORING.customHandRules ?? []).filter((r) => r.conId && (hp.paidTypes ?? []).includes(r.conId)).map((r) => r.name || 'Hand');
  return others.length
    ? `This hand fits the type, but a more specific type is paid instead: ${others.join(', ')}.`
    : 'This hand fits the type, but another type that always includes it is paid instead.';
}
