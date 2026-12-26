import { scoreTileGroups, handRuleTieStricter, activeHandRule } from './mauveProbability.ts';

/**
 * Examples of a hand type must show that type, not a stronger one: a hand that also fits another switched-on type that scores more points,
 * or (equal points) is less probable, is not an example of this one. `pOf` is the probability of each type by id (unknown = never outranks).
 * Only types in the active scoring count (switched on, with points). Uses the active scoring, so activateDeck must have been called.
 */
export function outrankedBy(groups: string[][], selfId: string, pOf: Record<string, number>): boolean {
  return outrankedByName(groups, selfId, pOf) !== null;
}
/** The name of the first type that outranks this hand for the type, or null. */
export function outrankedByName(groups: string[][], selfId: string, pOf: Record<string, number>): string | null {
  return outrankedDetail(groups, selfId, pOf)?.name ?? null;
}
/** Like outrankedByName, with the points of both types and whether it won on points or (equal points) on rarity. */
export function outrankedDetail(groups: string[][], selfId: string, pOf: Record<string, number>): { name: string; points: number; myPoints: number } | null {
  let res;
  try { res = scoreTileGroups(groups, true); } catch { return null; }
  const matched = res.matchedTypes ?? [];
  const me = matched.find((m) => m.id === selfId);
  const myPoints = me?.points ?? 1;
  const myP = pOf[selfId];
  for (const m of matched) {
    if (!m.id || m.id === selfId) continue;
    if (m.points > myPoints) return { name: m.name, points: m.points, myPoints };
    if (m.points === myPoints) {
      // same points: a type that accepts only hands this one accepts pays instead (from the settings, so it works before anything is calculated)
      const mine = activeHandRule(selfId), theirs = activeHandRule(m.id);
      if (mine && theirs && handRuleTieStricter(theirs, mine)) return { name: m.name, points: m.points, myPoints };
      const op = pOf[m.id];
      if (op !== undefined && myP !== undefined && op < myP) return { name: m.name, points: m.points, myPoints };
    }
  }
  return null;
}
