/**
 * Kind of Special, Very Special and Only Specials (Leis, 12-26 9:22 AM EST, voice) replace the old "Very Special" in COLOR EXPANDED and its copy (once per deck, by exact id: oneTimeFixes.ts).
 * They follow the deck's special GROUPS (Flat, 3D), never fixed symbols. A Quad counts as a Triple. They never stack with each other: the one paying the most is paid (stack group).
 *   Kind of Special     all four Flat specials are represented, each as a Triple (or Quad) of its own or as the pair; the other set is free. 18 points.
 *   Kind of Special 3D  all three 3D specials are represented, each by a Triple (or Quad) of its own; the other set and the pair are free. 18 points. (Leis's "Kind of Special" has two ways to win; a type
 *                       has one rule, so the second way is its own type with the same points. The two can never both be true: together they need more than 14 tiles.)
 *   Very Special        all four Flat specials, each as a Triple (or Quad) of its own (the pair is free). 20 points.
 *   Only Specials       every tile of the hand is a special, from either group, the pair included; the Specials set is allowed. 20 points: by Leis's rule (18 or 20, whichever it is closer to by odds) 12-26 9:3x AM EST: exact count 4,608 ways in 4.25e18 deals (1.1e-15) against about 4.6e4 ways for Very Special (1.1e-14) and thousands of times more for Kind of Special, so it is closest to Very Special.
 * The Specials set (one of each of the four Flat specials in one group) does not count as representing them.
 */
type Any = Record<string, any>;
const anyProps = (): Any => ({ color: { rel: 'any', values: [] }, count: { rel: 'any', values: [] }, shape: { rel: 'any', values: [] }, fill: { rel: 'any', values: [] } });
const SETS = ['set_0same', 'set_1same', 'set_2same', 'pure_triple'];
const slot = (size: number, specials: 'allow' | 'only'): Any => ({ size, kinds: size === 2 ? ['pure_triple', 'set_2same', 'set_1same'] : SETS, specials, props: anyProps(), sequence: false, sharedCounts: size === 2 ? [3] : [] });
const hand = (extra: Any): Any => ({ props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, quadsAsTriples: true, stackGroup: 'specials-family', ...extra });

export const OLD_VERY_SPECIAL_ID = 'c_rw_fourspecials_sm_ex';

export function specialsFamilyTypes(): Any[] {
  const mk = (id: string, name: string, points: number | undefined, description: string, userDescription: string, specials: 'allow' | 'only', h: Any): Any => ({
    id, name, kind: 'hand', migrated4: true, ...(points !== undefined ? { points } : {}), description, userDescription,
    spec: { numSets: 5, uniform: false, slots: [slot(3, specials), slot(3, specials), slot(3, specials), slot(3, specials), slot(2, specials)], hand: hand(h), bySize: true, sharedAll: false },
  });
  return [
    mk('c_vs_kind_ex', 'Kind of Special', 18, 'All four Flat specials, each as a Triple of its own or as the pair', 'All four Flat specials are in the hand, each as a Triple (or Quad) of its own, one of them may be the pair. The other set is free. The Specials set does not count for this. It never stacks with Very Special or Only Specials.', 'allow', { specialsRepresented: { groups: ['flat'], pairCounts: true } }),
    mk('c_vs_kind3d_ex', 'Kind of Special 3D', 18, 'A Triple of each of the three 3D specials', 'A Triple (or Quad) of each of the 3D specials; the other set and the pair are free. The second way to win Kind of Special. It never stacks with Very Special or Only Specials.', 'allow', { specialsRepresented: { groups: ['3d'], pairCounts: false } }),
    mk('c_vs_very_ex', 'Very Special', 20, 'A Triple of each of the four Flat specials', 'A Triple (or Quad) of each of the four Flat specials, any pair. The Specials set does not count for this. It never stacks with Kind of Special or Only Specials.', 'allow', { specialsRepresented: { groups: ['flat'], pairCounts: false } }),
    mk('c_vs_only_ex', 'Only Specials', 20, 'Every tile of the hand is a special', 'The entire hand is specials, from either group, the pair included. The Specials set is allowed. It never stacks with Kind of Special or Very Special.', 'only', {}),
  ];
}
