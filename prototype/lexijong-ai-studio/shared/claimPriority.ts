/**
 * Who gets a discarded tile when several players want it (Leis, 2026-12-23). Highest priority first:
 *   0 jackpot win (kept from before), 1 win, 2 Specials set (4 different special tiles), 3 Clovers (triple or quad),
 *   4 any other identical triple / quad, 5 two-match set, 6 one-match set, 7 all-different set.
 * Equal rank (two wins included) goes to whoever sits first after the discarder. The rank comes from what the claimed set
 * is (its tiles and kind), never from its name.
 */
import type { MauveSetKind, MauveTile } from './mauveTypes.ts';
import { isDeckMode } from './deckGame.ts';

export type ClaimKind =
  | { type: 'win'; jackpot?: boolean }
  | { type: 'meld'; option: { setKind: MauveSetKind; tiles: MauveTile[]; label?: string } };

export const RANK_WIN = 1;

export function claimRank(c: ClaimKind): number {
  if (c.type === 'win') return c.jackpot ? 0 : RANK_WIN;
  const { tiles, setKind } = c.option;
  const allSpecial = tiles.length > 0 && tiles.every((t) => !!t.special);
  if (tiles.length >= 4 && allSpecial && new Set(tiles.map((t) => t.key)).size === tiles.length) return 2;
  const identical = tiles.length >= 3 && tiles.every((t) => t.key === tiles[0].key);
  if (identical) return tiles[0].special === 'clover' ? 3 : 4;
  if (setKind === 'pure_triple') return 4;
  if (setKind === 'set_2same') return 5;
  if (setKind === 'set_1same') return 6;
  if (setKind === 'set_0same') return 7;
  return 8;
}

/** Short name for messages, e.g. "a Triple". */
export function claimName(c: ClaimKind): string {
  if (c.type === 'win') return 'a win';
  if (isDeckMode() && c.option.label) return c.option.label; // the deck's own set name (P1, Q, Clovers...)
  const r = claimRank(c);
  if (r === 2) return 'the Specials set';
  if (r === 3) return c.option.tiles.length >= 4 ? 'Clovers (4 tiles)' : 'Clovers';
  if (r === 4) return c.option.tiles.length >= 4 ? 'a Quad' : 'a Triple';
  if (r === 5) return 'a 2-match set';
  if (r === 6) return 'a 1-match set';
  if (r === 7) return 'an all-different set';
  return 'a set';
}

/** Seats after the discarder: 1 = next in turn. */
export function seatDistance(discarderSeat: number, seat: number, players: number): number {
  return ((seat - discarderSeat + players) % players) || players;
}

/** The claim that wins the tile: best rank, then first in turn after the discarder. Null for no claims. */
export function pickBestClaim<T extends { seat: number; kind: ClaimKind }>(claims: T[], discarderSeat: number, players: number): T | null {
  let best: T | null = null;
  for (const c of claims) {
    if (!best) {
      best = c;
      continue;
    }
    const a = claimRank(c.kind);
    const b = claimRank(best.kind);
    if (a < b || (a === b && seatDistance(discarderSeat, c.seat, players) < seatDistance(discarderSeat, best.seat, players))) best = c;
  }
  return best;
}
