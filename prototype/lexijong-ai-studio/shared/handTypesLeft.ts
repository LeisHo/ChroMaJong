/**
 * Hand types a player can still make, given the sets already exposed on the table.
 *
 * A cautious feasibility check that never looks at hidden tiles. A type is ruled out only when the exposed sets alone already
 * make it impossible: they do not fit its slots, or they break a whole-hand condition that adding more tiles could never repair
 * (single / two values, sets sharing properties, match values, no repeated tiles, different sets, all triples limit, family,
 * specials not allowed). Conditions that more tiles could still satisfy (three values, rainbow, every special...) are not checked.
 * The conditions mirror handOk / wholePropsHold in mauveProbability.ts.
 */
import { MAUVE_SCORING } from './mauveScoring.ts';
import { PROPS } from './deckConfig.ts';
import { TYPES, TYPE_INDEX, activeScoring, groupMatchesSlot, makeGroup, sharedNeed, slotSize, tileInFamily } from './mauveProbability.ts';
import type { GroupType, SlotRule } from './mauveProbability.ts';
import type { TileTypeKey } from './mauveTypes.ts';

export interface HandTypeLeft {
  id: string;
  name: string;
  points: number;
  /** Its own points stay below the minimum: only reachable with self-draw, locked or concealed bonus points. */
  extraOnly: boolean;
}

const kindCount = (k: string): number => (k === 'pure_triple' ? PROPS.length : Number(/^set_(\d)same$/.exec(k)?.[1] ?? -1));

/** Set level every 3+ group of the slots is fixed to (undefined when mixed / open). Same reading as handRuleLevels. */
function fixedLevel(slots: SlotRule[]): number | undefined {
  let sets: number | undefined;
  for (const sl of slots) {
    if (slotSize(sl) < 3) continue;
    let c: number | undefined;
    if (sl.sharedCounts && sl.sharedCounts.length === 1) c = sl.sharedCounts[0];
    else if (sl.kinds.length === 1) c = kindCount(sl.kinds[0]);
    if (c === undefined) return undefined;
    if (sets === undefined) sets = c;
    else if (sets !== c) return undefined;
  }
  return sets;
}

const isSpecialTriple = (g: GroupType) =>
  g.anySpecial && (g.kind === 'pure_triple' || (g.size === 2 && g.tiles[0] === g.tiles[1]) || (g.size >= 4 && g.tiles.every((t) => TYPES[t].special)));
const isSpecialsSet = (g: GroupType) => g.size >= 4 && g.anySpecial && g.tiles.every((t) => TYPES[t].special) && new Set(g.tiles).size === g.tiles.length;
const disallowsSpecials = (slots: SlotRule[]) => {
  const big = slots.filter((x) => slotSize(x) >= 3);
  return big.length > 0 && big.every((x) => x.specials === 'exclude');
};
const tileHas = (t: number, p: string) => !TYPES[t].special || p === 'color' || (p === 'fill' && !!TYPES[t].specialFill);
const groupSameOn = (g: GroupType, p: string) => {
  const v = TYPES[g.tiles[0]].props[p] ?? '';
  return g.tiles.every((t) => tileHas(t, p) && (TYPES[t].props[p] ?? '') === v) && tileHas(g.tiles[0], p);
};

export function handTypesLeft(exposed: TileTypeKey[][], opts: { minPoints: number; allConcealed: boolean }): HandTypeLeft[] {
  const S = activeScoring();
  const rules = (S.customHandRules ?? []).filter((r) => r.conId && r.points > 0 && r.slots.length > 0);
  const gts: GroupType[] = [];
  // A quad stands in for its triple, but a type made of groups of 4 (Quads) takes it as the quad it is.
  const quadOf = new Map<GroupType, GroupType>();
  for (const g of exposed) {
    const ix0 = g.map((k) => TYPE_INDEX[k]);
    if (ix0.some((i) => i === undefined)) continue;
    const isQuad = g.length === 4 && g.every((k) => k === g[0]);
    const tri = makeGroup(isQuad ? ix0.slice(0, 3) : ix0);
    if (isQuad) quadOf.set(tri, makeGroup(ix0));
    gts.push(tri);
  }
  // Bonus points that can still come on top of a hand type. Concealed needs nothing exposed; locking may also need a concealed hand.
  const lockOk = !(MAUVE_SCORING.lock.requiresConcealed && !opts.allConcealed);
  const maxExtras = (S.selfDraw || 0) + (lockOk ? (S.lockedWin || 0) + (S.earlyLock || 0) : 0) + (opts.allConcealed ? S.concealed || 0 : 0);
  const out: HandTypeLeft[] = [];
  for (const hr of rules) {
    if (gts.length > hr.slots.length) continue;
    const h = hr.hand;
    const noSpecials = disallowsSpecials(hr.slots);
    if (noSpecials && gts.some((g) => g.anySpecial)) continue; // specials Not Allowed
    const level = fixedLevel(hr.slots);
    const tripleFree = !!(h?.specialsFree && !(level !== undefined && level !== 3));
    // Groups that stand in for any slot and are left out of whole-hand conditions: special triples ("Not Scored") and the Specials set.
    const isFree = (g: GroupType) => (tripleFree && isSpecialTriple(g)) || (!noSpecials && isSpecialsSet(g));
    const nonFree = gts.filter((g) => !isFree(g));
    const used = new Set<number>();
    const place = (gi: number): boolean => {
      if (gi === nonFree.length) return true;
      for (let si = 0; si < hr.slots.length; si++) {
        if (used.has(si)) continue;
        const sl = hr.slots[si];
        const asQuad = quadOf.get(nonFree[gi]);
        const fits = (slotSize(sl) === nonFree[gi].size && groupMatchesSlot(nonFree[gi], sl)) || (!!asQuad && slotSize(sl) === 4 && groupMatchesSlot(asQuad, sl));
        if (!fits) continue;
        used.add(si);
        if (place(gi + 1)) return true;
        used.delete(si);
      }
      return false;
    };
    if (!place(0)) continue; // also rules out fully concealed types (pairs only, e.g. Nico): an exposed set fits none of their slots
    if (h) {
      // Whole-hand conditions only see groups left after the free ones (as handOk does).
      const wg = gts.filter((g) => !(h.specialsFree && isSpecialTriple(g)) && !(!noSpecials && isSpecialsSet(g)));
      const tiles = wg.flatMap((g) => g.tiles);
      if (h.family && tiles.some((t) => !tileInFamily(t, h.family))) continue;
      // Property values (single / two): a value count that is already too high can only grow.
      const modes = PROPS.filter((p) => (h.props[p] ?? 'any') !== 'any');
      if (modes.length > 0) {
        let possible = 0;
        for (const p of modes) {
          const mode = h.props[p];
          const vals = new Set<string>();
          for (const t of tiles) {
            if (p === 'fill' && TYPES[t].special && TYPES[t].fillWild) continue;
            if (tileHas(t, p)) vals.add(String(TYPES[t].props[p] ?? ''));
            else {
              vals.add('\u2205a');
              vals.add('\u2205b');
            }
          }
          const dead = (mode === 'single' && vals.size > 1) || ((mode === 'two' || mode === 'max_two') && vals.size > 2);
          if (!dead) possible++;
        }
        const need = h.propsMin !== undefined ? Math.min(h.propsMin, modes.length) : h.propsOr ? 1 : modes.length;
        if (possible < need) continue;
      }
      // Triples: too many already.
      let pure = 0;
      for (const g of wg) {
        const quadTriple = g.size === 4 && g.tiles.every((t) => t === g.tiles[0]);
        if (g.kind === 'pure_triple' || quadTriple) {
          if (!(TYPES[g.tiles[0]].special && (g.anySpecial || quadTriple))) pure++;
        }
      }
      if (pure > h.pureMax) continue;
      if (h.distinctSets && new Set(wg.map((g) => g.key)).size !== wg.length) continue;
      if (h.noRepeats) {
        const seen = new Set<number>();
        let bad = false;
        for (const g of wg) for (const t of g.size === 2 ? g.tiles.slice(0, 1) : g.tiles) {
          if (seen.has(t)) bad = true;
          seen.add(t);
        }
        if (bad) continue;
      }
      const sets = wg.filter((g) => g.size >= 3);
      if (sharedNeed(h) > 0 && sets.length > 0 && PROPS.filter((p) => sets.every((g) => groupSameOn(g, p))).length < sharedNeed(h)) continue;
      if ((h.matchTypes || h.matchValues) && sets.length > 0) {
        const ms = sets.map((g) => PROPS.filter((p) => groupSameOn(g, p)));
        if (h.matchTypes === 'same' && !ms.every((m) => m.join(',') === ms[0].join(','))) continue;
        if (h.matchValues === 'one' || h.matchValues === 'two' || h.matchValues === 'max_two') {
          let bad = false;
          for (const p of PROPS) {
            const vals = new Set<string>();
            sets.forEach((g, i) => {
              if (ms[i].includes(p)) vals.add(String(TYPES[g.tiles[0]].props[p] ?? ''));
            });
            if (h.matchValues === 'one' ? vals.size > 1 : vals.size > 2) bad = true;
          }
          if (bad) continue;
        }
      }
    }
    const own = hr.points + (S.baseWinPoints || 0);
    const extraOnly = own < opts.minPoints;
    if (extraOnly && own + maxExtras < opts.minPoints) continue;
    out.push({ id: hr.conId!, name: hr.name || 'Hand type', points: hr.points, extraOnly });
  }
  out.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  return out;
}
