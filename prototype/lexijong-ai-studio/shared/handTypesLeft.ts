/**
 * Hand types a player can still make, given the sets already exposed on the table.
 * A conservative feasibility check (never looks at hidden tiles): every exposed set must fill its own slot of the
 * hand type, and the whole-hand conditions the exposed sets alone already break rule the type out.
 */
import { TYPES, TYPE_INDEX, activeScoring, groupMatchesSlot, makeGroup, slotSize, tileInFamily } from './mauveProbability.ts';
import type { GroupType } from './mauveProbability.ts';
import type { TileTypeKey } from './mauveTypes.ts';

export interface HandTypeLeft {
  id: string;
  name: string;
  points: number;
  /** Its own points stay below the minimum: only reachable with self-draw, locked or concealed bonus points. */
  extraOnly: boolean;
}

export function handTypesLeft(exposed: TileTypeKey[][], opts: { minPoints: number; allConcealed: boolean }): HandTypeLeft[] {
  const S = activeScoring();
  const rules = (S.customHandRules ?? []).filter((r) => r.conId && r.points > 0 && r.slots.length > 0);
  const gts: GroupType[] = [];
  for (const g of exposed) {
    let keys = g;
    if (keys.length === 4 && keys.every((k) => k === keys[0])) keys = keys.slice(0, 3); // a quad is a triple
    const ix = keys.map((k) => TYPE_INDEX[k]);
    if (ix.some((i) => i === undefined)) continue;
    gts.push(makeGroup(ix));
  }
  const maxExtras = (S.selfDraw || 0) + (S.lockedWin || 0) + (opts.allConcealed ? S.concealed || 0 : 0);
  const out: HandTypeLeft[] = [];
  for (const hr of rules) {
    if (gts.length > hr.slots.length) continue;
    const h = hr.hand;
    const freeSp = !!h?.specialsFree;
    const free = (g: GroupType) => freeSp && g.size === 3 && g.allSpecial;
    const nonFree = gts.filter((g) => !free(g));
    // Each exposed set needs its own slot.
    const used = new Set<number>();
    const place = (gi: number): boolean => {
      if (gi === nonFree.length) return true;
      for (let si = 0; si < hr.slots.length; si++) {
        if (used.has(si)) continue;
        const sl = hr.slots[si];
        if (slotSize(sl) !== nonFree[gi].size || !groupMatchesSlot(nonFree[gi], sl)) continue;
        used.add(si);
        if (place(gi + 1)) return true;
        used.delete(si);
      }
      return false;
    };
    if (!place(0)) continue;
    if (h) {
      if (h.distinctSets && new Set(gts.map((g) => g.key)).size < gts.length) continue;
      const tiles = nonFree.flatMap((g) => g.tiles);
      if (h.family && tiles.some((t) => !tileInFamily(t, h.family))) continue;
      if (h.pureMax !== undefined && h.pureMax >= 0 && h.pureMax < 99 && gts.filter((g) => g.kind === 'pure_triple').length > h.pureMax) continue;
      if (!h.propsOr && h.propsMin === undefined) {
        let bad = false;
        for (const p of Object.keys(h.props ?? {})) {
          const mode = h.props[p];
          if (mode !== 'single' && mode !== 'two' && mode !== 'max_two') continue;
          const vals = new Set<string>();
          for (const t of tiles) {
            const m = TYPES[t];
            if (!m.special || p === 'color' || (p === 'fill' && m.specialFill)) vals.add(String(m.props[p] ?? ''));
            else {
              vals.add('\u2205a');
              vals.add('\u2205b');
            }
          }
          if (vals.size > (mode === 'single' ? 1 : 2)) bad = true;
        }
        if (bad) continue;
      }
    }
    const extraOnly = hr.points < opts.minPoints;
    if (extraOnly && hr.points + maxExtras < opts.minPoints) continue;
    out.push({ id: hr.conId!, name: hr.name || 'Hand type', points: hr.points, extraOnly });
  }
  out.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  return out;
}
