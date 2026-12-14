import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Eye,
  Grid2x2,
  HelpCircle,
  LogOut,
  Shuffle,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computeUnseenLetterCounts,
  findValidMeldsForDiscard,
  findWaitsForHand,
  findWinningPartition,
  getAlternateWordPivots,
  getRecommendedHandCombos,
  normalizeBreaks,
  type DetectedRackGroup,
} from '../../shared/gameEngine.ts';
import { LEXICON_THEMES, getLongestLexiconWordLength } from '../../shared/lexicons.ts';
import type { GameRoomState, PlayerState, Tile } from '../../shared/types.ts';
import { getSeatColor } from '../utils/playerColors.ts';
import { soundFX } from '../utils/sound.ts';
import { MissingTileHint, TileBack, TileView } from './TileView.tsx';

interface TableArenaProps {
  state: GameRoomState;
  viewerId: string;
  privacyLockedForId: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onUnlockPrivacy: () => void;
  onDrawTile: () => void;
  onDiscardTile: (tileId: string) => void;
  onSkipDiscard: () => void;
  onDeclareWin: () => void;
  onClaimWin: () => void;
  onClaimMeld: (word: string, usedConcealedIds: string[]) => void;
  onPassClaim: () => void;
  onReorderHand: (tileIds: string[], breaks?: number[]) => void;
  onNextRound: () => void;
  onLeave: () => void;
  onOpenTiles: () => void;
  onOpenRules: () => void;
}

const ALT_DOT_BG = ['bg-sky-400', 'bg-violet-400', 'bg-rose-400'];
const ALT_TEXT_COLOR = ['text-sky-300', 'text-violet-300', 'text-rose-300'];

function OpponentSeat({
  player,
  isActive,
  centerDiscardPool,
  colorCodeDiscardsByPlayer,
}: {
  player: PlayerState;
  isActive: boolean;
  centerDiscardPool: boolean;
  colorCodeDiscardsByPlayer: boolean;
}) {
  const breakSet = new Set(player.concealedBreaks || []);
  const seatColor = getSeatColor(player.seatIndex);

  return (
    <div
      className={`rounded-xl p-3 border transition-colors ${
        isActive
          ? 'bg-[#123B2E]/95 border-[#E6A735]/80 shadow-lg'
          : 'bg-[#09211A]/85 border-white/10'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {colorCodeDiscardsByPlayer && (
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${seatColor.swatchClass}`}
              title={`${seatColor.name} discards`}
              aria-hidden="true"
            />
          )}
          {player.isBot && <Bot className="w-3.5 h-3.5 text-[#E6A735] shrink-0" />}
          <span className="text-xs sm:text-sm font-semibold text-[#FAF6EE] truncate">
            {player.name}
          </span>
          {isActive && (
            <span className="text-[11px] font-medium text-[#E6A735] whitespace-nowrap shrink-0">
              · Turn
            </span>
          )}
        </div>
        <span className="text-xs font-mono tabular-nums text-[#A7C4B8] shrink-0">
          {player.score} pts
        </span>
      </div>

      {/* Concealed tile backs WITH opponent's live rack spacing */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-0.5 overflow-x-auto pb-0.5">
          {Array.from({ length: Math.min(player.concealedCount, 12) }).map((_, i) => (
            <div key={i} className={breakSet.has(i) ? 'ml-2.5' : ''}>
              <TileBack size="xs" />
            </div>
          ))}
        </div>
        <span className="text-[11px] font-mono tabular-nums text-[#8AA99C] whitespace-nowrap shrink-0">
          {player.concealedCount} hidden
        </span>
      </div>

      {/* Exposed Locked Melds */}
      {player.exposedMelds.length > 0 && (
        <div className="mb-2 pt-2 border-t border-white/10 space-y-1.5">
          <div className="text-[10px] text-emerald-300 font-medium">Exposed Words</div>
          <div className="flex flex-wrap gap-1.5">
            {player.exposedMelds.map((meld) => (
              <div
                key={meld.id}
                className="flex items-center gap-0.5 p-1 rounded-md bg-emerald-950/70 border border-emerald-400/25"
              >
                {meld.tiles.map((t) => (
                  <TileView key={t.id} tile={t} size="xs" locked />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Discards: compact count if Center Pool is active, otherwise show all discards on seat */}
      {centerDiscardPool ? (
        <div className="pt-1.5 border-t border-white/10 flex items-center justify-between text-[11px] text-[#8AA99C] tabular-nums">
          <span>Discards: {player.discards.length}</span>
          {player.discards.length > 0 && (
            <span className="font-mono text-[#D1E0D9]">
              Last: {player.discards[player.discards.length - 1].letter}
            </span>
          )}
        </div>
      ) : (
        <div className="pt-2 border-t border-white/10">
          <div className="text-[10px] text-[#8AA99C] mb-1 tabular-nums">
            Discards ({player.discards.length})
          </div>
          {player.discards.length === 0 ? (
            <div className="text-[11px] text-[#668478] py-0.5">None yet</div>
          ) : (
            <div className="flex flex-wrap gap-1">
              {player.discards.map((tile, idx) => {
                const isLatest = idx === player.discards.length - 1;
                return (
                  <TileView
                    key={tile.id}
                    tile={tile}
                    size="xs"
                    playerColorIndex={colorCodeDiscardsByPlayer ? player.seatIndex : undefined}
                    highlighted={isLatest && !colorCodeDiscardsByPlayer}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface DragState {
  tileId: string;
  index: number;
  startX: number;
  currentX: number;
}

export function TableArena({
  state,
  viewerId,
  privacyLockedForId,
  muted,
  onToggleMute,
  onUnlockPrivacy,
  onDrawTile,
  onDiscardTile,
  onSkipDiscard,
  onDeclareWin,
  onClaimWin,
  onClaimMeld,
  onPassClaim,
  onReorderHand,
  onNextRound,
  onLeave,
  onOpenTiles,
  onOpenRules,
}: TableArenaProps) {
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [pinWords, setPinWords] = useState<boolean>(state.showLexiconOnScreen);
  const [claimSecondsLeft, setClaimSecondsLeft] = useState<number>(0);
  const [activeComboIdx, setActiveComboIdx] = useState<number | null>(null);

  const dragRef = useRef<DragState | null>(null);

  const theme = LEXICON_THEMES[state.themeId];
  const viewer = state.players.find((p) => p.id === viewerId) || state.players[0];
  const activePlayer = state.players[state.activePlayerIndex];
  const viewerBreaks = viewer.concealedBreaks || [];
  const viewerBreakSet = useMemo(() => new Set(viewerBreaks), [viewerBreaks]);
  const wordHelperEnabled = state.wordHelperByPlayer?.[viewer.id] ?? true;
  const handSignature = useMemo(
    () =>
      viewer.concealedHand
        .map((t) => t.id)
        .slice()
        .sort()
        .join(','),
    [viewer.concealedHand]
  );

  useEffect(() => {
    setActiveComboIdx(null);
  }, [handSignature, viewer.id]);

  // Order opponents clockwise starting after viewer
  const opponents = useMemo(() => {
    const idx = state.players.findIndex((p) => p.id === viewer.id);
    const list: PlayerState[] = [];
    for (let off = 1; off < state.players.length; off++) {
      list.push(state.players[(idx + off) % state.players.length]);
    }
    return list;
  }, [state.players, viewer.id]);

  // Keep selectedTileId valid when hand changes
  useEffect(() => {
    if (selectedTileId && !viewer.concealedHand.some((t) => t.id === selectedTileId)) {
      setSelectedTileId(null);
    }
  }, [viewer.concealedHand, selectedTileId]);

  // Countdown for Claim Window
  useEffect(() => {
    if (state.phase !== 'CLAIM_WINDOW' || !state.pendingDiscard) {
      setClaimSecondsLeft(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((state.pendingDiscard!.claimExpiresAt - Date.now()) / 1000));
      setClaimSecondsLeft(rem);
    };
    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [state.phase, state.pendingDiscard]);

  useEffect(() => {
    if (state.phase === 'ROUND_OVER' && state.winBreakdown?.winType !== 'wall_draw') {
      soundFX.playWinChord();
    }
  }, [state.phase, state.winBreakdown]);

  const unseenCounts = useMemo(
    () => computeUnseenLetterCounts(state, viewer.id),
    [state, viewer.id]
  );

  // Combine unseen + viewer's own hand to see which lexicon words are still possible to spell
  const attainableCounts = useMemo(() => {
    const merged = { ...unseenCounts };
    for (const t of viewer.concealedHand) {
      merged[t.letter] = (merged[t.letter] || 0) + 1;
    }
    return merged;
  }, [unseenCounts, viewer.concealedHand]);

  const winningPartition = useMemo(
    () => findWinningPartition(viewer.concealedHand, viewer.exposedMelds, state.themeId),
    [viewer.concealedHand, viewer.exposedMelds, state.themeId]
  );

  const waits = useMemo(
    () => findWaitsForHand(viewer.concealedHand, viewer.exposedMelds, state.themeId, unseenCounts),
    [viewer.concealedHand, viewer.exposedMelds, state.themeId, unseenCounts]
  );

  const recommendedCombos = useMemo(
    () =>
      wordHelperEnabled
        ? getRecommendedHandCombos(
            viewer.concealedHand,
            viewer.exposedMelds,
            state.themeId,
            unseenCounts
          )
        : [],
    [wordHelperEnabled, viewer.concealedHand, viewer.exposedMelds, state.themeId, unseenCounts]
  );

  const altPivots = useMemo(
    () =>
      wordHelperEnabled
        ? getAlternateWordPivots(
            viewer.concealedHand,
            viewerBreaks,
            state.themeId,
            unseenCounts
          )
        : null,
    [wordHelperEnabled, viewer.concealedHand, viewerBreaks, state.themeId, unseenCounts]
  );

  const missingLetterSummary = useMemo(() => {
    if (!altPivots) return [];
    const seen = new Set<string>();
    const list: Array<{ letter: string; left: number }> = [];
    for (const grp of altPivots.displayedGroups) {
      for (const slot of grp.slots) {
        if (slot.kind === 'missing' && !seen.has(slot.letter)) {
          seen.add(slot.letter);
          list.push({ letter: slot.letter, left: unseenCounts[slot.letter] ?? 0 });
        }
      }
    }
    return list;
  }, [altPivots, unseenCounts]);

  const rackGroupLookup = useMemo(() => {
    const byStartIdx = new Map<number, DetectedRackGroup>();
    const byTileId = new Map<string, DetectedRackGroup>();
    if (altPivots) {
      for (const grp of altPivots.displayedGroups) {
        if (grp.indices.length > 0) {
          byStartIdx.set(grp.indices[0], grp);
        }
        for (const id of grp.tileIds) {
          byTileId.set(id, grp);
        }
      }
    }
    return { byStartIdx, byTileId };
  }, [altPivots]);

  const displayedCenterDiscards = useMemo(() => {
    const list = [...(state.discardHistory || [])];
    if (state.centerDiscardAlpha) {
      list.sort((a, b) => a.tile.letter.localeCompare(b.tile.letter) || a.seq - b.seq);
    }
    return list;
  }, [state.discardHistory, state.centerDiscardAlpha]);

  const activeDiscardLetter =
    state.pendingDiscard?.tile.letter ??
    (state.discardHistory && state.discardHistory.length > 0
      ? state.discardHistory[state.discardHistory.length - 1].tile.letter
      : null);

  const activeLetterStats = useMemo(() => {
    return Object.entries(state.initialLetterCounts || {})
      .filter(([, start]) => start > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([letter, start]) => ({
        letter,
        start,
        left: unseenCounts[letter] ?? 0,
      }));
  }, [state.initialLetterCounts, unseenCounts]);

  // Claim eligibility for viewer
  const claimOptions = useMemo(() => {
    if (
      state.phase !== 'CLAIM_WINDOW' ||
      !state.pendingDiscard ||
      state.pendingDiscard.fromPlayerId === viewer.id ||
      state.pendingDiscard.passedPlayerIds.includes(viewer.id)
    ) {
      return { canWin: false, melds: [] as ReturnType<typeof findValidMeldsForDiscard> };
    }
    const discard = state.pendingDiscard.tile;
    const canWin = Boolean(
      findWinningPartition([...viewer.concealedHand, discard], viewer.exposedMelds, state.themeId)
    );
    const melds = findValidMeldsForDiscard(
      viewer.concealedHand,
      viewer.exposedMelds,
      discard,
      state.themeId
    );
    return { canWin, melds };
  }, [state.phase, state.pendingDiscard, state.themeId, viewer]);

  useEffect(() => {
    if (claimOptions.canWin || claimOptions.melds.length > 0) {
      soundFX.playClaimAlert();
    }
  }, [claimOptions.canWin, claimOptions.melds.length]);

  const isMyDrawTurn = state.phase === 'TURN_DRAW' && activePlayer?.id === viewer.id;
  const isMyDiscardTurn = state.phase === 'TURN_DISCARD' && activePlayer?.id === viewer.id;
  const longestWordLength = getLongestLexiconWordLength(state.themeId);
  const canSkipDiscard = isMyDiscardTurn && viewer.concealedHand.length < longestWordLength;
  const isPrivacyLocked = Boolean(privacyLockedForId && privacyLockedForId === viewer.id);

  const moveSelectedTile = (dir: -1 | 1) => {
    if (!selectedTileId) return;
    const ids = viewer.concealedHand.map((t) => t.id);
    const idx = ids.indexOf(selectedTileId);
    const nextIdx = idx + dir;
    if (idx === -1 || nextIdx < 0 || nextIdx >= ids.length) return;
    const swapped = [...ids];
    [swapped[idx], swapped[nextIdx]] = [swapped[nextIdx], swapped[idx]];
    soundFX.playTileClack(1.1);
    onReorderHand(swapped, viewerBreaks);
  };

  // Evaluate what a slight drag at `index` with horizontal offset `dx` will do
  const getGapActionForDrag = (
    index: number,
    dx: number
  ): { kind: 'add' | 'remove'; breakIndex: number; label: string } | null => {
    const absDx = Math.abs(dx);
    if (absDx < 10 || absDx >= 46) return null;

    if (dx > 0) {
      if (viewerBreakSet.has(index + 1)) {
        return { kind: 'remove', breakIndex: index + 1, label: 'Release to close space' };
      }
      if (index > 0 && !viewerBreakSet.has(index)) {
        return { kind: 'add', breakIndex: index, label: 'Release to add space' };
      }
    } else {
      if (viewerBreakSet.has(index)) {
        return { kind: 'remove', breakIndex: index, label: 'Release to close space' };
      }
      if (index < viewer.concealedHand.length - 1 && !viewerBreakSet.has(index + 1)) {
        return { kind: 'add', breakIndex: index + 1, label: 'Release to add space' };
      }
    }
    return null;
  };

  const handleTilePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    tileId: string,
    index: number
  ) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const next: DragState = {
      tileId,
      index,
      startX: e.clientX,
      currentX: e.clientX,
    };
    dragRef.current = next;
    setDragState(next);
  };

  const handleTilePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const updated: DragState = {
      ...dragRef.current,
      currentX: e.clientX,
    };
    dragRef.current = updated;
    setDragState(updated);
  };

  const finishTilePointer = (tileId: string) => {
    const active = dragRef.current;
    dragRef.current = null;
    setDragState(null);
    if (!active) return;

    const dx = active.currentX - active.startX;
    const absDx = Math.abs(dx);

    // Tap (< 10px): if tile belongs to an alternate-word hint, pivot hand to form that word & select tile
    if (absDx < 10) {
      const altHint = wordHelperEnabled ? altPivots?.tileHintById.get(tileId) : undefined;
      if (altHint) {
        soundFX.playTileClack(1.16);
        setActiveComboIdx(null);
        onReorderHand(altHint.pivotResult.orderedTileIds, altHint.pivotResult.breaks);
        setSelectedTileId(tileId);
        return;
      }
      soundFX.playTileClack(1);
      setSelectedTileId((cur) => (cur === tileId ? null : tileId));
      return;
    }

    // Slight drag (10px..45px): create or remove space between adjacent tiles
    const gapAction = getGapActionForDrag(active.index, dx);
    if (absDx < 46) {
      if (gapAction) {
        const nextSet = new Set(viewerBreaks);
        if (gapAction.kind === 'add') nextSet.add(gapAction.breakIndex);
        else nextSet.delete(gapAction.breakIndex);
        soundFX.playTileClack(gapAction.kind === 'add' ? 1.18 : 0.92);
        onReorderHand(
          viewer.concealedHand.map((t) => t.id),
          normalizeBreaks(Array.from(nextSet), viewer.concealedHand.length)
        );
      }
      return;
    }

    // Full drag (>= 46px): reorder tile across slots
    const slotWidth = typeof window !== 'undefined' && window.innerWidth < 640 ? 40 : 54;
    const deltaSlots = Math.round(dx / slotWidth);
    if (deltaSlots !== 0) {
      const ids = viewer.concealedHand.map((t) => t.id);
      const targetIdx = Math.max(0, Math.min(ids.length - 1, active.index + deltaSlots));
      if (targetIdx !== active.index) {
        const [moved] = ids.splice(active.index, 1);
        ids.splice(targetIdx, 0, moved);
        soundFX.playTileClack(1.05);
        onReorderHand(ids, viewerBreaks);
      }
    }
  };

  const handleCycleSortWords = () => {
    if (!wordHelperEnabled || recommendedCombos.length === 0) return;
    const nextIdx =
      activeComboIdx === null ? 0 : (activeComboIdx + 1) % recommendedCombos.length;
    const combo = recommendedCombos[nextIdx];
    setActiveComboIdx(nextIdx);
    soundFX.playTileClack(1.2);
    onReorderHand(combo.orderedTileIds, combo.breaks);
  };

  const handleClearSpaces = () => {
    soundFX.playTileClack(0.95);
    onReorderHand(
      viewer.concealedHand.map((t) => t.id),
      []
    );
  };

  const handleShuffleHand = () => {
    const ids = viewer.concealedHand.map((t) => t.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    soundFX.playTileClack(0.95);
    onReorderHand(ids, []);
  };

  const handleDiscard = () => {
    if (!isMyDiscardTurn || !selectedTileId) return;
    soundFX.playTileClack(0.85);
    onDiscardTile(selectedTileId);
    setSelectedTileId(null);
  };

  const dragHint = dragState
    ? Math.abs(dragState.currentX - dragState.startX) >= 46
      ? 'Release to move tile'
      : getGapActionForDrag(dragState.index, dragState.currentX - dragState.startX)?.label || null
    : null;

  const opponentGridClass =
    opponents.length === 1
      ? 'grid-cols-1 max-w-lg mx-auto'
      : opponents.length === 2
        ? 'grid-cols-1 sm:grid-cols-2 max-w-4xl mx-auto'
        : opponents.length === 3
          ? 'grid-cols-2 lg:grid-cols-3'
          : opponents.length === 4
            ? 'grid-cols-2 lg:grid-cols-4'
            : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';

  const latestLog = state.logs[0];
  const sortedStandings = useMemo(
    () => [...state.players].sort((a, b) => b.score - a.score),
    [state.players]
  );

  const isWordPossible = (word: string): boolean => {
    const needed: Record<string, number> = {};
    for (const ch of word) {
      needed[ch] = (needed[ch] || 0) + 1;
      if (needed[ch] > (attainableCounts[ch] || 0)) return false;
    }
    return true;
  };

  return (
    <div className="min-h-screen table-felt flex flex-col">
      {/* Compact Top Bar */}
      <header className="sticky top-0 z-30 bg-[#072119]/92 backdrop-blur-md border-b border-white/10 px-3 sm:px-6 h-13 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-lg font-bold text-[#FAF6EE] whitespace-nowrap shrink-0">
            LexiJong
          </span>
          <span className="hidden md:inline text-xs text-[#9BB7AB] whitespace-nowrap truncate tabular-nums">
            Round {state.roundNumber} · {theme.name} ({theme.words.length}w) · {state.wallCount} in wall
            {state.playMode === 'online' ? ` · Room ${state.roomId}` : ''}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenTiles}
            className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#113328] hover:bg-[#174335] border border-white/10 text-xs font-medium text-[#E7E3D8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Grid2x2 className="w-3.5 h-3.5 text-[#E6A735]" />
            <span className="hidden sm:inline">Tiles</span>
            <span className="font-mono tabular-nums text-[#E6A735]">{state.wallCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setPinWords((v) => !v)}
            aria-pressed={pinWords}
            className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              pinWords
                ? 'bg-[#E6A735] text-[#17211E] border-[#E6A735] font-semibold'
                : 'bg-[#113328] hover:bg-[#174335] border-white/10 text-[#E7E3D8]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{pinWords ? 'Words On' : 'Words Off'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenRules}
            aria-label="Rules"
            className="min-h-[38px] min-w-[38px] px-2 rounded-lg bg-[#113328] hover:bg-[#174335] border border-white/10 text-xs font-medium text-[#E7E3D8] inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="min-h-[38px] min-w-[38px] px-2 rounded-lg bg-[#113328] hover:bg-[#174335] border border-white/10 text-[#E7E3D8] inline-flex items-center justify-center shrink-0 transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#8AA99C]" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave table"
            className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-medium text-[#D1E0D9] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Mobile Compact Metadata Bar */}
      <div className="md:hidden px-3 py-1.5 bg-[#061A14]/70 border-b border-white/8 flex items-center justify-between text-[11px] text-[#9BB7AB] tabular-nums">
        <span>
          R{state.roundNumber} · {theme.name} ({theme.words.length}w)
        </span>
        <span>
          {state.playMode === 'online' ? `Room ${state.roomId} · ` : ''}
          {state.wallCount} in wall
        </span>
      </div>

      {/* Main Content Area: Table + Optional Pinned Lexicon Panel */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 py-3 sm:py-5 flex flex-col xl:flex-row gap-4">
        <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
          {/* Opponents Zone */}
          <section aria-label="Opponents" className={`grid gap-2.5 sm:gap-3 ${opponentGridClass}`}>
            {opponents.map((opp) => (
              <OpponentSeat
                key={opp.id}
                player={opp}
                centerDiscardPool={state.centerDiscardPool}
                colorCodeDiscardsByPlayer={state.colorCodeDiscardsByPlayer}
                isActive={
                  state.phase !== 'ROUND_OVER' &&
                  state.phase !== 'CLAIM_WINDOW' &&
                  activePlayer?.id === opp.id
                }
              />
            ))}
          </section>

          {/* Compact Mobile/Tablet Pinned Lexicon Strip (below xl) */}
          {pinWords && (
            <section
              aria-label="Target Lexicon Words"
              className="xl:hidden rounded-xl bg-[#072018]/85 border border-white/10 p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between text-sm gap-2 flex-wrap">
                <span className="font-semibold text-[#FAF6EE]">
                  {theme.name} ({theme.words.length} words · {theme.targetTiles} tiles)
                </span>
                {activeDiscardLetter && (
                  <span className="text-xs font-mono text-[#E6A735]">
                    Discard highlight: <strong>{activeDiscardLetter}</strong>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {theme.words.map((word) => {
                  const ok = isWordPossible(word);
                  const hasDiscard = Boolean(activeDiscardLetter && word.includes(activeDiscardLetter));
                  return (
                    <span
                      key={word}
                      className={`px-2.5 py-1 rounded-md border font-mono text-sm tabular-nums ${
                        !ok
                          ? 'bg-[#113328] border-white/10 text-[#668478] line-through opacity-55'
                          : hasDiscard
                            ? 'bg-[#194032] border-[#E6A735]/55 text-[#FAF6EE]'
                            : 'bg-[#113328] border-white/10 text-[#FAF6EE]'
                      }`}
                    >
                      {word.split('').map((ch, idx) =>
                        activeDiscardLetter && ch === activeDiscardLetter ? (
                          <span
                            key={idx}
                            className="inline-block px-[2px] rounded bg-[#E6A735] text-[#17211E] font-black"
                          >
                            {ch}
                          </span>
                        ) : (
                          <span key={idx}>{ch}</span>
                        )
                      )}{' '}
                      <span className="text-xs text-[#8AA99C]">{word.length}</span>
                    </span>
                  );
                })}
              </div>

              {/* Mobile Bag Letter Counts Sub-Panel */}
              <div className="pt-2.5 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs sm:text-sm text-[#9BB7AB]">
                  <span className="font-semibold text-[#D6E4DD]">Bag Letter Counts</span>
                  <span>unseen / bag</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeLetterStats.map((st) => (
                    <span
                      key={st.letter}
                      className={`px-2 py-1 rounded border font-mono text-xs sm:text-sm tabular-nums inline-flex items-center gap-1.5 ${
                        st.left === 0
                          ? 'bg-neutral-800/80 border-neutral-700/60 text-neutral-500 opacity-50 grayscale'
                          : activeDiscardLetter === st.letter
                            ? 'bg-[#E6A735]/20 border-[#E6A735]/60 text-[#FAF6EE]'
                            : 'bg-[#0E2B22] border-white/10 text-[#D6E4DD]'
                      }`}
                    >
                      <strong
                        className={`text-sm font-bold ${
                          st.left === 0
                            ? 'line-through text-neutral-400'
                            : activeDiscardLetter === st.letter
                              ? 'text-[#E6A735]'
                              : ''
                        }`}
                      >
                        {st.letter}
                      </strong>
                      <span className={st.left === 0 ? 'text-neutral-500' : 'text-[#9BB7AB]'}>
                        {st.left}/{st.start}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* Center Felt Arena */}
          <section className="my-auto rounded-2xl bg-[#072018]/75 border border-white/10 p-4 sm:p-6 flex flex-col items-center justify-center text-center gap-4">
            <div className="space-y-1">
              <div className="text-sm sm:text-base font-semibold text-[#FAF6EE]">
                {state.phase === 'TURN_DRAW' &&
                  (isMyDrawTurn
                    ? 'Your turn — draw a tile from the wall'
                    : `${activePlayer?.name} is drawing...`)}
                {state.phase === 'TURN_DISCARD' &&
                  (isMyDiscardTurn
                    ? winningPartition
                      ? 'Your tiles form a winning set! Declare Win or discard.'
                      : canSkipDiscard
                        ? `Your turn — discard a tile, or keep it (hand ${viewer.concealedHand.length} < ${longestWordLength})`
                        : 'Your turn — select a tile in your rack to discard'
                    : `${activePlayer?.name} is choosing a discard...`)}
                {state.phase === 'CLAIM_WINDOW' && state.pendingDiscard && (
                  <span>
                    <strong className="text-[#E6A735]">{state.pendingDiscard.fromPlayerName}</strong>{' '}
                    discarded{' '}
                    <strong className="font-mono text-[#E6A735]">
                      {state.pendingDiscard.tile.letter}
                    </strong>
                  </span>
                )}
                {state.phase === 'ROUND_OVER' && state.winBreakdown && (
                  <span>
                    {state.winBreakdown.winType === 'wall_draw'
                      ? 'Wall Exhausted — Draw Round'
                      : `${state.winBreakdown.winnerName} Wins Round ${state.roundNumber}!`}
                  </span>
                )}
              </div>
              {latestLog && <p className="text-xs text-[#9BB7AB]">{latestLog.text}</p>}
            </div>

            {isMyDrawTurn && !isPrivacyLocked && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playTileClack(1.15);
                  onDrawTile();
                }}
                className="min-h-[48px] px-7 py-3 rounded-xl bg-[#E6A735] hover:bg-[#efb64e] text-[#17211E] font-semibold text-sm shadow-lg transition-transform active:scale-[0.98]"
              >
                Draw Tile ({state.wallCount} left)
              </button>
            )}

            {state.phase === 'CLAIM_WINDOW' && state.pendingDiscard && (
              <div className="w-full max-w-xl flex flex-col items-center gap-3">
                <div className="flex items-center gap-4">
                  <TileView tile={state.pendingDiscard.tile} size="lg" highlighted />
                  {claimSecondsLeft > 0 && (
                    <div className="text-left">
                      <div className="text-xs text-[#9BB7AB]">Claim window</div>
                      <div className="text-xl font-mono tabular-nums font-bold text-[#E6A735]">
                        {claimSecondsLeft}s
                      </div>
                    </div>
                  )}
                </div>

                {!isPrivacyLocked && (claimOptions.canWin || claimOptions.melds.length > 0) ? (
                  <div className="w-full space-y-2.5 pt-1">
                    <p className="text-xs text-[#D6E4DD]">
                      Claim{' '}
                      <span className="font-mono font-bold text-[#E6A735]">
                        {state.pendingDiscard.tile.letter}
                      </span>{' '}
                      by exposing a completed word face-up:
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {claimOptions.canWin && (
                        <button
                          type="button"
                          onClick={() => {
                            soundFX.playWinChord();
                            onClaimWin();
                          }}
                          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#07221A] font-bold text-sm inline-flex items-center gap-2 shadow-lg transition-colors"
                        >
                          <Trophy className="w-4 h-4" />
                          <span>Claim to Win!</span>
                        </button>
                      )}

                      {claimOptions.melds.slice(0, 5).map((opt) => (
                        <button
                          key={opt.word}
                          type="button"
                          onClick={() => {
                            soundFX.playClaimAlert();
                            onClaimMeld(opt.word, opt.usedConcealedIds);
                          }}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#E6A735] hover:bg-[#efb64e] text-[#17211E] font-semibold text-xs sm:text-sm transition-colors"
                        >
                          Expose <span className="font-mono font-bold">{opt.word}</span>
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={onPassClaim}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/18 text-[#FAF6EE] text-xs sm:text-sm font-medium transition-colors"
                      >
                        Pass
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#8AA99C]">Checking table for claims...</p>
                )}
              </div>
            )}

            {state.phase === 'ROUND_OVER' && state.winBreakdown && (
              <div className="w-full max-w-2xl space-y-4 pt-2">
                {state.winBreakdown.winType !== 'wall_draw' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      {state.winBreakdown.tilesByWord.map((grp, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-1 p-2 rounded-xl bg-[#11362A] border border-emerald-400/35"
                        >
                          {grp.map((t) => (
                            <TileView key={t.id} tile={t} size="sm" locked />
                          ))}
                        </div>
                      ))}
                    </div>
                    <div className="text-xs text-[#B7CEC4] tabular-nums">
                      Base +{state.winBreakdown.basePoints} · Tiles +{state.winBreakdown.tilePoints}
                      {state.winBreakdown.concealedBonus > 0 &&
                        ` · Concealed +${state.winBreakdown.concealedBonus}`}
                      {state.winBreakdown.selfDrawBonus > 0 &&
                        ` · Self-Draw +${state.winBreakdown.selfDrawBonus}`}
                      {state.winBreakdown.dealtByPlayerName &&
                        ` · Claimed off ${state.winBreakdown.dealtByPlayerName}'s discard`}
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-[#0B261E] border border-white/10 p-3 text-left">
                  <div className="text-xs font-semibold text-[#9AB8AC] mb-2">Table Standings</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {sortedStandings.map((p, i) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#103227] text-xs"
                      >
                        <span className="truncate text-[#FAF6EE]">
                          {i + 1}. {p.name}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-[#E6A735] ml-2">
                          {p.score}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {state.playMode !== 'online' || viewer.id === state.hostPlayerId ? (
                  <button
                    type="button"
                    onClick={onNextRound}
                    className="min-h-[48px] px-6 py-3 rounded-xl bg-[#E6A735] hover:bg-[#efb64e] text-[#17211E] font-semibold text-sm shadow-lg transition-colors"
                  >
                    Deal Round {state.roundNumber + 1}
                  </button>
                ) : (
                  <p className="text-xs text-[#9AB8AC]">Waiting for host to deal next round...</p>
                )}
              </div>
            )}

            {/* Shared Center Discard Pool (When enabled in setup) */}
            {state.centerDiscardPool && (
              <div className="w-full pt-3 border-t border-white/10 space-y-2.5 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#C6DBD1] tabular-nums">
                    Shared Discard Pool ({displayedCenterDiscards.length})
                  </span>
                  <span className="text-[11px] font-mono text-[#8AA99C]">
                    {state.centerDiscardAlpha ? 'Alphabetical (A–Z)' : 'Chronological'}
                  </span>
                </div>

                {state.colorCodeDiscardsByPlayer && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#B7CEC4]">
                    {state.players.map((p) => {
                      const c = getSeatColor(p.seatIndex);
                      return (
                        <span key={p.id} className="inline-flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full ${c.swatchClass}`} />
                          <span>{p.name}</span>
                        </span>
                      );
                    })}
                  </div>
                )}

                {displayedCenterDiscards.length === 0 ? (
                  <div className="text-xs text-[#6E8D81] py-1 text-center">
                    No discarded tiles yet
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {displayedCenterDiscards.map((rec) => {
                      const isLatestChrono =
                        !state.centerDiscardAlpha && rec.seq === state.discardHistory.length;
                      return (
                        <TileView
                          key={rec.tile.id}
                          tile={rec.tile}
                          size="xs"
                          playerColorIndex={
                            state.colorCodeDiscardsByPlayer ? rec.seatIndex : undefined
                          }
                          highlighted={isLatestChrono && !state.colorCodeDiscardsByPlayer}
                          title={`${rec.playerName} (#${rec.seq})`}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Bottom Player Workbench */}
          <section
            aria-label="Your Hand"
            className="relative rounded-2xl bg-[#072018]/92 border border-white/15 p-3 sm:p-5 shadow-2xl space-y-3"
          >
            {isPrivacyLocked && (
              <div className="absolute inset-0 z-20 rounded-2xl bg-[#07221A] border border-[#E6A735]/40 flex flex-col items-center justify-center p-6 text-center gap-3">
                <p className="text-xs text-[#9AB8AC]">Pass &amp; Play Privacy Shield</p>
                <h3 className="font-display text-2xl font-bold text-[#FAF6EE]">
                  Hand device to {viewer.name}
                </h3>
                <button
                  type="button"
                  onClick={onUnlockPrivacy}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-[#E6A735] hover:bg-[#efb64e] text-[#17211E] font-semibold text-sm inline-flex items-center gap-2 shadow-lg"
                >
                  <Eye className="w-4 h-4" />
                  <span>Tap to Reveal Hand</span>
                </button>
              </div>
            )}

            {/* Your Open Discard River (Shown individually when Center Pool is off) */}
            {!state.centerDiscardPool && viewer.discards.length > 0 && (
              <div className="pb-2.5 border-b border-white/10">
                <div className="text-[11px] text-[#8AA99C] mb-1.5 tabular-nums">
                  Your Discards ({viewer.discards.length})
                </div>
                <div className="flex flex-wrap gap-1">
                  {viewer.discards.map((tile, idx) => (
                    <TileView
                      key={tile.id}
                      tile={tile}
                      size="xs"
                      playerColorIndex={
                        state.colorCodeDiscardsByPlayer ? viewer.seatIndex : undefined
                      }
                      highlighted={
                        idx === viewer.discards.length - 1 && !state.colorCodeDiscardsByPlayer
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Player Header & Live Partition / Wait Indicator */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-sm font-semibold text-[#FAF6EE] inline-flex items-center gap-1.5">
                  {state.colorCodeDiscardsByPlayer && (
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${getSeatColor(viewer.seatIndex).swatchClass}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>{viewer.name}</span>
                  <span className="font-mono tabular-nums text-[#E6A735] ml-1">
                    {viewer.score} pts
                  </span>
                </span>

                {winningPartition ? (
                  <span className="text-xs font-medium text-emerald-300">
                    Complete Set: {winningPartition.words.join(' + ')}
                  </span>
                ) : waits.length > 0 ? (
                  <span className="text-xs text-[#E6A735]">
                    1 tile away · Waiting on:{' '}
                    <span className="font-mono font-semibold">
                      {waits
                        .slice(0, 4)
                        .map((w) => `${w.letter}(${w.remainingInUnseen})`)
                        .join(', ')}
                    </span>
                  </span>
                ) : wordHelperEnabled && altPivots && altPivots.displayedGroups.length > 0 ? (
                  <span className="text-xs sm:text-sm text-emerald-300/90 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>
                      Words:{' '}
                      {altPivots.displayedGroups
                        .map((m) => (m.isPartial ? `${m.word} (${m.tileIds.length}/${m.word.length})` : m.word))
                        .join(' · ')}
                    </span>
                    {missingLetterSummary.length > 0 && (
                      <span className="font-mono tabular-nums text-amber-300">
                        · Need:{' '}
                        {missingLetterSummary.map((m) => `${m.letter}(${m.left} left)`).join(', ')}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-xs text-[#8AA99C]">{theme.ruleSummary}</span>
                )}
              </div>

              {/* Rack Utility Buttons */}
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <button
                  type="button"
                  disabled={!selectedTileId}
                  onClick={() => moveSelectedTile(-1)}
                  aria-label="Move tile left"
                  className="min-h-[38px] min-w-[38px] px-2 rounded-lg bg-[#113328] hover:bg-[#174335] disabled:opacity-35 border border-white/10 text-[#FAF6EE] inline-flex items-center justify-center transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!selectedTileId}
                  onClick={() => moveSelectedTile(1)}
                  aria-label="Move tile right"
                  className="min-h-[38px] min-w-[38px] px-2 rounded-lg bg-[#113328] hover:bg-[#174335] disabled:opacity-35 border border-white/10 text-[#FAF6EE] inline-flex items-center justify-center transition-colors"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
                {wordHelperEnabled && (
                  <button
                    type="button"
                    disabled={recommendedCombos.length === 0}
                    onClick={handleCycleSortWords}
                    title="Auto-sort into single-word and partial-word groups; click again to cycle combinations"
                    className="min-h-[38px] px-3 rounded-lg bg-[#113328] hover:bg-[#174335] disabled:opacity-45 border border-emerald-400/30 text-xs font-medium text-[#E7E3D8] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                    <span>
                      Sort Words{' '}
                      <span className="font-mono tabular-nums text-[#E6A735]">
                        (
                        {activeComboIdx !== null && recommendedCombos.length > 0
                          ? `${(activeComboIdx % recommendedCombos.length) + 1}/${recommendedCombos.length}`
                          : recommendedCombos.length}
                        )
                      </span>
                    </span>
                  </button>
                )}
                {viewerBreaks.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSpaces}
                    className="min-h-[38px] px-2.5 rounded-lg bg-[#113328] hover:bg-[#174335] border border-white/10 text-xs text-[#B7CEC4] whitespace-nowrap transition-colors"
                  >
                    Clear Spaces
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleShuffleHand}
                  aria-label="Randomize rack"
                  title="Randomize tiles"
                  className="min-h-[38px] min-w-[38px] px-2 rounded-lg bg-[#113328] hover:bg-[#174335] border border-white/10 text-[#E7E3D8] inline-flex items-center justify-center transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Private Color Legend + Alternate-Word Switcher (Only visible when Word Helper is On) */}
            {wordHelperEnabled && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9BB7AB]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#D1FAE5] border border-emerald-500" />
                    <span>Complete word</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-100 border border-amber-400" />
                    <span>Partial (3+)</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#F5F0E3] border border-[#DFD2BA]" />
                    <span>Random letter</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm border border-dashed border-amber-400/80 bg-amber-950/50" />
                    <span>Missing hint (private)</span>
                  </span>
                </div>

                {altPivots && altPivots.alternates.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-[#A7C4B8]">Switch word:</span>
                    {altPivots.alternates.map((alt) => (
                      <button
                        key={alt.word}
                        type="button"
                        onClick={() => {
                          soundFX.playTileClack(1.16);
                          setActiveComboIdx(null);
                          onReorderHand(alt.pivotResult.orderedTileIds, alt.pivotResult.breaks);
                        }}
                        className={`inline-flex items-center gap-1 font-mono font-semibold hover:underline ${
                          ALT_TEXT_COLOR[alt.colorIndex % ALT_TEXT_COLOR.length]
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${ALT_DOT_BG[alt.colorIndex % ALT_DOT_BG.length]}`}
                        />
                        <span>{alt.word}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Your Exposed Locked Melds */}
            {viewer.exposedMelds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] text-emerald-300 font-medium">Locked Melds:</span>
                {viewer.exposedMelds.map((meld) => (
                  <div
                    key={meld.id}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-950/75 border border-emerald-400/30"
                  >
                    {meld.tiles.map((t) => (
                      <TileView key={t.id} tile={t} size="sm" locked />
                    ))}
                  </div>
                ))}
              </div>
            )}

            {/* Concealed Tile Rack (Single-Word Groups + Inline Private Missing-Letter Hints + Random Tiles) */}
            <div className="relative py-2">
              {dragHint && (
                <div className="text-center text-[11px] font-medium text-[#E6A735] mb-1.5">
                  {dragHint}
                </div>
              )}

              <div className="flex items-end justify-start sm:justify-center gap-1 sm:gap-2 overflow-x-auto pb-1.5 px-1">
                {(() => {
                  const indexByTileId = new Map<string, number>();
                  const tileById = new Map<string, Tile>();
                  viewer.concealedHand.forEach((t, i) => {
                    indexByTileId.set(t.id, i);
                    tileById.set(t.id, t);
                  });

                  const elements: React.ReactNode[] = [];
                  let i = 0;

                  while (i < viewer.concealedHand.length) {
                    const grp = wordHelperEnabled ? rackGroupLookup.byStartIdx.get(i) : undefined;
                    if (grp) {
                      const hasSpaceBefore = viewerBreakSet.has(i);
                      elements.push(
                        <div
                          key={`grp_${grp.word}_${i}`}
                          className={`flex flex-col items-center gap-1 shrink-0 ${
                            hasSpaceBefore ? 'ml-4 sm:ml-7' : ''
                          }`}
                        >
                          <span
                            className={`text-[10px] font-mono font-semibold tracking-wide leading-none ${
                              grp.isPartial ? 'text-amber-300' : 'text-emerald-300'
                            }`}
                          >
                            {grp.word}
                          </span>
                          <div className="flex items-center gap-1 sm:gap-1.5">
                            {grp.slots.map((slot, slotIdx) => {
                              if (slot.kind === 'missing') {
                                return (
                                  <MissingTileHint
                                    key={`miss_${grp.word}_${slotIdx}_${slot.letter}`}
                                    letter={slot.letter}
                                    remaining={unseenCounts[slot.letter] ?? 0}
                                  />
                                );
                              }
                              const tile = tileById.get(slot.tileId);
                              const realIdx = indexByTileId.get(slot.tileId);
                              if (!tile || realIdx === undefined) return null;

                              const isSelected = selectedTileId === tile.id;
                              const altHint = altPivots?.tileHintById.get(tile.id);
                              const isDragging = dragState?.tileId === tile.id;
                              const dx = isDragging ? dragState.currentX - dragState.startX : 0;

                              return (
                                <div
                                  key={tile.id}
                                  onPointerDown={(e) => handleTilePointerDown(e, tile.id, realIdx)}
                                  onPointerMove={handleTilePointerMove}
                                  onPointerUp={() => finishTilePointer(tile.id)}
                                  onPointerCancel={() => finishTilePointer(tile.id)}
                                  style={
                                    isDragging
                                      ? { transform: `translateX(${dx}px)`, zIndex: 20 }
                                      : undefined
                                  }
                                  className="touch-none select-none shrink-0"
                                >
                                  <TileView
                                    tile={tile}
                                    size="rack"
                                    selected={isSelected}
                                    locked={!grp.isPartial && !isSelected}
                                    partial={grp.isPartial && !isSelected}
                                    altColorIndex={altHint?.colorIndex}
                                    title={altHint ? `Tap to arrange ${altHint.word}` : undefined}
                                    className="cursor-grab active:cursor-grabbing"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                      i += grp.tileIds.length;
                      continue;
                    }

                    const tile = viewer.concealedHand[i];
                    const realIdx = i;
                    const isSelected = selectedTileId === tile.id;
                    const altHint = wordHelperEnabled ? altPivots?.tileHintById.get(tile.id) : undefined;
                    const isDragging = dragState?.tileId === tile.id;
                    const dx = isDragging ? dragState.currentX - dragState.startX : 0;
                    const hasSpaceBefore = viewerBreakSet.has(realIdx);

                    elements.push(
                      <div
                        key={tile.id}
                        onPointerDown={(e) => handleTilePointerDown(e, tile.id, realIdx)}
                        onPointerMove={handleTilePointerMove}
                        onPointerUp={() => finishTilePointer(tile.id)}
                        onPointerCancel={() => finishTilePointer(tile.id)}
                        style={
                          isDragging
                            ? { transform: `translateX(${dx}px)`, zIndex: 20 }
                            : undefined
                        }
                        className={`touch-none select-none shrink-0 transition-[margin] duration-150 ${
                          hasSpaceBefore ? 'ml-4 sm:ml-7' : ''
                        }`}
                      >
                        <TileView
                          tile={tile}
                          size="rack"
                          selected={isSelected}
                          altColorIndex={altHint?.colorIndex}
                          title={altHint ? `Tap to arrange ${altHint.word}` : undefined}
                          className="cursor-grab active:cursor-grabbing"
                        />
                      </div>
                    );
                    i++;
                  }

                  return elements;
                })()}
              </div>

              <p className="text-[11px] text-[#7D9C8F] text-center mt-1">
                Tap a tile to select · Drag slightly left or right to add or close a word space
                (visible to opponents) · Drag further to reorder
              </p>
            </div>

            {/* Primary Turn Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
              <div className="text-xs text-[#8AA99C] tabular-nums">
                {viewer.concealedHand.length} concealed +{' '}
                {viewer.exposedMelds.reduce((s, m) => s + m.tiles.length, 0)} exposed ={' '}
                <span className="text-[#FAF6EE] font-mono">
                  {viewer.concealedHand.length +
                    viewer.exposedMelds.reduce((s, m) => s + m.tiles.length, 0)}
                  /{theme.targetTiles}
                </span>
              </div>

              <div className="flex items-center gap-2 ml-auto flex-wrap">
                {isMyDiscardTurn && winningPartition && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playWinChord();
                      onDeclareWin();
                    }}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#07221A] font-bold text-sm inline-flex items-center gap-2 shadow-lg transition-colors"
                  >
                    <Trophy className="w-4 h-4" />
                    <span>Declare Win!</span>
                  </button>
                )}

                {canSkipDiscard && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playTileClack(1.08);
                      setSelectedTileId(null);
                      onSkipDiscard();
                    }}
                    title={`Your concealed hand (${viewer.concealedHand.length}) is smaller than the longest word (${longestWordLength}), so you may keep your drawn tile without discarding`}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#113328] hover:bg-[#174335] border border-emerald-400/45 text-emerald-200 font-semibold text-sm transition-colors"
                  >
                    Keep Tile (No Discard)
                  </button>
                )}

                {isMyDiscardTurn && (
                  <button
                    type="button"
                    disabled={!selectedTileId}
                    onClick={handleDiscard}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E6A735] hover:bg-[#efb64e] disabled:opacity-40 text-[#17211E] font-semibold text-sm transition-colors"
                  >
                    {selectedTileId ? 'Discard Selected Tile' : 'Tap a Tile to Discard'}
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Desktop Docked Pinned Lexicon Panel (xl+) */}
        {pinWords && (
          <aside
            aria-label="Pinned Lexicon Words"
            className="hidden xl:flex xl:w-80 shrink-0 flex-col rounded-2xl bg-[#072018]/90 border border-white/12 p-4 space-y-3.5 self-start sticky top-18"
          >
            <div className="border-b border-white/10 pb-2.5 flex items-start justify-between gap-2">
              <div>
                <div className="text-base font-semibold text-[#FAF6EE]">{theme.name}</div>
                <div className="text-xs text-[#9BB7AB] mt-0.5 tabular-nums">
                  {theme.tier} · {theme.words.length} words · {theme.targetTiles} tiles
                </div>
              </div>
              {activeDiscardLetter && (
                <span
                  title={`Highlighting letter ${activeDiscardLetter} from latest discard`}
                  className="px-2.5 py-1 rounded bg-[#E6A735] text-[#17211E] font-mono text-sm font-black shrink-0"
                >
                  {activeDiscardLetter}
                </span>
              )}
            </div>

            {state.themeId === 'sentences' && theme.sentenceGrammar ? (
              <div className="space-y-3 text-sm">
                {[
                  {
                    label: 'Subjects',
                    list: [
                      ...theme.sentenceGrammar.pluralSubjects,
                      ...theme.sentenceGrammar.singularSubjects,
                    ],
                  },
                  {
                    label: 'Verbs',
                    list: [
                      ...theme.sentenceGrammar.pluralVerbs,
                      ...theme.sentenceGrammar.singularVerbs,
                    ],
                  },
                  { label: 'Objects', list: theme.sentenceGrammar.objects },
                ].map((sec) => (
                  <div key={sec.label}>
                    <div className="text-xs font-semibold text-[#E6A735] mb-1.5">{sec.label}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {sec.list.map((w) => {
                        const ok = isWordPossible(w);
                        const hasDiscard = Boolean(
                          activeDiscardLetter && w.includes(activeDiscardLetter)
                        );
                        return (
                          <span
                            key={w}
                            className={`px-2.5 py-1 rounded-md border font-mono text-sm ${
                              !ok
                                ? 'bg-[#113328] border-white/10 text-[#668478] line-through opacity-55'
                                : hasDiscard
                                  ? 'bg-[#194032] border-[#E6A735]/55 text-[#FAF6EE]'
                                  : 'bg-[#113328] border-white/10 text-[#FAF6EE]'
                            }`}
                          >
                            {w.split('').map((ch, idx) =>
                              activeDiscardLetter && ch === activeDiscardLetter ? (
                                <span
                                  key={idx}
                                  className="inline-block px-[2px] rounded bg-[#E6A735] text-[#17211E] font-black"
                                >
                                  {ch}
                                </span>
                              ) : (
                                <span key={idx}>{ch}</span>
                              )
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-1.5">
                {theme.words.map((word) => {
                  const ok = isWordPossible(word);
                  const hasDiscard = Boolean(
                    activeDiscardLetter && word.includes(activeDiscardLetter)
                  );
                  return (
                    <div
                      key={word}
                      className={`px-3 py-2 rounded-lg border flex items-center justify-between font-mono text-sm sm:text-[15px] tabular-nums ${
                        !ok
                          ? 'bg-[#103025] border-white/8 text-[#668478] line-through opacity-55'
                          : hasDiscard
                            ? 'bg-[#194032] border-[#E6A735]/55 text-[#FAF6EE]'
                            : 'bg-[#103025] border-white/8 text-[#FAF6EE]'
                      }`}
                    >
                      <span className="font-semibold tracking-wide">
                        {word.split('').map((ch, idx) =>
                          activeDiscardLetter && ch === activeDiscardLetter ? (
                            <span
                              key={idx}
                              className="inline-block px-[2px] rounded bg-[#E6A735] text-[#17211E] font-black"
                            >
                              {ch}
                            </span>
                          ) : (
                            <span key={idx}>{ch}</span>
                          )
                        )}
                      </span>
                      <span className="text-xs text-[#8AA99C]">{word.length}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Bag Letter Counts Sub-Panel */}
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#FAF6EE]">Letter Counts</span>
                <span className="text-xs text-[#8AA99C]">unseen / bag</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {activeLetterStats.map((st) => (
                  <div
                    key={st.letter}
                    className={`px-2 py-1.5 rounded-md border font-mono text-sm tabular-nums flex items-center justify-between ${
                      st.left === 0
                        ? 'bg-neutral-800/80 border-neutral-700/60 text-neutral-500 opacity-50 grayscale'
                        : activeDiscardLetter === st.letter
                          ? 'bg-[#E6A735]/20 border-[#E6A735]/65 text-[#FAF6EE]'
                          : 'bg-[#0E2B22] border-white/10 text-[#D6E4DD]'
                    }`}
                  >
                    <strong
                      className={`text-base font-bold ${
                        st.left === 0
                          ? 'line-through text-neutral-400'
                          : activeDiscardLetter === st.letter
                            ? 'text-[#E6A735]'
                            : ''
                      }`}
                    >
                      {st.letter}
                    </strong>
                    <span className={st.left === 0 ? 'text-neutral-500' : 'text-[#9BB7AB]'}>
                      {st.left}/{st.start}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-xs text-[#7D9C8F] pt-1 border-t border-white/10">
              Rarer dictionary letters carry more tiles (6–12), with +40% vowels. Depleted letters (0 left) are grayed out.
            </p>
          </aside>
        )}
      </div>
    </div>
  );
}
