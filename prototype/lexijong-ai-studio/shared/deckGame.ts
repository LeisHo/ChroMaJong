/**
 * Deck mode: lets the live game (mauveEngine, bots, table) run any deck and ruleset made in the Set Sketcher.
 *
 * While a deck is active, tiles are the deck's own tile types (key = sketcher type key). The game's set checks,
 * win search, claims and scoring go through the sketcher's rules (scoreTileGroups etc.) instead of the built-in
 * 3x3x3 ones. Rules the sketcher cannot build (who may claim a win, locking, kong bonus...) stay the game's defaults.
 */
import { hkClassify, hkEvaluate, hkFourRule, hkPrepare, type HkSeat } from './hkMahjong.ts';
import { MAUVE_SCORING, setDeckBonusHook } from './mauveScoring.ts';
import { setPlayerLook, TYPES, TYPE_INDEX, onePropertyKeysOk, onePropertyWin, activateDeck, setNoMixing, activeScoring, claimScopeFor, classifyTriple, copiesOf, groupMatchesSlot, makeGroup, scoreTileGroups, slotSize, type DeckSpec } from './mauveProbability.ts';
import type { DeckConfig } from './deckConfig.ts';
import { jackpotWin, type PlayerLook } from './jackpot.ts';
import type { DeckScoring } from './deckScoring.ts';
import type { MauveSetKind, MauveTile, TileTypeKey } from './mauveTypes.ts';

export interface DeckGameDef {
  id: string;
  name: string;
  cfg: DeckConfig;
  scoring: DeckScoring;
  deck: DeckSpec;
  /** Tiles dealt to a player (the winning hand has this many tiles, 14 = four sets and a pair). */
  dealSize: number;
  allDiff: boolean;
  /** TEST (Leis 12-25): every set of 3+ tiles must be one color; set types and hand types that need mixed colors are never made. Never saved with a deck. */
  singleColorSets?: boolean;
  /** Same idea for any of 'color' | 'shape' | 'fill' (the sketcher's "no mixing" boxes will fill this). Adds to singleColorSets. */
  noMixing?: string[];
  /** 'hk' = real Hong Kong Mahjong (shared/hkMahjong.ts): its own sets (Chow, Pung, Kong) and faan counting. */
  variant?: 'hk';
  /** The deck's set types and hand types as built in the sketcher (patterns, points, on/off), for the lobby's rules list. */
  /** The deck's set rows (Clovers, Specials...): name and public description as typed in the sketcher. */
  rows?: Array<{ id: string; name: string; description?: string; points?: number }>;
  studies?: Array<{ savedExamples?: { examples: string[][][]; diverse?: string[][] }; id: string; name: string; kind?: 'set' | 'hand'; points?: number; off?: boolean; description?: string; manual?: string[][][]; spec: import('./mauveProbability.ts').ConstructorSpec }>;
}

let ACTIVE: DeckGameDef | null = null;

/** Switch the engine to a deck (or back to the built-in one with null). */
export function setDeckGame(def: DeckGameDef | null): void {
  ACTIVE = def;
  setNoMixing(def && def.variant !== 'hk' ? [...(def.noMixing ?? []), ...(def.singleColorSets ? ['color'] : [])] : []);
  clearDeckCaches();
  if (def) activateDeck(def.cfg, def.scoring);
  if (def?.variant === 'hk') hkPrepare();
  setDeckBonusHook(def ? (def.variant === 'hk' ? () => [] : (sets) => scoreTileGroups(sets.map((x) => x.tiles.map((t) => t.key)), !!def.allDiff).bonuses) : null);
}
export function activeDeckGame(): DeckGameDef | null {
  return ACTIVE;
}
export const isDeckMode = (): boolean => ACTIVE !== null;
/** Points of one group, as shown on set labels. Hong Kong Mahjong counts faan for the whole hand only. */
export function groupPoints(groups: TileTypeKey[][]): number {
  return ACTIVE?.variant === 'hk' ? 0 : scoreTileGroups(groups, !!ACTIVE?.allDiff).total;
}

/** What a 4th tile adds to a Triple, by the deck's own set points (0 when the deck gives nothing for it). Without a deck: the built-in bonus. */
export function fourthTilePoints(key: TileTypeKey): number {
  return ACTIVE ? groupPoints([[key, key, key, key]]) - groupPoints([[key, key, key]]) : MAUVE_SCORING.kongBonus;
}

/** Tile as the game draws it: color / count / shape are only labels for sorting and old UI; the key is what matters. */
export function deckTileFields(key: TileTypeKey): Pick<MauveTile, 'color' | 'count' | 'shape' | 'special' | 'key'> {
  const m = TYPES[TYPE_INDEX[key]];
  return {
    key,
    color: (m?.props.color ?? 'x') as MauveTile['color'],
    count: (Number(m?.props.count) || 1) as MauveTile['count'],
    shape: (m?.special ?? m?.props.shape ?? 'x') as MauveTile['shape'],
    special: m?.special ? (m.special as MauveTile['special']) : undefined,
  };
}

/** The shuffled wall of the active deck. */
export function createDeckWall(): { deck: MauveTile[]; initialCounts: Record<TileTypeKey, number> } {
  const def = ACTIVE!;
  const deck: MauveTile[] = [];
  const initialCounts: Record<TileTypeKey, number> = {};
  let seq = 1;
  TYPES.forEach((m, i) => {
    const copies = copiesOf(i, def.deck);
    initialCounts[m.key] = copies;
    for (let c = 0; c < copies; c++) deck.push({ id: `mt_${seq++}`, ...deckTileFields(m.key) });
  });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return { deck, initialCounts };
}

const tripleCache = new Map<string, { kind: MauveSetKind; label: string } | null>();
/** Is this a valid set of 3 in the active deck, and which kind. */
export function deckClassify(keys: TileTypeKey[]): { kind: MauveSetKind; label: string } | null {
  if (ACTIVE?.variant === 'hk') return hkClassify(keys);
  const id = [...keys].sort().join('+') + (ACTIVE?.allDiff ? '!' : '');
  const hit = tripleCache.get(id);
  if (hit !== undefined) return hit;
  const r = classifyTriple(keys, !!ACTIVE?.allDiff) as { kind: MauveSetKind; label: string } | null;
  if (tripleCache.size > 100000) tripleCache.clear();
  tripleCache.set(id, r);
  return r;
}
export function clearDeckCaches(): void {
  tripleCache.clear();
  evalCache.clear();
}

/** Who may claim a discard that completes this set: the set rows' scope, else the default (triple: anyone, others: next player). */
export function deckClaimScope(keys: TileTypeKey[], kind: MauveSetKind): 'any' | 'next' | 'none' {
  const ov = claimScopeFor(keys);
  if (ov) return ov;
  return kind === 'pure_triple' ? 'any' : 'next';
}

export interface DeckWin {
  /** Final groups (triples, fours, one pair), as tile keys. */
  groups: TileTypeKey[][];
  lines: Array<{ label: string; points: number }>;
  total: number;
}

export interface DeckWinOpts {
  selfDraw: boolean;
  locked?: boolean | 'early';
  /** Every exposed set was concealed (or nothing exposed). */
  concealed: boolean;
  /** Groups already exposed on the table (3 or 4 tiles each). */
  exposed?: TileTypeKey[][];
  /** Skip the minimum-points test (hints). */
  ignoreMin?: boolean;
  /** Hong Kong Mahjong: the player's seat wind, the prevailing wind and the flowers held. */
  hk?: HkSeat;
  /** The player's identity (color / special / values), for the Jackpot versions whose 14th tile must match the player. */
  look?: PlayerLook | null;
  /** Win on a claimed discard: the tile that was claimed (Jackpot JP/JJ versions only accept a claimed tile that finishes the Specials set). */
  claimKey?: TileTypeKey;
}

const MAX_ARR = 200;
const MAX_NODES = 150_000;

/** Every way to split `keys` into valid triples (up to a cap). */
function splitTriples(keys: TileTypeKey[]): TileTypeKey[][][] {
  const sorted = [...keys].sort();
  const n = sorted.length;
  const out: TileTypeKey[][][] = [];
  const seen = new Set<string>();
  const used = new Array(n).fill(false);
  const chosen: TileTypeKey[][] = [];
  let nodes = 0;
  let capped = false;
  const rec = () => {
    if (capped) return;
    const first = used.indexOf(false);
    if (first === -1) {
      const id = chosen.map((g) => [...g].sort().join('+')).sort().join('|');
      if (!seen.has(id)) {
        seen.add(id);
        out.push(chosen.map((g) => [...g]));
        if (out.length >= MAX_ARR) capped = true;
      }
      return;
    }
    used[first] = true;
    const tried = new Set<string>();
    for (let j = first + 1; j < n && !capped; j++) {
      if (used[j]) continue;
      for (let k = j + 1; k < n; k++) {
        if (used[k]) continue;
        const pid = sorted[j] + '+' + sorted[k];
        if (tried.has(pid)) continue;
        if (++nodes > MAX_NODES) { capped = true; break; }
        if (!deckClassify([sorted[first], sorted[j], sorted[k]])) continue;
        tried.add(pid);
        used[j] = used[k] = true;
        chosen.push([sorted[first], sorted[j], sorted[k]]);
        rec();
        chosen.pop();
        used[j] = used[k] = false;
      }
    }
    used[first] = false;
  };
  rec();
  return out;
}

/** Best winning reading of a hand: triples, plus one identical pair when the tile count needs one. */
const evalCache = new Map<string, DeckWin | null>();
let evalCacheFor: unknown = null;
let evalCacheScoring: unknown = null;
export function deckEvaluate(concealed: TileTypeKey[], opts: DeckWinOpts): DeckWin | null {
  // The same hand is asked about many times per render (waits, hints, claims, bots): remember the answer for the active deck.
  const scoring = ACTIVE ? activeScoring() : null;
  if (evalCacheFor !== ACTIVE || evalCacheScoring !== scoring || evalCache.size > 3000) {
    evalCache.clear();
    evalCacheFor = ACTIVE;
    evalCacheScoring = scoring;
  }
  const key = `${[...concealed].sort().join(',')}#${opts.selfDraw ? 1 : 0}${opts.locked === 'early' ? 2 : opts.locked ? 1 : 0}${opts.concealed ? 1 : 0}${opts.ignoreMin ? 1 : 0}${opts.hk ? JSON.stringify(opts.hk) : ''}${opts.look ? JSON.stringify(opts.look) : ''}${opts.claimKey ?? ''}#${(opts.exposed ?? []).map((g) => g.join('+')).join('|')}`;
  if (evalCache.has(key)) {
    const hit = evalCache.get(key) ?? null;
    return hit ? { ...hit, groups: hit.groups.map((g) => [...g]), lines: hit.lines.map((l) => ({ ...l })) } : null;
  }
  setPlayerLook(opts.look ?? null);
  let res: DeckWin | null;
  try {
    res = deckEvaluateRaw(concealed, opts);
  } finally {
    setPlayerLook(undefined);
  }
  evalCache.set(key, res);
  return res ? { ...res, groups: res.groups.map((g) => [...g]), lines: res.lines.map((l) => ({ ...l })) } : null;
}

function deckEvaluateRaw(concealed: TileTypeKey[], opts: DeckWinOpts): DeckWin | null {
  const def = ACTIVE;
  if (!def) return null;
  if (def.variant === 'hk') return hkEvaluate(concealed, { selfDraw: opts.selfDraw, concealed: opts.concealed, exposed: opts.exposed, ignoreMin: opts.ignoreMin, hk: opts.hk });
  const S = activeScoring();
  const exposed = opts.exposed ?? [];
  const n = concealed.length;
  if (n === 0) return null;
  const r = n % 3;
  if (r === 1) return null;
  // One-property deck: every regular tile of the whole hand (exposed sets and pair too) shares one color, shape or fill, whatever the hand type.
  if (onePropertyWin() && !onePropertyKeysOk([...concealed, ...(opts.exposed ?? []).flat()])) return null;
  const extras: Array<{ label: string; points: number }> = [];
  if (S.baseWinPoints) extras.push({ label: 'Win', points: S.baseWinPoints });
  if (S.concealed && opts.concealed) extras.push({ label: 'Concealed', points: S.concealed });
  if (opts.selfDraw && S.selfDraw) extras.push({ label: 'Self-draw', points: S.selfDraw });
  if (opts.locked && S.lockedWin) extras.push({ label: 'Locked in', points: S.lockedWin });
  if (opts.locked === 'early' && S.earlyLock) extras.push({ label: 'Locked early', points: S.earlyLock });
  const extraTotal = extras.reduce((s, e) => s + e.points, 0);

  // Pair choices: none (n % 3 == 0) or each identical pair that is in the hand.
  const pairs: Array<TileTypeKey | null> = [];
  if (r === 0) pairs.push(null);
  else {
    const cnt = new Map<TileTypeKey, number>();
    for (const k of concealed) cnt.set(k, (cnt.get(k) ?? 0) + 1);
    for (const [k, c] of cnt) if (c >= 2) pairs.push(k);
  }
  let best: DeckWin | null = null;
  for (const pk of pairs) {
    const rest = [...concealed];
    if (pk !== null) {
      rest.splice(rest.indexOf(pk), 1);
      rest.splice(rest.indexOf(pk), 1);
    }
    const splits = rest.length === 0 ? [[]] : splitTriples(rest);
    for (const sp of splits) {
      const groups = [...exposed, ...sp, ...(pk !== null ? [[pk, pk]] : [])];
      const hp = scoreTileGroups(groups, def.allDiff, false, true); // Jackpot types are checked by their own rule below
      const total = Math.max(0, hp.total + extraTotal);
      if (!best || total > best.total) {
        best = { groups, lines: [...(hp.setPoints ? [{ label: 'Sets', points: hp.setPoints }] : []), ...hp.bonuses, ...extras], total };
      }
    }
  }
  // A hand type made only of pairs (e.g. seven pairs): nothing may be exposed, and every tile must pair up. The last
  // tile may be drawn or claimed.
  if (exposed.length === 0 && n % 2 === 0 && (S.customHandRules ?? []).some((h) => h.slots.length * 2 === n && h.slots.every((sl) => slotSize(sl) === 2))) {
    const sorted = [...concealed].sort();
    const twos: TileTypeKey[][] = [];
    for (let i = 0; i < n; i += 2) twos.push([sorted[i], sorted[i + 1]]);
    if (twos.every(([a, b]) => a === b)) {
      const hp = scoreTileGroups(twos, def.allDiff, false, true);
      const total = Math.max(0, hp.total + extraTotal);
      if (hp.total > 0 && (!best || total > best.total)) {
        best = { groups: twos, lines: [...(hp.setPoints ? [{ label: 'Sets', points: hp.setPoints }] : []), ...hp.bonuses, ...extras], total };
      }
    }
  }
  // Jackpot hand types (shared/jackpot.ts): nothing exposed, 14 tiles. They pay a fixed amount (max points), nothing else is added.
  {
    for (const hr of S.customHandRules ?? []) {
      const j = hr.hand?.jackpot;
      if (!j || !hr.points) continue;
      const groups = jackpotWin(concealed, exposed, j, opts.look ?? null, opts.concealed, opts.claimKey ?? null);
      if (!groups) continue;
      const jp = j.kind ? hr.points : (S.maxPoints ?? 0) > 0 ? (S.maxPoints as number) : hr.points;
      if (!best || jp > best.total) best = { groups, lines: [{ label: hr.name || 'Jackpot', points: jp }], total: jp };
    }
  }
  if (!best) return null;
  const max = S.maxPoints ?? 0;
  if (max > 0 && best.total > max) {
    best.lines.push({ label: `Capped at ${max}`, points: max - best.total });
    best.total = max;
  }
  if (!opts.ignoreMin && best.total < S.minWinPoints) return null;
  return best;
}

/** Sets of 3 the player could claim from a discard with the tiles in hand (each option: the two hand tiles). */
export function deckMeldOptions(
  hand: MauveTile[],
  discard: MauveTile,
  isNextClockwise: boolean
): Array<{ kind: MauveSetKind; label: string; points: number; scope: 'any' | 'next'; hand: [MauveTile, MauveTile] }> {
  const out: Array<{ kind: MauveSetKind; label: string; points: number; scope: 'any' | 'next'; hand: [MauveTile, MauveTile] }> = [];
  const seen = new Set<string>();
  for (let i = 0; i < hand.length; i++)
    for (let j = i + 1; j < hand.length; j++) {
      const trip = [hand[i].key, hand[j].key, discard.key];
      const sig = [hand[i].key, hand[j].key].sort().join('+');
      if (seen.has(sig)) continue;
      const c = deckClassify(trip);
      if (!c) continue;
      const scope = deckClaimScope(trip, c.kind);
      if (scope === 'none') continue;
      if (scope === 'next' && !isNextClockwise) continue;
      seen.add(sig);
      out.push({ kind: c.kind, label: c.label, points: groupPoints([trip]), scope, hand: [hand[i], hand[j]] });
    }
  return out.sort((a, b) => b.points - a.points);
}

/** The set row (claim scope, extra draw, expose on turn) that four tiles make as a set of 4, if the deck has one. */
export function deckFourRule(keys: TileTypeKey[]) {
  if (ACTIVE?.variant === 'hk') return hkFourRule(keys);
  const rules = (activeScoring().claimRules ?? []).filter((r) => slotSize(r.slot) === 4);
  if (rules.length === 0 || keys.length !== 4) return undefined;
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((i) => i === undefined)) return undefined;
  const g = makeGroup(ix);
  return rules.find((r) => groupMatchesSlot(g, r.slot));
}

/** Sets of 4 the player could claim from a discard: three tiles in hand plus the discard (e.g. 3 identical + the 4th). */
export function deckQuadOptions(
  hand: MauveTile[],
  discard: MauveTile,
  isNextClockwise: boolean
): Array<{ kind: MauveSetKind; label: string; points: number; scope: 'any' | 'next'; hand: [MauveTile, MauveTile, MauveTile] }> {
  const out: Array<{ kind: MauveSetKind; label: string; points: number; scope: 'any' | 'next'; hand: [MauveTile, MauveTile, MauveTile] }> = [];
  if (!ACTIVE) return out;
  const seen = new Set<string>();
  for (let i = 0; i < hand.length; i++)
    for (let j = i + 1; j < hand.length; j++)
      for (let k = j + 1; k < hand.length; k++) {
        const sig = [hand[i].key, hand[j].key, hand[k].key].sort().join('+');
        if (seen.has(sig)) continue;
        const quad = [hand[i].key, hand[j].key, hand[k].key, discard.key];
        const rule = deckFourRule(quad);
        if (!rule || rule.scope === 'none') continue;
        if (rule.scope === 'next' && !isNextClockwise) continue;
        seen.add(sig);
        const same = quad.every((q) => q === quad[0]);
        out.push({
          kind: same ? 'pure_triple' : 'set_1same',
          label: rule.name || 'Set of 4',
          points: groupPoints([quad]),
          scope: rule.scope,
          hand: [hand[i], hand[j], hand[k]],
        });
      }
  return out;
}

/** Sets of 4 the player holds in full and may expose on their own turn (set row "can be exposed on turn"), e.g. ALL SPECIALS. */
export function deckExposeOptions(hand: MauveTile[]): Array<{ label: string; kind: MauveSetKind; points: number; tiles: MauveTile[] }> {
  const out: Array<{ label: string; kind: MauveSetKind; points: number; tiles: MauveTile[] }> = [];
  if (!ACTIVE || hand.length < 4) return out;
  const seen = new Set<string>();
  const n = hand.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++) {
          const keys = [hand[a].key, hand[b].key, hand[c].key, hand[d].key];
          const sig = [...keys].sort().join('+');
          if (seen.has(sig)) continue;
          seen.add(sig);
          const rule = deckFourRule(keys);
          if (!rule || !rule.exposeOnTurn) continue;
          out.push({
            label: rule.name || 'Set of 4',
            kind: keys.every((k) => k === keys[0]) ? 'pure_triple' : 'set_1same',
            points: groupPoints([keys]),
            tiles: [hand[a], hand[b], hand[c], hand[d]],
          });
        }
  return out;
}

/** Sets of 4 the hand holds 3 tiles of (that can be exposed on turn or claimed): which tile completes them. */
export function deckFourNeeds(hand: MauveTile[]): Array<{ label: string; have: TileTypeKey[]; need: TileTypeKey; claimable: boolean; exposable: boolean }> {
  const out: Array<{ label: string; have: TileTypeKey[]; need: TileTypeKey; claimable: boolean; exposable: boolean }> = [];
  if (!ACTIVE) return out;
  if (ACTIVE.variant === 'hk') {
    const seen = new Set<string>();
    for (const t of hand) if (!seen.has(t.key) && hand.filter((x) => x.key === t.key).length === 3) { seen.add(t.key); out.push({ label: 'Kong', have: [t.key, t.key, t.key], need: t.key, claimable: true, exposable: true }); }
    return out;
  }
  const rules = (activeScoring().claimRules ?? []).filter((r) => slotSize(r.slot) === 4);
  if (rules.length === 0) return out;
  const seen = new Set<string>();
  const n = hand.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++) {
        const have = [hand[a].key, hand[b].key, hand[c].key];
        const sig = [...have].sort().join('+');
        if (seen.has(sig)) continue;
        seen.add(sig);
        for (const m of TYPES) {
          const rule = deckFourRule([...have, m.key]);
          if (!rule) continue;
          out.push({ label: rule.name || 'Set of 4', have, need: m.key, claimable: rule.scope !== 'none', exposable: !!rule.exposeOnTurn });
        }
      }
  return out;
}

/** Rough usefulness of a hand for bots: the number of tiles that sit in or next to a set. */
export function deckHandPotential(keys: TileTypeKey[]): number {
  let score = 0;
  const cnt = new Map<TileTypeKey, number>();
  for (const k of keys) cnt.set(k, (cnt.get(k) ?? 0) + 1);
  for (const c of cnt.values()) if (c >= 2) score += c === 2 ? 1.2 : 3;
  const n = keys.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let found = false;
      for (let k = j + 1; k < n && !found; k++) if (deckClassify([keys[i], keys[j], keys[k]])) { score += 2.5; found = true; }
    }
  // One-property deck: a hand can only win on one color, shape or fill, so tiles of the commonest value are worth more (and the rest less).
  if (onePropertyWin()) {
    let best = 0;
    for (const p of ['color', 'shape', 'fill'] as const) {
      const per = new Map<string, number>();
      for (const k of keys) { const t = TYPES[TYPE_INDEX[k]]; if (t && !t.special) { const x = t.props[p] ?? ''; per.set(x, (per.get(x) ?? 0) + 1); } }
      for (const c of per.values()) if (c > best) best = c;
    }
    score += best * 1.5;
  }
  return score;
}

export { groupMatchesSlot, makeGroup, slotSize };
