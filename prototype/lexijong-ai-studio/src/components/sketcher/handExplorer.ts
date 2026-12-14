import { PROPS, PROP_NAME, TILE_META } from '../../../shared/deckConfig.ts';
import { TYPES, activeScoring, classifyTriple, isJackpotTypeKeys, jackpotPatterns, jackpotSpecialIdx, scoreTileGroups } from '../../../shared/mauveProbability.ts';
import type { TileTypeKey } from '../../../shared/mauveTypes.ts';

export interface FoundSet {
  /** Positions of the 3 tiles in the key list that was searched. */
  idx: [number, number, number];
  keys: TileTypeKey[];
  label: string;
  /** Points of this set on its own (set points + the patterns it makes as a one-set hand). */
  points: number;
}

export interface HandExploration {
  sets: FoundSet[];
  /** Every way to split all the tiles into valid sets (each is a list of groups of positions). */
  arrangements: number[][][];
  arrangementsCapped: boolean;
  /** Only when the tile count is a multiple of 3 and small enough to search. */
  arrangementsSearched: boolean;
}

const cache = new Map<string, HandExploration>();
/** Forget cached results (the deck or its scoring changed). */
export function clearExploreCache(): void {
  cache.clear();
}
const MAX_ARRANGEMENTS = 400;
const MAX_NODES = 300_000;

/** All possible sets (overlap allowed, each different tile-type triple once) and all winning splits. */
export function exploreHand(keys: TileTypeKey[], allDiff: boolean): HandExploration {
  const sig = `${allDiff ? 1 : 0}|${keys.join(',')}`;
  const hit = cache.get(sig);
  if (hit) return hit;
  const n = keys.length;
  const setLabel = (i: number, j: number, k: number): string | null => {
    const trip = [keys[i], keys[j], keys[k]];
    const r = classifyTriple(trip, allDiff);
    if (!r) return null;
    // Name the matching properties: "1-match: color".
    const m = /^set_(\d+)same$/.exec(r.kind);
    if (!m || Number(m[1]) === 0) return r.label;
    const same = PROPS.filter((p) => trip.every((t) => TILE_META[t]?.props[p] === TILE_META[trip[0]]?.props[p]));
    return same.length ? `${m[1]}-match: ${same.map((p) => (PROP_NAME[p] ?? p).toLowerCase()).join(', ')}` : r.label;
  };

  const sets: FoundSet[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const label = setLabel(i, j, k);
        if (!label) continue;
        const trip = [keys[i], keys[j], keys[k]];
        const id = [...trip].sort().join('+');
        if (seen.has(id)) continue;
        seen.add(id);
        sets.push({ idx: [i, j, k], keys: trip, label, points: scoreTileGroups([trip], allDiff).total });
      }

  const arrangements: number[][][] = [];
  let capped = false;
  const searched = n >= 3 && n % 3 === 0 && n <= 15;
  if (searched) {
    const used = new Array(n).fill(false);
    const chosen: number[][] = [];
    const seenArr = new Set<string>();
    let nodes = 0;
    const rec = () => {
      if (capped) return;
      const first = used.indexOf(false);
      if (first === -1) {
        const id = chosen
          .map((g) => g.map((x) => keys[x]).sort().join('+'))
          .sort()
          .join('|');
        if (!seenArr.has(id)) {
          seenArr.add(id);
          arrangements.push(chosen.map((g) => [...g]));
          if (arrangements.length >= MAX_ARRANGEMENTS) capped = true;
        }
        return;
      }
      used[first] = true;
      const tried = new Set<string>();
      for (let j = first + 1; j < n && !capped; j++) {
        if (used[j]) continue;
        for (let k = j + 1; k < n; k++) {
          if (used[k]) continue;
          const pairId = `${keys[j]}+${keys[k]}`;
          if (tried.has(pairId)) continue;
          if (++nodes > MAX_NODES) {
            capped = true;
            break;
          }
          if (!setLabel(first, j, k)) continue;
          tried.add(pairId);
          used[j] = used[k] = true;
          chosen.push([first, j, k]);
          rec();
          chosen.pop();
          used[j] = used[k] = false;
        }
      }
      used[first] = false;
    };
    rec();
  }
  const res = { sets, arrangements, arrangementsCapped: capped, arrangementsSearched: searched };
  if (cache.size > 200) cache.clear();
  cache.set(sig, res);
  return res;
}

/** The 12 tiles form the "Truly Bad Hand" jackpot. */
export function isJackpotKeys(keys: TileTypeKey[]): boolean {
  return activeScoring().jackpot.enabled && isJackpotTypeKeys(keys);
}

export function jackpotSpecialKeys(): TileTypeKey[] {
  return jackpotSpecialIdx().map((i) => TYPES[i].key);
}

export function jackpotExampleCount(): number {
  return jackpotPatterns().length;
}

/** Example jackpot hand number `i` (9 set-free tiles, 3 of each value in two properties, then Clover, Moon, Sun). */
export function jackpotExampleKeys(i: number): TileTypeKey[] {
  const pats = jackpotPatterns();
  if (pats.length === 0) return [];
  const pat = pats[((i % pats.length) + pats.length) % pats.length];
  return [...pat.map((ix) => TYPES[ix].key), ...jackpotSpecialKeys()];
}
