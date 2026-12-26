import { slotSize, sharedNeed, PROPS, type ConstructorSpec, type SlotRule } from '../../../shared/mauveProbability.ts';

/**
 * Settings of a hand type that can never all be true together. Used two ways: the editor greys out an option that would create one of
 * these (with the reason on hover), and a saved type that already has one shows a warning (nothing is changed for it).
 * Only combinations that are impossible are listed; a rare combination is never a conflict.
 */
export interface HandConflict {
  id: string;
  /** The settings that clash, in plain words. */
  text: string;
}

const groupSlots = (spec: ConstructorSpec): SlotRule[] => {
  const n = Math.max(0, Math.round(spec.numSets));
  return spec.uniform ? Array.from({ length: n }, () => spec.slots[0]).filter(Boolean) : spec.slots.slice(0, n);
};

export function handConflicts(spec: ConstructorSpec): HandConflict[] {
  const out: HandConflict[] = [];
  const h = spec.hand;
  if (!h) return out;
  const sl = groupSlots(spec);
  const sets = sl.filter((x) => slotSize(x) >= 3);
  const only3 = sets.filter((x) => slotSize(x) === 3);
  const noSpecials = sl.length > 0 && sl.every((x) => x.specials === 'exclude');
  const add = (id: string, text: string) => out.push({ id, text });
  // "Must Be an Existing Tile" (a group of 1 or 2 tiles whose tile is also in a set of 3 or 4).
  if (sl.some((x) => x.mustExist && slotSize(x) <= 2)) {
    if (sets.length === 0) add('must-nosets', '"Must Be an Existing Tile" needs at least one set of 3 or 4 tiles in the hand.');
    if (h.noRepeats) add('must-norepeat', '"Must Be an Existing Tile" together with "No repeated tiles" (the tile would be in the hand twice).');
  }
  if (sl.length < 2) return out; // the whole-hand conditions only exist for hands of several groups
  if (h.pureMin > h.pureMax) add('pure-minmax', `Triples: the minimum (${h.pureMin}) is above the maximum (${h.pureMax}).`);
  if (h.pureMin > sets.length) add('pure-min-sets', `Triples: at least ${h.pureMin}, but the hand has only ${sets.length} sets of 3 or more tiles.`);
  if (h.specialTriplesMin > sets.length) add('sptrip-sets', `Special triples: at least ${h.specialTriplesMin}, but the hand has only ${sets.length} sets of 3 or more tiles.`);
  if (noSpecials && h.allSpecials) add('nospecials-allspecials', 'Specials Not Allowed together with "the hand holds every special".');
  if (noSpecials && h.specialTriplesMin > 0) add('nospecials-sptrip', 'Specials Not Allowed together with "Special triples: at least ' + h.specialTriplesMin + '".');
  if (h.noRepeats && h.pureMin > 0) add('norepeat-pure', '"No repeated tiles" together with "Triples: at least ' + h.pureMin + '" (a triple is 3 identical tiles).');
  if (h.noRepeats && only3.length > 0 && only3.every((x) => x.kinds.length === 1 && x.kinds[0] === 'pure_triple')) add('norepeat-tripleonly', '"No repeated tiles" together with sets that can only be Triples (3 identical tiles).');
  if (h.noRepeats && (h.repeatSets ?? 0) > 1) add('norepeat-repeatsets', '"No repeated tiles" together with "Repeated sets: at least ' + h.repeatSets + '".');
  if (h.distinctSets && (h.repeatSets ?? 0) > 1) add('distinct-repeatsets', '"No repeated set" together with "Repeated sets: at least ' + h.repeatSets + '".');
  if ((h.repeatSets ?? 0) > sets.length) add('repeatsets-sets', `Repeated sets: at least ${h.repeatSets}, but the hand has only ${sets.length} sets of 3 or more tiles.`);
  if (h.sameProp && h.matchTypes) add('sameprop-matchtypes', '"Same property in every set" together with "Same properties in every set".');
  if (h.rainbow && h.rainbow.min > only3.length) add('rainbow-sets', `Single-value sets: at least ${h.rainbow.min}, but the hand has only ${only3.length} sets of 3 tiles.`);
  if (h.sharedProps && h.matchTypes) add('sharedprops-matchtypes', '"Same properties in every set" together with the saved "exactly the same properties" setting.');
  if (sharedNeed(h) >= 2) {
    // A set kind matches on a fixed number of properties: set_1same on one, set_2same on two, a triple on all.
    const maxOf = (x: SlotRule) => Math.max(0, ...x.kinds.map((k) => (k === 'pure_triple' ? 99 : Number((/^set_(\d)same$/.exec(k) ?? [])[1] ?? 0))));
    const weak = sets.find((x) => x.kinds.length > 0 && maxOf(x) < Math.min(sharedNeed(h), PROPS.length));
    if (weak) add('sharedprops-kinds', `Same properties in every set: ${sharedNeed(h) >= PROPS.length ? 'all' : sharedNeed(h)} needed, but a set of ${slotSize(weak)} can only match on ${maxOf(weak)} (its set kinds).`);
  }
  if (only3.some((x) => x.kinds.length === 0)) add('no-kind', 'A set of 3 has no set kind ticked, so nothing can match it.');
  return out;
}

/** Conflicts the changed spec has that the current one does not (what an option would newly break), or null. */
export function newConflict(cur: ConstructorSpec, next: ConstructorSpec): string | null {
  const had = new Set(handConflicts(cur).map((c) => c.id));
  const c = handConflicts(next).find((x) => !had.has(x.id));
  return c ? c.text : null;
}

/** Every listed property must differ on the slot (the Specials set: four different specials). */
const PROPS_DIFF = (sl: { props: Record<string, { rel?: string } | undefined> }, noMix: string[]): boolean => noMix.every((p) => sl.props[p]?.rel === 'diff');
const SAME_OF_KIND: Record<string, number> = { pure_triple: 3, set_2same: 2, set_1same: 1, set_0same: 0 };
/**
 * NO MIXING (deck rule, DeckConfig.noMix): a set of 3 or 4 must keep each listed property to one value. A set or hand type that needs a set
 * mixing one of them can never be made in this deck. Returns the reason, or null. Nothing is changed or deleted for such a type.
 */
export function noMixClash(spec: ConstructorSpec, noMix: string[] | undefined, allow?: string[]): string | null {
  if (!noMix || noMix.length === 0) return null;
  const sets = groupSlots(spec).filter((x) => slotSize(x) >= 3);
  const names = noMix.join(' / ');
  for (const sl of sets) {
    if (sl.mixColors) continue; // this type's sets may mix colors
    // Exceptions the deck allows (DeckConfig.noMixAllow): the all-different set (P0) and the Specials set stay possible.
    if (allow?.includes('p0') && slotSize(sl) === 3 && sl.kinds.length > 0 && sl.kinds.every((k) => k === 'set_0same')) continue;
    if (allow?.includes('specials') && slotSize(sl) >= 4 && sl.specials === 'only' && PROPS_DIFF(sl, noMix)) continue;
    const bad = noMix.find((p) => sl.props[p]?.rel === 'diff' || sl.props[p]?.rel === 'mixed');
    if (bad) return `This deck allows no mixing of ${names}, but a set here needs different ${bad} values.`;
    if (slotSize(sl) === 3 && sl.kinds.length > 0 && sl.kinds.every((k) => (SAME_OF_KIND[k] ?? 0) < noMix.length)) {
      return `This deck allows no mixing of ${names}, but the set kinds allowed here (${sl.kinds.join(', ')}) all mix at least one of them.`;
    }
  }
  return null;
}
