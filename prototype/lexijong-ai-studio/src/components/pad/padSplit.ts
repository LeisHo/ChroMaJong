/**
 * What a single hand can be made into: the best ways to cut its tiles into sets, also when the hand is not finished ("Best splits" panel), and
 * the sets and hand types one hand has or can still win ("Shared type" panel with one hand or set wired to it).
 *
 * A way uses every tile once: sets that can exist side by side under the deck's own rules, one identical pair, and the tiles left over.
 * Ways are ranked by the fewest tiles missing to a full hand, then by the points of the best hand type they can still become.
 * Everything is worked out once per hand and kept until its tiles or the deck change.
 */
import { activeScoring, classifyTriple, copiesOf, onePropertyWin, scoreTileGroups, slotSize } from '../../../shared/mauveProbability.ts';
import type { CustomHandRule } from '../../../shared/deckScoring.ts';
import { TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import { handTypesLeft } from '../../../shared/handTypesLeft.ts';
import { jackpotWin } from '../../../shared/jackpot.ts';
import { handInfo, isSpecialsSet, matchedSetTypes, pairsWin, setInfo, typesOf, type PadDeck } from './padDeck.ts';
import { nameOf, type TilesItem } from './padModel.ts';

interface TypePts { name: string; points: number }
export interface Way {
  /** The sets of this way, whatever their order: what a wire from its row holds on to. */
  key: string;
  /** Sets first, then the pair. */
  groups: string[][];
  left: string[];
  /** Tiles still needed for a full hand (0 = it is one). */
  missing: number;
  /** Points of the finished hand, or of the best hand type an unfinished one can still become. */
  points: number;
  /** Hand types it pays (finished) or can still become, most points first. */
  types: TypePts[];
}
const MAX_WAYS = 5;
const MAX_NODES = 200_000;

const sigOf = (groups: string[][]) => groups.map((g) => [...g].sort().join('+')).sort().join('|');
const same = (g: string[]) => g.every((k) => k === g[0]);
/** Is this group of 3 or 4 tiles a set in this deck? Four identical tiles and four different specials always are; other sets of 4 only when the deck has a set type for them. */
const isSet = (d: PadDeck, g: string[]) => (g.length === 3 ? !!classifyTriple(g, true) : same(g) || isSpecialsSet(g) || matchedSetTypes(d, g).length > 0);

/** Every different set that can be made from these tiles. */
function setsIn(d: PadDeck, tiles: string[]): string[][] {
  const t = [...tiles].sort(), n = t.length;
  const out = new Map<string, string[]>();
  const tryIt = (g: string[]) => { const s = g.join('+'); if (!out.has(s)) out.set(s, isSet(d, g) ? g : []); };
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) {
    tryIt([t[a], t[b], t[c]]);
    for (let e = c + 1; e < n; e++) tryIt([t[a], t[b], t[c], t[e]]);
  }
  return [...out.values()].filter((g) => g.length);
}

/** The fewest tiles that turn the loose tiles into `need` more sets, and into a pair when that is missing too. `spare` = the deck has another copy of that tile. */
function missingFor(near: string[][], left: string[], need: number, pair: boolean, spare: (k: string) => boolean): number {
  if (!need && !pair) return 0;
  let best = Infinity;
  const go = (from: number, rest: string[], open: number, cost: number) => {
    // What no almost finished set fills: a loose tile leaves two to find for a set and one for a pair.
    let c = cost, singles = rest.length;
    if (pair) { if (rest.some(spare)) { c += 1; singles--; } else c += 2; }
    for (let i = 0; i < open; i++) c += singles-- > 0 ? 2 : 3;
    best = Math.min(best, c);
    if (open) for (let i = from; i < near.length; i++) { const r = take(rest, near[i]); if (r) go(i, r, open - 1, cost + 1); }
  };
  go(0, left, need, 0);
  return best;
}
/** The tiles without these ones, or null when they are not all there. */
function take(tiles: string[], g: string[]): string[] | null {
  const r = [...tiles];
  for (const k of g) { const i = r.indexOf(k); if (i < 0) return null; r.splice(i, 1); }
  return r;
}

/** In a one-property deck a full hand has one color, one shape or one fill: can a hand type be made that way? */
function fitsTheme(r: CustomHandRule | undefined, prop: string): boolean {
  const big = r?.slots.filter((s) => slotSize(s) >= 3) ?? [];
  if (big.length && big.every((s) => (s.sharedCounts?.length === 1 && s.sharedCounts[0] === 0) || (s.kinds.length === 1 && s.kinds[0] === 'set_0same'))) return false;
  const h = r?.hand;
  if (!h) return true;
  const modes = h.props as Record<string, string | undefined>;
  const all = h.propsMin === undefined && !h.propsOr;
  return !(all && (modes[prop] === 'three' || modes[prop] === 'four')) && !(h.rainbow && prop === 'color');
}

/** The types an unfinished hand with these sets can still become, most points first. */
function typesLeft(groups: string[][], theme: string | null): TypePts[] {
  const rules = new Map((activeScoring().customHandRules ?? []).map((r) => [r.conId, r]));
  return handTypesLeft(groups, { minPoints: 0, allConcealed: true })
    .filter((t) => !rules.get(t.id)?.hand?.jackpot && (!theme || fitsTheme(rules.get(t.id), theme)))
    .map((t) => ({ name: t.name, points: Math.round(t.points) }));
}

function work(d: PadDeck, all: string[]): Way[] {
  const tiles = all.filter((k) => TYPE_INDEX[k] !== undefined);
  if (!tiles.length) return [];
  const sets = Math.floor(d.deck.dealSize / 3), wantPair = d.deck.dealSize % 3 === 2;
  const have = new Map<string, number>();
  for (const k of tiles) have.set(k, (have.get(k) ?? 0) + 1);
  const spare = (k: string) => copiesOf(TYPE_INDEX[k], d.deck.deck) > (have.get(k) ?? 0);
  const deckKeys = TYPES.map((t) => t.key).filter(spare);
  type Draft = { groups: string[][]; left: string[]; missing: number; theme: string | null };
  const drafts = new Map<string, Draft>();
  const add = (groups: string[][], theme: string | null, missing: (left: string[]) => number) => {
    if (!groups.length) return;
    const left = take(all, groups.flat())!;
    // Four identical tiles are one set of 4, which is always also a set of 3: only the better of the two ways is kept.
    const key = sigOf(groups.map((g) => (g.length === 4 && same(g) ? g.slice(0, 3) : g)));
    const m = missing(left), old = drafts.get(key);
    if (!old || m < old.missing || (m === old.missing && left.length < old.left.length)) drafts.set(key, { groups, left, missing: m, theme });
  };
  // One-property deck: one color, shape or fill at a time, with only the tiles that go with it.
  const themes: Array<[string | null, string[]]> = !onePropertyWin() ? [[null, tiles]] : d.props.flatMap((p) => {
    const plain = (k: string) => { const t = TYPES[TYPE_INDEX[k]]; return t.special ? null : String(t.props[p] ?? ''); };
    return [...new Set(tiles.map(plain))].filter((v): v is string => v !== null).map((v): [string, string[]] => [p, tiles.filter((k) => plain(k) === null || plain(k) === v)]);
  });
  const allPairs = pairsWin(d);
  for (const [theme, use] of themes) {
    const list = setsIn(d, use);
    const value = theme ? TYPES[TYPE_INDEX[use.find((k) => !TYPES[TYPE_INDEX[k]].special)!]].props[theme] : undefined;
    const goes = (k: string) => { const t = TYPES[TYPE_INDEX[k]]; return !theme || !!t.special || t.props[theme] === value; };
    const draw = deckKeys.filter(goes);
    // Loose tiles one tile short of a set.
    const near: string[][] = [];
    const u = [...use].sort(), seen = new Set<string>();
    const short = (g: string[]) => { const s = g.join('+'); if (!seen.has(s)) { seen.add(s); if (draw.some((k) => isSet(d, [...g, k]))) near.push(g); } };
    for (let a = 0; a < u.length; a++) for (let b = a + 1; b < u.length; b++) { short([u[a], u[b]]); for (let c = b + 1; c < u.length; c++) if (!same([u[a], u[b], u[c]])) short([u[a], u[b], u[c]]); }
    const done = (chosen: string[][], rest: string[]) => {
      const pairs = wantPair ? [...new Set(rest)].filter((k) => rest.indexOf(k) !== rest.lastIndexOf(k)) : [];
      const open = sets - chosen.length;
      for (const p of pairs.length ? pairs : [null]) {
        const r = p ? take(rest, [p, p])! : rest;
        add(p ? [...chosen, [p, p]] : [...chosen], theme, () => missingFor(near.filter((g) => take(r, g)), r, open, wantPair && !p, spare));
      }
    };
    let nodes = 0;
    const go = (from: number, chosen: string[][], rest: string[]) => {
      if (++nodes > MAX_NODES) return;
      let more = false;
      if (chosen.length < sets) for (let i = 0; i < list.length; i++) {
        const r = take(rest, list[i]);
        if (!r) continue;
        more = true; // a set that still fits is always made
        if (i >= from) go(i, [...chosen, list[i]], r);
      }
      if (!more) done(chosen, rest);
    };
    go(0, [], use);
    if (allPairs) {
      const twos: string[][] = [];
      for (const k of new Set(use)) for (let n = use.filter((x) => x === k).length; n >= 2 && twos.length * 2 < d.deck.dealSize; n -= 2) twos.push([k, k]);
      if (twos.length > 1) add(twos, theme, () => d.deck.dealSize / 2 - twos.length);
    }
  }
  const out: Way[] = [];
  // Jackpot hands are not made of the usual sets and pay a fixed amount.
  const S = activeScoring();
  for (const r of S.customHandRules ?? []) {
    const g = r.points && r.hand?.jackpot ? jackpotWin(tiles, [], r.hand.jackpot, null) : null;
    if (g && !out.length) { const points = S.maxPoints || r.points; out.push({ key: sigOf(g), groups: g, left: take(all, g.flat())!, missing: 0, points, types: [{ name: r.name || 'Jackpot', points }] }); }
  }
  // Closest first; the points are only worked out for as many as are needed.
  const by = [...drafts.values()].sort((a, b) => a.missing - b.missing);
  for (let i = 0; i < by.length && out.length < MAX_WAYS;) {
    const level: Array<Way & { now: number }> = [];
    for (const m = by[i].missing; i < by.length && by[i].missing === m; i++) {
      const { groups, left, missing, theme } = by[i];
      const full = missing === 0 ? handInfo(d, groups) : null;
      const types = full ? [...full.paid].sort((a, b) => b.points - a.points) : typesLeft(groups, theme);
      level.push({ key: sigOf(groups), groups, left, missing, types, points: full ? full.total : types[0]?.points ?? 0, now: scoreTileGroups(groups, true).total });
    }
    level.sort((a, b) => b.points - a.points || b.now - a.now || a.left.length - b.left.length || (a.key < b.key ? -1 : 1));
    out.push(...level.map(({ now: _now, ...w }) => w));
  }
  return out.slice(0, MAX_WAYS);
}

type Memo<T> = WeakMap<string[][], { d: PadDeck; left?: string[]; v: T }>;
function once<T>(memo: Memo<T>, d: PadDeck, i: TilesItem, make: () => T): T {
  const hit = memo.get(i.groups);
  if (hit && hit.d === d && hit.left === i.left) return hit.v;
  const v = make();
  memo.set(i.groups, { d, left: i.left, v });
  return v;
}
const WAYS: Memo<Way[]> = new WeakMap();
const tilesOf = (i: TilesItem) => [...i.groups.flat(), ...(i.left ?? [])];
/** The best ways to cut a hand into sets, at most five. */
export const waysOf = (d: PadDeck, i: TilesItem): Way[] => once(WAYS, d, i, () => work(d, tilesOf(i)));
export const wayKey = (id: string, w: Way) => `way:${id}:${w.key}`;
/** A way as a hand, for the panels its row is wired to. */
export const wayItem = (i: TilesItem, w: Way): TilesItem => ({ id: `${i.id}:${w.key}`, type: 'tiles', kind: 'hand', title: nameOf(i), name: `${nameOf(i)}, ${w.missing ? `${w.missing} missing` : 'full'}`, x: 0, y: 0, groups: w.groups, ...(w.left.length ? { left: w.left } : {}) });

export interface OneRow { key: string; text: string; points: number; /** The sets it is about (none for a hand type). */ sets: string[][] }
export interface One { full: boolean; missing: number; sets: OneRow[]; wins: OneRow[]; also: OneRow[] }
const ONE: Memo<One> = new WeakMap();
/** Everything one hand has: the sets its tiles can make by set type, and the hand types it wins (full) or can still win. For a set: the set types it meets. */
export const oneOf = (d: PadDeck, i: TilesItem): One => once(ONE, d, i, () => {
  const row = (t: TypePts): OneRow => ({ key: `one:${t.name}`, text: t.name, points: t.points, sets: [] });
  const uniq = (l: TypePts[]) => [...new Map(l.map((t) => [t.name, t])).values()].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  if (i.kind === 'set') return { full: true, missing: 0, sets: [], wins: uniq(typesOf(d, 'set', i.groups)).map(row), also: [] };
  const by = new Map<string, OneRow>();
  for (const g of setsIn(d, tilesOf(i).filter((k) => TYPE_INDEX[k] !== undefined))) {
    const s = setInfo(d, g), row = by.get(s.label);
    if (row) { row.sets.push(g); row.points = Math.max(row.points, s.points); } else by.set(s.label, { key: `one:set:${s.label}`, text: s.label, points: s.points, sets: [g] });
  }
  const ways = waysOf(d, i), missing = ways[0]?.missing ?? -1, full = ways.length > 0 && missing === 0;
  const near = ways.filter((w) => w.missing === missing);
  const wins = uniq((full ? near.slice(0, 1) : near).flatMap((w) => w.types));
  // A full hand can often be read in more than one way, and meets types that a better one replaces.
  const also = full ? uniq(near.flatMap((w) => [...w.types, ...typesOf(d, 'hand', w.groups)])).filter((t) => !wins.some((w) => w.name === t.name)) : [];
  return { full, missing, sets: [...by.values()].sort((a, b) => b.points - a.points || a.text.localeCompare(b.text)), wins: wins.map(row), also: also.map(row) };
});
/** What a row of the panel with one hand or set gives out: its sets, or for a type the hand or set itself. */
export function oneGives(d: PadDeck, i: TilesItem, key: string): TilesItem[] | null {
  const o = oneOf(d, i), r = [...o.sets, ...o.wins, ...o.also].find((x) => x.key === key);
  if (!r) return null;
  return r.sets.length ? r.sets.map((g) => setItem(i, r, g)) : [i];
}
/** The same object for the same set, so that nothing is worked out twice. */
const SETS = new WeakMap<string[], TilesItem>();
function setItem(i: TilesItem, r: OneRow, g: string[]): TilesItem {
  let s = SETS.get(g);
  if (!s) SETS.set(g, (s = { id: `${i.id}:${g.join('+')}`, type: 'tiles', kind: 'set', title: r.text, name: r.text, x: 0, y: 0, groups: [g] }));
  return s;
}
