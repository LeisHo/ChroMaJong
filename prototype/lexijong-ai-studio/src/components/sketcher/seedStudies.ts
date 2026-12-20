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
    spec.hand = { props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, propsOr: false, sameProp: true, quadsAsTriples: true, ...(free ? { specialsFree: true } : {}) };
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

const FLAG_SP = 'chromajong.seeded.specialsets.v1';

/**
 * One time, in the deck that has a QUAD set type: adds "SPECIAL TRIPLE" (3 identical special tiles, 1 point) and
 * "SPECIAL QUAD" (4 identical special tiles, 1 point). They stack with TRIPLE and QUAD, so a special quad is worth 2.
 * The old CLOVERS row (1 point for clover triples only) is set to 0 so clovers are not paid twice.
 */
export function seedSpecialSets(list: ConstructorStudy[]): ConstructorStudy[] {
  if (typeof localStorage === 'undefined' || localStorage.getItem(FLAG_SP)) return list;
  const base = list.find((c) => c.name === 'QUAD' && c.kind === 'set');
  if (!base || list.some((c) => c.name === 'SPECIAL TRIPLE')) return list;
  const make = (name: string, size: number, id: string): ConstructorStudy => {
    const spec = JSON.parse(JSON.stringify(base.spec)) as ConstructorStudy['spec'];
    spec.slots = [{ ...spec.slots[0], size, kinds: ['pure_triple'], specials: 'only', sharedCounts: size === 4 ? spec.slots[0].sharedCounts : [] }];
    return { id, name, kind: 'set', spec, points: 1, migrated4: true, ...(size === 4 ? { claim: base.claim, drawExtra: base.drawExtra, exposeOnTurn: base.exposeOnTurn } : {}), description: '' } as ConstructorStudy;
  };
  const n = list.length;
  return [...list, make('SPECIAL TRIPLE', 3, `c_spset_a${n}`)];
}

export function markSpecialSetsSeeded(list: ConstructorStudy[]): void {
  if (typeof localStorage !== 'undefined' && list.some((c) => c.name === 'SPECIAL TRIPLE')) localStorage.setItem(FLAG_SP, '1');
}

const FLAG_ON = 'chromajong.seeded.specialson.v1';

/**
 * One time: the "+ Specials" hand types (specials allowed, ignored by the property rule) are switched back ON
 * (an earlier version had switched them off). The "+ Specials Too" twins stay on; the two never stack.
 */
export function switchOnPlusSpecials(list: ConstructorStudy[]): ConstructorStudy[] {
  if (typeof localStorage === 'undefined' || localStorage.getItem(FLAG_ON)) return list;
  if (!list.some((c) => (c.kind ?? 'hand') === 'hand' && c.name.startsWith('Across Hand'))) return list;
  localStorage.setItem(FLAG_ON, '1');
  return list.map((c) => ((c.kind ?? 'hand') === 'hand' && /\+\s*Specials\s*$/.test(c.name) && c.spec.hand?.specialsFree && c.off ? { ...c, off: false } : c));
}

const FLAG_TOO = 'chromajong.seeded.toopoints.v1';
const norm = (n: string) => n.replace(/\s+/g, ' ').trim();

/** One time: a "+ Specials Too" hand type pays its "+ Specials" twin's points plus 1 (specials also fit the property rule). */
export function bumpSpecialsTooPoints(list: ConstructorStudy[]): ConstructorStudy[] {
  if (typeof localStorage === 'undefined' || localStorage.getItem(FLAG_TOO)) return list;
  if (!list.some((c) => (c.kind ?? 'hand') === 'hand' && c.name.startsWith('Across Hand'))) return list;
  localStorage.setItem(FLAG_TOO, '1');
  return list.map((c) => {
    if ((c.kind ?? 'hand') !== 'hand' || !/\+ Specials Too$/.test(norm(c.name))) return c;
    const twin = list.find((x) => (x.kind ?? 'hand') === 'hand' && norm(x.name) === norm(c.name).replace(/ Too$/, ''));
    if (!twin || (twin.points ?? 0) <= 0 || (c.points ?? 0) > (twin.points ?? 0)) return c;
    return { ...c, points: (twin.points ?? 0) + 1, autoPoints: false };
  });
}

const FLAG_Q0 = 'chromajong.seeded.specialquad0.v1';

/** One time: a special quad adds no point of its own (SPECIAL QUAD is worth 0, so it scores as a plain Quad). */
export function zeroSpecialQuad(list: ConstructorStudy[]): ConstructorStudy[] {
  if (typeof localStorage === 'undefined' || localStorage.getItem(FLAG_Q0)) return list;
  if (!list.some((c) => c.name === 'SPECIAL QUAD')) return list;
  localStorage.setItem(FLAG_Q0, '1');
  return list.map((c) => (c.name === 'SPECIAL QUAD' && c.points ? { ...c, points: 0 } : c));
}

const FLAG_CQ = 'chromajong.seeded.cloverquad.v1';

/**
 * One time: Quad +1, Clover triple +1 (the CLOVERS row), Clover quad +2 (Quad plus a "CLOVER QUAD" +1 type).
 * Other special triples and quads score like standard tiles: SPECIAL TRIPLE / SPECIAL QUAD are worth 0.
 */
export function seedCloverQuad(list: ConstructorStudy[], setRules: Array<{ name: string; slot: ConstructorStudy['spec']['slots'][number] }>): ConstructorStudy[] {
  if (typeof localStorage === 'undefined' || localStorage.getItem(FLAG_CQ)) return list;
  const quad = list.find((c) => c.name === 'QUAD' && c.kind === 'set');
  const clover = setRules.find((r) => r.name === 'CLOVERS');
  if (!quad || !clover) return list;
  const zeroed = list.map((c) => ((c.name === 'SPECIAL TRIPLE' || c.name === 'SPECIAL QUAD') && c.points ? { ...c, points: 0 } : c));
  if (zeroed.some((c) => c.name === 'CLOVER QUAD')) return zeroed;
  const spec = JSON.parse(JSON.stringify(quad.spec)) as ConstructorStudy['spec'];
  spec.slots = [{ ...JSON.parse(JSON.stringify(clover.slot)), size: 4, kinds: ['pure_triple'], specials: 'only', sharedCounts: quad.spec.slots[0].sharedCounts }];
  const q: ConstructorStudy = { id: `c_cloverquad${list.length}`, name: 'CLOVER QUAD', kind: 'set', spec, points: 1, migrated4: true, claim: quad.claim, drawExtra: quad.drawExtra, exposeOnTurn: quad.exposeOnTurn, description: '' } as ConstructorStudy;
  return [...zeroed, q];
}

export function markCloverQuadSeeded(list: ConstructorStudy[]): void {
  if (typeof localStorage !== 'undefined' && list.some((c) => c.name === 'CLOVER QUAD')) localStorage.setItem(FLAG_CQ, '1');
}

const FLAG_QT = 'chromajong.seeded.quadsintypes.v1';

/** One time: every hand type counts quads in its odds and examples (a quad is one set, and the extra tile is dealt into the hand). Results are recalculated. */
export function countQuadsInHandTypes(list: ConstructorStudy[]): ConstructorStudy[] {
  if (typeof localStorage === 'undefined' || localStorage.getItem(FLAG_QT)) return list;
  if (!list.some((c) => (c.kind ?? 'hand') === 'hand')) return list;
  localStorage.setItem(FLAG_QT, '1');
  return list.map((c) => ((c.kind ?? 'hand') === 'hand' && c.spec.numSets > 1 && !c.spec.hand.quadsAsTriples ? { ...c, spec: { ...c.spec, hand: { ...c.spec.hand, quadsAsTriples: true } } } : c));
}
