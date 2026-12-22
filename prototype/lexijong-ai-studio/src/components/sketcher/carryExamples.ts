import { BASE_VALUES, buildTypes, valuesOf, type DeckConfig } from '../../../shared/deckConfig.ts';
import type { Workspace } from './sketcherStore.ts';
import { getCarried, getGenExamples, getLastResult, getResultExamples, putCarried } from './resultCache.ts';

/**
 * When the deck changes (a property added or removed), old examples still may apply: every tile is re-written for the new deck.
 * A property that was added gives old tiles no value for it: each value that exists in the new deck is tried (the same value for
 * the whole hand first, then a few mixed ones). The candidates are kept in order; the one that still scores the type is used when
 * the example is shown (the real scorer decides). A tile with no counterpart makes that candidate impossible.
 */
const MAX_CANDIDATES = 8;

export function carryCandidates(ex: string[][], oldCfg: DeckConfig, newCfg: DeckConfig): string[][][] {
  const oldTypes = new Map(buildTypes(oldCfg).map((t) => [t.key, t]));
  const newTypes = buildTypes(newCfg);
  const newKeys = new Set(newTypes.map((t) => t.key));
  const added = newCfg.props.filter((p) => !oldCfg.props.includes(p));
  const keys = [...new Set(ex.flat())];
  // Same properties: the key is the same when it exists (a tile added or removed changes nothing else).
  if (added.length === 0) {
    const m = ex.map((g) => g.map((k) => (newKeys.has(k) && oldCfg.props.join() === newCfg.props.join() ? k : mapTile(k, {}))));
    return m.every((g) => g.every((k) => k !== null)) ? [m as string[][]] : [];
  }
  const valueSets = added.map((p) => valuesOf(newCfg, p as never) as string[]);
  const combos: Array<Record<string, string>> = [];
  const rec = (i: number, cur: Record<string, string>) => {
    if (i === added.length) {
      combos.push({ ...cur });
      return;
    }
    for (const v of valueSets[i].length ? valueSets[i] : [BASE_VALUES[added[i] as 'fill'][0]]) rec(i + 1, { ...cur, [added[i]]: v });
  };
  rec(0, {});

  function mapTile(key: string, assign: Record<string, string>): string | null {
    const o = oldTypes.get(key);
    if (!o) return null;
    const vals: Record<string, string | undefined> = { ...o.props };
    if (!o.special) for (const p of newCfg.props) if (vals[p] === undefined) vals[p] = assign[p] ?? BASE_VALUES[p as 'fill'][0];
    const hit = newTypes.find((t) => t.special === o.special && newCfg.props.every((p) => t.props[p] === vals[p]) && (!o.special || t.color === o.color));
    return hit ? hit.key : null;
  }
  const apply = (pick: (key: string) => Record<string, string>): string[][] | null => {
    const per = new Map<string, string | null>();
    for (const k of keys) per.set(k, mapTile(k, pick(k)));
    const out = ex.map((g) => g.map((k) => per.get(k) ?? null));
    return out.every((g) => g.every((k) => k !== null)) ? (out as string[][]) : null;
  };
  const cands: string[][][] = [];
  const seen = new Set<string>();
  const add = (c: string[][] | null) => {
    if (!c) return;
    const sig = c.map((g) => g.join('.')).join('|');
    if (!seen.has(sig) && cands.length < MAX_CANDIDATES) {
      seen.add(sig);
      cands.push(c);
    }
  };
  for (const combo of combos) add(apply(() => combo)); // one value for the whole hand
  // Keep every set the kind it was: the tiles of one set must all differ in the new property (identical tiles stay identical).
  // That is a colouring of the tiles that share a set; try it in a few rotations.
  const nodes = keys;
  const edges = new Map<string, Set<string>>();
  for (const k of nodes) edges.set(k, new Set());
  for (const g of ex) {
    const u = [...new Set(g)];
    if (g.length >= 3 && u.length > 1) for (const x of u) for (const y of u) if (x !== y) edges.get(x)!.add(y);
  }
  const V = combos.length;
  for (let shift = 0; shift < V && shift < 4; shift++) {
    const col = new Map<string, number>();
    const tryColor = (idx: number): boolean => {
      if (idx === nodes.length) return true;
      const k = nodes[idx];
      for (let c0 = 0; c0 < V; c0++) {
        const c = (c0 + shift) % V;
        if ([...edges.get(k)!].some((n) => col.get(n) === c)) continue;
        col.set(k, c);
        if (tryColor(idx + 1)) return true;
        col.delete(k);
      }
      return false;
    };
    if (tryColor(0)) add(apply((k) => combos[col.get(k) ?? 0]));
  }
  for (let i = 0; i < 4; i++) add(apply(() => combos[(Math.random() * combos.length) | 0])); // mixed
  return cands;
}

/**
 * Called when the deck's tiles / properties change: every hand and set type notes which deck its examples were made for, so they can be
 * re-written for the new one (nothing is copied: the examples stay where they are). A note that already points at the type's last result
 * is kept, so adding a property and removing it again still reaches the first deck.
 */
export function carryExamplesToDeck(ws: Workspace, oldCfg: DeckConfig, _newCfg: DeckConfig): void {
  try {
    for (const c of ws.constructors ?? []) {
      const last = getLastResult(c.id);
      const gen = getGenExamples(c.id);
      if (!last && gen.length === 0) continue;
      const have = getCarried(c.id);
      if (have && have.results === last?.key) continue;
      putCarried(c.id, { from: oldCfg, ...(last ? { results: last.key } : {}), ...(gen.length ? { gen } : {}) });
    }
  } catch {
    // carrying is a convenience: a failure never blocks the deck change
  }
}

/** The carried examples of a type, re-written as candidates for the current deck (each: candidate versions, best first). */
export function carriedCandidates(studyId: string, cfg: DeckConfig): string[][][][] {
  const note = getCarried(studyId);
  if (!note) return [];
  const from = note.from as DeckConfig;
  const out: string[][][][] = [];
  for (const ex of [...getResultExamples(note.results), ...(note.gen ?? [])]) {
    const c = carryCandidates(ex, from, cfg);
    if (c.length) out.push(c);
  }
  return out;
}
