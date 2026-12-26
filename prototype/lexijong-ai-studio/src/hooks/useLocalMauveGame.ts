import { deckExposeOptions } from '../../shared/deckGame.ts';
import { applyClaimedMeld, collectBotClaims, type BotClaim } from '../../shared/claimFlow.ts';
import { claimName, claimRank, pickBestClaim, type ClaimKind } from '../../shared/claimPriority.ts';
import {
  applyMauvePayments,
  buildMauveWinBreakdown,
  describePayers,
  type MauveHandScore,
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
  findMauveLockPlans,
  applyMauveKong,
  findLockedQuadClaims,
  lockedKeysAfterQuad,
  findMauveKongOption,
  isLockedHandDiscard,
  lockedDiscardTile,
  lockState,
  findWinningMauvePartition,
  getMauveRuleConfig,
  normalizeMauveBreaks,
  remapMauveBreaksAfterRemoval,
} from '../../shared/mauveEngine.ts';
import type {
  MauveExposedMeld,
  MauveLogEntry,
  MauveMeldOption,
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
import { activeDeckGame, fourthTilePoints, setDeckGame, type DeckGameDef } from '../../shared/deckGame.ts';
import { hkDraw, hkIsFlowerKey, hkNextTable, hkPayments, hkRuleFor, hkScoreGroups, hkTableValue } from '../../shared/hkMahjong.ts';
import type { MauveClockConfig } from '../../shared/mauveClock.ts';
import { buildRollSteps, identityStarter, planIdentity, rollAnimationMs, ruleForPlayer, type IdentityState } from '../../shared/identity.ts';
import { withIdentityBonus } from '../../shared/identityScore.ts';
import { getIdentitySettings } from '../devpanel/identitySettings.ts';

/** Rule config for one player's win/lock checks (adds the identity bonus to the minimum when that setting is on). */
const rcFor = (cur: MauveRoomState, p: { id: string }) => {
  const idx = cur.players.findIndex((q) => q.id === p.id);
  return hkRuleFor(ruleForPlayer(cur.ruleConfig, cur.identity, idx), cur.players, idx);
};

/** A checked win: its sets and the score that is paid. */
type WinPart = { sets: MauveSetBreakdown[]; score: MauveHandScore; isJackpotWin: boolean };
/** " (+1pt)" for a 4th tile, as this deck scores it (nothing when it adds no points). */
const fourthTileNote = (p: MauvePlayerState, cur: MauveRoomState): string => {
  const opt = findMauveKongOption(p, cur.ruleConfig);
  const key = opt && p.concealedHand.find((t) => t.id === opt.tileId)?.key;
  const pts = key ? fourthTilePoints(key) : 0;
  return pts ? ` (+${pts}pt)` : '';
};

const hkOn = (): boolean => activeDeckGame()?.variant === 'hk';
/** The next tile from the wall. In Hong Kong Mahjong a flower is set aside and replaced (`got` = the flowers it took on the way). */
function takeTile(wall: MauveTile[]): { drawn: MauveTile; got: MauveTile[] } {
  if (!hkOn()) return { drawn: wall.pop()!, got: [] };
  const r = hkDraw(wall);
  return { drawn: r.tile!, got: r.flowers };
}
const withFlowers = (p: MauvePlayerState, got: MauveTile[]): Partial<MauvePlayerState> => (got.length ? { flowers: [...(p.flowers ?? []), ...got] } : {});
const flowerNote = (got: MauveTile[]): string => (got.length ? ` (and set aside ${got.length} flower${got.length > 1 ? 's' : ''})` : '');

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
  /** The player who was drawn to deal first (shared/dealerDraw.ts). Without it the first dealer is chosen as set. */
  firstDealer?: number;
}

/**
 * `hold` (only the 3D table test page passes it): while true, whoever shows the game is still catching up, so bots, the wait for bot claims and
 * the turn clock stand still; they start afresh when it turns false. Without options nothing here is any different.
 */
export function useLocalMauveGame(opts?: { hold: boolean }) {
  const pausable = opts !== undefined;
  const hold = opts?.hold ?? false;
  const holdRef = useRef(hold);
  holdRef.current = hold;
  const [state, showState] = useState<MauveRoomState | null>(null);
  const [viewerId, setViewerId] = useState<string>('');
  const [privacyLockedForId, setPrivacyLockedForId] = useState<string | null>(null);
  const [claimQueue, setClaimQueue] = useState<string[]>([]);

  const wallRef = useRef<MauveTile[]>([]);
  const stateRef = useRef<MauveRoomState | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  /**
   * The only way to change the game. The new state counts at once, not only after the next drawing of the page: a click and the
   * turn clock (or two clicks) at the same moment would otherwise both act on the old state, and discard two tiles in one turn.
   */
  const setState = useCallback((next: MauveRoomState | null | ((cur: MauveRoomState | null) => MauveRoomState | null)) => {
    stateRef.current = typeof next === 'function' ? next(stateRef.current) : next;
    showState(stateRef.current);
  }, []);

  const clearTimers = useCallback(() => {
    for (const t of timersRef.current) clearTimeout(t);
    timersRef.current.clear();
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  // Skipping the dice animation also ends the wait before the first draw.
  useEffect(() => {
    const onSkip = () => setState((cur) => (cur && cur.identity && (cur.drawUnlockAt ?? 0) > Date.now() && cur.phase === 'TURN_DRAW' && cur.turnNumber === 1 ? { ...cur, drawUnlockAt: Date.now() } : cur));
    window.addEventListener('chroma:identity-roll-done', onSkip);
    return () => window.removeEventListener('chroma:identity-roll-done', onSkip);
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timersRef.current.delete(t);
      fn();
    }, ms);
    timersRef.current.add(t);
    return t;
  }, []);

  const addLog = (
    logs: MauveLogEntry[],
    text: string,
    tone: MauveLogEntry['tone'] = 'neutral'
  ): MauveLogEntry[] => [{ id: makeId('mlog'), text, tone, timestamp: Date.now() }, ...logs].slice(0, 24);

  const buildWinBreakdown = (
    players: MauvePlayerState[],
    winner: MauvePlayerState,
    part: WinPart,
    winType: 'self_draw' | 'claim_win',
    ruleConfig: MauveRoomState['ruleConfig'],
    dealtBy?: MauvePlayerState,
    dealtHand = false,
    identity?: IdentityState
  ): MauveWinBreakdown => {
    const { sets, isJackpotWin } = part;
    if (hkOn()) {
      // Real Hong Kong Mahjong: faan for the hand (seat wind, prevailing wind, flowers), paid by the common table.
      const wi = players.findIndex((p) => p.id === winner.id);
      const faan = hkScoreGroups(sets.map((s) => s.tiles.map((t) => t.key)), {
        selfDraw: winType === 'self_draw', concealed: winner.exposedMelds.every((m) => m.concealedKong), hk: hkRuleFor(ruleConfig, players, wi).hkSeat, dealt: dealtHand,
      });
      const payments = hkPayments(players, winner.id, winType === 'self_draw', dealtBy?.id, faan.total);
      const money = Math.round(payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
      const score = {
        setPoints: 0, concealedBonus: 0, selfDrawBonus: 0, lockedBonus: 0, total: money,
        handBonuses: [...faan.lines, { label: `Table: ${faan.total} faan = ${hkTableValue(faan.total)} ${winType === 'self_draw' ? '(each pays half)' : '(the discarder pays)'}`, points: Math.round((money - faan.total) * 100) / 100 }],
      };
      return { ...buildMauveWinBreakdown({ players, winner, sets, score, winType, dealtBy }), payments };
    }
    // The win check already scored the hand with the deck's own rules and points: that score is what gets paid, it is never counted a second time.
    const base = part.score;
    // Identity bonus (dev panel "Identity & Dealer"): its own lines on top of the unchanged base score; the same object when off.
    const score = withIdentityBonus(base, identity, players.findIndex((p) => p.id === winner.id), sets, getIdentitySettings(), { dealt: dealtHand, jackpot: isJackpotWin, ruleConfig });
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
      // Real Hong Kong Mahjong: the dealer keeps the seat after winning or a draw, else the next player deals; flowers dealt are set aside and replaced.
      const hk = hkOn();
      const prevTable = baseState.ruleConfig.hk;
      const dealerKept = !baseState.winBreakdown || baseState.winBreakdown.winType === 'wall_draw' || (prevTable !== undefined && baseState.winBreakdown.winnerId === baseState.players[prevTable.dealer]?.id);
      const table = hk ? hkNextTable(prevTable, nextPlayers.length, dealerKept) : undefined;
      if (hk && table) {
        for (let k = 0; k < nextPlayers.length; k++) {
          const pi = (table.dealer + k) % nextPlayers.length;
          let hand = nextPlayers[pi].concealedHand;
          const set: MauveTile[] = [];
          for (;;) {
            const f = hand.filter((t) => hkIsFlowerKey(t.key));
            if (!f.length) break;
            hand = hand.filter((t) => !hkIsFlowerKey(t.key));
            set.push(...f);
            for (let i = 0; i < f.length; i++) hand.push(deck.shift()!);
          }
          nextPlayers[pi] = { ...nextPlayers[pi], concealedHand: hand, concealedCount: hand.length, flowers: set };
        }
      }
      wallRef.current = deck;
      // Identities / dealer for this round (undefined while the system is off: nothing below changes then).
      const prevWinnerIndex = baseState.winBreakdown ? baseState.players.findIndex((p) => p.id === baseState.winBreakdown!.winnerId) : null;
      const identity = hk ? undefined : planIdentity(baseState.identity, roundNum, nextPlayers.length, getIdentitySettings(), { prevWinnerIndex, firstDealer: roundNum === 1 ? baseState.firstDealer : undefined });
      // A fresh roll is shown as an animation first: nobody may draw (and the clock does not start) until it is over.
      const idSettings = getIdentitySettings();
      const rollMs = identity?.roll && identity.roll.round === roundNum ? rollAnimationMs(buildRollSteps(identity, idSettings), idSettings) : 0;
      const startIdx = hk && table ? table.dealer : identityStarter(identity) ?? ((baseState.firstDealer ?? 0) + roundNum - 1) % nextPlayers.length;
      const starter = nextPlayers[startIdx];

      const nextState: MauveRoomState = {
        ...baseState,
        ...(table ? { ruleConfig: { ...baseState.ruleConfig, hk: table } } : {}),
        roundNumber: roundNum,
        identity,
        ...(rollMs > 0 ? { drawUnlockAt: Date.now() + rollMs } : {}),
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

      // A hand that is complete when dealt (the starter's 11 tiles plus the opening draw) wins at once for the deck's "Dealt complete" points.
      if (deck.length > 0) {
        const peek = [...starter.concealedHand, deck[deck.length - 1]];
        const dealtWin = findWinningMauvePartition(peek, [], hkRuleFor(ruleForPlayer(nextState.ruleConfig, identity, startIdx), nextPlayers, startIdx), { selfDraw: true, dealt: true });
        if (dealtWin) {
          const drawn = deck.pop()!;
          const winner = { ...starter, concealedHand: peek, concealedCount: peek.length, newTileId: drawn.id };
          const withWinner = nextPlayers.map((p) => (p.id === winner.id ? winner : p));
          const breakdown = buildWinBreakdown(withWinner, winner, dealtWin, 'self_draw', nextState.ruleConfig, undefined, true, identity);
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
        ...(config.firstDealer !== undefined ? { firstDealer: config.firstDealer } : {}),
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
      part: WinPart,
      winType: 'self_draw' | 'claim_win',
      dealtBy?: MauvePlayerState,
      dealtHand = false
    ) => {
      clearTimers();
      const winner = cur.players.find((p) => p.id === winnerId)!;
      const breakdown = buildWinBreakdown(
        cur.players,
        winner,
        part,
        winType,
        cur.ruleConfig,
        dealtBy,
        dealtHand,
        cur.identity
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
          `${winner.name} wins${part.isJackpotWin ? ' with the Truly Bad Hand jackpot!' : ''} for ${breakdown.totalAwarded} pts${describePayers(breakdown)}.`,
          'win'
        ),
      });
    },
    [clearTimers]
  );

  // ---- Claim priority (shared/claimPriority.ts): several players want the same discard ----
  /** Give the discard to a bot (win or set). `notice` explains to the player why their own claim did not go through. */
  const executeBotClaim = useCallback(
    (cur: MauveRoomState, bc: BotClaim, discarder: MauvePlayerState, tile: MauveTile, notice?: string) => {
      const base: MauveRoomState = notice
        ? { ...cur, logs: addLog(cur.logs, notice, 'claim'), claimNotice: { text: notice, at: Date.now() } }
        : cur;
      if (bc.winPart) {
        finishWin(base, bc.bot.id, bc.winPart, 'claim_win', discarder);
        return;
      }
      const opt = bc.option!;
      const next = applyClaimedMeld(base, bc.bot.id, opt, wallRef.current, makeId);
      if (!next) return;
      setClaimQueue([]);
      setState({
        ...next,
        logs: addLog(base.logs, `${bc.bot.name} claimed ${TILE_META_BY_KEY[tile.key].label} (${opt.label}, +${opt.points}pt).`, 'claim'),
      });
    },
    [finishWin]
  );

  const performDraw: (skipPause?: boolean) => void = useCallback((skipPause = false) => {
    const cur = stateRef.current;
    if (!cur || cur.phase !== 'TURN_DRAW') return;

    // Pause after a discard so everyone sees the tile land before the next draw.
    const waitMs = (cur.drawUnlockAt ?? 0) - Date.now();
    if (!skipPause && waitMs > 0) {
      const turn = cur.turnNumber;
      schedule(() => {
        // Drawn already: the turn is over. Paused meanwhile: the draw is scheduled again when the pause ends.
        if (stateRef.current?.turnNumber !== turn || (pausable && holdRef.current)) return;
        performDraw(true);
      }, waitMs);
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

    const { drawn, got } = takeTile(wallRef.current);
    const active = cur.players[cur.activePlayerIndex];
    const nextPlayers = cur.players.map((p) =>
      p.id === active.id
        ? {
            ...p,
            ...withFlowers(p, got),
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
      logs: addLog(cur.logs, `${active.name} drew a tile${flowerNote(got)}.`, 'draw'),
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
        (active.isBot
          ? findMauveLockDiscardIds(active.concealedHand, active.exposedMelds, rcFor(cur, active)).includes(tileId)
          : findMauveLockPlans(active.concealedHand, active.exposedMelds, rcFor(cur, active), active.draws ?? 0).get(tileId)?.ok === true);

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
          rcFor(cur, other), { selfDraw: false, locked: lockState(other) }
        );
        const canWin = Boolean(winRes && winRes.meetsThreshold);
        const melds = other.locked
          ? findLockedQuadClaims(other, discarded, isNext, rcFor(cur, other))
          : findValidMauveMeldsForDiscard(other.concealedHand, discarded, isNext, cur.ruleConfig);
        if (canWin || melds.length > 0) {
          eligible.push(other);
          const ranks: number[] = melds.map((m) => claimRank({ type: 'meld', option: m }));
          if (canWin) ranks.push(claimRank({ type: 'win', jackpot: Boolean(winRes?.isJackpotWin) }));
          eligiblePriority.set(other.id, Math.min(...ranks));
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
        const settle = () => {
          if (holdRef.current) {
            schedule(settle, 100);
            return;
          }
          const latest = stateRef.current;
          if (!latest || latest.phase !== 'CLAIM_WINDOW' || latest.pendingDiscard?.tile.id !== discarded.id) return;
          const best = pickBestClaim(
            collectBotClaims(latest, active, discarded, nextClockwisePlayer.id, eligible.filter((p) => p.isBot)),
            active.seatIndex,
            latest.players.length
          );
          if (best) {
            executeBotClaim(latest, best, active, discarded);
            return;
          }
          advanceAfterNoClaims(latest, active.id, discarded);
        };
        schedule(settle, 650);
        return;
      }

      setState(claimState);
    },
    [advanceAfterNoClaims, executeBotClaim, schedule]
  );

  // Drive AI bot turns in Solo mode
  useEffect(() => {
    if (!state || state.playMode !== 'solo' || hold) return;
    const active = state.players[state.activePlayerIndex];
    if (!active || !active.isBot) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (state.phase === 'TURN_DRAW') {
      timer = schedule(() => performDraw(), 600);
    } else if (state.phase === 'TURN_DISCARD') {
      const turn = state.turnNumber;
      timer = schedule(() => {
        const cur = stateRef.current;
        if (!cur || cur.phase !== 'TURN_DISCARD' || cur.turnNumber !== turn) return;
        const bot = cur.players[cur.activePlayerIndex];
        if (!bot.isBot) return;
        const botClaimedFrom = cur.claimedMeldFrom && cur.claimedMeldFrom.turn === cur.turnNumber ? cur.players.find((p) => p.id === cur.claimedMeldFrom!.fromPlayerId) : undefined;
        const winCheck = findWinningMauvePartition(
          bot.concealedHand,
          bot.exposedMelds,
          rcFor(cur, bot), { selfDraw: !botClaimedFrom, fromWall: !!botClaimedFrom, locked: lockState(bot) }
        );
        if (winCheck && winCheck.meetsThreshold) {
          finishWin(
            cur,
            bot.id,
            winCheck,
            botClaimedFrom ? 'claim_win' : 'self_draw',
            botClaimedFrom
          );
          return;
        }
        if (findMauveKongOption(bot, rcFor(cur, bot)) && wallRef.current.length > 0) {
          addKong();
          return;
        }
        if (bot.locked) {
          const tile = lockedDiscardTile(bot);
          if (tile) {
            performDiscard(tile.id);
            return;
          }
        }
        const chosen = chooseMauveBotDiscard(bot, cur);
        const lockIds = hkOn() ? [] : findMauveLockDiscardIds(bot.concealedHand, bot.exposedMelds, rcFor(cur, bot));
        performDiscard(chosen.id, lockIds.includes(chosen.id));
      }, 750);
    }
    if (!pausable) return;
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [state, schedule, performDraw, performDiscard, finishWin, hold, pausable]);

  // A pause does not eat into the time to claim a discard.
  const wasHeld = useRef(false);
  useEffect(() => {
    if (wasHeld.current && !hold) {
      setState((cur) =>
        cur && cur.pendingDiscard ? { ...cur, pendingDiscard: { ...cur.pendingDiscard, claimExpiresAt: Date.now() + Math.round((cur.clock?.claimSeconds ?? 15) * 1000) } } : cur
      );
    }
    wasHeld.current = hold;
  }, [hold]);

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
    const key = hold ? '' : clockKey(state);
    // The draw clock starts when the roll overlay ends: skipping it (drawUnlockAt moves) restarts the clock from now.
    const effKey = key && state.phase === 'TURN_DRAW' ? `${key}|${state.drawUnlockAt ?? 0}` : key;
    if (effKey === clockKeyRef.current) return;
    clockKeyRef.current = effKey;
    if (clockTimerRef.current) clearTimeout(clockTimerRef.current);
    clockTimerRef.current = null;
    const deadline = key ? computeDeadline(state, Date.now()) : 0;
    setState((cur) =>
      cur && (hold || clockKey(cur) === key) && cur.turnDeadline !== deadline ? { ...cur, turnDeadline: deadline } : cur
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
          ? lockedDiscardTile(p)
          : (p.concealedHand.find((t) => t.id === p.newTileId) ?? p.concealedHand[p.concealedHand.length - 1]);
        if (tile) performDiscard(tile.id);
      }
    }, Math.max(0, deadline - Date.now()) + 50);
  }, [state, performDraw, performDiscard, hold]);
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
    const { drawn, got } = takeTile(wallRef.current);
    const players = cur.players.map((p) =>
      p.id === active.id
        ? { ...next, ...withFlowers(next, got), concealedHand: [...next.concealedHand, drawn], concealedCount: next.concealedHand.length + 1, newTileId: drawn.id, draws: (next.draws ?? 0) + 1 }
        : p
    );
    setState({
      ...cur,
      players,
      wallCount: wallRef.current.length,
      logs: addLog(cur.logs, `${active.name} added a 4th tile to a Triple${fourthTileNote(active, cur)} and draws again.`, 'claim'),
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
    const { drawn, got } = takeTile(wallRef.current);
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
            ...withFlowers(p, got),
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
      rcFor(cur, active), { selfDraw: !claimedFrom, fromWall: !!claimedFrom, locked: lockState(active) }
    );
    if (!winCheck || !winCheck.meetsThreshold) return;
    finishWin(
      cur,
      active.id,
      winCheck,
      claimedFrom ? 'claim_win' : 'self_draw',
      claimedFrom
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
        rcFor(cur, claimer), { selfDraw: false, locked: lockState(claimer) }
      );
      if (!winCheck || !winCheck.meetsThreshold) return;

      // Same order as for the bots: a better claim by a bot (a jackpot win, or a win by whoever is next in turn) takes the tile.
      if (cur.playMode === 'solo' && discarder) {
        const bots = collectBotClaims(cur, discarder, cur.pendingDiscard.tile, cur.pendingDiscard.nextClockwisePlayerId).filter((b) => b.bot.id !== claimer.id);
        const mine = { seat: claimer.seatIndex, kind: { type: 'win', jackpot: winCheck.isJackpotWin } as ClaimKind };
        const best = pickBestClaim([mine, ...bots], discarder.seatIndex, cur.players.length);
        if (best && best !== mine) {
          const bc = best as BotClaim;
          executeBotClaim(cur, bc, discarder, cur.pendingDiscard.tile, `${bc.bot.name} took it with ${claimName(bc.kind)}.`);
          return;
        }
      }

      finishWin(
        cur,
        claimer.id,
        winCheck,
        'claim_win',
        discarder
      );
    },
    [finishWin, executeBotClaim]
  );

  const claimMeld = useCallback(
    (claimerId: string, setKind: MauveSetKind, usedConcealedIds: string[]) => {
      const cur = stateRef.current;
      if (!cur || cur.phase !== 'CLAIM_WINDOW' || !cur.pendingDiscard) return;
      const claimer = cur.players.find((p) => p.id === claimerId);
      const discarder = cur.players.find((p) => p.id === cur.pendingDiscard!.fromPlayerId);
      if (!claimer || !discarder) return;

      const isNext = cur.pendingDiscard.nextClockwisePlayerId === claimer.id;
      // A locked hand may only claim a quad (its wait must stay the same).
      const valid = (claimer.locked
        ? findLockedQuadClaims(claimer, cur.pendingDiscard.tile, isNext, rcFor(cur, claimer))
        : findValidMauveMeldsForDiscard(claimer.concealedHand, cur.pendingDiscard.tile, isNext, rcFor(cur, claimer))
      ).find(
        (m) =>
          m.setKind === setKind &&
          m.usedConcealedIds.length === usedConcealedIds.length &&
          usedConcealedIds.every((id) => m.usedConcealedIds.includes(id))
      );
      if (!valid) return;

      // Several players want the tile: the best claim wins (shared/claimPriority.ts). A bot that really wants it and ranks higher takes it.
      if (cur.playMode === 'solo') {
        const bots = collectBotClaims(cur, discarder, cur.pendingDiscard.tile, cur.pendingDiscard.nextClockwisePlayerId).filter((b) => b.bot.id !== claimer.id);
        const mine = { seat: claimer.seatIndex, kind: { type: 'meld', option: valid } as ClaimKind };
        const best = pickBestClaim([mine, ...bots], discarder.seatIndex, cur.players.length);
        if (best && best !== mine) {
          const bc = best as BotClaim;
          executeBotClaim(cur, bc, discarder, cur.pendingDiscard.tile, `${bc.bot.name} took it with ${claimName(bc.kind)}.`);
          return;
        }
      }

      const next = applyClaimedMeld(cur, claimer.id, valid, wallRef.current, makeId);
      if (!next) return;
      setClaimQueue([]);
      setPrivacyLockedForId(null);
      setViewerId(cur.playMode === 'pass_and_play' ? claimer.id : cur.players[0].id);
      setState({
        ...next,
        logs: addLog(
          cur.logs,
          `${claimer.name} claimed ${TILE_META_BY_KEY[cur.pendingDiscard.tile.key].label} (${SET_RULES[valid.setKind].label}, +${valid.points}pt).`,
          'claim'
        ),
      });
    },
    [finishWin, executeBotClaim]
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
      const best = pickBestClaim(collectBotClaims(cur, discarder, discardTile, nextClockwiseId), discarder.seatIndex, cur.players.length);
      if (best) {
        executeBotClaim(cur, best, discarder, discardTile);
        return;
      }

      advanceAfterNoClaims(cur, discarder.id, discardTile);
    },
    [advanceAfterNoClaims, claimQueue, executeBotClaim, finishWin]
  );

  /** `free` (3D table): the player may put the tile just drawn anywhere; from then on it is a tile like the others. */
  const reorderHand = useCallback((playerId: string, tileIds: string[], breaks?: number[], free?: boolean) => {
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
          if (p.newTileId && !free && p.concealedHand[p.concealedHand.length - 1]?.id === p.newTileId) {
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
    if (!cur || cur.phase !== 'ROUND_OVER') return; // a second click on the button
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
