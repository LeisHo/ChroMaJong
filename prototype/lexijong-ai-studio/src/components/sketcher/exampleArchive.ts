import { TYPE_INDEX, TYPES } from '../../../shared/deckConfig.ts';

/**
 * Facts about one example hand, kept with it in the archive as plain numbers (0/1 flags and counts: nothing in words), so hands can be
 * found by comparing numbers later. Fixed order (version 1; a later version may only append):
 *  0 version (2)   1 groups   2 has a pair (0/1)   3 triples   4 quads or longer   5 special tiles in the hand
 *  6..13  for color, count, shape, fill in turn: distinct values counting the pair, then distinct values leaving the pair out
 *  14 every special tile of the deck is in the hand (0/1)   15 no tile repeats outside the pair, and the pair's tile is not in another group (0/1)
 *  16 no two groups are identical (0/1)   17 the pair adds no new value for any property (0/1: "the pair also satisfies the whole-hand rules")
 */
export const HAND_FACTS_PROPS = ['color', 'count', 'shape', 'fill'] as const;
export function handFacts(g: string[][]): number[] {
  const withPair: Record<string, Set<string>> = {};
  const noPair: Record<string, Set<string>> = {};
  const inHand = new Set<string>();
  let specials = 0, pairs = 0, triples = 0, quads = 0;
  for (const set of g) {
    const isPair = set.length === 2;
    if (isPair) pairs++;
    else if (set.length === 3) triples++;
    else if (set.length >= 4) quads++;
    for (const k of set) {
      inHand.add(k);
      const ix = TYPE_INDEX[k];
      const t = ix === undefined ? undefined : TYPES[ix];
      if (!t) continue;
      if (t.special) specials++;
      else for (const p of HAND_FACTS_PROPS) {
        const v = t.props[p];
        if (v === undefined) continue;
        (withPair[p] ??= new Set()).add(v);
        if (!isPair) (noPair[p] ??= new Set()).add(v);
      }
    }
  }
  const dist = HAND_FACTS_PROPS.flatMap((p) => [withPair[p]?.size ?? 0, noPair[p]?.size ?? 0]);
  const deckSpecials = TYPES.filter((t) => t.special);
  const allSpecials = deckSpecials.length > 0 && deckSpecials.every((t) => inHand.has(t.key)) ? 1 : 0;
  const others = new Set<string>();
  let noRepeat = 1;
  for (const set of g) {
    if (set.length === 2) continue;
    const uniq = new Set(set);
    for (const k of uniq) if (others.has(k)) noRepeat = 0;
    for (const k of uniq) others.add(k);
  }
  for (const set of g) if (set.length === 2 && others.has(set[0])) noRepeat = 0;
  const sigs = g.map((x) => [...x].sort().join('.'));
  const distinct = new Set(sigs).size === sigs.length ? 1 : 0;
  const pairFits = HAND_FACTS_PROPS.every((_p, i) => dist[i * 2] === dist[i * 2 + 1]) ? 1 : 0;
  return [2, g.length, pairs > 0 ? 1 : 0, triples, quads, specials, ...dist, allSpecials, noRepeat, distinct, pairFits];
}

/** A short text hash (for "which rules and deck were these examples made for"). */
export function textHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}${s.length.toString(36)}`;
}
