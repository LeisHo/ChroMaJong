import type { MauveExposedMeld, MauveRuleConfig, MauveTile, TileTypeKey } from './mauveTypes.ts';
import { classifyThreeTiles, findMauveWaitsForHand, findWinningMauvePartition, MAUVE_SCORING, mauveKongCount, TILE_META_BY_KEY } from './mauveEngine.ts';

/**
 * Hand helper: can this hand still reach the minimum points, and what is needed if it is close?
 * Pure analysis on top of the engine's win/score search, so it follows whatever deck and rules are active.
 * Model: the final hand keeps all exposed sets, draws/claims `d` new tiles and drops the tiles it does not use.
 */
export interface HelperNeed {
  /** Tile types to get (1 or 2). */
  keys: TileTypeKey[];
  points: number;
  meets: boolean;
  /** Fewest copies of any needed tile still unseen. */
  left: number;
  /** Labels of the sets these tiles complete, e.g. "2-Match". */
  setLabels: string[];
  /** Tile types to drop from the hand for this completion. */
  drop: TileTypeKey[];
  /** The winning hand's concealed groups (tile keys); the group holding the needed tile(s) comes first. */
  layout: Array<{ keys: TileTypeKey[]; isNew: boolean }>;
  /** Hand type, e.g. "SINGLE COLOR + 2 NUMBERS" (capitals), and the properties/values behind whole-hand types. */
  handType: string;
  propNotes: string[];
  /** The hand reaches the minimum only when the last tile is self-drawn (a claimed discard would fall short). */
  selfDrawOnly?: boolean;
}

const PLAIN_LINES = new Set(['Win', 'Concealed', 'Self-draw', 'Locked in', 'Locked early', 'Dealt a winning hand']);
const PROP_WORDS: Array<[RegExp, string, string]> = [
  [/colou?rs?/i, 'color', 'COLOR'],
  [/numbers?/i, 'count', 'NUMBER'],
  [/shapes?/i, 'shape', 'SHAPE'],
  [/fills?/i, 'fill', 'FILL'],
];

function describeHandType(res: NonNullable<ReturnType<typeof findWinningMauvePartition>>): { handType: string; propNotes: string[] } {
  const labels = res.score.handBonuses.map((b) => b.label).filter((l) => !PLAIN_LINES.has(l) && !l.startsWith('Capped'));
  const notes: string[] = [];
  const tiles = res.sets.flatMap((x) => x.tiles);
  for (const l of labels) {
    if (!/^(Single|2) /.test(l)) continue;
    for (const [re, prop, name] of PROP_WORDS) {
      if (!re.test(l)) continue;
      const vals = new Set<string>();
      for (const t of tiles) {
        const m = TILE_META_BY_KEY[t.key] as unknown as Record<string, unknown> & { props?: Record<string, unknown> };
        if (!m || (t.special && prop !== 'color')) continue;
        const v = m.props?.[prop] ?? m[prop];
        if (v !== undefined) vals.add(String(v));
      }
      if (vals.size) notes.push(`${name}: ${[...vals].join(', ').toUpperCase()}`);
    }
  }
  return { handType: labels.length ? labels.join(' + ').toUpperCase() : 'BASIC HAND', propNotes: notes };
}

export interface HelperResult {
  /** win: hand is complete now. */
  status: 'win' | 'winnable' | 'impossible' | 'unknown';
  /** Tiles held concealed when analysed (1-2 means the hand is down to its last tile). */
  concealed?: number;
  min: number;
  /** Tiles still to get (nearest winning hand); null when unknown. */
  away: number | null;
  /** Best score of any completion found. */
  bestPoints: number | null;
  needs: HelperNeed[];
  /** Search ran out of time before it could be sure. */
  partial: boolean;
}

const TIME_MS = 250;
const MAX_EVALS_PER_LEVEL = 120_000;

function virtual(key: TileTypeKey, i: number): MauveTile {
  const m = TILE_META_BY_KEY[key];
  return { id: `need_${i}_${key}`, color: m.color, count: m.count, shape: m.shape, special: m.special, key } as MauveTile;
}

function combosOfKeys(counts: Map<TileTypeKey, number>, size: number, out: (picked: TileTypeKey[]) => void) {
  const keys = [...counts.keys()];
  const cur: TileTypeKey[] = [];
  const rec = (i: number, left: number) => {
    if (left === 0) {
      out(cur);
      return;
    }
    if (i >= keys.length) return;
    const k = keys[i];
    const max = Math.min(left, counts.get(k)!);
    for (let n = max; n >= 0; n--) {
      for (let j = 0; j < n; j++) cur.push(k);
      rec(i + 1, left - n);
      for (let j = 0; j < n; j++) cur.pop();
    }
  };
  rec(0, size);
}

function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  let x = 1;
  for (let i = 0; i < r; i++) x = (x * (n - i)) / (i + 1);
  return x;
}

export function analyzeHand(
  concealed: MauveTile[],
  melds: MauveExposedMeld[],
  rule: MauveRuleConfig,
  unseen: Record<TileTypeKey, number>,
  timeMs: number = TIME_MS,
  /** The hand is locked: the lock's own points count, as they do in the win check. */
  locked: boolean | 'early' = false
): HelperResult {
  const min = rule.minWinPoints;
  const exposedCount = melds.reduce((s, m) => s + m.tiles.length, 0);
  const target = rule.targetTiles + mauveKongCount(melds);
  const cFinal = target - exposedCount;
  const c = concealed.length;
  const t0 = Date.now();
  const out: HelperResult = { status: 'unknown', concealed: c, min, away: null, bestPoints: null, needs: [], partial: false };

  const now = findWinningMauvePartition(concealed, melds, rule, { selfDraw: true, locked });
  if (now) {
    out.status = now.meetsThreshold ? 'win' : 'impossible';
    out.bestPoints = now.totalSetPoints;
    out.away = 0;
    if (now.meetsThreshold) return out;
  }

  const types = Object.keys(TILE_META_BY_KEY);
  const avail = (k: TileTypeKey) => Math.max(0, unseen[k] ?? 0);
  const handCounts = new Map<TileTypeKey, number>();
  for (const t of concealed) handCounts.set(t.key, (handCounts.get(t.key) ?? 0) + 1);

  let exhaustedAll = true;
  let best: number | null = out.bestPoints;
  for (let d = Math.max(1, cFinal - c); d <= cFinal; d++) {
    const dropN = c + d - cFinal;
    const est = nCr(types.length + d - 1, d) * nCr(handCounts.size + d + dropN - 1, dropN);
    if (est > MAX_EVALS_PER_LEVEL) {
      exhaustedAll = false;
      break;
    }
    const found = new Map<string, HelperNeed>();
    let metAny = false;
    let timedOut = false;
    const addCounts = new Map<TileTypeKey, number>();
    for (const k of types) if (avail(k) > 0) addCounts.set(k, avail(k));
    combosOfKeys(addCounts, d, (adds) => {
      if (timedOut) return;
      // The 1-tile level always finishes, so every winning tile is listed.
      if (d > 1 && Date.now() - t0 > timeMs) {
        timedOut = true;
        return;
      }
      const pool = new Map(handCounts);
      for (const k of adds) pool.set(k, (pool.get(k) ?? 0) + 1);
      const addTiles = adds.map((k, i) => virtual(k, i));
      const evalDrop = (drop: TileTypeKey[]) => {
        const dropLeft = new Map<TileTypeKey, number>();
        for (const k of drop) dropLeft.set(k, (dropLeft.get(k) ?? 0) + 1);
        const hand: MauveTile[] = [];
        for (const t of [...concealed, ...addTiles]) {
          const n = dropLeft.get(t.key) ?? 0;
          if (n > 0 && !t.id.startsWith('need_')) dropLeft.set(t.key, n - 1);
          else if (n > 0) dropLeft.set(t.key, n - 1);
          else hand.push(t);
        }
        if (hand.length !== cFinal) return;
        const res = findWinningMauvePartition(hand, melds, rule, { selfDraw: true, locked });
        if (!res) return;
        if (best === null || res.totalSetPoints > best) best = res.totalSetPoints;
        const meets = res.meetsThreshold;
        if (meets) metAny = true;
        const sig = [...adds].sort().join('+') + '|' + (meets ? 1 : 0);
        const prev = found.get(sig);
        if (prev && prev.points >= res.totalSetPoints) return;
        const setLabels = res.sets.filter((s) => s.tiles.some((t) => t.id.startsWith('need_'))).map((s) => s.label);
        found.set(sig, {
          keys: [...adds].sort(),
          points: res.totalSetPoints,
          meets,
          left: Math.min(...adds.map(avail)),
          setLabels: [...new Set(setLabels)],
          drop: [...drop],
          layout: res.sets
            .filter((x) => !x.isExposed)
            .map((x) => ({ keys: x.tiles.map((t) => t.key), isNew: x.tiles.some((t) => t.id.startsWith('need_')) }))
            .sort((a, b) => Number(b.isNew) - Number(a.isNew)),
          ...describeHandType(res),
          selfDrawOnly: meets ? !findWinningMauvePartition(hand, melds, rule, { selfDraw: false, locked })?.meetsThreshold : false,
        });
      };
      if (dropN === 0) evalDrop([]);
      else combosOfKeys(pool, dropN, evalDrop);
    });
    if (timedOut) {
      out.partial = true;
      exhaustedAll = false;
    }
    if (metAny) {
      out.status = 'winnable';
      out.away = d;
      out.bestPoints = best;
      const list = [...found.values()].filter((n) => n.meets);
      list.sort((a, b) => b.left - a.left || b.points - a.points);
      out.needs = d === 1 ? list : d === 2 ? list.slice(0, 8) : [];
      return out;
    }
    if (timedOut) break;
  }
  out.bestPoints = best;
  // Every level was searched with no completion reaching the minimum: the hand cannot win.
  out.status = exhaustedAll && !out.partial ? 'impossible' : 'unknown';
  return out;
}

/**
 * "What if" check for a set the player is about to make (a marked pair + its tile, or a claim): treats it as fixed
 * and asks whether the rest of the hand can still reach the minimum. Advisory only; never blocks anything.
 */
export function analyzeWithSet(
  concealed: MauveTile[],
  melds: MauveExposedMeld[],
  rule: MauveRuleConfig,
  unseen: Record<TileTypeKey, number>,
  set: { tiles: MauveTile[]; usedConcealedIds: string[]; label: string; setKind: MauveExposedMeld['setKind']; points?: number; concealed: boolean }
): HelperResult {
  const used = new Set(set.usedConcealedIds);
  const rest = concealed.filter((t) => !used.has(t.id));
  const meld: MauveExposedMeld = {
    id: 'whatif',
    setKind: set.setKind,
    label: set.label,
    points: set.points ?? 0,
    tiles: set.tiles,
    claimedKey: set.tiles[set.tiles.length - 1].key,
    fromPlayerId: '',
    concealedKong: set.concealed,
  };
  return analyzeHand(rest, [...melds, meld], rule, unseen);
}

export const unwinnableText = (r: HelperResult) =>
  r.status === 'impossible' ? `Hand couldn't reach ${r.min} pts after this${r.bestPoints != null ? ` (best ${r.bestPoints})` : ''}` : null;

/** Why a hand cannot be locked (it is not one tile from a win that reaches the minimum). Pass the hand including the drawn tile. */
export function explainLock(concealed: MauveTile[], melds: MauveExposedMeld[], rule: MauveRuleConfig): string {
  const exposed = melds.length ? melds.map((m) => m.label).join(', ') : 'none';
  if (MAUVE_SCORING.lock.requiresConcealed && melds.some((m) => !m.concealedKong)) {
    return `Can't lock: locking needs a fully concealed hand. Exposed sets: ${exposed}.`;
  }
  const plenty = Object.fromEntries(Object.keys(TILE_META_BY_KEY).map((k) => [k, 99])) as Record<TileTypeKey, number>;
  let below: { key: TileTypeKey; pts: number; sets: string[] } | null = null;
  const seen = new Set<TileTypeKey>();
  concealed.forEach((t, i) => {
    if (seen.has(t.key)) return;
    seen.add(t.key);
    const rest = concealed.filter((_, j) => j !== i);
    for (const w of findMauveWaitsForHand(rest, melds, rule, plenty, { selfDraw: true, locked: true })) {
      if (!w.meetsThreshold && (!below || w.bestSetPoints > below.pts)) {
        below = { key: w.key, pts: w.bestSetPoints, sets: w.sets.map((x) => x.label) };
      }
    }
  });
  if (below) {
    const b = below as { key: TileTypeKey; pts: number; sets: string[] };
    return `Can't lock: it would win on ${TILE_META_BY_KEY[b.key]?.label ?? b.key} but score only ${b.pts} pts, even self-drawn and locked (min ${rule.minWinPoints}). It forms ${b.sets.join(' + ')}; exposed: ${exposed}.`;
  }
  const r = analyzeHand(concealed, melds, rule, plenty);
  if (r.status === 'impossible') {
    return `Can't lock: with exposed sets (${exposed}) the hand can't reach ${rule.minWinPoints} pts${r.bestPoints != null ? ` (best ${r.bestPoints})` : ''}.`;
  }
  if (r.away != null && r.away > 1) return `Can't lock: ${r.away} tiles from winning, not 1. Exposed: ${exposed}.`;
  return "Can't lock: your hand is not one tile from winning.";
}

export interface OrganizeVariant {
  /** Tile ids in rack order: set after set, then the pair (if the hand needs one), then loose tiles. */
  ids: string[];
  /** Rack positions that start a new group (gaps in the rack). */
  breaks: number[];
}

/**
 * Ways to arrange the concealed hand into complete sets (plus one identical pair when the hand needs one) that can
 * still lead to a winning hand. Most tiles in sets first. Used by the "Organize hand" button to cycle through them.
 */
export function organizeVariants(
  concealed: MauveTile[],
  melds: MauveExposedMeld[],
  rule: MauveRuleConfig,
  maxVariants = 12
): OrganizeVariant[] {
  const t0 = Date.now();
  const tiles = [...concealed].sort((a, b) => a.key.localeCompare(b.key));
  const n = tiles.length;
  const exposedCount = melds.reduce((s, m) => s + m.tiles.length, 0);
  const needPair = (rule.targetTiles + mauveKongCount(melds) - exposedCount) % 3 === 2;
  const used = new Array(n).fill(false);
  const groups: number[][] = [];
  const seen = new Set<string>();
  const packs: Array<{ groups: number[][]; covered: number; sig: string }> = [];
  let nodes = 0;
  const sigOf = () => groups.map((g) => g.map((i) => tiles[i].key).sort().join('+')).sort().join('|');
  const rec = (from: number, pairUsed: boolean) => {
    if (nodes++ > 150_000 || packs.length >= 3000) return;
    let i = from;
    while (i < n && used[i]) i++;
    if (i >= n) {
      const sig = sigOf();
      if (!seen.has(sig)) {
        seen.add(sig);
        packs.push({ groups: groups.map((g) => [...g]), covered: groups.reduce((s, g) => s + g.length, 0), sig });
      }
      return;
    }
    used[i] = true;
    const tried = new Set<string>();
    for (let j = i + 1; j < n; j++) {
      if (used[j]) continue;
      for (let k = j + 1; k < n; k++) {
        if (used[k]) continue;
        const id = tiles[j].key + '+' + tiles[k].key;
        if (tried.has(id)) continue;
        if (!classifyThreeTiles(tiles[i], tiles[j], tiles[k], rule)) continue;
        tried.add(id);
        used[j] = used[k] = true;
        groups.push([i, j, k]);
        rec(i + 1, pairUsed);
        groups.pop();
        used[j] = used[k] = false;
      }
      if (needPair && !pairUsed && tiles[j].key === tiles[i].key) {
        used[j] = true;
        groups.push([i, j]);
        rec(i + 1, true);
        groups.pop();
        used[j] = false;
      }
    }
    rec(i + 1, pairUsed); // tile i stays loose
    used[i] = false;
  };
  rec(0, false);
  if (packs.length === 0) return [];
  packs.sort((a, b) => b.covered - a.covered || a.sig.localeCompare(b.sig));
  const bestCovered = packs[0].covered;
  const out: OrganizeVariant[] = [];
  for (const pk of packs) {
    if (pk.covered < Math.min(bestCovered, 3)) break;
    if (out.length >= maxVariants || Date.now() - t0 > 600) break;
    // Still a possible winning hand with these sets fixed?
    const triples = pk.groups.filter((g) => g.length === 3);
    const inSet = new Set(pk.groups.flat());
    const fake: MauveExposedMeld[] = triples.map((g, x) => ({
      id: `org_${x}`,
      setKind: classifyThreeTiles(tiles[g[0]], tiles[g[1]], tiles[g[2]], rule)!.kind,
      label: 'Set',
      points: 0,
      tiles: g.map((i) => tiles[i]),
      claimedKey: tiles[g[2]].key,
      fromPlayerId: '',
      concealedKong: true,
    }));
    const restTiles = tiles.filter((_, i) => !(triples.flat() as number[]).includes(i));
    const plenty = Object.fromEntries(Object.keys(TILE_META_BY_KEY).map((k) => [k, 99])) as Record<TileTypeKey, number>;
    const r = analyzeHand(restTiles, [...melds, ...fake], rule, plenty, 30);
    if (r.status === 'impossible') continue;
    const ids: string[] = [];
    const breaks: number[] = [];
    for (const g of pk.groups) {
      if (ids.length > 0) breaks.push(ids.length);
      for (const i of g) ids.push(tiles[i].id);
    }
    const loose = tiles.filter((_, i) => !inSet.has(i));
    if (loose.length > 0) {
      if (ids.length > 0) breaks.push(ids.length);
      for (const t of loose) ids.push(t.id);
    }
    out.push({ ids, breaks });
  }
  return out;
}
