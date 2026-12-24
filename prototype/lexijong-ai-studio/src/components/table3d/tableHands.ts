import type { ModelTile } from '../../../shared/deckConfig.ts';

/**
 * Just enough set knowledge for the 3D table to show believable claims and wins. It is not the game's scoring: no points, no minimum, no hand types.
 * Tiles are numbers (their place in the deck's tile list). A set of three is the same tile three times, or regular tiles where every
 * property is either the same on all three or different on all three.
 */
export type SetCheck = (a: number, b: number, c: number) => number;

/** How many properties three tiles share (all of them = the same tile), or -1 when they are no set. */
export function setChecker(tiles: ModelTile[], props: string[]): SetCheck {
  return (a, b, c) => {
    if (a === b && b === c) return props.length;
    const t = [tiles[a], tiles[b], tiles[c]];
    if (t.some((x) => !x || x.special)) return -1;
    let same = 0;
    for (const p of props) {
      const n = new Set(t.map((x) => String(x.props[p]))).size;
      if (n === 2) return -1;
      if (n === 1) same++;
    }
    return same;
  };
}

/** Splits a hand into as many full sets as possible (up to `max`); the rest is what is left over. Both are positions in `hand`. */
export function splitHand(hand: number[], check: SetCheck, max: number): { sets: number[][]; rest: number[] } {
  let best: number[][] = [], tries = 0;
  const go = (left: number[], sets: number[][]) => {
    if (sets.length > best.length) best = sets;
    if (best.length >= max || left.length < 3 || ++tries > 20000) return;
    if (sets.length + Math.floor(left.length / 3) <= best.length) return;
    const [a, ...more] = left;
    for (let i = 0; i < more.length; i++) for (let j = i + 1; j < more.length; j++) {
      if (check(hand[a], hand[more[i]], hand[more[j]]) < 0) continue;
      go(more.filter((_x, k) => k !== i && k !== j), [...sets, [a, more[i], more[j]]]);
      if (best.length >= max || tries > 20000) return;
    }
    go(more, sets);
  };
  go(hand.map((_x, i) => i), []);
  const used = new Set(best.flat());
  return { sets: best, rest: hand.map((_x, i) => i).filter((i) => !used.has(i)) };
}

export interface WinPlan {
  /** The finished hand: groups of positions in the hand, or a needed tile written as { need: index in `needed` }. */
  groups: Array<Array<number | { need: number }>>;
  /** Tiles the hand still needs. The last one is the winning tile; the others trade places with `extra`. */
  needed: number[];
  /** Positions in the hand that do not fit. */
  extra: number[];
}

/** The nearest winning hand (`sets` sets and a pair) to a hand of 3 x sets + 1 tiles, using only tiles that `free` still has. */
export function planWin(hand: number[], sets: number, check: SetCheck, free: Map<number, number>): WinPlan | null {
  const left = new Map(free), needed: number[] = [], groups: WinPlan['groups'] = [];
  const has = (t: number, n = 1) => (left.get(t) ?? 0) >= n;
  const need = (t: number) => { left.set(t, left.get(t)! - 1); needed.push(t); return { need: needed.length - 1 }; };
  const split = splitHand(hand, check, sets);
  const rest = [...split.rest];
  const take = (i: number) => rest.splice(rest.indexOf(i), 1)[0];
  groups.push(...split.sets);
  // The pair first when it is there already, so a set does not break it up.
  let pair: WinPlan['groups'][number] | null = null;
  for (const i of rest) {
    const j = rest.find((q) => q !== i && hand[q] === hand[i]);
    if (j !== undefined) { take(i); take(j); pair = [i, j]; break; }
  }
  while (groups.length < sets) {
    let found: [number, number, number] | null = null, most = -1;
    for (const i of rest) for (const j of rest) {
      if (j <= i) continue;
      for (const z of left.keys()) {
        const v = has(z) ? check(hand[i], hand[j], z) : -1;
        if (v > most) { most = v; found = [i, j, z]; }
      }
    }
    if (found) { take(found[0]); take(found[1]); groups.push([found[0], found[1], need(found[2])]); continue; }
    const one = rest.find((i) => has(hand[i], 2));
    if (one !== undefined) { take(one); groups.push([one, need(hand[one]), need(hand[one])]); continue; }
    const any = [...left].find(([, n]) => n >= 3)?.[0];
    if (any === undefined) return null;
    groups.push([need(any), need(any), need(any)]);
  }
  if (!pair) {
    const one = rest.find((i) => has(hand[i]));
    const any = [...left].find(([, n]) => n >= 2)?.[0];
    if (one !== undefined) { take(one); pair = [one, need(hand[one])]; } else if (any !== undefined) pair = [need(any), need(any)]; else return null;
  }
  groups.push(pair);
  return { groups, needed, extra: rest };
}
