/**
 * Set names for gameplay: the names given to sets in the deck being played (e.g. P0, P1, P2, P3, Q, Clovers, Specials),
 * instead of the built-in "Triple" / "1-Match". Read from the deck's claim rules, so a rename shows up by itself.
 * Falls back to the built-in label when the deck names nothing that fits.
 */
import { TYPE_INDEX, groupMatchesSlot, makeGroup } from './mauveProbability.ts';
import { activeDeckGame } from './deckGame.ts';
import type { MauveSetKind } from './mauveTypes.ts';

/** Name of the most specific deck set (fewest allowed kinds; "only specials" first) that these tiles make, or the fallback. */
export function deckSetName(keys: string[], _kind: MauveSetKind | undefined, fallback: string): string {
  const def = activeDeckGame();
  const rules = def?.scoring.claimRules;
  if (!rules || rules.length === 0) return fallback;
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((i) => i === undefined)) return fallback;
  let g;
  try {
    g = makeGroup(ix as number[]);
  } catch {
    return fallback;
  }
  let best: { name: string; score: number } | null = null;
  for (const r of rules) {
    if (!r.name || (r.slot.size ?? 3) !== keys.length) continue;
    let ok = false;
    try {
      ok = groupMatchesSlot(g, r.slot);
    } catch {
      ok = false;
    }
    if (!ok) continue;
    const score = (r.slot.specials === 'only' ? 0 : 100) + (r.slot.kinds?.length ?? 9) + (r.slot.sharedCounts?.length ? 0 : 1);
    if (!best || score < best.score) best = { name: r.name, score };
  }
  return best ? best.name : fallback;
}

/** Four identical Clover (all-special) tiles score as both the set of 4 and the Clover triple: name both. */
export function deckQuadName(keys: string[], label: string): string {
  const def = activeDeckGame();
  if (!def || keys.length !== 4 || !keys.every((k) => k === keys[0])) return label;
  const clover = deckSetName(keys.slice(0, 3), 'pure_triple', '');
  return clover && clover !== label && !label.includes(clover) && def.scoring.claimRules?.some((r) => r.name === clover && r.slot.specials === 'only') ? `${label} + ${clover}` : label;
}
