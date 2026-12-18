import type { ConstructorStudy } from './sketcherStore.ts';

const FLAG = 'chromajong.seeded.sameprop.v1';
const MARKER = 'Across Hand: 1 Property Matches + Specials';

/**
 * One time, in the deck that has the "Across Hand" hand types: adds the "same property in every set" hand type
 * (every set matches on one property, the same property in every set, any values), 4 points,
 * in its two specials versions (specials don't count / specials count). Uncalculated: press Recalculate uncalculated.
 */
export function seedSamePropStudies(list: ConstructorStudy[]): ConstructorStudy[] {
  if (typeof localStorage === 'undefined' || localStorage.getItem(FLAG)) return list;
  const base = list.find((c) => c.name === MARKER);
  if (!base) return list;
  if (list.some((c) => c.name.startsWith('Across Hand: Same Property Sets'))) return list;
  const make = (suffix: string, free: boolean, id: string): ConstructorStudy => {
    const spec = JSON.parse(JSON.stringify(base.spec)) as ConstructorStudy['spec'];
    spec.hand = { props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, propsOr: false, sameProp: true, ...(free ? { specialsFree: true } : {}) };
    spec.slots.forEach((s) => { s.specials = 'allow'; });
    return {
      id,
      name: `Across Hand: Same Property Sets${suffix}`,
      kind: 'hand',
      spec,
      points: 4,
      autoPoints: false,
      migrated4: true,
      description: 'Every set matches on one property, and it is the same property in every set. The values can differ.',
    };
  };
  const n = list.length;
  return [...list, make(' + Specials', true, `c_sameprop_a${n}`), make(' + Specials Too', false, `c_sameprop_b${n}`)];
}

/** Call once the seeded types are part of the open deck, so deleting them later keeps them gone. */
export function markSamePropSeeded(list: ConstructorStudy[]): void {
  if (typeof localStorage !== 'undefined' && list.some((c) => c.name.startsWith('Across Hand: Same Property Sets'))) localStorage.setItem(FLAG, '1');
}
