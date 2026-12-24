/**
 * A hand that the player arranges by hand: its tiles in groups with gaps between them. The game stores this as an order plus the places of the gaps
 * (`concealedBreaks`); here it is a list of groups, so a tile can be moved without the gaps ending up somewhere else. Pure, no React.
 * Used by the 3D table. What a player groups is only the order of the own tiles: nobody else gets to know it.
 */
import { deckFourRule } from './deckGame.ts';
import { getMarkOptions } from './mauveMarks.ts';
import { TILE_META_BY_KEY, classifyThreeTiles, compareTilesAscending } from './mauveEngine.ts';
import type { MauveRuleConfig, MauveTile, TileTypeKey } from './mauveTypes.ts';

export type Groups = string[][];

/** `fresh` = the tile just drawn, which stands apart as long as it is the last one. */
export function groupsOf(ids: string[], breaks: number[], fresh: string | null): Groups {
  const out: Groups = [];
  ids.forEach((id, i) => {
    if (i === 0 || breaks.includes(i) || (id === fresh && i === ids.length - 1)) out.push([]);
    out[out.length - 1].push(id);
  });
  return out;
}
export function orderOf(groups: Groups, fresh: string | null): { ids: string[]; breaks: number[] } {
  const list = groups.filter((g) => g.length), breaks: number[] = [];
  let n = 0;
  list.forEach((g, i) => {
    if (i && !(i === list.length - 1 && g.length === 1 && g[0] === fresh)) breaks.push(n);
    n += g.length;
  });
  return { ids: list.flat(), breaks };
}

const without = (groups: Groups, id: string): Groups => groups.map((g) => g.filter((x) => x !== id));
/** Puts a tile right behind or in front of another one, in that one's group. */
export function moveTile(groups: Groups, id: string, beside: string, behind: boolean): Groups {
  return without(groups, id).map((g) => {
    const at = g.indexOf(beside);
    return at < 0 ? g : [...g.slice(0, at + (behind ? 1 : 0)), id, ...g.slice(at + (behind ? 1 : 0))];
  });
}

/** A group the player made with the right button, and whether that opened a gap on its left and right. */
export interface Pack { ids: string[]; left: boolean; right: boolean }
const at = (groups: Groups, pack: Pack) => groups.findIndex((g) => g.length === pack.ids.length && pack.ids.every((id) => g.includes(id)));
/** Whether the group still stands together, with nothing else in it. */
export const stands = (groups: Groups, pack: Pack): boolean => at(groups, pack) >= 0;

export function addToPack(groups: Groups, pack: Pack | null, first: string, id: string, byId: Map<string, MauveTile>): { groups: Groups; pack: Pack } {
  const inOrder = (ids: string[]) => ids.map((x) => byId.get(x)!).sort(compareTilesAscending).map((t) => t.id);
  if (pack) {
    const i = at(groups, pack), next = { ...pack, ids: inOrder([...pack.ids, id]) };
    return { pack: next, groups: groups.map((g, j) => (j === i ? next.ids : g.filter((x) => x !== id))) };
  }
  const rest = without(groups, id), i = rest.findIndex((g) => g.includes(first)), n = rest[i].indexOf(first);
  const left = rest[i].slice(0, n), right = rest[i].slice(n + 1), ids = inOrder([first, id]);
  return { pack: { ids, left: left.length > 0, right: right.length > 0 }, groups: [...rest.slice(0, i), left, ids, right, ...rest.slice(i + 1)].filter((g) => g.length) };
}
/** Closes the gaps that came with the group. */
export function dissolve(groups: Groups, pack: Pack, others: Pack[], fresh: string | null): Groups {
  const out = groups.map((g) => [...g]), i = at(out, pack);
  if (i < 0) return groups;
  const loose = (g: string[] | undefined) => g && !(g.length === 1 && g[0] === fresh) && !others.some((p) => p !== pack && at([g], p) === 0);
  if (pack.right && loose(out[i + 1])) out[i].push(...out.splice(i + 1, 1)[0]);
  if (pack.left && loose(out[i - 1])) out[i - 1].push(...out.splice(i, 1)[0]);
  return out;
}

export function isSet(tiles: MauveTile[], rules: MauveRuleConfig): boolean {
  if (tiles.length === 3) return Boolean(classifyThreeTiles(tiles[0], tiles[1], tiles[2], rules));
  return tiles.length === 4 && (tiles.every((t) => t.key === tiles[0].key) || Boolean(deckFourRule(tiles.map((t) => t.key))));
}
/** The tiles that make a set of this group, the ones with most copies left first. `left` = copies the player has not seen yet. */
export function nextTiles(tiles: MauveTile[], unseen: Record<TileTypeKey, number>, rules: MauveRuleConfig): Array<{ key: TileTypeKey; left: number }> {
  if (tiles.length === 2) return getMarkOptions(tiles[0], tiles[1], unseen, rules).map((o) => ({ key: o.key, left: o.unseen }));
  if (tiles.length !== 3) return [];
  const keys = tiles.map((t) => t.key);
  return Object.keys(TILE_META_BY_KEY).filter((k) => deckFourRule([...keys, k])).map((key) => ({ key, left: unseen[key] ?? 0 })).sort((a, b) => b.left - a.left);
}
