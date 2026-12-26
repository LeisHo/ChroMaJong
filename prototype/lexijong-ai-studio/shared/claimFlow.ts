/**
 * Giving a discarded tile to the player who claimed it as a set (the player's own claim and the bots' claims share this).
 * A set of 4 draws one replacement tile from the wall (`wall` is popped), which counts as a draw (self-draw scoring); a set of 3
 * leaves the claimer on a discard-only turn where a win is a claimed-discard win.
 */
import { computeUnseenMauveCounts, decideMauveBotClaim, findWinningMauvePartition, lockState, lockedKeysAfterQuad, remapMauveBreaksAfterRemoval } from './mauveEngine.ts';
import { hkDraw, hkRuleFor } from './hkMahjong.ts';
import { activeDeckGame } from './deckGame.ts';
import { analyzeHand } from './handHelper.ts';
import { ruleForPlayer } from './identity.ts';
import type { ClaimKind } from './claimPriority.ts';
import type { MauveExposedMeld, MauveMeldOption, MauvePlayerState, MauveRoomState, MauveTile } from './mauveTypes.ts';

export interface BotClaim {
  bot: MauvePlayerState;
  seat: number;
  kind: ClaimKind;
  winPart?: NonNullable<ReturnType<typeof findWinningMauvePartition>>;
  option?: MauveMeldOption;
}

/** What the bots really want to do with this discard (bots that would pass are left out, so they never block anyone). */
export function collectBotClaims(cur: MauveRoomState, discarder: MauvePlayerState, tile: MauveTile, nextClockwiseId: string, only?: MauvePlayerState[]): BotClaim[] {
  const bots = only ?? cur.players.filter((p) => p.isBot && p.id !== discarder.id);
  const out: BotClaim[] = [];
  for (const bot of bots) {
    const botIdx = cur.players.findIndex((p) => p.id === bot.id);
    const botRule = hkRuleFor(ruleForPlayer(cur.ruleConfig, cur.identity, botIdx), cur.players, botIdx);
    const d = decideMauveBotClaim(bot, tile, bot.id === nextClockwiseId, cur);
    if (d.action === 'win') {
      const winPart = findWinningMauvePartition([...bot.concealedHand, tile], bot.exposedMelds, botRule, { selfDraw: false, locked: lockState(bot) });
      if (winPart && winPart.meetsThreshold) out.push({ bot, seat: bot.seatIndex, kind: { type: 'win', jackpot: winPart.isJackpotWin }, winPart });
    } else if (d.action === 'meld') {
      // A set of 4 (not four identical tiles) is only worth it if the hand could still reach the minimum afterwards.
      if (d.option.tiles.length >= 4 && !d.option.tiles.every((t) => t.key === d.option.tiles[0].key)) {
        const used = new Set(d.option.usedConcealedIds);
        const fake: MauveExposedMeld = { id: 'sim', setKind: d.option.setKind, label: d.option.label, points: d.option.points, tiles: d.option.tiles, claimedKey: tile.key, fromPlayerId: discarder.id };
        const r = analyzeHand(bot.concealedHand.filter((t) => !used.has(t.id)), [...bot.exposedMelds, fake], botRule, computeUnseenMauveCounts(cur, bot.id), 60);
        if (r.status === 'impossible') continue;
      }
      out.push({ bot, seat: bot.seatIndex, kind: { type: 'meld', option: d.option }, option: d.option });
    }
  }
  return out;
}

export function applyClaimedMeld(
  cur: MauveRoomState,
  claimerId: string,
  option: MauveMeldOption,
  wall: MauveTile[],
  newId: (prefix: string) => string
): MauveRoomState | null {
  const pending = cur.pendingDiscard;
  if (!pending) return null;
  const claimer = cur.players.find((p) => p.id === claimerId);
  if (!claimer) return null;
  const usedSet = new Set(option.usedConcealedIds);
  const removedIdx = new Set<number>();
  claimer.concealedHand.forEach((t, i) => {
    if (usedSet.has(t.id)) removedIdx.add(i);
  });
  const nextHand = claimer.concealedHand.filter((t) => !usedSet.has(t.id));
  const nextBreaks = remapMauveBreaksAfterRemoval(claimer.concealedBreaks, claimer.concealedHand.length, removedIdx);
  const meld: MauveExposedMeld = {
    id: newId('mmeld'),
    setKind: option.setKind,
    label: option.label,
    points: option.points,
    tiles: option.tiles,
    claimedKey: pending.tile.key,
    fromPlayerId: pending.fromPlayerId,
  };
  // A claimed set of 4 draws a replacement tile (like a kong), so the hand stays the right size.
  const hkd = option.tiles.length > 3 && wall.length > 0 && activeDeckGame()?.variant === 'hk' ? hkDraw(wall) : null;
  const extra = hkd ? hkd.tile ?? null : option.tiles.length > 3 && wall.length > 0 ? wall.pop()! : null;
  const players = cur.players.map((p) =>
    p.id === claimer.id
      ? {
          ...p,
          concealedHand: extra ? [...nextHand, extra] : nextHand,
          concealedCount: nextHand.length + (extra ? 1 : 0),
          concealedBreaks: nextBreaks,
          exposedMelds: [...p.exposedMelds, meld],
          ...(p.locked && p.lockedKeys
            ? { lockedKeys: lockedKeysAfterQuad(p, option.usedConcealedIds.map((id) => p.concealedHand.find((t) => t.id === id)!.key), [...p.exposedMelds, meld], cur.ruleConfig) ?? p.lockedKeys }
            : {}),
          ...(hkd && hkd.flowers.length ? { flowers: [...(p.flowers ?? []), ...hkd.flowers] } : {}),
          ...(extra ? { newTileId: extra.id, draws: (p.draws ?? 0) + 1 } : {}),
        }
      : p
  );
  return {
    ...cur,
    players,
    pendingDiscard: null,
    activePlayerIndex: claimer.seatIndex,
    phase: 'TURN_DISCARD',
    turnNumber: cur.turnNumber + 1,
    claimedMeldFrom: extra ? undefined : { turn: cur.turnNumber + 1, fromPlayerId: pending.fromPlayerId },
    wallCount: wall.length,
  };
}
