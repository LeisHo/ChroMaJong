/**
 * What a hand type is worth in the game, for the sketcher's points line: the points its own examples get from the very scoring the game pays with
 * (scoreTileGroups with the deck's points), and how such a hand reaches the deck's minimum. Nothing here is saved, so it always follows the current points.
 */
import type { DeckScoring } from './deckScoring.ts';
import { isPairsOnlyType, scoreTileGroups, type ConstructorSpec } from './mauveProbability.ts';
import type { TileTypeKey } from './mauveTypes.ts';

export interface TypePoints {
  /** Lowest and highest points of the hand itself (Win / Concealed / Self-draw / Locked not counted). */
  min: number;
  max: number;
  /** How many example hands this was read from (0 = only the type's own points are known). */
  hands: number;
  /** How the lowest of these hands reaches the minimum, in words. */
  reach: string;
}

export function typePoints(type: { points?: number; spec: ConstructorSpec }, examples: TileTypeKey[][][], S: DeckScoring, allDiff: boolean): TypePoints | null {
  if (!type.points) return null;
  // A Jackpot pays its fixed amount and nothing is added to it (shared/deckGame.ts).
  const jackpot = type.spec.hand?.jackpot;
  if (jackpot) {
    const pay = !jackpot.kind && (S.maxPoints ?? 0) > 0 ? (S.maxPoints as number) : type.points;
    return { min: pay, max: pay, hands: 0, reach: pay >= S.minWinPoints ? 'pays this amount and nothing else is added' : `can't reach the minimum of ${S.minWinPoints}: nothing is added to a Jackpot` };
  }
  const hands = [...new Map(examples.map((h) => [JSON.stringify(h), h])).values()]; // the same hand may be saved twice
  const totals = hands.map((h) => scoreTileGroups(h, allDiff).total);
  const min = totals.length ? Math.min(...totals) : type.points;
  const max = totals.length ? Math.max(...totals) : type.points;
  return { min, max, hands: totals.length, reach: reachText(min, S, isPairsOnlyType(type.spec)) };
}

/** The fewest extras that lift a hand of `points` to the minimum. A pairs-only hand (seven pairs) is always concealed. */
function reachText(points: number, S: DeckScoring, alwaysConcealed: boolean): string {
  const need = S.minWinPoints;
  const base = points + S.baseWinPoints + (alwaysConcealed ? S.concealed : 0);
  const always = alwaysConcealed && S.concealed ? ` (always concealed: +${S.concealed})` : '';
  if (base >= need) return `reaches the minimum of ${need} on any win${always}`;
  const extras: Array<[string, number]> = [
    ...(alwaysConcealed ? [] : ([['concealed', S.concealed]] as Array<[string, number]>)),
    ['self-drawn', S.selfDraw],
    ['locked', S.lockedWin],
    ['locked early', S.lockedWin + (S.earlyLock ?? 1)],
  ];
  for (let n = 1; n <= 3; n++) {
    const hits: string[] = [];
    for (let mask = 1; mask < 1 << extras.length; mask++) {
      const pick = extras.filter((_e, i) => mask & (1 << i));
      const names = pick.map((e) => e[0]);
      if (pick.length !== n || (names.includes('locked') && names.includes('locked early'))) continue;
      if (base + pick.reduce((s, e) => s + e[1], 0) < need) continue;
      // "Locked early" is only worth naming where plain "locked" is not enough.
      if (names.includes('locked early') && base + pick.reduce((s, e) => s + (e[0] === 'locked early' ? S.lockedWin : e[1]), 0) >= need) continue;
      hits.push(names.join(' and '));
    }
    if (hits.length) return `reaches the minimum of ${need} only when ${hits.join(', or ')}${always}`;
  }
  return `can't reach the minimum of ${need} on its own, not even concealed, self-drawn and locked early`;
}
