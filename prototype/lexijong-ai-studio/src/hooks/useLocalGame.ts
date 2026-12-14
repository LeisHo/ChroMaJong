import { useCallback, useEffect, useRef, useState } from 'react';
import {
  chooseBotDiscard,
  createDeckForTheme,
  decideBotClaim,
  findValidMeldsForDiscard,
  findWinningPartition,
  normalizeBreaks,
  remapBreaksAfterRemoval,
} from '../../shared/gameEngine.ts';
import { LEXICON_THEMES, getLongestLexiconWordLength } from '../../shared/lexicons.ts';
import type {
  ExposedMeld,
  GameLogEntry,
  GameRoomState,
  LexiconThemeId,
  PlayMode,
  PlayerState,
  Tile,
  WinBreakdown,
} from '../../shared/types.ts';

const BOT_NAMES = ['Mei', 'Julian', 'Sora', 'Elena', 'Marcus', 'Koji'];

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export interface LocalSetupConfig {
  playMode: 'solo' | 'pass_and_play';
  themeId: LexiconThemeId;
  playerNames: string[];
  showLexiconOnScreen: boolean;
  wordHelperEnabledByIndex: boolean[];
  centerDiscardPool: boolean;
  centerDiscardAlpha: boolean;
  colorCodeDiscardsByPlayer: boolean;
}

export function useLocalGame() {
  const [state, setState] = useState<GameRoomState | null>(null);
  const [viewerId, setViewerId] = useState<string>('');
  const [privacyLockedForId, setPrivacyLockedForId] = useState<string | null>(null);
  const [claimQueue, setClaimQueue] = useState<string[]>([]);

  const wallRef = useRef<Tile[]>([]);
  const stateRef = useRef<GameRoomState | null>(null);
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

  const addLog = (logs: GameLogEntry[], text: string, tone: GameLogEntry['tone'] = 'neutral'): GameLogEntry[] => [
    { id: makeId('log'), text, tone, timestamp: Date.now() },
    ...logs,
  ].slice(0, 24);

  const computeWinBreakdown = (
    winner: PlayerState,
    tilesByWord: Tile[][],
    winType: 'self_draw' | 'claim_win',
    dealtBy?: PlayerState
  ): WinBreakdown => {
    const allTiles = tilesByWord.flat();
    const basePoints = 20;
    const tilePoints = allTiles.reduce((s, t) => s + t.points, 0);
    const concealedBonus = winner.exposedMelds.length === 0 ? 15 : 0;
    const selfDrawBonus = winType === 'self_draw' ? 10 : 0;
    return {
      winnerId: winner.id,
      winnerName: winner.name,
      words: tilesByWord.map((g) => g.map((t) => t.letter).join('')),
      tilesByWord,
      winType,
      dealtByPlayerId: dealtBy?.id,
      dealtByPlayerName: dealtBy?.name,
      basePoints,
      tilePoints,
      concealedBonus,
      selfDrawBonus,
      totalAwarded: basePoints + tilePoints + concealedBonus + selfDrawBonus,
    };
  };

  const dealRound = useCallback((baseState: GameRoomState, roundNum: number) => {
    clearTimers();
    const { deck, initialCounts } = createDeckForTheme(baseState.themeId, baseState.players.length);
    const handSize = LEXICON_THEMES[baseState.themeId].targetTiles - 1;
    const nextPlayers: PlayerState[] = baseState.players.map((p) => {
      const hand = deck.splice(0, handSize);
      return {
        ...p,
        concealedHand: hand,
        concealedCount: hand.length,
        concealedBreaks: [],
        exposedMelds: [],
        discards: [],
      };
    });
    wallRef.current = deck;
    const startIdx = (roundNum - 1) % nextPlayers.length;
    const starter = nextPlayers[startIdx];

    const nextState: GameRoomState = {
      ...baseState,
      roundNumber: roundNum,
      turnNumber: 1,
      activePlayerIndex: startIdx,
      players: nextPlayers,
      wallCount: deck.length,
      initialLetterCounts: initialCounts,
      discardHistory: [],
      pendingDiscard: null,
      winBreakdown: null,
      phase: 'TURN_DRAW',
      logs: addLog(
        baseState.logs,
        `Round ${roundNum} dealt (${LEXICON_THEMES[baseState.themeId].name}). ${starter.name} starts.`
      ),
    };

    setState(nextState);
    setClaimQueue([]);
    if (baseState.playMode === 'pass_and_play') {
      setViewerId(starter.id);
      setPrivacyLockedForId(starter.id);
    } else {
      setViewerId(nextPlayers[0].id);
      setPrivacyLockedForId(null);
    }
  }, [clearTimers]);

  const startLocalGame = useCallback((config: LocalSetupConfig) => {
    const players: PlayerState[] = config.playerNames.map((name, idx) => {
      const isBot = config.playMode === 'solo' && idx > 0;
      const fallback = isBot ? `${BOT_NAMES[(idx - 1) % BOT_NAMES.length]} (Bot)` : `Player ${idx + 1}`;
      return {
        id: isBot ? `bot_${idx}` : `human_${idx}`,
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

    const wordHelperByPlayer: Record<string, boolean> = {};
    players.forEach((p, idx) => {
      wordHelperByPlayer[p.id] = config.wordHelperEnabledByIndex[idx] ?? true;
    });

    const initial: GameRoomState = {
      roomId: 'LOCAL',
      playMode: config.playMode as PlayMode,
      themeId: config.themeId,
      showLexiconOnScreen: config.showLexiconOnScreen,
      wordHelperByPlayer,
      centerDiscardPool: config.centerDiscardPool,
      centerDiscardAlpha: config.centerDiscardAlpha,
      colorCodeDiscardsByPlayer: config.colorCodeDiscardsByPlayer,
      maxPlayers: players.length,
      hostPlayerId: players[0].id,
      phase: 'LOBBY',
      roundNumber: 0,
      turnNumber: 0,
      activePlayerIndex: 0,
      players,
      wallCount: 0,
      initialLetterCounts: {},
      discardHistory: [],
      pendingDiscard: null,
      winBreakdown: null,
      logs: [],
    };

    dealRound(initial, 1);
  }, [dealRound]);

  const finishWin = useCallback(
    (
      cur: GameRoomState,
      winnerId: string,
      tilesByWord: Tile[][],
      winType: 'self_draw' | 'claim_win',
      dealtBy?: PlayerState
    ) => {
      clearTimers();
      const winner = cur.players.find((p) => p.id === winnerId)!;
      const breakdown = computeWinBreakdown(winner, tilesByWord, winType, dealtBy);
      const nextPlayers = cur.players.map((p) =>
        p.id === winnerId ? { ...p, score: p.score + breakdown.totalAwarded } : p
      );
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
          `${winner.name} wins with ${breakdown.words.join(' · ')} (+${breakdown.totalAwarded} pts)!`,
          'win'
        ),
      });
    },
    [clearTimers]
  );

  const performDraw = useCallback(() => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DRAW') return;

    if (wallRef.current.length === 0) {
      clearTimers();
      setState({
        ...cur,
        phase: 'ROUND_OVER',
        winBreakdown: {
          winnerId: '',
          winnerName: 'Wall Exhausted',
          words: [],
          tilesByWord: [],
          winType: 'wall_draw',
          basePoints: 0,
          tilePoints: 0,
          concealedBonus: 0,
          selfDrawBonus: 0,
          totalAwarded: 0,
        },
        logs: addLog(cur.logs, 'The tile wall is empty — round ends in an exhaustive draw.'),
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
  }, [clearTimers]);

  const advanceAfterNoClaims = useCallback((cur: GameRoomState, discarderId: string, tile: Tile) => {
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
        },
      ],
      pendingDiscard: null,
      turnNumber: cur.turnNumber + 1,
      activePlayerIndex: nextIdx,
      phase: 'TURN_DRAW',
    });

    if (cur.playMode === 'pass_and_play') {
      setViewerId(nextPlayer.id);
      setPrivacyLockedForId(nextPlayer.id);
    }
  }, []);

  const performDiscard = useCallback(
    (tileId: string) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'TURN_DISCARD') return;
      const active = cur.players[cur.activePlayerIndex];
      const idx = active.concealedHand.findIndex((t) => t.id === tileId);
      if (idx === -1) return;

      const discarded = active.concealedHand[idx];
      const remainingHand = active.concealedHand.filter((t) => t.id !== tileId);
      const nextBreaks = remapBreaksAfterRemoval(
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
            }
          : p
      );

      // Determine eligible claimers clockwise
      const clockwiseOthers: PlayerState[] = [];
      for (let off = 1; off < nextPlayers.length; off++) {
        clockwiseOthers.push(nextPlayers[(cur.activePlayerIndex + off) % nextPlayers.length]);
      }

      const eligible: PlayerState[] = [];
      const passedIds: string[] = [active.id];

      for (const other of clockwiseOthers) {
        const canWin = Boolean(
          findWinningPartition([...other.concealedHand, discarded], other.exposedMelds, cur.themeId)
        );
        const melds = findValidMeldsForDiscard(
          other.concealedHand,
          other.exposedMelds,
          discarded,
          cur.themeId
        );
        if (canWin || melds.length > 0) {
          eligible.push(other);
        } else {
          passedIds.push(other.id);
        }
      }

      const updatedBase: GameRoomState = {
        ...cur,
        players: nextPlayers,
        logs: addLog(cur.logs, `${active.name} discarded ${discarded.letter}.`),
      };

      if (eligible.length === 0) {
        advanceAfterNoClaims(updatedBase, active.id, discarded);
        return;
      }

      const pending = {
        tile: discarded,
        fromPlayerId: active.id,
        fromPlayerName: active.name,
        turnNumber: cur.turnNumber,
        passedPlayerIds: passedIds,
        claimExpiresAt: Date.now() + 12000,
      };

      const claimState: GameRoomState = {
        ...updatedBase,
        phase: 'CLAIM_WINDOW',
        pendingDiscard: pending,
      };

      if (cur.playMode === 'pass_and_play') {
        setState(claimState);
        const ids = eligible.map((p) => p.id);
        setClaimQueue(ids);
        setViewerId(ids[0]);
        setPrivacyLockedForId(ids[0]);
        return;
      }

      // Solo vs AI: check bots vs human
      const humanEligible = eligible.some((p) => !p.isBot);
      if (!humanEligible) {
        // Resolve bot claims directly in clockwise order (win first, then meld)
        setState(claimState);
        schedule(() => {
          const latest = stateRef.current;
          if (!latest || latest.phase !== 'CLAIM_WINDOW' || !latest.pendingDiscard) return;
          const decisions = eligible.map((b) => ({
            bot: b,
            decision: decideBotClaim(b, discarded, latest),
          }));
          const winEntry = decisions.find((d) => d.decision.action === 'win');
          if (winEntry) {
            const winPart = findWinningPartition(
              [...winEntry.bot.concealedHand, discarded],
              winEntry.bot.exposedMelds,
              latest.themeId
            );
            if (winPart) {
              finishWin(latest, winEntry.bot.id, winPart.tilesByWord, 'claim_win', active);
              return;
            }
          }
          const meldEntry = decisions.find((d) => d.decision.action === 'meld');
          if (meldEntry && meldEntry.decision.action === 'meld') {
            const opt = meldEntry.decision.option;
            const usedIds = new Set(opt.usedConcealedIds);
            const claimerNextHand = meldEntry.bot.concealedHand.filter((t) => !usedIds.has(t.id));
            const meld: ExposedMeld = {
              id: makeId('meld'),
              word: opt.word,
              tiles: opt.tiles,
              claimedLetter: discarded.letter,
              fromPlayerId: active.id,
            };
            const playersAfterMeld = latest.players.map((p) =>
              p.id === meldEntry.bot.id
                ? {
                    ...p,
                    concealedHand: claimerNextHand,
                    concealedCount: claimerNextHand.length,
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
              logs: addLog(
                latest.logs,
                `${meldEntry.bot.name} claimed ${discarded.letter} from ${active.name} and exposed "${opt.word}".`,
                'claim'
              ),
            });
            return;
          }
          advanceAfterNoClaims(latest, active.id, discarded);
        }, 650);
        return;
      }

      // Human is eligible in Solo mode: bots decide quietly, wait for human choice
      setState(claimState);
    },
    [advanceAfterNoClaims, finishWin, schedule]
  );

  const skipDiscard = useCallback(() => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DISCARD') return;
    const active = cur.players[cur.activePlayerIndex];
    const maxWordLen = getLongestLexiconWordLength(cur.themeId);
    if (!active || active.concealedHand.length >= maxWordLen) return;

    const nextIdx = (cur.activePlayerIndex + 1) % cur.players.length;
    const nextPlayer = cur.players[nextIdx];
    setState({
      ...cur,
      turnNumber: cur.turnNumber + 1,
      activePlayerIndex: nextIdx,
      phase: 'TURN_DRAW',
      logs: addLog(cur.logs, `${active.name} kept their tile (no discard).`),
    });

    if (cur.playMode === 'pass_and_play') {
      setViewerId(nextPlayer.id);
      setPrivacyLockedForId(nextPlayer.id);
    }
  }, []);

  // Drive AI bot turns in Solo mode
  useEffect(() => {
    if (!state || state.playMode !== 'solo') return;
    const active = state.players[state.activePlayerIndex];
    if (!active || !active.isBot) return;

    if (state.phase === 'TURN_DRAW') {
      schedule(() => {
        performDraw();
      }, 600);
    } else if (state.phase === 'TURN_DISCARD') {
      schedule(() => {
        const cur = stateRef.current;
        if (!cur || cur.phase !== 'TURN_DISCARD') return;
        const bot = cur.players[cur.activePlayerIndex];
        if (!bot.isBot) return;
        const winCheck = findWinningPartition(bot.concealedHand, bot.exposedMelds, cur.themeId);
        if (winCheck) {
          finishWin(cur, bot.id, winCheck.tilesByWord, 'self_draw');
          return;
        }
        if (bot.concealedHand.length < getLongestLexiconWordLength(cur.themeId) - 1) {
          skipDiscard();
          return;
        }
        const chosen = chooseBotDiscard(bot, cur);
        performDiscard(chosen.id);
      }, 750);
    }
  }, [state, schedule, performDraw, performDiscard, skipDiscard, finishWin]);

  const declareWin = useCallback(() => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DISCARD') return;
    const active = cur.players[cur.activePlayerIndex];
    const winCheck = findWinningPartition(active.concealedHand, active.exposedMelds, cur.themeId);
    if (!winCheck) return;
    finishWin(cur, active.id, winCheck.tilesByWord, 'self_draw');
  }, [finishWin]);

  const claimWin = useCallback(
    (claimerId: string) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'CLAIM_WINDOW' || !cur.pendingDiscard) return;
      const claimer = cur.players.find((p) => p.id === claimerId);
      const discarder = cur.players.find((p) => p.id === cur.pendingDiscard!.fromPlayerId);
      if (!claimer) return;
      const winCheck = findWinningPartition(
        [...claimer.concealedHand, cur.pendingDiscard.tile],
        claimer.exposedMelds,
        cur.themeId
      );
      if (!winCheck) return;
      finishWin(cur, claimer.id, winCheck.tilesByWord, 'claim_win', discarder);
    },
    [finishWin]
  );

  const claimMeld = useCallback(
    (claimerId: string, word: string, usedConcealedIds: string[]) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'CLAIM_WINDOW' || !cur.pendingDiscard) return;
      const claimer = cur.players.find((p) => p.id === claimerId);
      const discarder = cur.players.find((p) => p.id === cur.pendingDiscard!.fromPlayerId);
      if (!claimer || !discarder) return;

      const valid = findValidMeldsForDiscard(
        claimer.concealedHand,
        claimer.exposedMelds,
        cur.pendingDiscard.tile,
        cur.themeId
      ).find((m) => m.word === word && m.usedConcealedIds.length === usedConcealedIds.length);
      if (!valid) return;

      const usedSet = new Set(valid.usedConcealedIds);
      const removedIdx = new Set<number>();
      claimer.concealedHand.forEach((t, i) => {
        if (usedSet.has(t.id)) removedIdx.add(i);
      });
      const nextHand = claimer.concealedHand.filter((t) => !usedSet.has(t.id));
      const nextBreaks = remapBreaksAfterRemoval(
        claimer.concealedBreaks,
        claimer.concealedHand.length,
        removedIdx
      );
      const meld: ExposedMeld = {
        id: makeId('meld'),
        word: valid.word,
        tiles: valid.tiles,
        claimedLetter: cur.pendingDiscard.tile.letter,
        fromPlayerId: discarder.id,
      };

      const nextPlayers = cur.players.map((p) =>
        p.id === claimer.id
          ? {
              ...p,
              concealedHand: nextHand,
              concealedCount: nextHand.length,
              concealedBreaks: nextBreaks,
              exposedMelds: [...p.exposedMelds, meld],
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
        logs: addLog(
          cur.logs,
          `${claimer.name} claimed ${cur.pendingDiscard.tile.letter} from ${discarder.name} and exposed "${valid.word}".`,
          'claim'
        ),
      });
    },
    []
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

      // Solo mode: human passed, check if any eligible bots want the tile
      const discarder = cur.players.find((p) => p.id === cur.pendingDiscard!.fromPlayerId)!;
      const discardTile = cur.pendingDiscard.tile;
      const clockwiseBots: PlayerState[] = [];
      for (let off = 1; off < cur.players.length; off++) {
        const p = cur.players[(discarder.seatIndex + off) % cur.players.length];
        if (p.isBot) clockwiseBots.push(p);
      }

      for (const bot of clockwiseBots) {
        const decision = decideBotClaim(bot, discardTile, cur);
        if (decision.action === 'win') {
          const winPart = findWinningPartition(
            [...bot.concealedHand, discardTile],
            bot.exposedMelds,
            cur.themeId
          );
          if (winPart) {
            finishWin(cur, bot.id, winPart.tilesByWord, 'claim_win', discarder);
            return;
          }
        }
      }

      for (const bot of clockwiseBots) {
        const decision = decideBotClaim(bot, discardTile, cur);
        if (decision.action === 'meld') {
          const opt = decision.option;
          const usedIds = new Set(opt.usedConcealedIds);
          const nextHand = bot.concealedHand.filter((t) => !usedIds.has(t.id));
          const meld: ExposedMeld = {
            id: makeId('meld'),
            word: opt.word,
            tiles: opt.tiles,
            claimedLetter: discardTile.letter,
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
            logs: addLog(
              cur.logs,
              `${bot.name} claimed ${discardTile.letter} from ${discarder.name} and exposed "${opt.word}".`,
              'claim'
            ),
          });
          return;
        }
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
          const reordered: Tile[] = [];
          for (const id of tileIds) {
            const tile = byId.get(id);
            if (tile) {
              reordered.push(tile);
              byId.delete(id);
            }
          }
          for (const rem of byId.values()) reordered.push(rem);
          const nextBreaks = normalizeBreaks(breaks ?? p.concealedBreaks, reordered.length);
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

  const resetLocal = useCallback(() => {
    clearTimers();
    setState(null);
    setViewerId('');
    setPrivacyLockedForId(null);
    setClaimQueue([]);
  }, [clearTimers]);

  return {
    state,
    viewerId,
    privacyLockedForId,
    startLocalGame,
    performDraw,
    performDiscard,
    skipDiscard,
    declareWin,
    claimWin,
    claimMeld,
    passClaim,
    reorderHand,
    nextRound,
    unlockPrivacy,
    resetLocal,
  };
}
