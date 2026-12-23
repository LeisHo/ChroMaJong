import { deckExposeOptions } from '../../shared/deckGame.ts';
import {
  applyMauvePayments,
  buildMauveWinBreakdown,
  describePayers,
  MAUVE_SCORING,
  scoreMauveWin,
} from '../../shared/mauveScoring.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SET_RULES,
  TILE_META_BY_KEY,
  chooseMauveBotDiscard,
  createMauveDeck,
  decideMauveBotClaim,
  findValidMauveMeldsForDiscard,
  findMauveLockDiscardIds,
  applyMauveKong,
  findLockedQuadClaims,
  lockedKeysAfterQuad,
  findMauveKongOption,
  isLockedHandDiscard,
  lockState,
  findWinningMauvePartition,
  getMauveRuleConfig,
  normalizeMauveBreaks,
  remapMauveBreaksAfterRemoval,
} from '../../shared/mauveEngine.ts';
import type {
  MauveExposedMeld,
  MauveLogEntry,
  MauvePlayerState,
  MauvePresetId,
  MauveRoomState,
  MauveSetBreakdown,
  MauveSetKind,
  MauveTile,
  MauveWinBreakdown,
  TileTypeKey,
} from '../../shared/mauveTypes.ts';
import { MAUVE_DISCARD_PAUSE_MS, handSetsLabel } from '../../shared/mauveTypes.ts';
import { clockKey, computeDeadline, normalizeClock } from '../../shared/mauveClock.ts';
import { setDeckGame, type DeckGameDef } from '../../shared/deckGame.ts';
import type { MauveClockConfig } from '../../shared/mauveClock.ts';

const BOT_NAMES = ['Mei', 'Julian', 'Sora', 'Elena', 'Marcus', 'Koji'];

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export interface LocalMauveSetupConfig {
  playMode: 'solo' | 'pass_and_play';
  presetId: MauvePresetId;
  minWinPoints?: number;
  maxPoints?: number;
  specialCopiesPerTile?: number;
  allDifferentNextPlayerOnly?: boolean;
  allDifferentCountsPoints?: boolean;
  playerNames: string[];
  showRulesOnScreen: boolean;
  helperEnabledByIndex: boolean[];
  centerDiscardPool: boolean;
  centerDiscardSorted: boolean;
  colorCodeDiscardsByPlayer: boolean;
  clock?: Partial<MauveClockConfig>;
  /** Play a deck from the Set Sketcher (its tiles, set rules, hand types and scoring) instead of the built-in one. */
  deck?: DeckGameDef | null;
}

export function useLocalMauveGame() {
  const [state, setState] = useState<MauveRoomState | null>(null);
  const [viewerId, setViewerId] = useState<string>('');
  const [privacyLockedForId, setPrivacyLockedForId] = useState<string | null>(null);
  const [claimQueue, setClaimQueue] = useState<string[]>([]);

  const wallRef = useRef<MauveTile[]>([]);
  const stateRef = useRef<MauveRoomState | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) clearTimeout(t);
    timersRef.current.clear();
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timersRef.current.delete(t);
      fn();
    }, ms);
    timersRef.current.add(t);
  }, []);

  const addLog = (
    logs: MauveLogEntry[],
    text: string,
    tone: MauveLogEntry['tone'] = 'neutral'
  ): MauveLogEntry[] => [{ id: makeId('mlog'), text, tone, timestamp: Date.now() }, ...logs].slice(0, 24);

  const buildWinBreakdown = (
    players: MauvePlayerState[],
    winner: MauvePlayerState,
    sets: MauveSetBreakdown[],
    winType: 'self_draw' | 'claim_win',
    ruleConfig: MauveRoomState['ruleConfig'],
    dealtBy?: MauvePlayerState,
    isJackpotWin = false,
    dealtHand = false
  ): MauveWinBreakdown => {
    const score = scoreMauveWin(sets, {
      dealt: dealtHand,
      concealed: winner.exposedMelds.every((m) => m.concealedKong),
      selfDraw: winType === 'self_draw',
      locked: lockState(winner),
      isJackpotWin,
      ruleConfig,
    });
    return buildMauveWinBreakdown({ players, winner, sets, score, winType, dealtBy, isJackpotWin });
  };

  const dealRound = useCallback(
    (baseState: MauveRoomState, roundNum: number) => {
      clearTimers();
      const { deck, initialCounts } = createMauveDeck(
        baseState.players.length,
        baseState.ruleConfig.presetId,
        baseState.ruleConfig.specialCopiesPerTile
      );
      const handSize = baseState.ruleConfig.targetTiles - 1;
      const nextPlayers: MauvePlayerState[] = baseState.players.map((p) => {
        const hand = deck.splice(0, handSize);
        return {
          ...p,
          concealedHand: hand,
          concealedCount: hand.length,
          concealedBreaks: [],
          exposedMelds: [],
          discards: [],
          locked: false,
          lockedKeys: undefined,
          draws: 0,
          lockedDraws: undefined,
          newTileId: null,
        };
      });
      wallRef.current = deck;
      const startIdx = (roundNum - 1) % nextPlayers.length;
      const starter = nextPlayers[startIdx];

      const nextState: MauveRoomState = {
        ...baseState,
        roundNumber: roundNum,
        turnNumber: 1,
        claimedMeldFrom: undefined,
        activePlayerIndex: startIdx,
        players: nextPlayers,
        wallCount: deck.length,
        initialTileCounts: initialCounts,
        discardHistory: [],
        pendingDiscard: null,
        winBreakdown: null,
        phase: 'TURN_DRAW',
        logs: addLog(
          baseState.logs,
          `Round ${roundNum} dealt (${handSetsLabel(baseState.ruleConfig.targetTiles)}, need ${baseState.ruleConfig.minWinPoints}+ pts). ${starter.name} starts.`
        ),
      };

      // A hand that is complete when dealt (the starter's 11 tiles plus the opening draw) wins at once for the max points.
      if (deck.length > 0) {
        const peek = [...starter.concealedHand, deck[deck.length - 1]];
        const dealtWin = findWinningMauvePartition(peek, [], baseState.ruleConfig, { selfDraw: true, dealt: true });
        if (dealtWin) {
          const drawn = deck.pop()!;
          const winner = { ...starter, concealedHand: peek, concealedCount: peek.length, newTileId: drawn.id };
          const withWinner = nextPlayers.map((p) => (p.id === winner.id ? winner : p));
          const breakdown = buildWinBreakdown(withWinner, winner, dealtWin.sets, 'self_draw', baseState.ruleConfig, undefined, dealtWin.isJackpotWin, true);
          setState({
            ...nextState,
            players: applyMauvePayments(withWinner, breakdown),
            wallCount: deck.length,
            winBreakdown: breakdown,
            phase: 'ROUND_OVER',
            logs: addLog(nextState.logs, `${winner.name} was dealt a complete winning hand and wins for ${breakdown.totalAwarded} pts${describePayers(breakdown)}.`, 'win'),
          });
          setClaimQueue([]);
          setViewerId(baseState.playMode === 'pass_and_play' ? winner.id : nextPlayers[0].id);
          setPrivacyLockedForId(null);
          return;
        }
      }

      setState(nextState);
      setClaimQueue([]);
      if (baseState.playMode === 'pass_and_play') {
        setViewerId(starter.id);
        setPrivacyLockedForId(starter.id);
      } else {
        setViewerId(nextPlayers[0].id);
        setPrivacyLockedForId(null);
      }
    },
    [clearTimers]
  );

  const startLocalMauveGame = useCallback(
    (config: LocalMauveSetupConfig) => {
      const players: MauvePlayerState[] = config.playerNames.map((name, idx) => {
        const isBot = config.playMode === 'solo' && idx > 0;
        const fallback = isBot ? `${BOT_NAMES[(idx - 1) % BOT_NAMES.length]} (Bot)` : `Player ${idx + 1}`;
        return {
          id: isBot ? `mbot_${idx}` : `mhuman_${idx}`,
          name: name.trim() || fallback,
          isBot,
          seatIndex: idx,
          connected: true,
          concealedCount: 0,
          concealedHand: [],
          concealedBreaks: [],
          exposedMelds: [],
          discards: [],
          score: 0,
          ready: true,
        };
      });

      const helperByPlayer: Record<string, boolean> = {};
      players.forEach((p, idx) => {
        helperByPlayer[p.id] = config.helperEnabledByIndex[idx] ?? true;
      });

      setDeckGame(config.deck ?? null);
      const ruleConfig = getMauveRuleConfig(
        config.presetId,
        players.length,
        config.minWinPoints,
        config.allDifferentNextPlayerOnly ?? true,
        config.allDifferentCountsPoints ?? false,
        config.specialCopiesPerTile ?? 4,
        config.maxPoints
      );

      const initial: MauveRoomState = {
        gameKind: 'mauve',
        roomId: 'LOCAL',
        playMode: config.playMode,
        ruleConfig,
        showRulesOnScreen: config.showRulesOnScreen,
        helperByPlayer,
        centerDiscardPool: config.centerDiscardPool,
        centerDiscardSorted: config.centerDiscardSorted,
        clock: normalizeClock(config.clock),
        colorCodeDiscardsByPlayer: config.colorCodeDiscardsByPlayer,
        maxPlayers: players.length,
        hostPlayerId: players[0].id,
        phase: 'LOBBY',
        roundNumber: 0,
        turnNumber: 0,
        claimedMeldFrom: undefined,
        activePlayerIndex: 0,
        players,
        wallCount: 0,
        initialTileCounts: {} as Record<TileTypeKey, number>,
        discardHistory: [],
        pendingDiscard: null,
        winBreakdown: null,
        logs: [],
      };

      dealRound(initial, 1);
    },
    [dealRound]
  );

  const finishWin = useCallback(
    (
      cur: MauveRoomState,
      winnerId: string,
      sets: MauveSetBreakdown[],
      setPoints: number,
      winType: 'self_draw' | 'claim_win',
      dealtBy?: MauvePlayerState,
      isJackpotWin = false,
      dealtHand = false
    ) => {
      clearTimers();
      const winner = cur.players.find((p) => p.id === winnerId)!;
      const breakdown = buildWinBreakdown(
        cur.players,
        winner,
        sets,
        winType,
        cur.ruleConfig,
        dealtBy,
        isJackpotWin,
        dealtHand
      );
      const nextPlayers = applyMauvePayments(cur.players, breakdown);
      setClaimQueue([]);
      setPrivacyLockedForId(null);
      setState({
        ...cur,
        players: nextPlayers,
        pendingDiscard: null,
        winBreakdown: breakdown,
        phase: 'ROUND_OVER',
        logs: addLog(
          cur.logs,
          `${winner.name} wins${isJackpotWin ? ' with the Truly Bad Hand jackpot!' : ''} for ${breakdown.totalAwarded} pts${describePayers(breakdown)}.`,
          'win'
        ),
      });
    },
    [clearTimers]
  );

  const performDraw: (skipPause?: boolean) => void = useCallback((skipPause = false) => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DRAW') return;

    // Pause after a discard so everyone sees the tile land before the next draw.
    const waitMs = (cur.drawUnlockAt ?? 0) - Date.now();
    if (!skipPause && waitMs > 0) {
      schedule(() => performDraw(true), waitMs);
      return;
    }

    if (wallRef.current.length === 0) {
      clearTimers();
      setState({
        ...cur,
        phase: 'ROUND_OVER',
        winBreakdown: {
          winnerId: '',
          winnerName: 'NO WINNER',
          sets: [],
          winType: 'wall_draw',
          setPoints: 0,
          concealedBonus: 0,
          selfDrawBonus: 0,
          totalAwarded: 0,
        },
        logs: addLog(cur.logs, 'No winner: the round ends.'),
      });
      return;
    }

    const drawn = wallRef.current.pop()!;
    const active = cur.players[cur.activePlayerIndex];
    const nextPlayers = cur.players.map((p) =>
      p.id === active.id
        ? {
            ...p,
            concealedHand: [...p.concealedHand, drawn],
            concealedCount: p.concealedHand.length + 1,
            newTileId: drawn.id,
            draws: (p.draws ?? 0) + 1,
          }
        : p
    );

    setState({
      ...cur,
      players: nextPlayers,
      wallCount: wallRef.current.length,
      phase: 'TURN_DISCARD',
      logs: addLog(cur.logs, `${active.name} drew a tile.`, 'draw'),
    });
  }, [clearTimers, schedule]);

  const advanceAfterNoClaims = useCallback(
    (cur: MauveRoomState, discarderId: string, tile: MauveTile, from?: { fromSlot?: number; fromNew?: boolean }) => {
      const src = from ?? cur.pendingDiscard ?? undefined;
      const discarderIdx = cur.players.findIndex((p) => p.id === discarderId);
      const discarder = cur.players[discarderIdx];
      const nextIdx = (discarderIdx + 1) % cur.players.length;
      const nextPlayers = cur.players.map((p) =>
        p.id === discarderId ? { ...p, discards: [...p.discards, tile] } : p
      );
      const nextPlayer = nextPlayers[nextIdx];

      setClaimQueue([]);
      setState({
        ...cur,
        players: nextPlayers,
        discardHistory: [
          ...cur.discardHistory,
          {
            tile,
            playerId: discarder.id,
            playerName: discarder.name,
            seatIndex: discarder.seatIndex,
            seq: cur.discardHistory.length + 1,
            fromSlot: src?.fromSlot,
            fromNew: src?.fromNew,
          },
        ],
        pendingDiscard: null,
        turnNumber: cur.turnNumber + 1,
        claimedMeldFrom: undefined,
        activePlayerIndex: nextIdx,
        phase: 'TURN_DRAW',
        drawUnlockAt: Date.now() + (cur.clock?.pauseMs ?? MAUVE_DISCARD_PAUSE_MS),
      });

      if (cur.playMode === 'pass_and_play') {
        setViewerId(nextPlayer.id);
        setPrivacyLockedForId(nextPlayer.id);
      }
    },
    []
  );

  const performDiscard = useCallback(
    (tileId: string, lock = false) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'TURN_DISCARD') return;
      const active = cur.players[cur.activePlayerIndex];
      const idx = active.concealedHand.findIndex((t) => t.id === tileId);
      if (idx === -1) return;
      // A locked hand never changes: only the tile that keeps the locked hand intact may go.
      if (active.locked && !isLockedHandDiscard(active, tileId)) return;
      const willLock =
        !active.locked &&
        lock &&
        findMauveLockDiscardIds(active.concealedHand, active.exposedMelds, cur.ruleConfig).includes(tileId);

      const discarded = active.concealedHand[idx];
      const remainingHand = active.concealedHand.filter((t) => t.id !== tileId);
      const nextBreaks = remapMauveBreaksAfterRemoval(
        active.concealedBreaks,
        active.concealedHand.length,
        new Set([idx])
      );
      const nextPlayers = cur.players.map((p) =>
        p.id === active.id
          ? {
              ...p,
              concealedHand: remainingHand,
              concealedCount: remainingHand.length,
              concealedBreaks: nextBreaks,
              newTileId: null,
              ...(willLock ? { locked: true, lockedDraws: p.draws ?? 0, lockedKeys: remainingHand.map((t) => t.key).sort() } : {}),
            }
          : p
      );

      const nextClockwisePlayer =
        nextPlayers[(cur.activePlayerIndex + 1) % nextPlayers.length];

      const clockwiseOthers: MauvePlayerState[] = [];
      for (let off = 1; off < nextPlayers.length; off++) {
        clockwiseOthers.push(nextPlayers[(cur.activePlayerIndex + off) % nextPlayers.length]);
      }

      const eligible: MauvePlayerState[] = [];
      const eligiblePriority = new Map<string, number>();
      const passedIds: string[] = [active.id];

      for (const other of clockwiseOthers) {
        const isNext = other.id === nextClockwisePlayer.id;
        const winRes = findWinningMauvePartition(
          [...other.concealedHand, discarded],
          other.exposedMelds,
          cur.ruleConfig, { selfDraw: false, locked: lockState(other) }
        );
        const canWin = Boolean(winRes && winRes.meetsThreshold);
        const melds = other.locked
          ? findLockedQuadClaims(other, discarded, isNext, cur.ruleConfig)
          : findValidMauveMeldsForDiscard(other.concealedHand, discarded, isNext, cur.ruleConfig);
        if (canWin || melds.length > 0) {
          eligible.push(other);
          if (winRes?.meetsThreshold && winRes.isJackpotWin) {
            eligiblePriority.set(other.id, 0);
          } else if (canWin) {
            eligiblePriority.set(other.id, 1);
          } else if (melds.some((m) => m.setKind === 'pure_triple')) {
            eligiblePriority.set(other.id, 2);
          } else {
            eligiblePriority.set(other.id, 3);
          }
        } else {
          passedIds.push(other.id);
        }
      }

      const tileName = TILE_META_BY_KEY[discarded.key].label;
      const updatedBase: MauveRoomState = {
        ...cur,
        players: nextPlayers,
        logs: addLog(
          willLock ? addLog(cur.logs, `${active.name} locked their hand!`, 'claim') : cur.logs,
          `${active.name} discarded ${tileName}.`
        ),
      };

      if (eligible.length === 0) {
        advanceAfterNoClaims(updatedBase, active.id, discarded, { fromSlot: idx, fromNew: active.newTileId === tileId });
        return;
      }

      const pending = {
        tile: discarded,
        fromPlayerId: active.id,
        fromPlayerName: active.name,
        nextClockwisePlayerId: nextClockwisePlayer.id,
        turnNumber: cur.turnNumber,
        passedPlayerIds: passedIds,
        claimExpiresAt: Date.now() + Math.round((cur.clock?.claimSeconds ?? 15) * 1000),
        fromSlot: idx,
        fromNew: active.newTileId === tileId,
      };

      const claimState: MauveRoomState = {
        ...updatedBase,
        phase: 'CLAIM_WINDOW',
        pendingDiscard: pending,
      };

      if (cur.playMode === 'pass_and_play') {
        setState(claimState);
        const ids = [...eligible]
          .sort((a, b) => (eligiblePriority.get(a.id) ?? 9) - (eligiblePriority.get(b.id) ?? 9))
          .map((p) => p.id);
        setClaimQueue(ids);
        setViewerId(ids[0]);
        setPrivacyLockedForId(ids[0]);
        return;
      }

      const humanEligible = eligible.some((p) => !p.isBot);
      if (!humanEligible) {
        setState(claimState);
        schedule(() => {
          const latest = stateRef.current;
          if (!latest || latest.phase !== 'CLAIM_WINDOW' || !latest.pendingDiscard) return;
          const decisions = eligible.map((b) => {
            const decision = decideMauveBotClaim(
              b,
              discarded,
              b.id === nextClockwisePlayer.id,
              latest
            );
            const winPart =
              decision.action === 'win'
                ? findWinningMauvePartition(
                    [...b.concealedHand, discarded],
                    b.exposedMelds,
                    latest.ruleConfig, { selfDraw: false, locked: lockState(b) }
                  )
                : null;
            return { bot: b, decision, winPart };
          });
          // Priority 0: Jackpot win claim
          const allUniqueWinEntry = decisions.find(
            (d) =>
              d.decision.action === 'win' &&
              d.winPart &&
              d.winPart.meetsThreshold &&
              d.winPart.isJackpotWin
          );
          if (allUniqueWinEntry?.winPart) {
            finishWin(
              latest,
              allUniqueWinEntry.bot.id,
              allUniqueWinEntry.winPart.sets,
              allUniqueWinEntry.winPart.totalSetPoints,
              'claim_win',
              active,
              true
            );
            return;
          }
          // Priority 1: Standard Win claim
          const winEntry = decisions.find(
            (d) => d.decision.action === 'win' && d.winPart && d.winPart.meetsThreshold
          );
          if (winEntry?.winPart) {
            finishWin(
              latest,
              winEntry.bot.id,
              winEntry.winPart.sets,
              winEntry.winPart.totalSetPoints,
              'claim_win',
              active,
              winEntry.winPart.isJackpotWin
            );
            return;
          }
          // Priority 2: Triple (Pong) beats Chow-style sets
          const pongEntry = decisions.find(
            (d) => d.decision.action === 'meld' && d.decision.option.setKind === 'pure_triple'
          );
          const meldEntry =
            pongEntry ?? decisions.find((d) => d.decision.action === 'meld');
          if (meldEntry && meldEntry.decision.action === 'meld') {
            const opt = meldEntry.decision.option;
            const usedIds = new Set(opt.usedConcealedIds);
            const nextHand = meldEntry.bot.concealedHand.filter((t) => !usedIds.has(t.id));
            const meld: MauveExposedMeld = {
              id: makeId('mmeld'),
              setKind: opt.setKind,
              label: opt.label,
              points: opt.points,
              tiles: opt.tiles,
              claimedKey: discarded.key,
              fromPlayerId: active.id,
            };
            const playersAfterMeld = latest.players.map((p) =>
              p.id === meldEntry.bot.id
                ? {
                    ...p,
                    concealedHand: nextHand,
                    concealedCount: nextHand.length,
                    exposedMelds: [...p.exposedMelds, meld],
                  }
                : p
            );
            setState({
              ...latest,
              players: playersAfterMeld,
              pendingDiscard: null,
              activePlayerIndex: meldEntry.bot.seatIndex,
              phase: 'TURN_DISCARD',
              turnNumber: latest.turnNumber + 1,
              claimedMeldFrom: opt.tiles.length > 3 ? undefined : { turn: latest.turnNumber + 1, fromPlayerId: active.id },
              logs: addLog(
                latest.logs,
                `${meldEntry.bot.name} claimed ${tileName} (${opt.label}, +${opt.points}pt).`,
                'claim'
              ),
            });
            return;
          }
          advanceAfterNoClaims(latest, active.id, discarded);
        }, 650);
        return;
      }

      setState(claimState);
    },
    [advanceAfterNoClaims, finishWin, schedule]
  );

  // Drive AI bot turns in Solo mode
  useEffect(() => {
    if (!state || state.playMode !== 'solo') return;
    const active = state.players[state.activePlayerIndex];
    if (!active || !active.isBot) return;

    if (state.phase === 'TURN_DRAW') {
      schedule(() => performDraw(), 600);
    } else if (state.phase === 'TURN_DISCARD') {
      schedule(() => {
        const cur = stateRef.current;
        if (!cur || cur.phase !== 'TURN_DISCARD') return;
        const bot = cur.players[cur.activePlayerIndex];
        if (!bot.isBot) return;
        const botClaimedFrom = cur.claimedMeldFrom && cur.claimedMeldFrom.turn === cur.turnNumber ? cur.players.find((p) => p.id === cur.claimedMeldFrom!.fromPlayerId) : undefined;
        const winCheck = findWinningMauvePartition(
          bot.concealedHand,
          bot.exposedMelds,
          cur.ruleConfig, { selfDraw: !botClaimedFrom, locked: lockState(bot) }
        );
        if (winCheck && winCheck.meetsThreshold) {
          finishWin(
            cur,
            bot.id,
            winCheck.sets,
            winCheck.totalSetPoints,
            botClaimedFrom ? 'claim_win' : 'self_draw',
            botClaimedFrom,
            winCheck.isJackpotWin
          );
          return;
        }
        if (findMauveKongOption(bot, cur.ruleConfig) && wallRef.current.length > 0) {
          addKong();
          return;
        }
        if (bot.locked) {
          const tile = bot.concealedHand.find((t) => isLockedHandDiscard(bot, t.id));
          if (tile) {
            performDiscard(tile.id);
            return;
          }
        }
        const chosen = chooseMauveBotDiscard(bot, cur);
        const lockIds = findMauveLockDiscardIds(bot.concealedHand, bot.exposedMelds, cur.ruleConfig);
        performDiscard(chosen.id, lockIds.includes(chosen.id));
      }, 750);
    }
  }, [state, schedule, performDraw, performDiscard, finishWin]);

  // Turn clock: when it runs out the player's draw is made for them, or their new tile is discarded.
  const clockKeyRef = useRef('');
  const clockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!state) {
      if (clockTimerRef.current) clearTimeout(clockTimerRef.current);
      clockTimerRef.current = null;
      clockKeyRef.current = '';
      return;
    }
    const key = clockKey(state);
    if (key === clockKeyRef.current) return;
    clockKeyRef.current = key;
    if (clockTimerRef.current) clearTimeout(clockTimerRef.current);
    clockTimerRef.current = null;
    const deadline = key ? computeDeadline(state, Date.now()) : 0;
    setState((cur) =>
      cur && clockKey(cur) === key && cur.turnDeadline !== deadline ? { ...cur, turnDeadline: deadline } : cur
    );
    if (!deadline) return;
    clockTimerRef.current = setTimeout(() => {
      const cur = stateRef.current;
      if (!cur || clockKey(cur) !== key) return;
      const p = cur.players[cur.activePlayerIndex];
      if (!p || p.isBot) return;
      if (cur.phase === 'TURN_DRAW') {
        performDraw(true);
      } else if (cur.phase === 'TURN_DISCARD') {
        const tile = p.locked
          ? p.concealedHand.find((t) => isLockedHandDiscard(p, t.id))
          : (p.concealedHand.find((t) => t.id === p.newTileId) ?? p.concealedHand[p.concealedHand.length - 1]);
        if (tile) performDiscard(tile.id);
      }
    }, Math.max(0, deadline - Date.now()) + 50);
  }, [state, performDraw, performDiscard]);
  useEffect(
    () => () => {
      if (clockTimerRef.current) clearTimeout(clockTimerRef.current);
    },
    []
  );

  // Add the self-drawn 4th tile to a Triple, then draw a replacement tile.
  const addKong = useCallback(() => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DISCARD' || wallRef.current.length === 0) return;
    const active = cur.players[cur.activePlayerIndex];
    const next = applyMauveKong(active, () => makeId('mmeld'), cur.ruleConfig);
    if (!next) return;
    const drawn = wallRef.current.pop()!;
    const players = cur.players.map((p) =>
      p.id === active.id
        ? { ...next, concealedHand: [...next.concealedHand, drawn], concealedCount: next.concealedHand.length + 1, newTileId: drawn.id, draws: (next.draws ?? 0) + 1 }
        : p
    );
    setState({
      ...cur,
      players,
      wallCount: wallRef.current.length,
      logs: addLog(cur.logs, `${active.name} added a 4th tile to a Triple (+${MAUVE_SCORING.kongBonus}pt) and draws again.`, 'claim'),
    });
  }, []);

  // Expose a set of 4 held in hand on your own turn (set row "can be exposed on turn"), then draw a replacement tile.
  const exposeSet = useCallback((ids: string[]) => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DISCARD' || wallRef.current.length === 0) return;
    const active = cur.players[cur.activePlayerIndex];
    if (active.locked) return;
    const opt = deckExposeOptions(active.concealedHand).find(
      (o) => o.tiles.length === ids.length && o.tiles.every((t) => ids.includes(t.id))
    );
    if (!opt) return;
    const used = new Set(opt.tiles.map((t) => t.id));
    const removed = new Set<number>();
    active.concealedHand.forEach((t, i) => {
      if (used.has(t.id)) removed.add(i);
    });
    const rest = active.concealedHand.filter((t) => !used.has(t.id));
    const drawn = wallRef.current.pop()!;
    const meld: MauveExposedMeld = {
      id: makeId('mmeld'),
      setKind: opt.kind,
      label: opt.label,
      points: opt.points,
      tiles: opt.tiles,
      claimedKey: opt.tiles[opt.tiles.length - 1].key,
      fromPlayerId: active.id,
      concealedKong: true,
    };
    const players = cur.players.map((p) =>
      p.id === active.id
        ? {
            ...p,
            concealedHand: [...rest, drawn],
            concealedCount: rest.length + 1,
            concealedBreaks: remapMauveBreaksAfterRemoval(p.concealedBreaks, p.concealedHand.length, removed),
            exposedMelds: [...p.exposedMelds, meld],
            newTileId: drawn.id,
            draws: (p.draws ?? 0) + 1,
          }
        : p
    );
    setState({
      ...cur,
      players,
      wallCount: wallRef.current.length,
      logs: addLog(cur.logs, `${active.name} exposed ${opt.label} and draws again.`, 'claim'),
    });
  }, []);

  const declareWin = useCallback(() => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DISCARD') return;
    const active = cur.players[cur.activePlayerIndex];
    // Right after claiming a discard as a set, nothing was drawn: a win now is a claimed-discard win.
    const claimedFrom = cur.claimedMeldFrom && cur.claimedMeldFrom.turn === cur.turnNumber ? cur.players.find((p) => p.id === cur.claimedMeldFrom!.fromPlayerId) : undefined;
    const winCheck = findWinningMauvePartition(
      active.concealedHand,
      active.exposedMelds,
      cur.ruleConfig, { selfDraw: !claimedFrom, locked: lockState(active) }
    );
    if (!winCheck || !winCheck.meetsThreshold) return;
    finishWin(
      cur,
      active.id,
      winCheck.sets,
      winCheck.totalSetPoints,
      claimedFrom ? 'claim_win' : 'self_draw',
      claimedFrom,
      winCheck.isJackpotWin
    );
  }, [finishWin]);

  const claimWin = useCallback(
    (claimerId: string) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'CLAIM_WINDOW' || !cur.pendingDiscard) return;
      const claimer = cur.players.find((p) => p.id === claimerId);
      const discarder = cur.players.find((p) => p.id === cur.pendingDiscard!.fromPlayerId);
      if (!claimer) return;
      const winCheck = findWinningMauvePartition(
        [...claimer.concealedHand, cur.pendingDiscard.tile],
        claimer.exposedMelds,
        cur.ruleConfig, { selfDraw: false, locked: lockState(claimer) }
      );
      if (!winCheck || !winCheck.meetsThreshold) return;

      // Any player claiming to win with the jackpot hand takes priority
      if (!winCheck.isJackpotWin && cur.playMode === 'solo' && discarder) {
        for (let off = 1; off < cur.players.length; off++) {
          const other = cur.players[(discarder.seatIndex + off) % cur.players.length];
          if (!other.isBot) continue;
          const otherWin = findWinningMauvePartition(
            [...other.concealedHand, cur.pendingDiscard.tile],
            other.exposedMelds,
            cur.ruleConfig, { selfDraw: false, locked: lockState(other) }
          );
          if (otherWin && otherWin.meetsThreshold && otherWin.isJackpotWin) {
            finishWin(
              cur,
              other.id,
              otherWin.sets,
              otherWin.totalSetPoints,
              'claim_win',
              discarder,
              true
            );
            return;
          }
        }
      }

      finishWin(
        cur,
        claimer.id,
        winCheck.sets,
        winCheck.totalSetPoints,
        'claim_win',
        discarder,
        winCheck.isJackpotWin
      );
    },
    [finishWin]
  );

  const claimMeld = useCallback(
    (claimerId: string, setKind: MauveSetKind, usedConcealedIds: string[]) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'CLAIM_WINDOW' || !cur.pendingDiscard) return;
      const claimer = cur.players.find((p) => p.id === claimerId);
      const discarder = cur.players.find((p) => p.id === cur.pendingDiscard!.fromPlayerId);
      if (!claimer || !discarder) return;

      // In solo mode, wins (especially jackpot wins) outrank meld claims
      if (cur.playMode === 'solo') {
        const botWins: Array<{
          bot: MauvePlayerState;
          winPart: NonNullable<ReturnType<typeof findWinningMauvePartition>>;
        }> = [];
        for (let off = 1; off < cur.players.length; off++) {
          const other = cur.players[(discarder.seatIndex + off) % cur.players.length];
          if (!other.isBot) continue;
          const otherWin = findWinningMauvePartition(
            [...other.concealedHand, cur.pendingDiscard.tile],
            other.exposedMelds,
            cur.ruleConfig, { selfDraw: false, locked: lockState(other) }
          );
          if (otherWin && otherWin.meetsThreshold) {
            botWins.push({ bot: other, winPart: otherWin });
          }
        }
        const priorityBot = botWins.find((w) => w.winPart.isJackpotWin) ?? botWins[0];
        if (priorityBot) {
          finishWin(
            cur,
            priorityBot.bot.id,
            priorityBot.winPart.sets,
            priorityBot.winPart.totalSetPoints,
            'claim_win',
            discarder,
            priorityBot.winPart.isJackpotWin
          );
          return;
        }
      }

      const isNext = cur.pendingDiscard.nextClockwisePlayerId === claimer.id;
      // A locked hand may only claim a quad (its wait must stay the same).
      const valid = (claimer.locked
        ? findLockedQuadClaims(claimer, cur.pendingDiscard.tile, isNext, cur.ruleConfig)
        : findValidMauveMeldsForDiscard(claimer.concealedHand, cur.pendingDiscard.tile, isNext, cur.ruleConfig)
      ).find(
        (m) =>
          m.setKind === setKind &&
          m.usedConcealedIds.length === usedConcealedIds.length &&
          usedConcealedIds.every((id) => m.usedConcealedIds.includes(id))
      );
      if (!valid) return;

      const usedSet = new Set(valid.usedConcealedIds);
      const removedIdx = new Set<number>();
      claimer.concealedHand.forEach((t, i) => {
        if (usedSet.has(t.id)) removedIdx.add(i);
      });
      const nextHand = claimer.concealedHand.filter((t) => !usedSet.has(t.id));
      const nextBreaks = remapMauveBreaksAfterRemoval(
        claimer.concealedBreaks,
        claimer.concealedHand.length,
        removedIdx
      );
      const meld: MauveExposedMeld = {
        id: makeId('mmeld'),
        setKind: valid.setKind,
        label: valid.label,
        points: valid.points,
        tiles: valid.tiles,
        claimedKey: cur.pendingDiscard.tile.key,
        fromPlayerId: discarder.id,
      };

      // A claimed set of 4 draws a replacement tile (like a kong), so the hand stays the right size.
      const extra = valid.tiles.length > 3 && wallRef.current.length > 0 ? wallRef.current.pop()! : null;
      const nextPlayers = cur.players.map((p) =>
        p.id === claimer.id
          ? {
              ...p,
              concealedHand: extra ? [...nextHand, extra] : nextHand,
              concealedCount: nextHand.length + (extra ? 1 : 0),
              concealedBreaks: nextBreaks,
              exposedMelds: [...p.exposedMelds, meld],
              ...(p.locked && p.lockedKeys
                ? { lockedKeys: lockedKeysAfterQuad(p, valid.usedConcealedIds.map((id) => p.concealedHand.find((t) => t.id === id)!.key), [...p.exposedMelds, meld], cur.ruleConfig) ?? p.lockedKeys }
                : {}),
              ...(extra ? { newTileId: extra.id, draws: (p.draws ?? 0) + 1 } : {}),
            }
          : p
      );

      setClaimQueue([]);
      setPrivacyLockedForId(null);
      setViewerId(cur.playMode === 'pass_and_play' ? claimer.id : cur.players[0].id);
      setState({
        ...cur,
        players: nextPlayers,
        pendingDiscard: null,
        activePlayerIndex: claimer.seatIndex,
        phase: 'TURN_DISCARD',
        turnNumber: cur.turnNumber + 1,
        // A set of 4 draws a replacement tile, which counts as a draw; otherwise a win before discarding is a claimed-discard win.
        claimedMeldFrom: extra ? undefined : { turn: cur.turnNumber + 1, fromPlayerId: discarder.id },
        wallCount: wallRef.current.length,
        logs: addLog(
          cur.logs,
          `${claimer.name} claimed ${TILE_META_BY_KEY[cur.pendingDiscard.tile.key].label} (${SET_RULES[valid.setKind].label}, +${valid.points}pt).`,
          'claim'
        ),
      });
    },
    [finishWin]
  );

  const passClaim = useCallback(
    (claimerId: string) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'CLAIM_WINDOW' || !cur.pendingDiscard) return;

      if (cur.playMode === 'pass_and_play') {
        const remainingQueue = claimQueue.filter((id) => id !== claimerId);
        if (remainingQueue.length > 0) {
          setClaimQueue(remainingQueue);
          setViewerId(remainingQueue[0]);
          setPrivacyLockedForId(remainingQueue[0]);
          return;
        }
        advanceAfterNoClaims(cur, cur.pendingDiscard.fromPlayerId, cur.pendingDiscard.tile);
        return;
      }

      const discarder = cur.players.find((p) => p.id === cur.pendingDiscard!.fromPlayerId)!;
      const discardTile = cur.pendingDiscard.tile;
      const nextClockwiseId = cur.pendingDiscard.nextClockwisePlayerId;
      const clockwiseBots: MauvePlayerState[] = [];
      for (let off = 1; off < cur.players.length; off++) {
        const p = cur.players[(discarder.seatIndex + off) % cur.players.length];
        if (p.isBot) clockwiseBots.push(p);
      }

      // Priority 0 & 1: Win claims (jackpot wins take top priority)
      const botDecisions = clockwiseBots.map((bot) => {
        const decision = decideMauveBotClaim(bot, discardTile, bot.id === nextClockwiseId, cur);
        const winPart =
          decision.action === 'win'
            ? findWinningMauvePartition(
                [...bot.concealedHand, discardTile],
                bot.exposedMelds,
                cur.ruleConfig, { selfDraw: false, locked: lockState(bot) }
              )
            : null;
        return { bot, decision, winPart };
      });

      const allUniqueBot = botDecisions.find(
        (d) =>
          d.decision.action === 'win' &&
          d.winPart &&
          d.winPart.meetsThreshold &&
          d.winPart.isJackpotWin
      );
      if (allUniqueBot?.winPart) {
        finishWin(
          cur,
          allUniqueBot.bot.id,
          allUniqueBot.winPart.sets,
          allUniqueBot.winPart.totalSetPoints,
          'claim_win',
          discarder,
          true
        );
        return;
      }

      const standardWinBot = botDecisions.find(
        (d) => d.decision.action === 'win' && d.winPart && d.winPart.meetsThreshold
      );
      if (standardWinBot?.winPart) {
        finishWin(
          cur,
          standardWinBot.bot.id,
          standardWinBot.winPart.sets,
          standardWinBot.winPart.totalSetPoints,
          'claim_win',
          discarder,
          standardWinBot.winPart.isJackpotWin
        );
        return;
      }

      // Priority 2: Pong claim (`pure_triple`), Priority 3: Next-player Chow set
      const pongBot = botDecisions.find(
        (d) => d.decision.action === 'meld' && d.decision.option.setKind === 'pure_triple'
      );
      const chosenMeld = pongBot ?? botDecisions.find((d) => d.decision.action === 'meld');

      if (chosenMeld && chosenMeld.decision.action === 'meld') {
        const opt = chosenMeld.decision.option;
        const bot = chosenMeld.bot;
        const usedIds = new Set(opt.usedConcealedIds);
        const nextHand = bot.concealedHand.filter((t) => !usedIds.has(t.id));
        const meld: MauveExposedMeld = {
          id: makeId('mmeld'),
          setKind: opt.setKind,
          label: opt.label,
          points: opt.points,
          tiles: opt.tiles,
          claimedKey: discardTile.key,
          fromPlayerId: discarder.id,
        };
        const nextPlayers = cur.players.map((p) =>
          p.id === bot.id
            ? {
                ...p,
                concealedHand: nextHand,
                concealedCount: nextHand.length,
                exposedMelds: [...p.exposedMelds, meld],
              }
            : p
        );
        setState({
          ...cur,
          players: nextPlayers,
          pendingDiscard: null,
          activePlayerIndex: bot.seatIndex,
          phase: 'TURN_DISCARD',
          turnNumber: cur.turnNumber + 1,
          claimedMeldFrom: opt.tiles.length > 3 ? undefined : { turn: cur.turnNumber + 1, fromPlayerId: discarder.id },
          logs: addLog(
            cur.logs,
            `${bot.name} claimed ${TILE_META_BY_KEY[discardTile.key].label} (${opt.label}, +${opt.points}pt).`,
            'claim'
          ),
        });
        return;
      }

      advanceAfterNoClaims(cur, discarder.id, discardTile);
    },
    [advanceAfterNoClaims, claimQueue, finishWin]
  );

  const reorderHand = useCallback((playerId: string, tileIds: string[], breaks?: number[]) => {
    setState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        players: prev.players.map((p) => {
          if (p.id !== playerId) return p;
          const byId = new Map(p.concealedHand.map((t) => [t.id, t]));
          const reordered: MauveTile[] = [];
          for (const id of tileIds) {
            const tile = byId.get(id);
            if (tile) {
              reordered.push(tile);
              byId.delete(id);
            }
          }
          for (const rem of byId.values()) reordered.push(rem);
          // The newly drawn tile always stays at the right end of the hand.
          if (p.newTileId) {
            const ni = reordered.findIndex((t) => t.id === p.newTileId);
            if (ni !== -1 && ni !== reordered.length - 1) reordered.push(...reordered.splice(ni, 1));
          }
          const nextBreaks = normalizeMauveBreaks(breaks ?? p.concealedBreaks, reordered.length);
          return { ...p, concealedHand: reordered, concealedBreaks: nextBreaks };
        }),
      };
    });
  }, []);

  const nextRound = useCallback(() => {
    const cur = stateRef.current;
    if (!cur) return;
    dealRound(cur, cur.roundNumber + 1);
  }, [dealRound]);

  const unlockPrivacy = useCallback(() => {
    setPrivacyLockedForId(null);
  }, []);

  const resetLocalMauve = useCallback(() => {
    clearTimers();
    setState(null);
    setViewerId('');
    setPrivacyLockedForId(null);
    setClaimQueue([]);
    setDeckGame(null);
  }, [clearTimers]);

  return {
    state,
    viewerId,
    privacyLockedForId,
    startLocalMauveGame,
    performDraw,
    performDiscard,
    declareWin,
    addKong,
    exposeSet,
    claimWin,
    claimMeld,
    passClaim,
    reorderHand,
    nextRound,
    unlockPrivacy,
    resetLocalMauve,
  };
}
