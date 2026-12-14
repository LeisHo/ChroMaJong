/**
 * Exact combinatorics for the MauveJaune deck (no simulation).
 *
 * Deck: 27 standard types x copiesPerTile + 3 specials x specialCopies (120 tiles by default).
 * A dealt hand is an unordered draw without replacement, so the chance of a specific multiset
 * {type_i: k_i} in a K-tile draw is  prod C(c_i, k_i) / C(N, K).
 * Counting is done with BigInt so large hands stay exact; only the final ratio is a float.
 */
import type { TileTypeKey } from './mauveTypes.ts';
import { TYPES, TYPE_INDEX, PROPS, VALUE_OPTIONS, applyConfig, DEFAULT_CONFIG, CLASSIC_SPECIALS, type DeckConfig, type ModelTile } from './deckConfig.ts';
import { defaultScoring, patternBonusesGeneric, type CustomSetRule, type DeckScoring } from './deckScoring.ts';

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

/** Switch the engine to another deck (and its scoring). Cheap when nothing changed. */
export function activateDeck(cfg: DeckConfig, scoring: DeckScoring): void {
  if (cfg !== ACTIVE_CONFIG_REF) {
    ACTIVE_CONFIG_REF = cfg;
    applyConfig(cfg);
    SET_TYPES_CACHE = null;
    SET_GROUPS = null;
    JACKPOT_PATTERNS = null;
    VAL_ID_CACHE = null;
  }
  if (scoring !== ACTIVE_SCORING) {
    const oldSig = customSetSignature(ACTIVE_SCORING);
    ACTIVE_SCORING = scoring;
    SET_GROUPS = null; // groups cache their custom-rule points
    if (oldSig !== customSetSignature(scoring)) SET_TYPES_CACHE = null; // custom rules can make new kinds of sets
  }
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

/** Set kind from how many properties the three tiles share: all = Pure Triple, otherwise set_<n>same. */
export function kindOfShared(shared: number): MauveSetKind {
  return shared >= PROPS.length ? 'pure_triple' : `set_${shared}same`;
}

export interface SetType {
  /** Type indices, sorted (repeats for Pure Triples). */
  tiles: [number, number, number];
  kind: MauveSetKind;
  special: boolean;
  /** Per property: 'same' or 'diff'. */
  rel: Record<PropName, 'same' | 'diff'>;
}

function propVal(t: TileTypeMeta, p: PropName): string {
  return t.props[p] ?? '';
}

/** Every 3-tile set in the deck (Pure Triples, then sets sharing N properties, then all-different). */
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
        for (const p of PROPS) {
          const [x, y, z] = ts.map((t) => propVal(t, p));
          if (x === y && y === z) {
            rel[p] = 'same';
            same++;
          } else if (x !== y && y !== z && x !== z) rel[p] = 'diff';
          else ok = false;
        }
        if (!ok) continue;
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
  props: Record<PropName, PropRule>;
  /** Numbers must run in sequence (1-2-3, 3-4-5, ...). Needs the Number property. */
  sequence?: boolean;
  /**
   * Allowed numbers of properties that are the same across the whole group (0-3). Empty = any.
   * For a pair: 3 = identical pair, 2 = share two properties, and so on.
   */
  sharedCounts?: number[];
}

export type HandPropMode = 'any' | 'single' | 'two' | 'three' | 'not_single';

export interface HandRule {
  props: Record<PropName, HandPropMode>;
  /** Min / max number of Pure Triples in the hand. */
  pureMin: number;
  pureMax: number;
  /** Min number of special Pure Triples. */
  specialTriplesMin: number;
  /** Every group in the hand must be different. */
  distinctSets: boolean;
}

export interface ConstructorSpec {
  /** Number of groups (named numSets for saved studies made before groups could differ in size). */
  numSets: number;
  /** true: one rule (and size) for every group. false: one rule per group (slots), in any order. */
  uniform: boolean;
  slots: SlotRule[];
  hand: HandRule;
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
    specials: 'allow',
    props: { color: defaultPropRule(), count: defaultPropRule(), shape: defaultPropRule(), fill: defaultPropRule() },
    sequence: false,
    sharedCounts: [],
  };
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

function makeGroup(tiles: number[], kind?: MauveSetKind): GroupType {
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

export function groupMatchesSlot(g: GroupType, slot: SlotRule): boolean {
  if (g.size === 3 && g.kind && g.kind !== ('custom' as MauveSetKind) && !slot.kinds.includes(g.kind)) return false;
  if (slot.specials === 'exclude' && g.anySpecial) return false;
  if (slot.specials === 'only' && !g.allSpecial) return false;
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
  if (size === 3) return setGroups().filter((g) => groupFitsDeck(g, deck) && groupMatchesSlot(g, slot));
  // Candidate tile types first (values / specials filters), then multisets of `size` of them.
  const cand: number[] = [];
  for (let i = 0; i < TYPES.length; i++) {
    if (copiesOf(i, deck) < 1) continue;
    if (slot.sequence && TYPES[i].special) continue;
    if (slot.specials === 'exclude' && TYPES[i].special) continue;
    if (slot.specials === 'only' && !TYPES[i].special) continue;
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
}

/**
 * Points for any combination of tile groups: only groups of 3 that are valid sets are scored,
 * and the hand patterns (all 1-match, single color, ...) are measured over those sets.
 * Pass `allDiff` to treat all-different triples as sets.
 */
export function scoreTileGroups(groups: TileTypeKey[][], allDiff = false): HandPoints {
  const kinds: MauveSetKind[] = [];
  const idxGroups: number[][] = [];
  let custom = 0;
  const customLabels: Array<{ label: string; points: number }> = [];
  for (const g of groups) {
    const ix = g.map((k) => TYPE_INDEX[k]);
    if (ix.length === 0 || ix.some((i) => i === undefined)) continue;
    const gt = makeGroup(ix);
    if (gt.cust) custom += gt.cust;
    for (const r of ACTIVE_SCORING.customSetRules) {
      if (r.points && slotSize(r.slot) === gt.size && groupMatchesSlot(gt, r.slot)) customLabels.push({ label: r.name || 'Custom rule', points: r.points });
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
  for (const hr of ACTIVE_SCORING.customHandRules ?? []) {
    if (!hr.points || hr.slots.length === 0) continue;
    const gts = groups.map((g) => g.map((k) => TYPE_INDEX[k])).filter((ix) => ix.length > 0 && ix.every((i) => i !== undefined)).map((ix) => makeGroup(ix));
    const used = new Set<number>();
    const fit = (si: number): boolean => {
      if (si === hr.slots.length) return true;
      const sl = hr.slots[si];
      for (let gi = 0; gi < gts.length; gi++) {
        if (used.has(gi) || gts[gi].size !== slotSize(sl) || !groupMatchesSlot(gts[gi], sl)) continue;
        used.add(gi);
        if (fit(si + 1)) return true;
        used.delete(gi);
      }
      return false;
    };
    let ok = fit(0);
    if (ok && hr.conId) {
      const v = new Array<number>(TYPES.length).fill(0);
      for (const g of gts) for (const t of g.tiles) v[t]++;
      ok = gts.length === hr.slots.length && !!hr.hand && handOk(v, gts, { numSets: hr.slots.length, uniform: false, slots: hr.slots, hand: hr.hand });
    }
    if (ok) {
      customLabels.push({ label: hr.name || 'Hand rule', points: hr.points });
      custom += hr.points;
    }
  }
  if (customLabels.length === 0) return base;
  return { ...base, bonuses: [...base.bonuses, ...customLabels], total: base.total + custom };
}

/** The first custom rule that turns this group of 3 into a set of its own kind. */
function customMakerOf(g: GroupType): CustomSetRule | undefined {
  return ACTIVE_SCORING.customSetRules.find((r) => r.makesSet && slotSize(r.slot) === 3 && groupMatchesSlot(g, r.slot));
}
function setKindOf(g: GroupType): MauveSetKind | null {
  if (g.size !== 3) return null;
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
    distinct[p] = new Set(idxGroups.flat().filter((i) => p === 'color' || !TYPES[i].special).map((i) => propVal(TYPES[i], p))).size;
  }
  const bonuses = patternBonusesGeneric({ kinds: stdKinds, specialTripleKinds: specialKinds.size, distinct }, allDiff, S, PROPS);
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
  /** Candidate group types per slot (after slot filters). */
  setTypesPerSlot: number[];
  /** A few qualifying combinations to show, as type keys grouped by group. */
  examples: TileTypeKey[][][];
  /** The qualifying hand with the most variety (distinct values and tile types), so free properties look free. */
  diverseExample?: TileTypeKey[][];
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

export const MAX_ENUMERATION = 25_000_000;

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

function slotLists(spec: ConstructorSpec, deck: DeckSpec): GroupType[][] {
  const slots = spec.uniform ? [spec.slots[0]] : spec.slots.slice(0, spec.numSets);
  return slots.map((slot) => generateGroups(slot, deck));
}

function handOk(v: number[], groups: GroupType[], spec: ConstructorSpec): boolean {
  const h = spec.hand;
  for (const p of PROPS) {
    const mode = h.props[p] ?? 'any';
    if (mode === 'any') continue;
    const vals = new Set<string>();
    for (let i = 0; i < TYPES.length; i++) if (v[i] && (p === 'color' || !TYPES[i].special)) vals.add(propVal(TYPES[i], p));
    const n = vals.size;
    if (mode === 'single' && n !== 1) return false;
    if (mode === 'two' && n !== 2) return false;
    if (mode === 'three' && n < 3) return false;
    if (mode === 'not_single' && n === 1) return false;
  }
  let pure = 0;
  const specialKinds = new Set<number>();
  for (const g of groups) {
    if (g.kind === 'pure_triple') {
      if (g.anySpecial) specialKinds.add(g.tiles[0]);
      else pure++;
    }
  }
  if (pure < h.pureMin || pure > h.pureMax) return false;
  if (specialKinds.size < h.specialTriplesMin) return false;
  if (h.distinctSets && new Set(groups.map((g) => g.key)).size !== groups.length) return false;
  return true;
}

/**
 * Exact count of qualifying hands. A hand (tile multiset) counts once even if it can be split
 * into qualifying groups in more than one way: each hand is counted only at its lexicographically
 * smallest qualifying split, so no memory is needed for de-duplication.
 * `onProgress` is called with a 0..1 fraction.
 */
export function runConstructor(
  spec: ConstructorSpec,
  deck: DeckSpec,
  onProgress?: (f: number) => void,
  opts: { maxExamples?: number; allDiff?: boolean; dealSize?: number } = {}
): ConstructorResult {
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
    !spec.hand.distinctSets;
  const listFor = (depth: number) => (spec.uniform ? lists[0] : lists[depth]);
  const maxMult = Math.max(1, ...caps);
  const ways1 = TY.map((_t, i) =>
    Array.from({ length: Math.max(12, maxMult) }, (_x, k) => Number(binom(caps[i], k + 1)))
  );

  // Accumulators (number partial sums flushed into BigInt to stay exact)
  let partial = 0;
  let waysBig = 0n;
  let combos = 0;
  const patterns = new Map<string, { combos: number; partial: number; big: bigint }>();
  const pointsMap = new Map<number, { combos: number; partial: number; big: bigint }>();
  const pointsCache = new Map<number, number>();
  const examplesRaw: GroupType[][] = [];
  let exampleStride = 1;
  let bestVariety = -1;
  let bestDiverse: GroupType[] | null = null;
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
        if (!v3[i] || (p !== 'color' && TY[i].special)) continue;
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

  const record = () => {
    enumerated++;
    if ((enumerated & 0x3ffff) === 0 && onProgress) onProgress(Math.min(1, enumerated / estimate));
    if (!handRuleIsDefault && !handOk(v, chosen, spec)) return;
    vFull = [...v];
    const isDup = smallerExists(0, 0, true);
    if (isDup) return;
    let w = 1;
    for (let i = 0; i < NT; i++) if (v[i]) w *= ways1[i][v[i] - 1];
    combos++;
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
    if (variety > bestVariety) {
      bestVariety = variety;
      bestDiverse = [...chosen];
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
    if (combos % exampleStride === 0) {
      examplesRaw.push([...chosen]);
      if (examplesRaw.length >= maxExamples * 4) {
        // keep every other one so examples stay spread across the whole result
        for (let i = examplesRaw.length - 1; i >= 0; i -= 2) examplesRaw.splice(i, 1);
        exampleStride *= 2;
      }
    }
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
      if (ok) {
        chosen.push(g);
        chosenPos.push(pos);
        rec(depth + 1, pos);
        chosen.pop();
        chosenPos.pop();
      }
      if (g.size === 3) for (const ti of g.tiles) v3[ti]--;
      for (const ti of g.tiles) v[ti]--;
      if (enumerated > MAX_ENUMERATION) {
        truncated = true;
        return;
      }
    }
  };
  if (m > 0 && lists.every((l) => l.length > 0)) rec(0, 0);

  const ways = waysBig + BigInt(partial);
  const total = binom(deckSize(deck), tileCount);

  const pick = examplesRaw.filter((_e, i) => i % Math.max(1, Math.floor(examplesRaw.length / maxExamples)) === 0);
  const examples: TileTypeKey[][][] = pick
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
    p: ratio(ways, total),
    tiles: tileCount,
    expectedInDeal,
    inDealAtLeastOne,
    setTypesPerSlot: lists.map((l) => l.length),
    examples,
    diverseExample: bestDiverse ? (bestDiverse as GroupType[]).map((g) => g.tiles.map((ti) => TY[ti].key)) : undefined,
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
  const base = kind === 'pure_triple' ? (g.anySpecial ? 'Special Pure Triple' : 'Pure Triple') : kind === 'set_0same' ? 'All-different set' : `${kind.replace(/\D/g, '')}-match set`;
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
