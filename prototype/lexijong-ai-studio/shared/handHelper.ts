import type { MauveExposedMeld, MauveRuleConfig, MauveTile, TileTypeKey } from './mauveTypes.ts';
import { findMauveWaitsForHand, findWinningMauvePartition, MAUVE_SCORING, mauveKongCount, TILE_META_BY_KEY } from './mauveEngine.ts';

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
  timeMs: number = TIME_MS
): HelperResult {
  const min = rule.minWinPoints;
  const exposedCount = melds.reduce((s, m) => s + m.tiles.length, 0);
  const target = rule.targetTiles + mauveKongCount(melds);
  const cFinal = target - exposedCount;
  const c = concealed.length;
  const t0 = Date.now();
  const out: HelperResult = { status: 'unknown', concealed: c, min, away: null, bestPoints: null, needs: [], partial: false };

  const now = findWinningMauvePartition(concealed, melds, rule, { selfDraw: true });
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
      if (Date.now() - t0 > timeMs) {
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
        const res = findWinningMauvePartition(hand, melds, rule, { selfDraw: true });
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
      out.needs = d <= 2 ? list.slice(0, 8) : [];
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
    for (const w of findMauveWaitsForHand(rest, melds, rule, plenty)) {
      if (!w.meetsThreshold && (!below || w.bestSetPoints > below.pts)) {
        below = { key: w.key, pts: w.bestSetPoints, sets: w.sets.map((x) => x.label) };
      }
    }
  });
  if (below) {
    const b = below as { key: TileTypeKey; pts: number; sets: string[] };
    return `Can't lock: it would win on ${TILE_META_BY_KEY[b.key]?.label ?? b.key} but score only ${b.pts} pts (min ${rule.minWinPoints}). It forms ${b.sets.join(' + ')}; exposed: ${exposed}.`;
  }
  const r = analyzeHand(concealed, melds, rule, plenty);
  if (r.status === 'impossible') {
    return `Can't lock: with exposed sets (${exposed}) the hand can't reach ${rule.minWinPoints} pts${r.bestPoints != null ? ` (best ${r.bestPoints})` : ''}.`;
  }
  if (r.away != null && r.away > 1) return `Can't lock: ${r.away} tiles from winning, not 1. Exposed: ${exposed}.`;
  return "Can't lock: your hand is not one tile from winning.";
}
