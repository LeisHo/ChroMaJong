import {
  applyMauvePayments,
  buildMauveWinBreakdown,
  describePayers,
  scoreMauveWin,
} from '../shared/mauveScoring.ts';
import { WebSocket } from 'ws';
import { MAUVE_DISCARD_PAUSE_MS } from '../shared/mauveTypes.ts';
import { clockKey, computeDeadline, normalizeClock } from '../shared/mauveClock.ts';
import {
  MAUVE_SCORING,
  SET_RULES,
  TILE_META_BY_KEY,
  chooseMauveBotDiscard,
  createMauveDeck,
  decideMauveBotClaim,
  findValidMauveMeldsForDiscard,
  findWinningMauvePartition,
  getMauveRuleConfig,
  normalizeMauveBreaks,
  remapMauveBreaksAfterRemoval,
  findMauveLockDiscardIds,
  applyMauveKong,
  findMauveKongOption,
  isLockedHandDiscard,
  lockState,
} from '../shared/mauveEngine.ts';
import type {
  MauveClientWsMessage,
  MauveExposedMeld,
  MauveLogEntry,
  MauvePlayerState,
  MauvePresetId,
  MauveRoomState,
  MauveServerWsMessage,
  MauveSetBreakdown,
  MauveSetKind,
  MauveTile,
  MauveWinBreakdown,
  TileTypeKey,
} from '../shared/mauveTypes.ts';

const BOT_NAMES = ['Mei', 'Julian', 'Sora', 'Elena', 'Marcus', 'Koji'];

export interface InternalMauveRoom {
  state: MauveRoomState;
  wall: MauveTile[];
  sockets: Map<string, WebSocket>;
  pendingClaims: Map<
    string,
    { type: 'win' } | { type: 'meld'; setKind: MauveSetKind; usedConcealedIds: string[] } | { type: 'pass' }
  >;
  eligibleClaimers: Set<string>;
  timers: Set<ReturnType<typeof setTimeout>>;
  /** Turn clock bookkeeping (see syncTurnClock). */
  clockKey?: string;
  clockHandle?: ReturnType<typeof setTimeout>;
}

export const mauveRooms = new Map<string, InternalMauveRoom>();

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function addLog(room: InternalMauveRoom, text: string, tone: MauveLogEntry['tone'] = 'neutral'): void {
  room.state.logs = [
    { id: makeId('mlog'), text, tone, timestamp: Date.now() },
    ...room.state.logs,
  ].slice(0, 24);
}

/** Opaque token for a tile's identity within one deal (real ids leak the tile type). */
function handToken(salt: string, round: number, tileId: string): string {
  let h = 0x811c9dc5;
  const str = `${salt}|${round}|${tileId}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function sanitizeMauveStateForPlayer(
  state: MauveRoomState,
  viewerPlayerId: string
): MauveRoomState {
  const salt = state.tokenSalt ?? 'x';
  return {
    ...state,
    tokenSalt: undefined,
    players: state.players.map((p) => ({
      ...p,
      concealedOrder: p.concealedHand.map((t) => handToken(salt, state.roundNumber, t.id)),
      concealedHand:
        p.id === viewerPlayerId || state.phase === 'ROUND_OVER' ? p.concealedHand : [],
      // Opponents only learn that a new tile exists, not which one.
      newTileId:
        p.id === viewerPlayerId || state.phase === 'ROUND_OVER' ? p.newTileId ?? null : p.newTileId ? 'hidden' : null,
    })),
  };
}

function sendMauve(ws: WebSocket, msg: MauveServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

/** Starts, keeps or clears the active player's clock; every state change goes through broadcast. */
function syncTurnClock(room: InternalMauveRoom): void {
  const key = clockKey(room.state);
  room.state.serverNow = Date.now();
  if (key === room.clockKey) return;
  if (room.clockHandle) clearTimeout(room.clockHandle);
  room.clockHandle = undefined;
  room.clockKey = key;
  const deadline = key ? computeDeadline(room.state, Date.now()) : 0;
  room.state.turnDeadline = deadline;
  if (!deadline) return;
  room.clockHandle = setTimeout(() => {
    room.clockHandle = undefined;
    if (clockKey(room.state) !== key) return;
    runClockTimeout(room);
  }, Math.max(0, deadline - Date.now()) + 50);
}

/** The clock ran out: draw for the player, or discard the newly drawn tile. Bots act on their own. */
function runClockTimeout(room: InternalMauveRoom): void {
  const p = room.state.players[room.state.activePlayerIndex];
  if (!p || p.isBot) return;
  if (room.state.phase === 'TURN_DRAW') {
    addLog(room, `${p.name} ran out of time and a tile was drawn for them.`, 'draw');
    performMauveDraw(room, p);
  } else if (room.state.phase === 'TURN_DISCARD') {
    const tile = p.locked
      ? p.concealedHand.find((t) => isLockedHandDiscard(p, t.id))
      : (p.concealedHand.find((t) => t.id === p.newTileId) ?? p.concealedHand[p.concealedHand.length - 1]);
    if (!tile) return;
    addLog(room, `${p.name} ran out of time and discarded their new tile.`, 'neutral');
    performMauveDiscard(room, p, tile.id);
  }
}

export function broadcastMauveRoom(room: InternalMauveRoom): void {
  syncTurnClock(room);
  for (const [playerId, ws] of room.sockets.entries()) {
    sendMauve(ws, {
      type: 'mauve_state_update',
      state: sanitizeMauveStateForPlayer(room.state, playerId),
    });
  }
}

function scheduleTimeout(
  room: InternalMauveRoom,
  fn: () => void,
  ms: number
): ReturnType<typeof setTimeout> {
  const handle = setTimeout(() => {
    room.timers.delete(handle);
    fn();
  }, ms);
  room.timers.add(handle);
  return handle;
}

export function clearMauveRoomTimers(room: InternalMauveRoom): void {
  if (room.clockHandle) clearTimeout(room.clockHandle);
  room.clockHandle = undefined;
  room.clockKey = undefined;
  for (const t of room.timers) clearTimeout(t);
  room.timers.clear();
}

function dealMauveRound(room: InternalMauveRoom, nextRoundNumber: number): void {
  clearMauveRoomTimers(room);
  room.pendingClaims.clear();
  room.eligibleClaimers.clear();

  const playerCount = room.state.players.length;
  room.state.ruleConfig = getMauveRuleConfig(
    room.state.ruleConfig.presetId,
    playerCount,
    room.state.ruleConfig.minWinPoints,
    room.state.ruleConfig.allDifferentNextPlayerOnly,
    room.state.ruleConfig.allDifferentCountsPoints,
    room.state.ruleConfig.specialCopiesPerTile,
    room.state.ruleConfig.maxPoints
  );
  const { deck, initialCounts } = createMauveDeck(
    playerCount,
    room.state.ruleConfig.presetId,
    room.state.ruleConfig.specialCopiesPerTile
  );

  room.state.roundNumber = nextRoundNumber;
  room.state.tokenSalt = `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  room.state.turnNumber = 1;
  room.state.activePlayerIndex = (nextRoundNumber - 1) % playerCount;
  room.state.initialTileCounts = initialCounts;
  room.state.discardHistory = [];
  room.state.pendingDiscard = null;
  room.state.winBreakdown = null;
  room.state.phase = 'TURN_DRAW';

  const handSize = room.state.ruleConfig.targetTiles - 1;
  for (const player of room.state.players) {
    const hand = deck.splice(0, handSize);
    player.concealedHand = hand;
    player.concealedCount = hand.length;
    player.concealedBreaks = [];
    player.exposedMelds = [];
    player.discards = [];
    player.locked = false;
    player.lockedKeys = undefined;
    player.draws = 0;
    player.lockedDraws = undefined;
    player.newTileId = null;
  }
  room.state.drawUnlockAt = 0;

  room.wall = deck;
  room.state.wallCount = deck.length;

  const starter = room.state.players[room.state.activePlayerIndex];
  addLog(
    room,
    `Round ${nextRoundNumber} dealt (${room.state.ruleConfig.targetTiles / 3} sets, need ${room.state.ruleConfig.minWinPoints}+ pts). ${starter.name} starts.`,
    'neutral'
  );
  // A hand that is complete when dealt (the starter's 11 tiles plus the opening draw) wins at once for the max points.
  if (room.wall.length > 0) {
    const peek = [...starter.concealedHand, room.wall[room.wall.length - 1]];
    const dealtWin = findWinningMauvePartition(peek, [], room.state.ruleConfig, { selfDraw: true, dealt: true });
    if (dealtWin) {
      const drawn = room.wall.pop()!;
      starter.concealedHand = [...starter.concealedHand, drawn];
      starter.concealedCount = starter.concealedHand.length;
      starter.newTileId = drawn.id;
      room.state.wallCount = room.wall.length;
      addLog(room, `${starter.name} was dealt a complete winning hand!`, 'win');
      triggerMauveWin(room, starter, dealtWin.sets, dealtWin.totalSetPoints, 'self_draw', undefined, dealtWin.isJackpotWin, true);
      return;
    }
  }
  broadcastMauveRoom(room);
  maybeRunMauveBotTurn(room);
}

function finishWithWallDraw(room: InternalMauveRoom): void {
  clearMauveRoomTimers(room);
  room.state.phase = 'ROUND_OVER';
  room.state.pendingDiscard = null;
  room.state.winBreakdown = {
    winnerId: '',
    winnerName: 'NO WINNER',
    sets: [],
    winType: 'wall_draw',
    setPoints: 0,
    concealedBonus: 0,
    selfDrawBonus: 0,
    totalAwarded: 0,
  };
  addLog(room, 'No winner: the round ends.', 'neutral');
  broadcastMauveRoom(room);
}

function triggerMauveWin(
  room: InternalMauveRoom,
  winner: MauvePlayerState,
  sets: MauveSetBreakdown[],
  setPoints: number,
  winType: 'self_draw' | 'claim_win',
  dealtBy?: MauvePlayerState,
  isJackpotWin = false,
  dealtHand = false
): void {
  clearMauveRoomTimers(room);
  const score = scoreMauveWin(sets, {
    dealt: dealtHand,
    concealed: winner.exposedMelds.every((m) => m.concealedKong),
    selfDraw: winType === 'self_draw',
    locked: lockState(winner),
    isJackpotWin,
    ruleConfig: room.state.ruleConfig,
  });
  const breakdown = buildMauveWinBreakdown({
    players: room.state.players,
    winner,
    sets,
    score,
    winType,
    dealtBy,
    isJackpotWin,
  });
  const updated = applyMauvePayments(room.state.players, breakdown);
  room.state.players.forEach((p, i) => {
    p.score = updated[i].score;
  });
  room.state.winBreakdown = breakdown;
  room.state.pendingDiscard = null;
  room.state.phase = 'ROUND_OVER';

  addLog(
    room,
    `${winner.name} wins${isJackpotWin ? ' with the Truly Bad Hand jackpot!' : ''} for ${breakdown.totalAwarded} pts${describePayers(breakdown)}.`,
    'win'
  );
  broadcastMauveRoom(room);
}

function performMauveDraw(room: InternalMauveRoom, player: MauvePlayerState): void {
  if (room.wall.length === 0) {
    finishWithWallDraw(room);
    return;
  }

  const drawn = room.wall.pop()!;
  room.state.wallCount = room.wall.length;
  player.concealedHand.push(drawn);
  player.concealedCount = player.concealedHand.length;
  player.newTileId = drawn.id;
  player.draws = (player.draws ?? 0) + 1;
  room.state.phase = 'TURN_DISCARD';

  addLog(room, `${player.name} drew a tile.`, 'draw');
  broadcastMauveRoom(room);

  if (player.isBot) {
    scheduleTimeout(room, () => {
      if (room.state.phase !== 'TURN_DISCARD') return;
      const winCheck = findWinningMauvePartition(
        player.concealedHand,
        player.exposedMelds,
        room.state.ruleConfig, { selfDraw: true, locked: lockState(player) }
      );
      if (winCheck && winCheck.meetsThreshold) {
        triggerMauveWin(
          room,
          player,
          winCheck.sets,
          winCheck.totalSetPoints,
          'self_draw',
          undefined,
          winCheck.isJackpotWin
        );
        return;
      }
      if (findMauveKongOption(player, room.state.ruleConfig) && performMauveKong(room, player)) return;
      if (player.locked) {
        const tile = player.concealedHand.find((t) => isLockedHandDiscard(player, t.id)) ?? drawn;
        performMauveDiscard(room, player, tile.id);
        return;
      }
      const chosen = chooseMauveBotDiscard(player, room.state);
      const lockIds = findMauveLockDiscardIds(player.concealedHand, player.exposedMelds, room.state.ruleConfig);
      performMauveDiscard(room, player, chosen.id, lockIds.includes(chosen.id));
    }, 750);
  }
}

/** Adds the self-drawn 4th tile to a Pure Triple (+1 point) and draws a replacement tile. */
function performMauveKong(room: InternalMauveRoom, player: MauvePlayerState): boolean {
  if (room.state.phase !== 'TURN_DISCARD' || room.wall.length === 0) return false;
  const next = applyMauveKong(player, () => makeId('mmeld'), room.state.ruleConfig);
  if (!next) return false;
  Object.assign(player, next);
  addLog(room, `${player.name} added a 4th tile to a Pure Triple (+${MAUVE_SCORING.kongBonus}pt) and draws again.`, 'claim');
  performMauveDraw(room, player);
  return true;
}

function performMauveDiscard(
  room: InternalMauveRoom,
  player: MauvePlayerState,
  tileId: string,
  lock = false
): void {
  const idx = player.concealedHand.findIndex((t) => t.id === tileId);
  if (idx === -1) return;
  if (player.locked) {
    // A locked hand never changes: only the freshly drawn tile may go (the last tile in the hand).
    if (!isLockedHandDiscard(player, tileId)) return;
  } else if (lock) {
    const ok = findMauveLockDiscardIds(player.concealedHand, player.exposedMelds, room.state.ruleConfig);
    if (ok.includes(tileId)) {
      player.locked = true;
      player.lockedDraws = player.draws ?? 0;
      player.lockedKeys = player.concealedHand.filter((t) => t.id !== tileId).map((t) => t.key).sort();
      addLog(room, `${player.name} locked their hand!`, 'claim');
    }
  }

  const oldLen = player.concealedHand.length;
  const fromNew = player.newTileId === tileId;
  const fromSlot = idx;
  player.newTileId = null;
  const [discarded] = player.concealedHand.splice(idx, 1);
  player.concealedCount = player.concealedHand.length;
  player.concealedBreaks = remapMauveBreaksAfterRemoval(
    player.concealedBreaks,
    oldLen,
    new Set([idx])
  );

  room.pendingClaims.clear();
  room.eligibleClaimers.clear();

  const playerCount = room.state.players.length;
  const nextClockwisePlayer =
    room.state.players[(room.state.activePlayerIndex + 1) % playerCount];

  const passedIds: string[] = [];
  let hasHumanClaimer = false;

  for (const other of room.state.players) {
    if (other.id === player.id) {
      passedIds.push(other.id);
      continue;
    }

    const isNext = other.id === nextClockwisePlayer.id;
    const winCheck = findWinningMauvePartition(
      [...other.concealedHand, discarded],
      other.exposedMelds,
      room.state.ruleConfig, { selfDraw: false, locked: lockState(other) }
    );
    const canWin = Boolean(winCheck && winCheck.meetsThreshold);
    const melds = other.locked
      ? []
      : findValidMauveMeldsForDiscard(other.concealedHand, discarded, isNext, room.state.ruleConfig);

    if (canWin || melds.length > 0) {
      room.eligibleClaimers.add(other.id);
      if (!other.isBot) hasHumanClaimer = true;
    } else {
      passedIds.push(other.id);
    }
  }

  const tileName = TILE_META_BY_KEY[discarded.key].label;

  if (room.eligibleClaimers.size === 0) {
    player.discards.push(discarded);
    room.state.discardHistory.push({
      tile: discarded,
      playerId: player.id,
      playerName: player.name,
      seatIndex: player.seatIndex,
      seq: room.state.discardHistory.length + 1,
      fromSlot,
      fromNew,
    });
    room.state.pendingDiscard = null;
    room.state.turnNumber += 1;
    room.state.activePlayerIndex = (room.state.activePlayerIndex + 1) % playerCount;
    room.state.phase = 'TURN_DRAW';
    room.state.drawUnlockAt = Date.now() + (room.state.clock?.pauseMs ?? MAUVE_DISCARD_PAUSE_MS);
    addLog(room, `${player.name} discarded ${tileName}.`, 'neutral');
    broadcastMauveRoom(room);
    maybeRunMauveBotTurn(room);
    return;
  }

  const claimDuration = hasHumanClaimer ? Math.round((room.state.clock?.claimSeconds ?? 15) * 1000) : 750;
  room.state.phase = 'CLAIM_WINDOW';
  room.state.pendingDiscard = {
    tile: discarded,
    fromPlayerId: player.id,
    fromPlayerName: player.name,
    nextClockwisePlayerId: nextClockwisePlayer.id,
    turnNumber: room.state.turnNumber,
    passedPlayerIds: passedIds,
    claimExpiresAt: Date.now() + claimDuration,
    fromSlot,
    fromNew,
  };

  addLog(room, `${player.name} discarded ${tileName}.`, 'neutral');
  broadcastMauveRoom(room);

  for (const other of room.state.players) {
    if (other.isBot && room.eligibleClaimers.has(other.id)) {
      const decision = decideMauveBotClaim(
        other,
        discarded,
        other.id === nextClockwisePlayer.id,
        room.state
      );
      scheduleTimeout(room, () => {
        if (room.state.phase !== 'CLAIM_WINDOW') return;
        if (decision.action === 'win') {
          room.pendingClaims.set(other.id, { type: 'win' });
        } else if (decision.action === 'meld') {
          room.pendingClaims.set(other.id, {
            type: 'meld',
            setKind: decision.option.setKind,
            usedConcealedIds: decision.option.usedConcealedIds,
          });
        } else {
          room.pendingClaims.set(other.id, { type: 'pass' });
          if (
            room.state.pendingDiscard &&
            !room.state.pendingDiscard.passedPlayerIds.includes(other.id)
          ) {
            room.state.pendingDiscard.passedPlayerIds.push(other.id);
          }
        }
        checkMauveClaimResolution(room);
      }, hasHumanClaimer ? 650 : 450);
    }
  }

  scheduleTimeout(room, () => {
    if (room.state.phase === 'CLAIM_WINDOW') {
      resolveMauveClaims(room);
    }
  }, claimDuration + 100);
}

function checkMauveClaimResolution(room: InternalMauveRoom): void {
  if (room.state.phase !== 'CLAIM_WINDOW') return;
  for (const id of room.eligibleClaimers) {
    if (!room.pendingClaims.has(id)) return;
  }
  resolveMauveClaims(room);
}

function resolveMauveClaims(room: InternalMauveRoom): void {
  if (room.state.phase !== 'CLAIM_WINDOW' || !room.state.pendingDiscard) return;
  clearMauveRoomTimers(room);

  const pending = room.state.pendingDiscard;
  const discarderIdx = room.state.players.findIndex((p) => p.id === pending.fromPlayerId);
  const discarder = room.state.players[discarderIdx];
  const playerCount = room.state.players.length;

  const clockwiseOrder: MauvePlayerState[] = [];
  for (let offset = 1; offset < playerCount; offset++) {
    clockwiseOrder.push(room.state.players[(discarderIdx + offset) % playerCount]);
  }

  // Priority 0 & 1: Win claims (All-Unique 10-pt hand claims take top priority)
  const winCandidates: Array<{
    candidate: MauvePlayerState;
    winCheck: NonNullable<ReturnType<typeof findWinningMauvePartition>>;
  }> = [];
  for (const candidate of clockwiseOrder) {
    const claim = room.pendingClaims.get(candidate.id);
    if (claim?.type === 'win') {
      const winCheck = findWinningMauvePartition(
        [...candidate.concealedHand, pending.tile],
        candidate.exposedMelds,
        room.state.ruleConfig, { selfDraw: false, locked: lockState(candidate) }
      );
      if (winCheck && winCheck.meetsThreshold) {
        winCandidates.push({ candidate, winCheck });
      }
    }
  }
  const priorityWin =
    winCandidates.find((w) => w.winCheck.isJackpotWin) ?? winCandidates[0];
  if (priorityWin) {
    triggerMauveWin(
      room,
      priorityWin.candidate,
      priorityWin.winCheck.sets,
      priorityWin.winCheck.totalSetPoints,
      'claim_win',
      discarder,
      priorityWin.winCheck.isJackpotWin
    );
    return;
  }

  // Priority 2: Pure Triple (Pong) by ANY opponent, then Priority 3: Mixed SET claims
  const meldStages: Array<'pure_triple' | 'other'> = ['pure_triple', 'other'];
  for (const stage of meldStages) {
    for (const candidate of clockwiseOrder) {
      const claim = room.pendingClaims.get(candidate.id);
      if (claim?.type !== 'meld') continue;
      if (stage === 'pure_triple' && claim.setKind !== 'pure_triple') continue;
      if (stage === 'other' && claim.setKind === 'pure_triple') continue;

      if (candidate.locked) continue;
      const isNext = candidate.id === pending.nextClockwisePlayerId;
      const validMelds = findValidMauveMeldsForDiscard(
        candidate.concealedHand,
        pending.tile,
        isNext,
        room.state.ruleConfig
      );
      const matched = validMelds.find(
        (m) =>
          m.setKind === claim.setKind &&
          m.usedConcealedIds.length === claim.usedConcealedIds.length &&
          claim.usedConcealedIds.every((id) => m.usedConcealedIds.includes(id))
      );
      if (matched) {
        const usedIds = new Set(matched.usedConcealedIds);
        const oldLen = candidate.concealedHand.length;
        const removedIndices = new Set<number>();
        candidate.concealedHand.forEach((t, i) => {
          if (usedIds.has(t.id)) removedIndices.add(i);
        });
        candidate.concealedHand = candidate.concealedHand.filter((t) => !usedIds.has(t.id));
        candidate.concealedCount = candidate.concealedHand.length;
        candidate.concealedBreaks = remapMauveBreaksAfterRemoval(
          candidate.concealedBreaks,
          oldLen,
          removedIndices
        );

        const exposed: MauveExposedMeld = {
          id: makeId('mmeld'),
          setKind: matched.setKind,
          label: matched.label,
          points: matched.points,
          tiles: matched.tiles,
          claimedKey: pending.tile.key,
          fromPlayerId: discarder.id,
        };
        candidate.exposedMelds.push(exposed);

        room.state.pendingDiscard = null;
        room.state.activePlayerIndex = candidate.seatIndex;
        room.state.phase = 'TURN_DISCARD';
        room.state.turnNumber += 1;

        addLog(
          room,
          `${candidate.name} claimed ${TILE_META_BY_KEY[pending.tile.key].label} (${SET_RULES[matched.setKind].label}, +${matched.points}pt).`,
          'claim'
        );
        broadcastMauveRoom(room);

        if (candidate.isBot) {
          scheduleTimeout(room, () => {
            if (room.state.phase !== 'TURN_DISCARD') return;
            const chosen = chooseMauveBotDiscard(candidate, room.state);
            performMauveDiscard(room, candidate, chosen.id);
          }, 800);
        }
        return;
      }
    }
  }

  discarder.discards.push(pending.tile);
  room.state.discardHistory.push({
    tile: pending.tile,
    playerId: discarder.id,
    playerName: discarder.name,
    seatIndex: discarder.seatIndex,
    seq: room.state.discardHistory.length + 1,
    fromSlot: pending.fromSlot,
    fromNew: pending.fromNew,
  });
  room.state.pendingDiscard = null;
  room.state.turnNumber += 1;
  room.state.activePlayerIndex = (discarderIdx + 1) % playerCount;
  room.state.phase = 'TURN_DRAW';
  room.state.drawUnlockAt = Date.now() + (room.state.clock?.pauseMs ?? MAUVE_DISCARD_PAUSE_MS);

  broadcastMauveRoom(room);
  maybeRunMauveBotTurn(room);
}

function maybeRunMauveBotTurn(room: InternalMauveRoom): void {
  if (room.state.phase !== 'TURN_DRAW') return;
  const active = room.state.players[room.state.activePlayerIndex];
  if (!active || !active.isBot) return;

  const wait = Math.max(600, (room.state.drawUnlockAt ?? 0) - Date.now() + 150);
  scheduleTimeout(room, () => {
    if (room.state.phase !== 'TURN_DRAW') return;
    performMauveDraw(room, active);
  }, wait);
}

export function handleMauveCreateRoom(
  ws: WebSocket,
  msg: Extract<MauveClientWsMessage, { type: 'mauve_create_room' }>,
  generateCode: () => string
): { roomId: string; playerId: string } {
  const roomId = generateCode();
  const playerId = makeId('mp');
  const maxPlayers = Math.min(6, Math.max(2, msg.maxPlayers || 4));
  const botFill = Math.min(maxPlayers - 1, Math.max(0, msg.botFill || 0));
  const presetId: MauvePresetId = msg.presetId === 'quick_9' ? 'quick_9' : 'standard_12';
  const ruleConfig = getMauveRuleConfig(
    presetId,
    maxPlayers,
    msg.minWinPoints,
    msg.allDifferentNextPlayerOnly ?? true,
    msg.allDifferentCountsPoints ?? false,
    msg.specialCopiesPerTile ?? MAUVE_SCORING.specialCopiesDefault
  );

  const players: MauvePlayerState[] = [
    {
      id: playerId,
      name: (msg.playerName || 'Host').trim().slice(0, 16) || 'Host',
      isBot: false,
      seatIndex: 0,
      connected: true,
      concealedCount: 0,
      concealedHand: [],
      concealedBreaks: [],
      exposedMelds: [],
      discards: [],
      score: 0,
      ready: true,
    },
  ];

  for (let i = 0; i < botFill; i++) {
    players.push({
      id: makeId('mbot'),
      name: `${BOT_NAMES[i % BOT_NAMES.length]} (Bot)`,
      isBot: true,
      seatIndex: i + 1,
      connected: true,
      concealedCount: 0,
      concealedHand: [],
      concealedBreaks: [],
      exposedMelds: [],
      discards: [],
      score: 0,
      ready: true,
    });
  }

  const helperByPlayer: Record<string, boolean> = {};
  const defaultHelper = msg.defaultHelper ?? true;
  for (const p of players) helperByPlayer[p.id] = defaultHelper;

  const room: InternalMauveRoom = {
    state: {
      gameKind: 'mauve',
      roomId,
      playMode: 'online',
      ruleConfig,
      showRulesOnScreen: msg.showRulesOnScreen ?? true,
      helperByPlayer,
      centerDiscardPool: msg.centerDiscardPool ?? true,
      centerDiscardSorted: msg.centerDiscardSorted ?? false,
      clock: normalizeClock(msg.clock),
      colorCodeDiscardsByPlayer: msg.colorCodeDiscardsByPlayer ?? true,
      maxPlayers,
      hostPlayerId: playerId,
      phase: 'LOBBY',
      roundNumber: 0,
      turnNumber: 0,
      activePlayerIndex: 0,
      players,
      wallCount: 0,
      initialTileCounts: {} as Record<TileTypeKey, number>,
      discardHistory: [],
      pendingDiscard: null,
      winBreakdown: null,
      logs: [],
    },
    wall: [],
    sockets: new Map([[playerId, ws]]),
    pendingClaims: new Map(),
    eligibleClaimers: new Set(),
    timers: new Set(),
  };

  mauveRooms.set(roomId, room);
  sendMauve(ws, {
    type: 'mauve_room_joined',
    roomId,
    playerId,
    state: sanitizeMauveStateForPlayer(room.state, playerId),
  });
  return { roomId, playerId };
}

export function handleMauveJoinRoom(
  ws: WebSocket,
  roomId: string,
  playerName: string,
  savedPlayerId?: string
): { roomId: string; playerId: string } | null {
  const room = mauveRooms.get(roomId);
  if (!room) return null;

  if (savedPlayerId) {
    const existing = room.state.players.find((p) => p.id === savedPlayerId);
    if (existing) {
      existing.connected = true;
      room.sockets.set(existing.id, ws);
      sendMauve(ws, {
        type: 'mauve_room_joined',
        roomId,
        playerId: existing.id,
        state: sanitizeMauveStateForPlayer(room.state, existing.id),
      });
      broadcastMauveRoom(room);
      return { roomId, playerId: existing.id };
    }
  }

  if (room.state.phase !== 'LOBBY') {
    sendMauve(ws, { type: 'mauve_error', message: 'Game already in progress at this table.' });
    return null;
  }

  if (room.state.players.length >= room.state.maxPlayers) {
    const botIdx = room.state.players.findIndex((p) => p.isBot);
    if (botIdx === -1) {
      sendMauve(ws, { type: 'mauve_error', message: 'This table is full.' });
      return null;
    }
    room.state.players.splice(botIdx, 1);
  }

  const playerId = makeId('mp');
  const cleanName =
    (playerName || 'Player').trim().slice(0, 16) || `Player ${room.state.players.length + 1}`;
  room.state.players.push({
    id: playerId,
    name: cleanName,
    isBot: false,
    seatIndex: room.state.players.length,
    connected: true,
    concealedCount: 0,
    concealedHand: [],
    concealedBreaks: [],
    exposedMelds: [],
    discards: [],
    score: 0,
    ready: true,
  });
  room.state.players.forEach((p, idx) => {
    p.seatIndex = idx;
  });
  room.state.helperByPlayer[playerId] = true;
  room.sockets.set(playerId, ws);

  sendMauve(ws, {
    type: 'mauve_room_joined',
    roomId,
    playerId,
    state: sanitizeMauveStateForPlayer(room.state, playerId),
  });
  broadcastMauveRoom(room);
  return { roomId, playerId };
}

export function handleMauveRoomMessage(
  ws: WebSocket,
  roomId: string,
  playerId: string,
  msg: MauveClientWsMessage
): boolean {
  const room = mauveRooms.get(roomId);
  if (!room) return false;
  const player = room.state.players.find((p) => p.id === playerId);
  if (!player) return true;

  switch (msg.type) {
    case 'mauve_update_room_settings': {
      if (room.state.phase !== 'LOBBY') return true;
      if (msg.toggleHelperForPlayerId) {
        const targetId = msg.toggleHelperForPlayerId;
        if (player.id === room.state.hostPlayerId || player.id === targetId) {
          room.state.helperByPlayer[targetId] = !(room.state.helperByPlayer[targetId] ?? true);
          broadcastMauveRoom(room);
        }
        return true;
      }
      if (player.id !== room.state.hostPlayerId) return true;
      if (
        msg.presetId ||
        typeof msg.minWinPoints === 'number' ||
        typeof msg.maxPoints === 'number' ||
        typeof msg.specialCopiesPerTile === 'number' ||
        typeof msg.allDifferentNextPlayerOnly === 'boolean' ||
        typeof msg.allDifferentCountsPoints === 'boolean'
      ) {
        const nextPreset = msg.presetId ?? room.state.ruleConfig.presetId;
        const nextMin =
          typeof msg.minWinPoints === 'number'
            ? msg.minWinPoints
            : msg.presetId && msg.presetId !== room.state.ruleConfig.presetId
              ? undefined
              : room.state.ruleConfig.minWinPoints;
        const nextSpecialCopies =
          typeof msg.specialCopiesPerTile === 'number'
            ? msg.specialCopiesPerTile
            : room.state.ruleConfig.specialCopiesPerTile;
        const nextAllDiffNextOnly =
          typeof msg.allDifferentNextPlayerOnly === 'boolean'
            ? msg.allDifferentNextPlayerOnly
            : room.state.ruleConfig.allDifferentNextPlayerOnly;
        const nextAllDiffCountsPts =
          typeof msg.allDifferentCountsPoints === 'boolean'
            ? msg.allDifferentCountsPoints
            : room.state.ruleConfig.allDifferentCountsPoints;
        room.state.ruleConfig = getMauveRuleConfig(
          nextPreset,
          room.state.maxPlayers,
          nextMin,
          nextAllDiffNextOnly,
          nextAllDiffCountsPts,
          nextSpecialCopies,
          typeof msg.maxPoints === 'number' ? msg.maxPoints : room.state.ruleConfig.maxPoints
        );
      }
      if (typeof msg.showRulesOnScreen === 'boolean') {
        room.state.showRulesOnScreen = msg.showRulesOnScreen;
      }
      if (typeof msg.centerDiscardPool === 'boolean') {
        room.state.centerDiscardPool = msg.centerDiscardPool;
      }
      if (typeof msg.centerDiscardSorted === 'boolean') {
        room.state.centerDiscardSorted = msg.centerDiscardSorted;
      }
      if (msg.clock) {
        room.state.clock = normalizeClock({ ...room.state.clock, ...msg.clock });
      }
      if (typeof msg.colorCodeDiscardsByPlayer === 'boolean') {
        room.state.colorCodeDiscardsByPlayer = msg.colorCodeDiscardsByPlayer;
      }
      if (msg.maxPlayers) {
        const clamped = Math.min(6, Math.max(2, msg.maxPlayers));
        room.state.maxPlayers = clamped;
        if (room.state.players.length > clamped) {
          while (room.state.players.length > clamped) {
            const lastBotIdx = [...room.state.players].reverse().findIndex((p) => p.isBot);
            if (lastBotIdx === -1) break;
            room.state.players.splice(room.state.players.length - 1 - lastBotIdx, 1);
          }
          room.state.players.forEach((p, i) => (p.seatIndex = i));
        }
      }
      broadcastMauveRoom(room);
      return true;
    }

    case 'mauve_add_bot': {
      if (player.id !== room.state.hostPlayerId || room.state.phase !== 'LOBBY') return true;
      if (room.state.players.length >= room.state.maxPlayers) return true;
      const usedNames = new Set(room.state.players.map((p) => p.name));
      const botName =
        BOT_NAMES.map((n) => `${n} (Bot)`).find((n) => !usedNames.has(n)) ||
        `Bot ${room.state.players.length}`;
      room.state.players.push({
        id: makeId('mbot'),
        name: botName,
        isBot: true,
        seatIndex: room.state.players.length,
        connected: true,
        concealedCount: 0,
        concealedHand: [],
        concealedBreaks: [],
        exposedMelds: [],
        discards: [],
        score: 0,
        ready: true,
      });
      broadcastMauveRoom(room);
      return true;
    }

    case 'mauve_remove_bot': {
      if (player.id !== room.state.hostPlayerId || room.state.phase !== 'LOBBY') return true;
      room.state.players = room.state.players.filter((p) => !(p.id === msg.botId && p.isBot));
      room.state.players.forEach((p, i) => (p.seatIndex = i));
      broadcastMauveRoom(room);
      return true;
    }

    case 'mauve_start_game': {
      if (player.id !== room.state.hostPlayerId || room.state.phase !== 'LOBBY') return true;
      if (room.state.players.length < 2) {
        sendMauve(ws, { type: 'mauve_error', message: 'Need at least 2 players to start.' });
        return true;
      }
      dealMauveRound(room, 1);
      return true;
    }

    case 'mauve_next_round': {
      if (room.state.phase !== 'ROUND_OVER') return true;
      if (player.id !== room.state.hostPlayerId) return true;
      dealMauveRound(room, room.state.roundNumber + 1);
      return true;
    }

    case 'mauve_draw_tile': {
      if (room.state.phase !== 'TURN_DRAW') return true;
      const active = room.state.players[room.state.activePlayerIndex];
      if (active.id !== player.id) return true;
      // Hold the draw until the pause after the last discard is over.
      const waitMs = (room.state.drawUnlockAt ?? 0) - Date.now();
      if (waitMs > 0) {
        scheduleTimeout(room, () => {
          if (room.state.phase !== 'TURN_DRAW') return;
          if (room.state.players[room.state.activePlayerIndex]?.id !== player.id) return;
          performMauveDraw(room, player);
        }, waitMs);
        return true;
      }
      performMauveDraw(room, player);
      return true;
    }

    case 'mauve_discard_tile': {
      if (room.state.phase !== 'TURN_DISCARD') return true;
      const active = room.state.players[room.state.activePlayerIndex];
      if (active.id !== player.id) return true;
      performMauveDiscard(room, player, msg.tileId, Boolean(msg.lock));
      return true;
    }

    case 'mauve_add_kong': {
      if (room.state.phase !== 'TURN_DISCARD') return true;
      const active = room.state.players[room.state.activePlayerIndex];
      if (active.id !== player.id) return true;
      if (!performMauveKong(room, player)) {
        sendMauve(ws, { type: 'mauve_error', message: 'No Pure Triple to add the new tile to.' });
      }
      return true;
    }

    case 'mauve_declare_win': {
      if (room.state.phase !== 'TURN_DISCARD') return true;
      const active = room.state.players[room.state.activePlayerIndex];
      if (active.id !== player.id) return true;
      const winCheck = findWinningMauvePartition(
        player.concealedHand,
        player.exposedMelds,
        room.state.ruleConfig, { selfDraw: true, locked: lockState(player) }
      );
      if (!winCheck || !winCheck.meetsThreshold) {
        sendMauve(ws, {
          type: 'mauve_error',
          message: `Hand must complete all sets and reach ${room.state.ruleConfig.minWinPoints}+ pts.`,
        });
        return true;
      }
      triggerMauveWin(
        room,
        player,
        winCheck.sets,
        winCheck.totalSetPoints,
        'self_draw',
        undefined,
        winCheck.isJackpotWin
      );
      return true;
    }

    case 'mauve_claim_win': {
      if (room.state.phase !== 'CLAIM_WINDOW' || !room.eligibleClaimers.has(player.id)) return true;
      room.pendingClaims.set(player.id, { type: 'win' });
      checkMauveClaimResolution(room);
      return true;
    }

    case 'mauve_claim_meld': {
      if (room.state.phase !== 'CLAIM_WINDOW' || !room.eligibleClaimers.has(player.id)) return true;
      room.pendingClaims.set(player.id, {
        type: 'meld',
        setKind: msg.setKind,
        usedConcealedIds: msg.usedConcealedIds,
      });
      checkMauveClaimResolution(room);
      return true;
    }

    case 'mauve_pass_claim': {
      if (room.state.phase !== 'CLAIM_WINDOW' || !room.eligibleClaimers.has(player.id)) return true;
      room.pendingClaims.set(player.id, { type: 'pass' });
      if (
        room.state.pendingDiscard &&
        !room.state.pendingDiscard.passedPlayerIds.includes(player.id)
      ) {
        room.state.pendingDiscard.passedPlayerIds.push(player.id);
      }
      broadcastMauveRoom(room);
      checkMauveClaimResolution(room);
      return true;
    }

    case 'mauve_reorder_hand': {
      if (!Array.isArray(msg.tileIds)) return true;
      const byId = new Map(player.concealedHand.map((t) => [t.id, t]));
      const reordered: MauveTile[] = [];
      for (const id of msg.tileIds) {
        const tile = byId.get(id);
        if (tile) {
          reordered.push(tile);
          byId.delete(id);
        }
      }
      for (const rem of byId.values()) reordered.push(rem);
      // The newly drawn tile always stays at the right end of the hand.
      if (player.newTileId) {
        const ni = reordered.findIndex((t) => t.id === player.newTileId);
        if (ni !== -1 && ni !== reordered.length - 1) reordered.push(...reordered.splice(ni, 1));
      }
      player.concealedHand = reordered;
      player.concealedBreaks = normalizeMauveBreaks(
        Array.isArray(msg.breaks) ? msg.breaks : player.concealedBreaks,
        reordered.length
      );
      broadcastMauveRoom(room);
      return true;
    }
  }

  return false;
}
