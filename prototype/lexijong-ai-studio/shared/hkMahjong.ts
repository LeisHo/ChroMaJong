/**
 * Real Hong Kong Mahjong, played with the game's own engine (deck mode, see deckGame.ts).
 *
 * Nothing here is editable and nothing is in the Set Sketcher: a fixed deck of the 144 standard tiles (34 types x 4, plus 8 flowers and
 * seasons), the sets of the real game (Chow = 3 in a row of one suit, claimable only from the player before you; Pung = 3 identical;
 * Kong = 4 identical), a pair, flowers set aside with a replacement draw, seat and prevailing wind, dealer rotation, and the Hong Kong
 * "faan" counting with the usual payment table. The tile pictures are in public/mahjong (see CREDITS.txt there).
 *
 * Not in (our pick): concealed-pung and kong faan, last-tile bonuses, seven pairs, dealer doubling.
 */
import { SYMBOL_LABEL, TYPES, type DeckConfig, type SpecialDef } from './deckConfig.ts';
import { defaultScoring, type DeckScoring } from './deckScoring.ts';
import type { DeckGameDef } from './deckGame.ts';
import type { DeckSpec } from './mauveProbability.ts';
import type { MauveSetKind, MauveTile, TileTypeKey } from './mauveTypes.ts';

/** Faan needed to win: the usual rule at a table. The one place to change it. */
export const HK_MIN_FAAN = 3;
/** The limit: no hand is worth more faan than this. */
export const HK_LIMIT = 10;
/** Common Hong Kong payment table ("half-limit 10"): what a hand of this many faan is worth. */
const HK_TABLE: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 8, 4: 16, 5: 24, 6: 32, 7: 48, 8: 64, 9: 96, 10: 128 };
export const hkTableValue = (faan: number): number => HK_TABLE[Math.max(0, Math.min(HK_LIMIT, Math.round(faan)))] ?? 0;

/** The suits are the base colors: red = Characters, blue = Dots (circles), green = Bamboo. */
const SUIT_OF_COLOR: Record<string, 0 | 1 | 2> = { red: 0, blue: 1, green: 2 };
const SUIT_COLORS = ['red', 'blue', 'green'];
const SUIT_NAME = ['Character', 'Dot', 'Bamboo'];
const HONORS: Array<{ symbol: string; name: string; asset: string; code: string }> = [
  { symbol: 'hk_east', name: 'East Wind', asset: 'we', code: 'E' },
  { symbol: 'hk_south', name: 'South Wind', asset: 'ws', code: 'S' },
  { symbol: 'hk_west', name: 'West Wind', asset: 'ww', code: 'W' },
  { symbol: 'hk_north', name: 'North Wind', asset: 'wn', code: 'N' },
  { symbol: 'hk_dred', name: 'Red Dragon', asset: 'dr', code: 'R' },
  { symbol: 'hk_dgreen', name: 'Green Dragon', asset: 'dg', code: 'G' },
  { symbol: 'hk_dwhite', name: 'White Dragon', asset: 'dw', code: 'Wh' },
];
/** Flowers 1-4 (plum, orchid, chrysanthemum, bamboo) and seasons 5-8 (spring, summer, autumn, winter); flower n belongs to the seat wind n (East = 1). */
const FLOWERS: Array<{ symbol: string; name: string; asset: string }> = [
  'Plum Flower', 'Orchid Flower', 'Chrysanthemum', 'Bamboo Flower', 'Spring', 'Summer', 'Autumn', 'Winter',
].map((name, i) => ({ symbol: `hk_f${i + 1}`, name, asset: `f${i + 1}` }));
for (const h of [...HONORS, ...FLOWERS]) SYMBOL_LABEL[h.symbol] = h.name;
export const HK_WIND_NAMES = ['East', 'South', 'West', 'North'];

const SPECIALS: SpecialDef[] = [...HONORS, ...FLOWERS].map((h) => ({ symbol: h.symbol, color: 'black', triple: true, tripleSeeded: true }));

export const HK_CFG: DeckConfig = {
  props: ['color', 'count'],
  values: { color: SUIT_COLORS, count: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] },
  extra: [],
  specials: SPECIALS,
};
export const HK_DECK: DeckSpec = {
  copiesPerTile: 4,
  specialCopies: 4,
  perTile: Object.fromEntries(FLOWERS.map((f) => [`black_1_${f.symbol}`, 1])),
};
export const HK_DEAL = 14;

export function hkScoring(): DeckScoring {
  return { ...defaultScoring(), baseWinPoints: 0, minWinPoints: HK_MIN_FAAN, maxPoints: HK_LIMIT, concealed: 0, selfDraw: 0, lockedWin: 0, earlyLock: 0, noSpecials: 0 };
}
/** The game definition the 3D table plays when "Real Hong Kong Mahjong" is on. */
export const HK_GAME: DeckGameDef = { id: 'hk-mahjong', name: 'Hong Kong Mahjong', cfg: HK_CFG, scoring: hkScoring(), deck: HK_DECK, dealSize: HK_DEAL, allDiff: false, variant: 'hk' };

// ---------------------------------------------------------------------------
// Tile numbers
// ---------------------------------------------------------------------------

/** Tile number 0..33: characters 0-8, dots 9-17, bamboo 18-26, winds 27-30 (E S W N), dragons 31-33 (red, green, white); flowers 34-41. */
const idOfKey = new Map<string, number>();
const keyOfId: string[] = [];
let readyFor: unknown = null;
/** Fills the lookups (the deck's tile keys) and gives the tiles their real names. Called when the engine switches to this deck. */
export function hkPrepare(): void {
  if (readyFor === TYPES[0] && idOfKey.size === 42) return;
  idOfKey.clear();
  keyOfId.length = 0;
  for (const t of TYPES) {
    let id = -1;
    if (t.special) {
      const h = HONORS.findIndex((x) => x.symbol === t.special);
      id = h >= 0 ? 27 + h : 34 + FLOWERS.findIndex((x) => x.symbol === t.special);
    } else if (SUIT_OF_COLOR[t.color] !== undefined) id = SUIT_OF_COLOR[t.color] * 9 + t.count - 1;
    if (id < 0 || id > 41) continue;
    idOfKey.set(t.key, id);
    keyOfId[id] = t.key;
    t.label = id < 27 ? `${t.count} ${SUIT_NAME[Math.floor(id / 9)]}` : id < 34 ? HONORS[id - 27].name : FLOWERS[id - 34].name;
    t.shortCode = id < 27 ? `${t.count}${'CDB'[Math.floor(id / 9)]}` : id < 34 ? HONORS[id - 27].code : `F${id - 33}`;
  }
  readyFor = TYPES[0];
}
const id = (k: TileTypeKey): number => idOfKey.get(k) ?? -1;
export const hkIsFlowerKey = (k: TileTypeKey): boolean => id(k) >= 34;
/** 1..8 for a flower or season tile, else 0. */
export const hkFlowerNo = (k: TileTypeKey): number => (id(k) >= 34 ? id(k) - 33 : 0);

/** The picture file (without .svg) of a tile, for the 3D table and the 2D game. */
export function hkAsset(t: { special?: string; color: string; count: number }): string {
  if (t.special) return [...HONORS, ...FLOWERS].find((h) => h.symbol === t.special)?.asset ?? 'dw';
  return `${'mps'[SUIT_OF_COLOR[t.color] ?? 0]}${t.count}`;
}

/** Sorting by suit: suit, then number, then honors in their order, flowers last. */
export function hkSortRank(key: TileTypeKey, axis: 'color' | 'count' | 'shape'): number {
  hkPrepare();
  const i = id(key);
  if (i < 0) return 99;
  if (axis === 'color') return i < 27 ? Math.floor(i / 9) : i < 34 ? 3 : 4;
  if (axis === 'count') return i < 27 ? i % 9 : i - 18;
  return 0;
}

const suitOf = (i: number) => (i < 27 ? Math.floor(i / 9) : 3);
const isHonor = (i: number) => i >= 27;
const isTerminal = (i: number) => i < 27 && (i % 9 === 0 || i % 9 === 8);

// ---------------------------------------------------------------------------
// Sets
// ---------------------------------------------------------------------------

type TileKeys = TileTypeKey[];
/** Pung (3 identical, claimable by anyone), Chow (3 in a row of one suit, claimable only from the player before you). */
export function hkClassify(keys: TileKeys): { kind: MauveSetKind; label: string } | null {
  if (keys.length !== 3) return null;
  const [a, b, c] = keys.map(id);
  if (a < 0 || b < 0 || c < 0 || a > 33 || b > 33 || c > 33) return null;
  if (a === b && b === c) return { kind: 'pure_triple', label: 'Pung' };
  const s = [a, b, c].sort((x, y) => x - y);
  if (s[2] < 27 && suitOf(s[0]) === suitOf(s[2]) && s[1] === s[0] + 1 && s[2] === s[1] + 1) return { kind: 'set_1same', label: 'Chow' };
  return null;
}
/** A set of 4: only four identical tiles (a Kong). It can be claimed from anyone and exposed from the hand on your own turn. */
export function hkFourRule(keys: TileKeys) {
  if (keys.length !== 4 || !keys.every((k) => k === keys[0]) || id(keys[0]) < 0 || id(keys[0]) > 33) return undefined;
  return { name: 'Kong', scope: 'any' as const, exposeOnTurn: true, drawExtra: true, slot: { size: 4 } } as unknown as { name: string; scope: 'any' | 'next' | 'none'; exposeOnTurn: boolean; slot: never };
}

// ---------------------------------------------------------------------------
// The table: dealer, winds, flowers
// ---------------------------------------------------------------------------

/** Who deals and which wind is prevailing. Rides on the rule config of the round. */
export interface HkTable { dealer: number; wind: number }
/** What one player's hand needs to know to be counted: the seat wind (0 = East), the prevailing wind and the flowers they hold. */
export interface HkSeat { seatWind: number; roundWind: number; flowers: number[] }

/** The dealer keeps the seat after winning or a draw, else the next player deals; after a full turn the prevailing wind moves on. */
export function hkNextTable(prev: HkTable | undefined, players: number, dealerKeeps: boolean): HkTable {
  if (!prev) return { dealer: 0, wind: 0 };
  if (dealerKeeps) return prev;
  const dealer = (prev.dealer + 1) % players;
  return { dealer, wind: dealer === 0 ? (prev.wind + 1) % 4 : prev.wind };
}
export const hkSeatWind = (t: HkTable, index: number, players = 4): number => (index - t.dealer + players) % players;

/** The rule config as one player's win check needs it (seat wind, prevailing wind, flowers). Unchanged outside Hong Kong Mahjong. */
export function hkRuleFor<T extends { hk?: HkTable; hkSeat?: HkSeat }>(rc: T, players: Array<{ flowers?: Array<{ key: string }> }>, index: number): T {
  if (!rc.hk || index < 0) return rc;
  hkPrepare();
  return { ...rc, hkSeat: { seatWind: hkSeatWind(rc.hk, index, players.length), roundWind: rc.hk.wind, flowers: (players[index]?.flowers ?? []).map((t) => hkFlowerNo(t.key)).filter(Boolean) } };
}

/** Draws from the wall; flowers are set aside and replaced from the other end of the wall, as at a real table. */
export function hkDraw(wall: MauveTile[]): { tile: MauveTile | undefined; flowers: MauveTile[] } {
  hkPrepare();
  const flowers: MauveTile[] = [];
  let tile = wall.pop();
  while (tile && hkIsFlowerKey(tile.key)) {
    flowers.push(tile);
    tile = wall.shift();
  }
  if (!tile) tile = flowers.pop(); // the wall ran out on a flower: it stays as a tile that can only be thrown away
  return { tile, flowers };
}

// ---------------------------------------------------------------------------
// Winning hands and faan
// ---------------------------------------------------------------------------

interface Meld { t: 'chow' | 'pung' | 'kong'; at: number; open: boolean }
export interface HkWinOpts { selfDraw: boolean; concealed: boolean; exposed?: TileTypeKey[][]; ignoreMin?: boolean; hk?: HkSeat }
export interface HkWin { groups: TileTypeKey[][]; lines: Array<{ label: string; points: number }>; total: number }
interface Ctx { selfDraw: boolean; concealed: boolean; hk?: HkSeat }

function splits(counts: number[], need: number): Array<{ melds: Array<{ t: 'chow' | 'pung'; at: number }>; pair: number }> {
  const out: Array<{ melds: Array<{ t: 'chow' | 'pung'; at: number }>; pair: number }> = [];
  const run = (pair: number) => {
    const c = [...counts];
    c[pair] -= 2;
    const melds: Array<{ t: 'chow' | 'pung'; at: number }> = [];
    const rec = (): void => {
      const i = c.findIndex((n) => n > 0);
      if (i < 0) { if (melds.length === need) out.push({ melds: [...melds], pair }); return; }
      if (melds.length >= need) return;
      if (c[i] >= 3) { c[i] -= 3; melds.push({ t: 'pung', at: i }); rec(); melds.pop(); c[i] += 3; }
      if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--; melds.push({ t: 'chow', at: i }); rec(); melds.pop(); c[i]++; c[i + 1]++; c[i + 2]++;
      }
    };
    rec();
  };
  for (let p = 0; p < 34; p++) if (counts[p] >= 2) run(p);
  return out;
}

const keysOf = (m: Meld): TileTypeKey[] => (m.t === 'chow' ? [0, 1, 2].map((d) => keyOfId[m.at + d]) : Array<TileTypeKey>(m.t === 'kong' ? 4 : 3).fill(keyOfId[m.at]));

/** The flowers' own faan: your own flower or season (+1 each), all four of either kind (+2), none at all (+1). */
function flowerLines(flowers: number[], seatWind: number): Array<{ label: string; points: number }> {
  const L: Array<{ label: string; points: number }> = [];
  if (flowers.length === 0) return [{ label: 'No Flowers', points: 1 }];
  const mine = flowers.filter((n) => (n - 1) % 4 === seatWind).length;
  if (mine) L.push({ label: mine === 1 ? 'Own Flower' : 'Own Flower and Season', points: mine });
  if ([1, 2, 3, 4].every((n) => flowers.includes(n))) L.push({ label: 'Four Flowers', points: 2 });
  if ([5, 6, 7, 8].every((n) => flowers.includes(n))) L.push({ label: 'Four Seasons', points: 2 });
  return L;
}

function faan(melds: Meld[], pair: number, ctx: Ctx): Array<{ label: string; points: number }> {
  const L: Array<{ label: string; points: number }> = [];
  const hk = ctx.hk;
  if (hk && hk.flowers.length === 8) return [{ label: 'Eight Flowers', points: HK_LIMIT }];
  const tiles = [...melds.map((m) => m.at), pair];
  const suits = new Set(tiles.map(suitOf));
  const nums = [...suits].filter((s) => s !== 3);
  const pungs = melds.filter((m) => m.t !== 'chow');
  const allHonors = tiles.every(isHonor);
  const windPungs = pungs.filter((m) => m.at >= 27 && m.at <= 30), windPair = pair >= 27 && pair <= 30;
  const winds = windPungs.length;
  const dragons = pungs.filter((m) => m.at >= 31).length, dragonPair = pair >= 31;
  // The limit hands.
  if (winds === 4) L.push({ label: 'Great Four Winds', points: HK_LIMIT });
  else if (winds === 3 && windPair) L.push({ label: 'Small Four Winds', points: HK_LIMIT });
  else if (allHonors && pungs.length === 4) L.push({ label: 'All Honors', points: HK_LIMIT });
  else if (pungs.length === 4 && tiles.every(isTerminal)) L.push({ label: 'All Terminals', points: HK_LIMIT });
  else if (dragons === 3) L.push({ label: 'Great Dragons', points: 8 });
  if (L.length) return L;
  if (dragons === 2 && dragonPair) L.push({ label: 'Small Dragons', points: 5 });
  else if (dragons > 0) L.push({ label: dragons === 1 ? 'Dragon Pung' : 'Dragon Pungs', points: dragons });
  if (hk) {
    for (const m of windPungs) {
      if (m.at - 27 === hk.seatWind) L.push({ label: `Seat Wind (${HK_WIND_NAMES[hk.seatWind]})`, points: 1 });
      if (m.at - 27 === hk.roundWind) L.push({ label: `Prevailing Wind (${HK_WIND_NAMES[hk.roundWind]})`, points: 1 });
    }
  }
  if (nums.length === 1 && !suits.has(3)) L.push({ label: 'Pure One Suit', points: 6 });
  else if (nums.length === 1 && suits.has(3)) L.push({ label: 'Mixed One Suit', points: 3 });
  if (pungs.length === 4) L.push(pungs.every((m) => isTerminal(m.at) || isHonor(m.at)) && (isTerminal(pair) || isHonor(pair)) ? { label: 'Mixed Terminals', points: 5 } : { label: 'All Pungs', points: 3 });
  else if (melds.every((m) => m.t === 'chow') && !isHonor(pair)) L.push({ label: 'Common Hand', points: 1 });
  if (ctx.selfDraw && ctx.concealed) L.push({ label: 'Fully Concealed Self-Draw', points: 3 });
  else if (ctx.selfDraw) L.push({ label: 'Self-Draw', points: 1 });
  else if (ctx.concealed) L.push({ label: 'Fully Concealed', points: 1 });
  if (hk) L.push(...flowerLines(hk.flowers, hk.seatWind));
  return L;
}

const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const capped = (L: Array<{ label: string; points: number }>) => Math.min(HK_LIMIT, L.reduce((s, l) => s + l.points, 0));

export function hkEvaluate(concealed: TileTypeKey[], opts: HkWinOpts): HkWin | null {
  hkPrepare();
  const exposed = opts.exposed ?? [];
  const n = concealed.length;
  if (n % 3 !== 2 || n < 2) return null;
  const counts = new Array<number>(34).fill(0);
  for (const k of concealed) { const i = id(k); if (i < 0 || i > 33) return null; counts[i]++; }
  // Thirteen Orphans: one of each terminal and honor and one of them twice, nothing exposed.
  if (n === 14 && exposed.length === 0 && ORPHANS.every((i) => counts[i] >= 1) && ORPHANS.some((i) => counts[i] === 2)) {
    const pair = ORPHANS.find((i) => counts[i] === 2)!;
    const groups = ORPHANS.filter((i) => i !== pair).map((i) => [keyOfId[i]]).concat([[keyOfId[pair], keyOfId[pair]]]);
    return { groups, lines: [{ label: 'Thirteen Orphans', points: HK_LIMIT }], total: HK_LIMIT };
  }
  const exMelds: Meld[] = [];
  for (const g of exposed) {
    const a = g.map(id).sort((x, y) => x - y);
    if (g.length === 4) exMelds.push({ t: 'kong', at: a[0], open: true });
    else if (a[0] === a[1]) exMelds.push({ t: 'pung', at: a[0], open: true });
    else exMelds.push({ t: 'chow', at: a[0], open: true });
  }
  let best: HkWin | null = null;
  for (const sp of splits(counts, 4 - exMelds.length)) {
    const melds: Meld[] = [...exMelds, ...sp.melds.map((m) => ({ ...m, open: false }))];
    const lines = faan(melds, sp.pair, { selfDraw: opts.selfDraw, concealed: opts.concealed, hk: opts.hk });
    const total = capped(lines);
    if (!best || total > best.total) best = { groups: [...melds.map(keysOf), [keyOfId[sp.pair], keyOfId[sp.pair]]], lines, total };
  }
  if (!best) return null;
  if (!opts.ignoreMin && best.total < HK_MIN_FAAN) return null;
  return best;
}

/** The faan of a finished hand given as its groups (sets of 3 or 4 and a pair; thirteen single tiles and a pair for Thirteen Orphans). */
export function hkScoreGroups(groups: TileTypeKey[][], opts: { selfDraw: boolean; concealed: boolean; hk?: HkSeat; dealt?: boolean }): { lines: Array<{ label: string; points: number }>; total: number } {
  hkPrepare();
  if (opts.dealt) return { lines: [{ label: 'Heavenly Hand (dealt a winning hand)', points: HK_LIMIT }], total: HK_LIMIT };
  if (groups.some((g) => g.length === 1)) return { lines: [{ label: 'Thirteen Orphans', points: HK_LIMIT }], total: HK_LIMIT };
  const melds: Meld[] = [];
  let pair = -1;
  for (const g of groups) {
    const a = g.map(id).sort((x, y) => x - y);
    if (g.length === 2) pair = a[0];
    else if (g.length === 4) melds.push({ t: 'kong', at: a[0], open: true });
    else if (a[0] === a[1]) melds.push({ t: 'pung', at: a[0], open: true });
    else melds.push({ t: 'chow', at: a[0], open: true });
  }
  const lines = faan(melds, pair, { selfDraw: opts.selfDraw, concealed: opts.concealed, hk: opts.hk });
  return { lines, total: capped(lines) };
}

/** Who pays what: the discarder pays the whole table value; after a self-drawn win each of the others pays half of it. */
export function hkPayments(players: Array<{ id: string; name: string }>, winnerId: string, selfDraw: boolean, discarderId: string | undefined, faanTotal: number): Array<{ playerId: string; playerName: string; amount: number }> {
  const value = hkTableValue(faanTotal);
  if (!selfDraw && discarderId) {
    const p = players.find((x) => x.id === discarderId);
    return p ? [{ playerId: p.id, playerName: p.name, amount: value }] : [];
  }
  return players.filter((p) => p.id !== winnerId).map((p) => ({ playerId: p.id, playerName: p.name, amount: value / 2 }));
}
