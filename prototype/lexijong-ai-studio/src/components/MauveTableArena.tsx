import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { createPortal } from 'react-dom';
import { analyzeMarkedGroups, getMarkOptions } from '../../shared/mauveMarks.ts';
import type { MarkedPair } from '../../shared/mauveMarks.ts';
import { handSetsLabel, type TileTypeKey } from '../../shared/mauveTypes.ts';
import { DeckGuide } from './MauveModals.tsx';
import { isDeckMode } from '../../shared/deckGame.ts';
import { useDevValues } from '../devpanel/devSettings.ts';
import { activeDeckGame, fourthTilePoints } from '../../shared/deckGame.ts';
import { deckExposeOptions } from '../../shared/deckGame.ts';
import { HandCheckStrip, describeResult, useHandAnalysis, useDeferred, meldsSig, unseenSig } from './HandHelperPanel.tsx';
import { analyzeHand, analyzeWithSet, explainLock, organizeVariants, unwinnableText } from '../../shared/handHelper.ts';
import { useHelperFlags } from '../devpanel/helperSettings.ts';
import { handTypesLeft } from '../../shared/handTypesLeft.ts';
import { MauveDiscardPool } from './MauveDiscardPool.tsx';
import { HandGroupNeeds } from './HandGroupNeeds.tsx';
import { addToPack, dissolve, groupsOf, isSet, moveTile, nextTiles, orderOf, stands, type Groups, type Pack } from '../../shared/handGroups.ts';
import { MARK_COLORS, MARK_LETTERS, MarkPicker, MarkSummary, completionTile } from './MauveMarkedSets.tsx';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  ChevronDown,
  Eye,
  Grid2x2,
  Hash,
  HelpCircle,
  LogOut,
  Palette,
  Shapes,
  Shuffle,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  allMauveTileTypes,
  COLOR_LABEL,
  MAUVE_HAND_BONUS_RULES,
  SET_EXAMPLE_COMBOS,
  SET_RULES,
  SET_RULE_ORDER,
  SET_SAMPLE_KEYS,
  TILE_COLORS,
  TILE_META_BY_KEY,
  computeUnseenMauveCounts,
  detectMauveRackGroups,
  findValidMauveMeldsForDiscard,
  findMauveWaitsForHand,
  findMauveLockPlans,
  lockState,
  findMauveKongOption,
  findLockedQuadClaims,
  mauveKongCount,
  sortTilesAscending,
  compareTilesAscending,
  classifyThreeTiles,
  isLockedHandDiscard,
  lockedDiscardTile,
  findWinningMauvePartition,
  getBonusExampleHands,
  getHandBonusProbability,
  getSetRulePoints,
  getSingleSetProbability,
  normalizeMauveBreaks,
  sortMauveHandByPriority,
} from '../../shared/mauveEngine.ts';
import type {
  MauvePlayerState,
  MauveRoomState,
  MauveSetKind,
  MauveSortAxis,
  MauveTile,
  TileColor,
} from '../../shared/mauveTypes.ts';
import { getSeatColor } from '../utils/playerColors.ts';
import { soundFX } from '../utils/sound.ts';
import { useGameSounds } from '../utils/useGameSounds.ts';
import { MauveMissingTileHint, MauveTileBack, MauveTileView } from './MauveTileView.tsx';
import { IdentityBadge, SharedValuesStrip } from './IdentityBadge.tsx';
import { useIdentitySettings } from '../devpanel/identitySettings.ts';
import { IdentityRollOverlay } from './IdentityRollOverlay.tsx';
import { ruleForPlayer, type PlayerIdentity } from '../../shared/identity.ts';
import { hkRuleFor } from '../../shared/hkMahjong.ts';


const SPECIAL_NAME: Record<string, string> = { clover: 'Clover', moon: 'Moon', sun: 'Sun' };

/** Terse property label for a winning set, e.g. "2-match: color, shape". */
function terseSetLabel(setItem: { setKind: string; label: string; tiles: Array<{ color: string; count: number; shape: string; special?: string }> }): string {
  if (isDeckMode() && setItem.label) return setItem.label; // the deck's own set names
  const t = setItem.tiles;
  if (setItem.setKind === 'pure_triple') {
    const sp = t[0]?.special;
    return sp ? `Special triple: ${SPECIAL_NAME[sp] ?? sp}` : 'Triple';
  }
  const hasSpecial = t.some((x) => x.special);
  const same = (f: (x: (typeof t)[number]) => unknown) => t.length > 0 && t.every((x) => f(x) === f(t[0]));
  const props: string[] = [];
  if (same((x) => x.color)) props.push('color');
  if (!hasSpecial && same((x) => x.count)) props.push('number');
  if (!hasSpecial && same((x) => x.shape)) props.push('shape');
  if (setItem.setKind === 'set_0same' || props.length === 0) return 'All different';
  return `${props.length}-match: ${props.join(', ')}`;
}

interface MauveTableArenaProps {
  state: MauveRoomState;
  viewerId: string;
  privacyLockedForId: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onUnlockPrivacy: () => void;
  onDrawTile: () => void;
  onDiscardTile: (tileId: string, lock?: boolean) => void;
  onDeclareWin: () => void;
  onAddKong: () => void;
  /** Expose a set of 4 held in hand (local games). */
  onExposeSet?: (ids: string[]) => void;
  onClaimWin: () => void;
  onClaimMeld: (setKind: MauveSetKind, usedConcealedIds: string[]) => void;
  onPassClaim: () => void;
  /** `free` = the tile just drawn may leave the right end of the hand. */
  onReorderHand: (tileIds: string[], breaks?: number[], free?: boolean) => void;
  onNextRound: () => void;
  onLeave: () => void;
  onOpenTiles: () => void;
  onOpenRules: () => void;
  /** Gameplay mode of the 3D table: a click only raises a tile, and a second click on the raised tile discards it. Nothing is raised by itself. */
  clickTwiceToDiscard?: boolean;
  /**
   * Gameplay mode of the 3D table: every tile of the hand can be dragged, also the one just drawn, and the others make room; the right button groups any
   * number of tiles; and what a group needs is shown as small pictures under it instead of in words.
   */
  handGroups?: boolean;
}

const RACK_LAYOUT_TRANSITION = { duration: 0.3, ease: [0.22, 0.8, 0.3, 1] as [number, number, number, number] };

interface DiscardFlight {
  key: string;
  tile: MauveTile;
  fromX: number;
  fromY: number;
  fromW: number;
  toX: number;
  toY: number;
  toW: number;
}

interface DragState {
  tileId: string;
  index: number;
  startX: number;
  currentX: number;
  startY: number;
  /** It went far enough to be more than a click. */
  moved: boolean;
  /** Middle of every tile of the hand when the drag began, and the distance from tile to tile. */
  mids: number[];
  pitch: number;
}

interface SortDragState {
  axis: MauveSortAxis;
  originIndex: number;
  targetIndex: number;
  startX: number;
  currentX: number;
  active: boolean;
}

const SORT_AXIS_META: Record<
  MauveSortAxis,
  { label: string; Icon: typeof Palette; desc: string }
> = {
  color: {
    label: 'Color',
    Icon: Palette,
    desc: 'Group by color (Red, Blue, Yellow)',
  },
  count: {
    label: 'Number',
    Icon: Hash,
    desc: 'Group by number (1, 2, 3)',
  },
  shape: {
    label: 'Shape',
    Icon: Shapes,
    desc: 'Group by shape (Circle, Triangle, Square)',
  },
};

/**
 * The hand types that can still be won, as a tab on the right edge of the screen (like the sketcher's general notes). Closed on every load.
 * Opening it slides a panel over the top of the game, so nothing underneath moves or resizes. Drag its left edge to change the width (remembered).
 */
function HandTypesTab({ items, width, setWidth }: { items: Array<{ id: string; name: string; points: number; extraOnly: boolean }>; width: number; setWidth: (w: number) => void }) {
  const [open, setOpen] = useState(false);
  // On a phone the tab sits level with the discard area, where the right edge is free (the hand and its buttons run to the edge).
  const [phoneTop, setPhoneTop] = useState<number | null>(null);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const measure = () => {
      const c = document.querySelector('.mm-center') as HTMLElement | null;
      setPhoneTop(mq.matches && c ? Math.round(c.getBoundingClientRect().top + 32) : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    const c = document.querySelector('.mm-center');
    if (c) ro.observe(c);
    ro.observe(document.body);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  if (items.length === 0 || typeof document === 'undefined') return null;
  const plain = items.filter((h) => !h.extraOnly);
  const extra = items.filter((h) => h.extraOnly);
  const row = (h: { id: string; name: string; points: number }) => (
    <li key={h.id} className="flex items-baseline justify-between gap-3 text-[#F5F0E1] leading-snug py-[2px]">
      <span className="font-semibold min-w-0 break-words">{h.name}</span>
      <span className="font-mono tabular-nums text-[#C48A3F] whitespace-nowrap">{h.points} pts</span>
    </li>
  );
  const body = !open ? (
    <button
      type="button"
      onClick={() => setOpen(true)}
      title="Show the hand types you can still win"
      aria-expanded={false}
      style={phoneTop !== null ? { top: phoneTop } : undefined}
      className="fixed right-0 top-[38%] z-[45] inline-flex flex-col items-center gap-1 rounded-l-xl border border-r-0 border-[#C48A3F]/50 bg-[#0A2418] px-1.5 py-3 text-[11px] text-[#E8B86A] hover:bg-[#12392A]"
    >
      <span aria-hidden="true">‹</span>
      <span style={{ writingMode: 'vertical-rl' }}>Hand types</span>
    </button>
  ) : (
    <aside
      aria-label="Hand types you can still win"
      className="mm-types-tab fixed right-0 top-16 bottom-3 z-[45] flex rounded-l-xl border border-r-0 border-[#C48A3F]/40 bg-[#0A2418] shadow-2xl"
      style={{ width: Math.min(width, typeof window !== 'undefined' ? window.innerWidth - 12 : width) }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Drag to resize the hand types panel"
        title="Drag to resize"
        className="w-2 shrink-0 cursor-col-resize rounded-l-xl bg-white/10 hover:bg-[#C48A3F]/60 touch-none"
        onPointerDown={(e) => {
          e.preventDefault();
          const x0 = e.clientX;
          const w0 = width;
          let last = w0;
          const move = (ev: PointerEvent) => {
            last = Math.max(200, Math.min(560, Math.round(w0 + (x0 - ev.clientX))));
            setWidth(last);
          };
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            try { localStorage.setItem('chromajong.typesPx', String(last)); } catch { /* ignore */ }
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
      />
      <div className="flex-1 min-w-0 flex flex-col p-3 text-xs" style={{ scrollbarWidth: 'thin', scrollbarColor: '#2c5a44 transparent' }}>
        <div className="flex items-center gap-2 mb-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[#C48A3F] font-semibold">Hand types you can still win</div>
          <button type="button" onClick={() => setOpen(false)} title="Close" aria-expanded={true} className="ml-auto px-1.5 rounded hover:bg-white/10 text-[#BCD6C6]">›</button>
        </div>
        <ul className="overflow-y-auto min-h-0">
          {plain.map(row)}
          {extra.length > 0 && <li className="mt-2 mb-0.5 text-[9px] font-bold tracking-wide uppercase text-amber-300 border-t border-amber-300/30 pt-1">Only with extra points</li>}
          {extra.map(row)}
        </ul>
      </div>
    </aside>
  );
  return createPortal(body, document.body);
}

function MauveOpponentSeat({
  identity,
  idSize,
  idDealerChip,
  player,
  isActive,
  isNextClockwise,
  centerDiscardPool,
  colorCodeDiscardsByPlayer,
  latestDiscardTileId,
  flyingTileId,
  targetTiles,
  secondsLeft,
  showSetLabels,
}: {
  identity?: PlayerIdentity;
  idSize?: number;
  idDealerChip?: boolean;
  showSetLabels?: boolean;
  targetTiles: number;
  secondsLeft: number | null;
  player: MauvePlayerState;
  isActive: boolean;
  isNextClockwise: boolean;
  centerDiscardPool: boolean;
  colorCodeDiscardsByPlayer: boolean;
  latestDiscardTileId: string | null;
  flyingTileId: string | null;
}) {
  const breakSet = new Set(player.concealedBreaks || []);
  const seatColor = getSeatColor(player.seatIndex);
  const exposedPts = player.exposedMelds.reduce((s, m) => s + m.points, 0);

  const hasNewTile = Boolean(player.newTileId) && player.concealedCount > 0;
  const restCount = player.concealedCount - (hasNewTile ? 1 : 0);
  // Opaque per-tile keys let the backs slide when the player rearranges their hand.
  const orderIds =
    player.concealedOrder && player.concealedOrder.length === player.concealedCount
      ? player.concealedOrder
      : player.concealedHand.length === player.concealedCount
        ? player.concealedHand.map((t) => t.id)
        : Array.from({ length: player.concealedCount }, (_, i) => `slot${i}`);
  const backTransition = { duration: 0.3, ease: [0.22, 0.8, 0.3, 1] as [number, number, number, number] };

  // A hand with every set exposed has already won, so at most (sets - 1) stay face-up.
  const maxExposedSets = Math.max(1, Math.floor(targetTiles / 3) - 1);
  const exposedRows = Math.ceil(maxExposedSets / 3);

  return (
    <div
      data-seat={player.id}
      className={`mm-seat rounded-xl p-3 border transition-colors flex flex-col gap-1.5 ${
        player.locked ? 'ring-[3px] ring-[#4F80E8] ring-offset-0 ' : ''
      }${
        isActive
          ? 'bg-[#17452F]/95 border-[#C48A3F]/85 shadow-lg'
          : 'bg-[#0C2A1D]/85 border-white/10'
      }`}
    >
      <div className="flex items-center justify-between gap-2 h-5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {colorCodeDiscardsByPlayer && (
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${seatColor.swatchClass}`}
              title={`${seatColor.name} discards`}
              aria-hidden="true"
            />
          )}
          {player.isBot && <Bot className="w-3.5 h-3.5 text-[#C48A3F] shrink-0" />}
          {identity && <IdentityBadge identity={identity} size={idSize} dealerChip={idDealerChip} />}
          <span className="text-xs sm:text-sm font-semibold text-[#F5F0E1] truncate">
            {player.name}
          </span>
          {isActive && (
            <span className="text-[11px] font-medium text-[#C48A3F] whitespace-nowrap shrink-0">
              · Turn{secondsLeft !== null ? ` ${secondsLeft}s` : ''}
            </span>
          )}
          {isNextClockwise && (
            <span className="text-[11px] font-medium text-[#8FB0E8] whitespace-nowrap shrink-0">
              · Next
            </span>
          )}
          {player.locked && (
            <span className="text-[11px] font-bold text-[#7FA6F5] whitespace-nowrap shrink-0">
              · Locked
            </span>
          )}
        </div>
        <span className="text-xs font-mono tabular-nums text-[#BCD6C6] shrink-0">
          {player.score} pts
        </span>
      </div>

      {/* Concealed tile backs WITH opponent's live spacing (fixed height row) */}
      <div className="flex items-center h-8 shrink-0 gap-0.5 overflow-hidden mm-backs relative">
        {orderIds.slice(0, restCount).map((tid, i) => (
          <motion.div
            key={tid}
            layoutId={`back-${player.id}-${tid}`}
            layout="position"
            transition={backTransition}
            data-slot={`${player.id}:${i}`}
            className={breakSet.has(i) ? 'ml-2.5' : ''}
          >
            <MauveTileBack size="sm" role="oppHand" />
          </motion.div>
        ))}
        {hasNewTile && (
          <motion.div
            key={orderIds[restCount]}
            layoutId={`back-${player.id}-${orderIds[restCount]}`}
            layout="position"
            transition={backTransition}
            data-slot={`${player.id}:new`}
            className="ml-3 mauve-new-tile"
          >
            <MauveTileBack size="md" role="oppHand" />
          </motion.div>
        )}
        {centerDiscardPool && player.discards.length > 0 && (
          <span className="ml-auto pl-2 shrink-0" title="Last discard">
            <MauveTileView tile={player.discards[player.discards.length - 1]} size="dict" showCode={false} />
          </span>
        )}
      </div>

      {/* Exposed face-up sets: space for the most sets a hand can hold, so the panel never changes height */}
      <div
        className="flex flex-wrap content-start gap-1.5 pt-1.5 border-t border-white/10 shrink-0 overflow-hidden mm-exposed"
        style={{ height: exposedRows * 40 + (exposedRows - 1) * 6 + 7 }}
      >
        {player.exposedMelds.map((meld) => (
          <div
            key={meld.id}
            title={meld.label}
            className="flex items-center gap-0.5 p-0.5 h-10 rounded-md bg-emerald-950/65 border border-emerald-400/25"
          >
            {sortTilesAscending(meld.tiles).map((t) => (
              <MauveTileView key={t.id} tile={t} size="ex" role="oppExposed" locked showCode={false} />
            ))}
            {showSetLabels && <span className="text-[9px] text-emerald-300 px-0.5 whitespace-nowrap">{meld.label}</span>}
          </div>
        ))}
      </div>

      {/* Discards summary or individual river (fixed height) */}
      {centerDiscardPool ? null : (
        <div className="pt-1.5 border-t border-white/10 h-[72px] shrink-0 overflow-hidden">
          <div className="flex flex-wrap items-end gap-1.5">
            {player.discards.map((tile, idx) => {
              const isTableLatest = latestDiscardTileId === tile.id;
              const isSeatLatest = idx === player.discards.length - 1;
              return (
                <div
                  key={tile.id}
                  {...(isTableLatest ? { 'data-latest-discard': '1' } : {})}
                  style={{ opacity: isTableLatest && flyingTileId === tile.id ? 0 : 1 }}
                >
                  <MauveTileView
                    tile={tile}
                    size={isTableLatest ? 'xs' : 'dict'}
                    role={isTableLatest ? 'latest' : 'discard'}
                    showCode={false}
                    playerColorIndex={colorCodeDiscardsByPlayer ? player.seatIndex : undefined}
                    highlighted={isTableLatest || (isSeatLatest && !colorCodeDiscardsByPlayer)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function MauveTableArena({
  state,
  viewerId,
  privacyLockedForId,
  muted,
  onToggleMute,
  onUnlockPrivacy,
  onDrawTile,
  onDiscardTile,
  onDeclareWin,
  onAddKong,
  onExposeSet,
  onClaimWin,
  onClaimMeld,
  onPassClaim,
  onReorderHand,
  onNextRound,
  onLeave,
  onOpenTiles,
  onOpenRules,
  clickTwiceToDiscard = false,
  handGroups = false,
}: MauveTableArenaProps) {
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [lockOnDiscard, setLockOnDiscard] = useState(false);
  // 3D table only (the button is hidden on the flat table): fold the player panel down to your name and identity. Open at first, remembered.
  const [handCollapsed, setHandCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem('chromajong.t3HandCollapsed') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('chromajong.t3HandCollapsed', handCollapsed ? '1' : '0'); } catch { /* ignore */ }
  }, [handCollapsed]);
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  // Tiles the player marked (right-click) as part of sets they are building; private to this player.
  const [markGroups, setMarkGroups] = useState<MarkedPair[]>([]);
  const [draftIds, setDraftIds] = useState<string[]>([]);
  // Gaps added around a marked pair, so dissolving the pair takes its gaps away again.
  const gapLogRef = useRef<Array<{ gid: string; left: string; right: string }>>([]);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [pinGuide, setPinGuide] = useState<boolean>(
    state.showRulesOnScreen && !(typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches)
  );
  const [poolColorTab, setPoolColorTab] = useState<TileColor>('red');
  const [claimSecondsLeft, setClaimSecondsLeft] = useState<number>(0);
  // Sorting choices stay between rounds and games (saved in this browser).
  const [sortOrder, setSortOrderRaw] = useState<[MauveSortAxis, MauveSortAxis, MauveSortAxis]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('chromajong.sort.order') ?? 'null');
      if (Array.isArray(v) && v.length === 3 && new Set(v).size === 3 && v.every((x) => ['color', 'count', 'shape'].includes(x))) return v as [MauveSortAxis, MauveSortAxis, MauveSortAxis];
    } catch { /* default */ }
    return ['color', 'count', 'shape'];
  });
  const setSortOrder = (o: [MauveSortAxis, MauveSortAxis, MauveSortAxis]) => {
    setSortOrderRaw(o);
    try { localStorage.setItem('chromajong.sort.order', JSON.stringify(o)); } catch { /* ignore */ }
  };
  const [autoSortActive, setAutoSortActive] = useState<boolean>(true);
  // "Specials right" is its own switch: on = special tiles sit at the right end whatever the sort buttons say; off = they sort like any tile.
  const [specialsRight, setSpecialsRightRaw] = useState<boolean>(() => {
    try { return localStorage.getItem('chromajong.sort.specialsRight') === '1'; } catch { return false; }
  });
  const setSpecialsRight = (v: boolean) => {
    setSpecialsRightRaw(v);
    try { localStorage.setItem('chromajong.sort.specialsRight', v ? '1' : '0'); } catch { /* ignore */ }
  };
  const [sortDrag, setSortDrag] = useState<SortDragState | null>(null);
  const [expandedGuideKind, setExpandedGuideKind] = useState<MauveSetKind | null>(null);
  const [expandedBonusId, setExpandedBonusId] = useState<string | null>(null);
  const [hoveredClaimIds, setHoveredClaimIds] = useState<string[] | null>(null);
  const [poolPanelOpen, setPoolPanelOpen] = useState<boolean>(false);
  const [drawPaused, setDrawPaused] = useState<boolean>(false);
  const stepLockUntil = useRef(0);
  const [flight, setFlight] = useState<DiscardFlight | null>(null);
  const flyingTileId = flight?.tile.id ?? null;
  const slotRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const lastDiscardSeenRef = useRef<{ ready: boolean; ids: Set<string> }>({ ready: false, ids: new Set() });

  const dragRef = useRef<DragState | null>(null);
  const sortDragRef = useRef<SortDragState | null>(null);
  const sortBtnRefs = useRef<Record<MauveSortAxis, HTMLButtonElement | null>>({
    color: null,
    count: null,
    shape: null,
  });
  const slotMidpointsRef = useRef<number[]>([]);
  // Size of a tile of the hand and the space beside it, on screen (handGroups).
  const slotSize = useRef(0), slotGap = useRef(0), droppedAt = useRef(0);
  const [, setSlotSig] = useState('');
  const onReorderHandRef = useRef(onReorderHand);
  onReorderHandRef.current = onReorderHand;
  const lastAutoSortInputRef = useRef<string>('');

  const viewer = state.players.find((p) => p.id === viewerId) || state.players[0];
  const activePlayer = state.players[state.activePlayerIndex];
  const viewerBreaks = viewer.concealedBreaks || [];
  const viewerBreakSet = useMemo(() => new Set(viewerBreaks), [viewerBreaks]);
  const helperEnabled = state.helperByPlayer?.[viewer.id] ?? true;
  const aids = useHelperFlags();
  const devVals = useDevValues();
  // Identities (dev panel "Identity & Dealer"): nothing is drawn unless the round carries them and badges are on.
  const idSettings = useIdentitySettings();
  // Win, lock and hint checks for the viewer: with "identity bonus counts toward the minimum" on, the same config plus the viewer's identity.
  const vRule = useMemo(
    () => hkRuleFor(ruleForPlayer(state.ruleConfig, state.identity, state.players.findIndex((p) => p.id === viewer.id)), state.players, state.players.findIndex((p) => p.id === viewer.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.ruleConfig, state.identity, state.players, viewer.id, idSettings.enabled, idSettings.bonusCountsToMin]
  );
  const idShow = idSettings.enabled && idSettings.showBadges && !!state.identity;
  const identityOf = (playerId: string, mine = false): PlayerIdentity | undefined =>
    idShow && (mine || idSettings.showOthers) ? state.identity!.players[state.players.findIndex((p) => p.id === playerId)] : undefined;
  const [stateCopied, setStateCopied] = useState('');
  // Dev annotations ask for a compact picture of this moment when an annotation is made (see DevAnnotations.tsx).
  useEffect(() => {
    if (!document.documentElement.classList.contains('dev-mode')) return;
    const w = window as unknown as { __annoGameSnap?: () => unknown };
    w.__annoGameSnap = () => ({
      deck: activeDeckGame()?.name ?? 'built-in',
      round: state.roundNumber,
      phase: state.phase,
      activePlayer: activePlayer?.name,
      viewer: viewer.name,
      hand: viewer.concealedHand.map((t) => t.key),
      exposed: viewer.exposedMelds.map((m) => ({ kind: m.setKind, tiles: m.tiles.map((t) => t.key) })),
      selectedTile: viewer.concealedHand.find((t) => t.id === selectedTileId)?.key ?? null,
      discards: state.discardHistory.length,
    });
    return () => {
      delete w.__annoGameSnap;
    };
  });

  // Order opponents clockwise starting after viewer
  const opponents = useMemo(() => {
    const idx = state.players.findIndex((p) => p.id === viewer.id);
    const list: MauvePlayerState[] = [];
    for (let off = 1; off < state.players.length; off++) {
      list.push(state.players[(idx + off) % state.players.length]);
    }
    return list;
  }, [state.players, viewer.id]);

  useEffect(() => {
    if (selectedTileId && !viewer.concealedHand.some((t) => t.id === selectedTileId)) {
      setSelectedTileId(null);
    }
  }, [viewer.concealedHand, selectedTileId]);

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

  const unseenCounts = useMemo(
    () => computeUnseenMauveCounts(state, viewer.id),
    [state, viewer.id]
  );

  // A bot's better claim took the tile: say so for a few seconds.
  const [, setNoticeTick] = useState(0);
  useEffect(() => {
    if (!state.claimNotice) return;
    const left = 7000 - (Date.now() - state.claimNotice.at);
    if (left <= 0) return;
    setNoticeTick((n) => n + 1);
    const t = setTimeout(() => setNoticeTick((n) => n + 1), left + 50);
    return () => clearTimeout(t);
  }, [state.claimNotice]);
  const noticeText = state.claimNotice && Date.now() - state.claimNotice.at < 7000 ? state.claimNotice.text : null;
  // Right after claiming a discard as a set, a win counts as a claimed-discard win (no self-draw bonus).
  const afterClaim = state.phase === 'TURN_DISCARD' && !!state.claimedMeldFrom && state.claimedMeldFrom.turn === state.turnNumber;
  const partition = useMemo(
    () => findWinningMauvePartition(viewer.concealedHand, viewer.exposedMelds, vRule, { selfDraw: !afterClaim, fromWall: !!afterClaim, locked: lockState(viewer) }),
    [viewer.concealedHand, viewer.exposedMelds, viewer.locked, viewer.lockedDraws, vRule, afterClaim]
  );


  const handCheck = useHandAnalysis(aids.handCheck, viewer.concealedHand, viewer.exposedMelds, vRule, unseenCounts, lockState(viewer));

  const maxMarkGroups = Math.floor(
    (state.ruleConfig.targetTiles + mauveKongCount(viewer.exposedMelds) - viewer.exposedMelds.reduce((n, m) => n + m.tiles.length, 0)) / 3
  );
  const draftOptions = useMemo(() => {
    if (draftIds.length !== 2) return [];
    const a = viewer.concealedHand.find((t) => t.id === draftIds[0]);
    const b = viewer.concealedHand.find((t) => t.id === draftIds[1]);
    return a && b ? getMarkOptions(a, b, unseenCounts, state.ruleConfig) : [];
  }, [draftIds, viewer.concealedHand, unseenCounts, state.ruleConfig]);

  const idsOfGroup = (g: MarkedPair): string[] => (g.thirdId ? [...g.tileIds, g.thirdId] : [...g.tileIds]);
  // Keep the pair (or the three tiles of a whole set) together in the hand, with a gap around it, once it is committed.
  const gatherPair = (pair: MarkedPair, all: MarkedPair[]) => {
    const hand = viewer.concealedHand;
    const nt = newTile?.id ?? null;
    if (idsOfGroup(pair).includes(nt ?? '')) return;
    const ids = hand.filter((t) => t.id !== nt).map((t) => t.id);
    const mine = idsOfGroup(pair);
    if (!mine.every((id) => ids.includes(id))) return;
    // Groups read ascending from left to right.
    const ordered = mine
      .map((id) => hand.find((t) => t.id === id)!)
      .sort((x, y) => compareTilesAscending(x, y))
      .map((t) => t.id);
    const rest = ids.filter((id) => !ordered.includes(id) || id === ordered[0]);
    rest.splice(rest.indexOf(ordered[0]) + 1, 0, ...ordered.slice(1));
    const full = nt ? [...rest, nt] : rest;
    const existingBreaks = new Set<number>(viewerBreaks.filter((i) => i > 0 && i < rest.length));
    const breakSet = new Set<number>(existingBreaks);
    const gid = idsOfGroup(pair).join('|');
    for (const g of all) {
      const pos = idsOfGroup(g).map((id) => rest.indexOf(id));
      if (pos.some((x) => x === -1)) continue;
      const lo = Math.min(...pos);
      const hi = Math.max(...pos);
      if (idsOfGroup(g).join('|') !== gid) {
        if (lo > 0) breakSet.add(lo);
        if (hi + 1 < rest.length) breakSet.add(hi + 1);
        continue;
      }
      for (const p of [lo, hi + 1]) {
        if (p <= 0 || p >= rest.length || breakSet.has(p)) continue;
        breakSet.add(p);
        gapLogRef.current.push({ gid, left: rest[p - 1], right: rest[p] });
      }
    }
    setAutoSortActive(false);
    onReorderHand(full, [...breakSet].sort((x, y) => x - y));
  };

  const commitDraft = (key?: TileTypeKey | null) => {
    if (draftIds.length !== 2) {
      setDraftIds([]);
      return;
    }
    const pair: MarkedPair = {
      tileIds: [draftIds[0], draftIds[1]],
      completionKey: key ?? draftOptions[0]?.key ?? null,
    };
    setDraftIds([]);
    if (draftOptions.length === 0 || markGroups.length >= maxMarkGroups) return;
    const next = [...markGroups, pair];
    setMarkGroups(next);
    gatherPair(pair, next);
  };

  // ----- groups of any size (handGroups) -----
  const [packs, setPacks] = useState<Pack[]>([]);
  /** The group that is being put together: every tile clicked with the right button joins it, until a click with the left one. */
  const [picking, setPicking] = useState<string[]>([]);
  const freshId = viewer.newTileId && viewer.concealedHand[viewer.concealedHand.length - 1]?.id === viewer.newTileId ? viewer.newTileId : null;
  const handParts = useMemo(() => groupsOf(viewer.concealedHand.map((t) => t.id), viewer.concealedBreaks ?? [], freshId), [viewer.concealedHand, viewer.concealedBreaks, freshId]);
  const standing = useMemo(() => packs.filter((p) => stands(handParts, p)), [packs, handParts]);
  const putGroups = (g: Groups) => {
    const { ids, breaks } = orderOf(g, freshId);
    setAutoSortActive(false);
    onReorderHand(ids, breaks, true);
  };
  const pickTile = (tileId: string) => {
    soundFX.playTileClack(1.1);
    const byId = new Map(viewer.concealedHand.map((t) => [t.id, t]));
    const open = standing.find((p) => picking.length > 1 && picking.every((id) => p.ids.includes(id))) ?? null;
    const own = standing.find((p) => p.ids.includes(tileId));
    if (own) {
      // Again on one of its tiles: the group is undone.
      setPacks(standing.filter((p) => p !== own));
      setPicking([]);
      putGroups(dissolve(handParts, own, standing, freshId));
      return;
    }
    const now = open ? open.ids : picking.length === 1 && byId.has(picking[0]) ? picking : [];
    if (now[0] === tileId && now.length === 1) { setPicking([]); return; }
    const all = [...now, tileId].map((id) => byId.get(id)!);
    // A finished set only takes a tile that makes a set of four; any other tile starts the next group.
    if (!now.length || (isSet(all.slice(0, -1), state.ruleConfig) && !isSet(all, state.ruleConfig))) { setPicking([tileId]); return; }
    const [first, id] = !open && now[0] === freshId ? [tileId, now[0]] : [now[0], tileId];
    const next = addToPack(handParts, open, first, id, byId);
    setPacks([...standing.filter((p) => p !== open), next.pack]);
    setPicking(next.pack.ids);
    putGroups(next.groups);
  };
  useEffect(() => {
    if (!picking.length) return;
    const done = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : (e as PointerEvent).button === 0) setPicking([]);
    };
    document.addEventListener('pointerdown', done);
    document.addEventListener('keydown', done);
    return () => {
      document.removeEventListener('pointerdown', done);
      document.removeEventListener('keydown', done);
    };
  }, [picking]);
  useEffect(() => {
    setPacks([]);
    setPicking([]);
  }, [state.roundNumber, viewer.id]);
  /** What hangs under the first tile of each group. */
  const needs = useMemo(() => {
    const out = new Map<string, { count: number; done: boolean; next: ReturnType<typeof nextTiles> }>();
    if (!handGroups) return out;
    const byId = new Map(viewer.concealedHand.map((t) => [t.id, t]));
    for (const g of handParts) {
      if (g.length < 2 || !(helperEnabled || standing.some((p) => p.ids.includes(g[0])))) continue;
      const tiles = g.map((id) => byId.get(id)!), done = isSet(tiles, state.ruleConfig);
      out.set(g[0], { count: g.length, done, next: done ? [] : nextTiles(tiles, unseenCounts, state.ruleConfig) });
    }
    return out;
  }, [handGroups, handParts, standing, helperEnabled, viewer.concealedHand, unseenCounts, state.ruleConfig]);
  useLayoutEffect(() => {
    const first = handGroups ? document.querySelector<HTMLElement>('.mm-rack [data-slot]') : null, rack = first?.parentElement;
    if (!first || !rack) return;
    const read = () => {
      const w = first.offsetWidth, gap = parseFloat(getComputedStyle(rack).columnGap) || 0;
      slotSize.current = w; slotGap.current = gap;
      setSlotSig(`${w}|${gap}`);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(first);
    return () => ro.disconnect();
  }, [handGroups, viewer.concealedHand]);
  const needsUnder = (tileId: string) => {
    const n = needs.get(tileId), w = (n && slotSize.current) || 0;
    return n && w && !dragState?.moved ? <HandGroupNeeds {...n} tileWidth={w} gap={slotGap.current} /> : null;
  };

  const toggleMark = (tileId: string) => {
    if (handGroups) { pickTile(tileId); return; }
    soundFX.playTileClack(1.1);
    const dissolved = markGroups.find((g) => idsOfGroup(g).includes(tileId));
    if (dissolved) {
      const gid = idsOfGroup(dissolved).join('|');
      const remaining = markGroups.filter((g) => g !== dissolved);
      setMarkGroups(remaining);
      const mine = gapLogRef.current.filter((x) => x.gid === gid);
      gapLogRef.current = gapLogRef.current.filter((x) => x.gid !== gid);
      const nt = newTile?.id ?? null;
      const ids = viewer.concealedHand.filter((t) => t.id !== nt).map((t) => t.id);
      const breaks = new Set<number>(viewerBreaks.filter((i) => i > 0 && i < ids.length));
      const keep = new Set<number>();
      for (const g of remaining) {
        const pos = idsOfGroup(g).map((id) => ids.indexOf(id));
        if (pos.some((x) => x === -1)) continue;
        keep.add(Math.min(...pos));
        keep.add(Math.max(...pos) + 1);
      }
      let changed = false;
      for (const gap of mine) {
        const p = ids.indexOf(gap.right);
        if (p > 0 && ids[p - 1] === gap.left && breaks.has(p) && !keep.has(p)) {
          breaks.delete(p);
          changed = true;
        }
      }
      if (changed) onReorderHand(nt ? [...ids, nt] : ids, [...breaks].sort((x, y) => x - y));
      return;
    }
    if (draftIds.includes(tileId)) {
      setDraftIds((cur) => cur.filter((id) => id !== tileId));
      return;
    }
    if (draftIds.length === 2) {
      // A third tile that makes a set with the two: the whole set is marked.
      const a = viewer.concealedHand.find((t) => t.id === draftIds[0]);
      const b = viewer.concealedHand.find((t) => t.id === draftIds[1]);
      const c = viewer.concealedHand.find((t) => t.id === tileId);
      if (a && b && c && markGroups.length < maxMarkGroups && classifyThreeTiles(a, b, c, state.ruleConfig)) {
        const group: MarkedPair = { tileIds: [draftIds[0], draftIds[1]], thirdId: tileId };
        setDraftIds([]);
        const next = [...markGroups, group];
        setMarkGroups(next);
        gatherPair(group, next);
        return;
      }
    }
    if (draftIds.length >= 2) {
      // Starting another pair keeps the previous one with its default choice.
      commitDraft();
      setDraftIds([tileId]);
      return;
    }
    setDraftIds((cur) => [...cur, tileId]);
  };

  // Clicking anywhere else (left button) closes the picker: the pair is kept with the default tile.
  useEffect(() => {
    if (draftIds.length === 0) return;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as HTMLElement | null)?.closest?.('[data-mark-picker]')) return;
      if (draftIds.length === 2) commitDraft();
      else setDraftIds([]);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDraftIds([]);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  });

  // Marks follow tiles that are still in the hand and reset every round.
  useEffect(() => {
    const ids = new Set(viewer.concealedHand.map((t) => t.id));
    setMarkGroups((cur) => {
      const next = cur.filter((g) => idsOfGroup(g).every((id) => ids.has(id)));
      return next.length === cur.length ? cur : next;
    });
    setDraftIds((cur) => {
      const next = cur.filter((id) => ids.has(id));
      return next.length === cur.length ? cur : next;
    });
  }, [viewer.concealedHand]);
  useEffect(() => {
    setMarkGroups([]);
    setDraftIds([]);
  }, [state.roundNumber, viewer.id]);
  const markAnalysis = useMemo(
    () =>
      markGroups.length > 0
        ? analyzeMarkedGroups(
            viewer.concealedHand,
            viewer.exposedMelds,
            vRule,
            unseenCounts,
            markGroups
          )
        : null,
    [markGroups, viewer.concealedHand, viewer.exposedMelds, vRule, unseenCounts]
  );
  const markWarnings = useMemo(() => {
    if (!aids.handCheck || !markAnalysis || markAnalysis.groups.length !== markGroups.length) return [] as string[];
    const out: string[] = [];
    markAnalysis.groups.forEach((g, gi) => {
      if (!g.completionKey || !g.setKind) return;
      if (g.complete) {
        const r0 = analyzeWithSet(viewer.concealedHand, viewer.exposedMelds, vRule, unseenCounts, { tiles: g.tiles, usedConcealedIds: g.tiles.map((t) => t.id), label: g.setLabel ?? 'Set', setKind: g.setKind, concealed: true });
        const w0 = unwinnableText(r0);
        if (w0) out.push(`Set ${MARK_LETTERS[gi] ?? gi + 1}: ${w0}`);
        return;
      }
      const meta = TILE_META_BY_KEY[g.completionKey];
      const comp = { id: `need_mark_${gi}`, color: meta.color, count: meta.count, shape: meta.shape, special: meta.special, key: g.completionKey } as MauveTile;
      const r = analyzeWithSet(viewer.concealedHand, viewer.exposedMelds, vRule, unseenCounts, {
        tiles: [...g.tiles, comp],
        usedConcealedIds: g.tiles.map((t) => t.id),
        label: g.setLabel ?? 'Set',
        setKind: g.setKind,
        concealed: true,
      });
      const w = unwinnableText(r);
      if (w) out.push(`Set ${MARK_LETTERS[gi] ?? gi + 1}: ${w}`);
    });
    return out;
  }, [aids.handCheck, markAnalysis, markGroups.length, viewer.concealedHand, viewer.exposedMelds, vRule, unseenCounts]);
  const claimWarn = (opt: { tiles: MauveTile[]; usedConcealedIds: string[]; label: string; setKind: MauveSetKind }): { text: string; bad: boolean } | null => {
    if (!aids.handCheck) return null;
    const r = analyzeWithSet(viewer.concealedHand, viewer.exposedMelds, vRule, unseenCounts, { ...opt, concealed: false });
    const w = unwinnableText(r);
    if (w) return { text: 'Unwinnable', bad: true };
    if (r.status === 'winnable' && r.away != null && r.away > 0) {
      const d = describeResult(r);
      if (d.detail && d.detail.length > 0) {
        return { text: 'Unwinnable', bad: true };
      }
      return { text: `After this: ${r.away} tiles from winning.`, bad: false };
    }
    return null;
  };
  // Hand types still possible with the sets already exposed (own hand only; recomputed only when the exposed sets or minimum change).
  const exposedSig = viewer.exposedMelds.map((m) => m.tiles.map((t) => t.key).join('+')).join('|');
  const typesLeft = useMemo(
    () =>
      isDeckMode()
        ? handTypesLeft(
            viewer.exposedMelds.map((m) => m.tiles.map((t) => t.key)),
            { minPoints: state.ruleConfig.minWinPoints, allConcealed: viewer.exposedMelds.every((m) => m.concealedKong) }
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exposedSig, state.ruleConfig.minWinPoints]
  );
  // Most types ever listed (nothing exposed yet): fixes the list's column count so the panel never changes size mid-hand.
  // How tall the full list of hand types is (one column, wrapped names), counted once with nothing exposed so the layout never changes mid-hand.
  const [typesPx, setTypesPx] = useState<number>(() => {
    try { const v = parseInt(localStorage.getItem('chromajong.typesPx') ?? '', 10); return v >= 200 && v <= 560 ? v : 350; } catch { return 350; }
  });
  const typesChars = Math.max(14, Math.floor((typesPx - 78) / 6.4));
  const typesWeight = useMemo(
    () =>
      isDeckMode()
        ? handTypesLeft([], { minPoints: state.ruleConfig.minWinPoints, allConcealed: false }).reduce(
            (a, h) => a + Math.max(1, Math.ceil(h.name.length / typesChars)) * 14 + 2,
            0
          ) + 16
        : 0,
    [state.ruleConfig.minWinPoints, typesChars]
  );
  // Fit the hand row to the width: tile sizes, the exposed-set column and the side columns are set as CSS variables from the row's width
  // (only when the window or the hand changes), so the whole player panel stays inside the table column without scrolling sideways.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [handFitStacked, setHandFitStacked] = useState(false);
  // Discard area view: thrown order, or grouped by who discarded (remembered across refreshes).
  const [discardView, setDiscardViewRaw] = useState<'order' | 'player'>(() => {
    try { return localStorage.getItem('chromajong.discardView') === 'player' ? 'player' : 'order'; } catch { return 'order'; }
  });
  const setDiscardView = (v: 'order' | 'player') => {
    setDiscardViewRaw(v);
    try { localStorage.setItem('chromajong.discardView', v); } catch { /* ignore */ }
  };
  // Seats in fixed order, starting with your own seat.
  const discardSeats = useMemo(() => {
    const all = [...state.players].sort((a, b) => a.seatIndex - b.seatIndex);
    const at = Math.max(0, all.findIndex((p) => p.id === viewer.id));
    return [...all.slice(at), ...all.slice(0, at)].map((p) => ({ id: p.id, name: p.name, seatIndex: p.seatIndex }));
  }, [state.players, viewer.id]);
  const [typesOpen, setTypesOpen] = useState<boolean>(() => {
    try { const v = localStorage.getItem('chromajong.typesOpen'); if (v === null && typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) return false; return v !== '0'; } catch { return true; }
  });
  const fitTiles = state.ruleConfig.targetTiles + mauveKongCount(viewer.exposedMelds);
  const handN = viewer.concealedHand.length;
  const fitRows = Math.max(Math.floor(state.ruleConfig.targetTiles / 3), viewer.exposedMelds.length, 1);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const compute = (): string => {
      const W = el.clientWidth;
      const GAP = 12;
      const n = fitTiles; // includes the tile just drawn
      // Height left for the hand body: what the opponents, the central panel (kept at its minimum) and the player's top bars leave over.
      const col = el.closest('.mm-col') as HTMLElement | null;
      const handEl = el.closest('.mm-hand') as HTMLElement | null;
      const headEl = handEl?.querySelector('.mm-hand-head') as HTMLElement | null;
      const oppsEl = col?.querySelector('.mm-opps') as HTMLElement | null;
      const centerEl = col?.querySelector('.mm-center') as HTMLElement | null;
      let avail = 260;
      if (col && handEl && headEl && oppsEl) {
        const pad = handEl.offsetHeight - headEl.offsetHeight - el.offsetHeight;
        const centerMin = centerEl ? parseFloat(getComputedStyle(centerEl).minHeight) || 44 : 44;
        avail = col.clientHeight - oppsEl.offsetHeight - centerMin - 8 - headEl.offsetHeight - pad - 6;
      }
      avail = Math.max(200, Math.min(460, avail));
      const rackExtra = 46;
      // Hand-type list: one column of about 260px, or two when the height is short. Lines are 13px.
      const LINE = 13;
      const colW = (_c: number) => 0; // the hand types list is a slide-over tab now, it takes no room beside the hand
      // the list is capped at about 15 lines; a longer list (only when many types are still possible) scrolls inside its box, so the central panel keeps its height
      const listNeed = (_c: number) => 0;
      const solveW = (c: number) => Math.floor((W - colW(c) - GAP * 2 - 40 - (n - 1) * 6 - 10) / (n + 2.4));
      let best = { cols: 1, rw: -1 };
      for (let c = 1; c <= 1; c++) {
        const rwW = solveW(c);
        const ok = listNeed(c) <= avail;
        // the hand body has to fit beside the list
        const rw0 = ok ? rwW : Math.min(rwW, 20);
        if (rw0 > best.rw) best = { cols: c, rw: rw0 };
      }
      void LINE;
      const cols = best.cols;
      const rw = Math.max(20, Math.min(42, best.rw));
      const rh = Math.round(rw * 1.31);
      const xw = Math.round(rw * 0.6);
      const xh = Math.round(xw * 1.25);
      const expw = 4 * xw + 64;
      const typesW = colW(cols);
      const roomy = listNeed(cols) + Math.ceil(typesWeight / 14 / cols) * 3; // a little air between the lines when there is room
      // the central panel keeps about 90px for the discard pool unless the list needs the height
      const needMin = Math.max(listNeed(cols), rh + rackExtra + 124, 28 + fitRows * (xh + 14));
      void roomy;
      const bodyh2 = Math.min(avail, needMin);
      // Tiles in the hand: as big as the width (for the tiles actually held) and the free height allow, never smaller than the full-hand size. The exposed-set column and every box keep the full-hand size, so only the hand tiles change.
      const midW = W - typesW - GAP * 2 - expw;
      const nHand = Math.max(1, handN);
      const rwWidth = Math.floor((midW - (nHand - 1) * 6 - 40) / nHand);
      const rwHeight = Math.floor((bodyh2 - rackExtra - 150) / 1.31);
      const rwHand = Math.max(rw, Math.min(64, rwWidth, rwHeight));
      const rwTop = Math.max(rw, Math.min(64, rwHeight));

      const mode = 'side';
      el.dataset.mode = mode;
      const st = el.style;
      st.setProperty('--typesw', `${typesW}px`);
      st.setProperty('--typesh', `${bodyh2}px`);
      const lines = Math.max(1, Math.ceil(typesWeight / 14 / cols));
      st.setProperty('--typesgap', `${Math.max(0, Math.min(5, Math.floor((bodyh2 - listNeed(cols)) / lines)))}px`);
      st.setProperty('--typescols', String(cols));
      st.setProperty('--rw', `${rwHand}px`);
      st.setProperty('--rh', `${Math.round(rwHand * 1.31)}px`);
      st.setProperty('--rackh', `${Math.round(rwTop * 1.31) + rackExtra}px`);
      st.setProperty('--xw', `${xw}px`);
      st.setProperty('--xh', `${xh}px`);
      st.setProperty('--expw', `${expw}px`);
      st.setProperty('--bodyh', `${bodyh2}px`);
      setHandFitStacked(false);
      st.setProperty('--exptop', '34px');
      return `${rwHand}|${bodyh2}|${mode}|${cols}|${expw}`;
    };
    // Measurements depend on the layout the previous pass made, so repeat until nothing changes (before the first paint, and after any resize).
    const apply = () => {
      let prev = '';
      for (let i = 0; i < 6; i++) {
        const sig = compute();
        if (sig === prev) break;
        prev = sig;
      }
    };
    apply();
    window.addEventListener("resize", apply);
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    const colEl = el.closest('.mm-col');
    if (colEl) ro.observe(colEl);
    return () => { ro.disconnect(); window.removeEventListener("resize", apply); };
  }, [fitTiles, fitRows, typesWeight, typesOpen, handN, typesPx]);
  const markStyle = (tileId: string): React.CSSProperties => {
    if (handGroups && picking.includes(tileId) && !needs.get(handParts.find((g) => g.includes(tileId))?.[0] ?? '')?.done) return { outline: `2px solid ${MARK_COLORS[0]}`, outlineOffset: 1, borderRadius: 8 };
    if (!draftIds.includes(tileId)) return {};
    return { outline: `3px solid ${MARK_COLORS[0]}`, outlineOffset: 2, borderRadius: 12 };
  };
  // Committed groups are quiet: only a small badge showing the tile being waited for.
  const markBadge = (tileId: string) => {
    const gi = markGroups.findIndex((g) => g.tileIds[1] === tileId);
    if (gi === -1) return null;
    const info = markAnalysis?.groups[markAnalysis.groups.length === markGroups.length ? gi : -1];
    if (!info?.completionKey || info.complete) return null;
    return (
      <span
        className="absolute -top-3 -right-3 z-10 rounded-md bg-[#0C2A1D] border border-[#F5C451] p-0.5 pointer-events-none"
        title={`Waiting for ${info.completionLabel}`}
      >
        <MauveTileView tile={completionTile(info.completionKey)} size="dict" showCode={false} />
      </span>
    );
  };

  const rackGroups = useMemo(
    () =>
      helperEnabled && !handGroups
        ? detectMauveRackGroups(
            viewer.concealedHand,
            viewerBreaks,
            unseenCounts,
            vRule
          )
        : [],
    [helperEnabled, handGroups, viewer.concealedHand, viewerBreaks, unseenCounts, vRule]
  );

  const rackGroupByStartIdx = useMemo(() => {
    const map = new Map<number, (typeof rackGroups)[number]>();
    for (const grp of rackGroups) {
      if (grp.indices.length > 0) map.set(grp.indices[0], grp);
    }
    return map;
  }, [rackGroups]);

  // Live points currently formed cleanly in viewer's rack + exposed melds
  const currentRackPoints = useMemo(() => {
    const exposedPts = viewer.exposedMelds.reduce((s, m) => s + m.points, 0);
    if (partition) return partition.totalSetPoints;
    const rackCompletePts = rackGroups
      .filter((g) => g.isComplete)
      .reduce((s, g) => s + g.points, 0);
    return exposedPts + rackCompletePts;
  }, [viewer.exposedMelds, partition, rackGroups]);

  const displayedCenterDiscards = useMemo(() => {
    const list = [...(state.discardHistory || [])];
    if (state.centerDiscardSorted) {
      list.sort((a, b) => a.tile.key.localeCompare(b.tile.key) || a.seq - b.seq);
    }
    return list;
  }, [state.discardHistory, state.centerDiscardSorted]);

  const latestDiscardRecord =
    state.discardHistory && state.discardHistory.length > 0
      ? state.discardHistory[state.discardHistory.length - 1]
      : null;

  // The big centered tile: the latest discard while the table waits for the next draw.
  const featuredRecord =
    state.centerDiscardPool && latestDiscardRecord && state.phase === 'TURN_DRAW'
      ? latestDiscardRecord
      : null;

  const discardToggle = state.centerDiscardPool ? (
    <div role="group" aria-label="Discard view" className="flex flex-col w-full rounded-md overflow-hidden border border-white/15 text-[9px] font-bold leading-none">
      {(['order', 'player'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={discardView === v}
          onClick={() => setDiscardView(v)}
          title={v === 'order' ? 'Discards in the order they were thrown' : 'Discards grouped by who threw them'}
          className={`py-1 px-1 whitespace-nowrap ${discardView === v ? 'bg-[#C48A3F] text-[#1C1C1C]' : 'bg-[#12392A] text-[#BCD6C6] hover:bg-[#1B5238]'}`}
        >
          {v === 'order' ? 'By order' : 'By player'}
        </button>
      ))}
    </div>
  ) : null;

  const latestDiscardTileId =
    state.pendingDiscard?.tile.id ?? latestDiscardRecord?.tile.id ?? null;

  const latestDiscardKey =
    state.pendingDiscard?.tile.key ?? latestDiscardRecord?.tile.key ?? null;

  // Claim eligibility for viewer (enforcing Pong = any player vs Mix sets & All-Different toggle)
  const claimOptions = useMemo(() => {
    if (
      state.phase !== 'CLAIM_WINDOW' ||
      !state.pendingDiscard ||
      state.pendingDiscard.fromPlayerId === viewer.id ||
      state.pendingDiscard.passedPlayerIds.includes(viewer.id)
    ) {
      return {
        canWin: false,
        winPoints: 0,
        isJackpotWin: false,
        winClaimConcealedIds: [] as string[],
        isNextClockwise: false,
        melds: [] as ReturnType<typeof findValidMauveMeldsForDiscard>,
      };
    }
    const discard = state.pendingDiscard.tile;
    const isNextClockwise = state.pendingDiscard.nextClockwisePlayerId === viewer.id;
    const winRes = findWinningMauvePartition(
      [...viewer.concealedHand, discard],
      viewer.exposedMelds,
      vRule, { selfDraw: false, locked: lockState(viewer) }
    );
    const canWin = Boolean(winRes && winRes.meetsThreshold);
    const winSet = winRes?.sets.find((s) => !s.isExposed && s.tiles.some((t) => t.id === discard.id));
    const winClaimConcealedIds = winSet
      ? winSet.tiles.filter((t) => t.id !== discard.id).map((t) => t.id)
      : [];
    // A locked hand can only claim a quad, and only if its wait stays the same.
    const melds = viewer.locked
      ? findLockedQuadClaims(viewer, discard, isNextClockwise, vRule)
      : findValidMauveMeldsForDiscard(viewer.concealedHand, discard, isNextClockwise, vRule);
    return {
      canWin,
      winPoints: winRes?.totalSetPoints ?? 0,
      isJackpotWin: Boolean(winRes?.isJackpotWin),
      winClaimConcealedIds,
      isNextClockwise,
      melds,
    };
  }, [state.phase, state.pendingDiscard, state.ruleConfig, viewer]);

  useEffect(() => {
    if (state.phase !== 'CLAIM_WINDOW' || (!claimOptions.canWin && claimOptions.melds.length === 0)) {
      setHoveredClaimIds(null);
    }
  }, [state.phase, claimOptions.canWin, claimOptions.melds.length]);

  useEffect(() => {
    if (claimOptions.canWin || claimOptions.melds.length > 0) {
      soundFX.playClaimAlert();
    }
  }, [claimOptions.canWin, claimOptions.melds.length]);

  // Turn clock: seconds left for whoever has to act (null when no clock is running).
  const clockOffsetRef = useRef(0);
  useEffect(() => {
    if (typeof state.serverNow === 'number') clockOffsetRef.current = state.serverNow - Date.now();
  }, [state.serverNow, state]);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const clockRunning = Boolean(state.turnDeadline && state.clock?.enabled) &&
    (state.phase === 'TURN_DRAW' || state.phase === 'TURN_DISCARD');
  useEffect(() => {
    if (!clockRunning) return;
    setClockNow(Date.now());
    const id = setInterval(() => setClockNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [clockRunning, state.turnDeadline]);
  const clockSecondsLeft: number | null = clockRunning
    ? Math.max(
        0,
        Math.min(
          state.phase === 'TURN_DRAW' ? (state.clock?.drawSeconds ?? 99) : (state.clock?.turnSeconds ?? 99),
          Math.ceil(((state.turnDeadline ?? 0) - (clockNow + clockOffsetRef.current)) / 1000)
        )
      )
    : null;

  const isMyDrawTurn = state.phase === 'TURN_DRAW' && activePlayer?.id === viewer.id;
  const isMyDiscardTurn = state.phase === 'TURN_DISCARD' && activePlayer?.id === viewer.id;
  // When the clock draws for you, the button turns from Draw into Discard under the mouse: a click meant for Draw must not discard.
  useLayoutEffect(() => {
    if (isMyDiscardTurn) stepLockUntil.current = Date.now() + 800;
  }, [isMyDiscardTurn]);
  // Sounds for table events, plus the countdown warning for the clock that is running on you.
  useGameSounds(
    state,
    viewer.id,
    isMyDrawTurn || isMyDiscardTurn
      ? clockSecondsLeft
      : state.phase === 'CLAIM_WINDOW' && (claimOptions.canWin || claimOptions.melds.length > 0)
        ? claimSecondsLeft
        : null
  );
  const isPrivacyLocked = Boolean(privacyLockedForId && privacyLockedForId === viewer.id);

  // Pause after a discard: the draw button waits until everyone has seen the tile land.
  useEffect(() => {
    const ms = (state.drawUnlockAt ?? 0) - Date.now();
    if (ms <= 0) {
      setDrawPaused(false);
      return;
    }
    setDrawPaused(true);
    const t = setTimeout(() => setDrawPaused(false), ms);
    return () => clearTimeout(t);
  }, [state.drawUnlockAt]);

  // Newly drawn tile: always last in the hand, shown apart and slightly larger.
  const lastHandTile = viewer.concealedHand[viewer.concealedHand.length - 1];
  const newTile =
    viewer.newTileId && lastHandTile && lastHandTile.id === viewer.newTileId ? lastHandTile : null;
  const restLen = viewer.concealedHand.length - (newTile ? 1 : 0);
  // The newest tile stays at the right end, so sorting only covers the rest of the hand.
  const sortableHand = newTile ? viewer.concealedHand.slice(0, restLen) : viewer.concealedHand;
  // Default discard = the newest tile, unless the player picked another one.
  // End-of-round result: it sits over the hand panel, but never below the bottom of the window (a tall layout or a bigger text size
  // can push the hand panel past it), so the scoring and the Deal button always stay in view.
  useLayoutEffect(() => {
    if (state.phase !== 'ROUND_OVER') return;
    const place = () => {
      const ov = document.querySelector<HTMLElement>('[data-ro]');
      const hand = ov?.closest<HTMLElement>('.mm-hand');
      if (!ov || !hand) return;
      const r = hand.getBoundingClientRect();
      const top = Math.max(4, Math.min(r.top + 4, window.innerHeight - 212));
      ov.style.position = 'fixed';
      ov.style.inset = 'auto';
      ov.style.left = `${Math.max(4, r.left + 4)}px`;
      ov.style.top = `${top}px`;
      ov.style.width = `${Math.min(r.width - 8, window.innerWidth - 8)}px`;
      ov.style.height = `${Math.max(200, Math.min(r.height - 8, window.innerHeight - top - 6))}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [state.phase, state.roundNumber]);

  /** What the discard button takes: the selected tile, or the new one as long as none is selected. */
  const discardId = selectedTileId ?? (isMyDiscardTurn ? newTile?.id ?? null : null);
  const effectiveSelectedId = clickTwiceToDiscard ? selectedTileId : discardId;

  // Drawn tile check: if no discard keeps the hand winnable while keeping this tile, say so (it was still winnable before the draw).
  const keepSig = `${newTile?.id ?? ''}#${viewer.concealedHand.map((t) => t.key).sort().join(',')}#${meldsSig(viewer.exposedMelds)}#${unseenSig(unseenCounts)}`;
  const keepWarning = useDeferred(
    () => {
      if (!newTile) return null;
      const rest = viewer.concealedHand.filter((t) => t.id !== newTile.id);
      const before = analyzeHand(rest, viewer.exposedMelds, vRule, unseenCounts, 40);
      if (before.status === 'impossible' || before.status === 'unknown') return null;
      const tried = new Set<string>();
      for (const d of rest) {
        if (tried.has(d.key)) continue;
        tried.add(d.key);
        const r = analyzeHand(viewer.concealedHand.filter((t) => t.id !== d.id), viewer.exposedMelds, vRule, unseenCounts, 40);
        if (r.status !== 'impossible') return null;
      }
      return 'Keeping this tile makes your hand unwinnable';
    },
    keepSig,
    aids.handCheck && isMyDiscardTurn && Boolean(newTile)
  );

  // Animate each discard from the exact slot in the discarder's hand to the discard area.
  useLayoutEffect(() => {
    const src = state.pendingDiscard
      ? {
          tile: state.pendingDiscard.tile,
          playerId: state.pendingDiscard.fromPlayerId,
          fromSlot: state.pendingDiscard.fromSlot,
          fromNew: state.pendingDiscard.fromNew,
        }
      : latestDiscardRecord
        ? {
            tile: latestDiscardRecord.tile,
            playerId: latestDiscardRecord.playerId,
            fromSlot: latestDiscardRecord.fromSlot,
            fromNew: latestDiscardRecord.fromNew,
          }
        : null;
    const seen = lastDiscardSeenRef.current;
    const id = src?.tile.id ?? null;
    if (!id) seen.ids.clear();
    if (seen.ready && id && !seen.ids.has(id) && src) {
      const slotKey = `${src.playerId}:${src.fromNew ? 'new' : src.fromSlot ?? 0}`;
      let from: DOMRect | undefined = slotRectsRef.current.get(slotKey);
      if (!from) {
        const seat = document.querySelector(`[data-seat="${src.playerId}"]`);
        from = seat?.getBoundingClientRect();
      }
      const destEl = document.querySelector('[data-latest-discard]');
      const to = destEl?.getBoundingClientRect();
      if (from && to && to.width > 0) {
        setFlight({
          key: id,
          tile: src.tile,
          fromX: from.left + from.width / 2,
          fromY: from.top + from.height / 2,
          fromW: Math.max(from.width, 20),
          toX: to.left + to.width / 2,
          toY: to.top + to.height / 2,
          toW: to.width,
        });
      }
    }
    seen.ready = true;
    if (id) seen.ids.add(id);
    // Remember where every hand slot is, so the next discard knows where its tile came from.
    const map = new Map<string, DOMRect>();
    document.querySelectorAll('[data-slot]').forEach((el) => {
      map.set((el as HTMLElement).dataset.slot as string, el.getBoundingClientRect());
    });
    slotRectsRef.current = map;
  });

  useEffect(() => {
    if (!flight) return;
    const t = setTimeout(() => setFlight(null), 900);
    return () => clearTimeout(t);
  }, [flight]);

  const suggestedClaimTileIds = useMemo(() => {
    if (
      state.phase !== 'CLAIM_WINDOW' ||
      isPrivacyLocked ||
      (!claimOptions.canWin && claimOptions.melds.length === 0)
    ) {
      return new Set<string>();
    }
    if (hoveredClaimIds && hoveredClaimIds.length > 0) {
      return new Set(hoveredClaimIds);
    }
    if (claimOptions.canWin && claimOptions.winClaimConcealedIds.length > 0) {
      return new Set(claimOptions.winClaimConcealedIds);
    }
    if (claimOptions.melds.length > 0) {
      return new Set(claimOptions.melds[0].usedConcealedIds);
    }
    return new Set<string>();
  }, [state.phase, isPrivacyLocked, claimOptions, hoveredClaimIds]);

  /** With "Specials right" on, moves special tiles to the end (keeping the order inside each group). */
  const pinSpecials = (ids: string[]): string[] => {
    if (!specialsRight) return ids;
    const sp = new Set(sortableHand.filter((t) => t.special).map((t) => t.id));
    return [...ids.filter((id) => !sp.has(id)), ...ids.filter((id) => sp.has(id))];
  };

  // Live auto-sort: keeps viewer's rack synchronized with the current priority button order
  // unless paused by manual tile movement, spacing edits, or shuffling.
  useEffect(() => {
    if (!autoSortActive || isPrivacyLocked) {
      lastAutoSortInputRef.current = '';
      return;
    }
    if (sortableHand.length === 0) return;

    const currentIds = sortableHand.map((t) => t.id);
    const inputSig = `${viewer.id}|${currentIds.join(',')}|${viewerBreaks.join(',')}|${sortOrder.join(',')}|${specialsRight ? 1 : 0}|${state.ruleConfig.allDifferentCountsPoints ? 1 : 0}`;
    if (inputSig === lastAutoSortInputRef.current) return;

    const sortedIds = pinSpecials(
      sortMauveHandByPriority(
        sortableHand,
        sortOrder,
        unseenCounts,
        state.ruleConfig
      )
    );
    const orderChanged =
      sortedIds.length === currentIds.length &&
      sortedIds.some((id, idx) => id !== currentIds[idx]);

    lastAutoSortInputRef.current = inputSig;
    if (orderChanged || viewerBreaks.length > 0) {
      onReorderHandRef.current(sortedIds, []);
    }
  }, [
    autoSortActive,
    isPrivacyLocked,
    sortOrder,
    specialsRight,
    viewer.id,
    sortableHand,
    viewerBreaks,
    unseenCounts,
    state.ruleConfig,
  ]);

  const moveSelectedTile = (dir: -1 | 1) => {
    if (!selectedTileId) return;
    const ids = viewer.concealedHand.map((t) => t.id);
    const idx = ids.indexOf(selectedTileId);
    const nextIdx = idx + dir;
    if (idx === -1 || nextIdx < 0 || nextIdx >= ids.length) return;
    const swapped = [...ids];
    [swapped[idx], swapped[nextIdx]] = [swapped[nextIdx], swapped[idx]];
    setAutoSortActive(false);
    soundFX.playTileClack(1.1);
    onReorderHand(swapped, viewerBreaks);
  };

  const getGapActionForDrag = (
    index: number,
    dx: number
  ): { kind: 'add' | 'remove'; breakIndex: number; label: string } | null => {
    const absDx = Math.abs(dx);
    if (absDx < 10 || (absDx >= 46 && !handGroups)) return null;
    if (handGroups && index >= restLen) return null; // the tile just drawn stands apart anyway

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
      if (index < (handGroups ? restLen : viewer.concealedHand.length) - 1 && !viewerBreakSet.has(index + 1)) {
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
    if (e.pointerType === 'mouse' && e.button !== 0) return; // right-click marks sets instead
    e.currentTarget.setPointerCapture(e.pointerId);
    const rects = handGroups ? [...(e.currentTarget.closest('.mm-rack')?.querySelectorAll('[data-slot]') ?? [])].map((x) => x.getBoundingClientRect()) : [];
    const next: DragState = {
      tileId,
      index,
      startX: e.clientX,
      currentX: e.clientX,
      startY: e.clientY,
      moved: false,
      mids: rects.map((x) => x.left + x.width / 2),
      pitch: slotSize.current + slotGap.current,
    };
    dragRef.current = next;
    setDragState(next);
  };

  const handleTilePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const d = dragRef.current;
    const updated: DragState = { ...d, currentX: e.clientX, moved: d.moved || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) >= 10 };
    dragRef.current = updated;
    setDragState(updated);
  };

  /** Where a dragged tile would go: past every tile it has mostly covered. */
  const dropIndex = (d: DragState): number => {
    const x = d.mids[d.index] + d.currentX - d.startX, reach = d.pitch * 0.25;
    let to = d.index;
    while (to < d.mids.length - 1 && x > d.mids[to + 1] - reach) to++;
    if (to === d.index) while (to > 0 && x < d.mids[to - 1] + reach) to--;
    return to;
  };
  const dropTile = (d: DragState, cancelled: boolean) => {
    droppedAt.current = performance.now();
    const ids = viewer.concealedHand.map((t) => t.id);
    if (cancelled || ids[d.index] !== d.tileId || ids.length < d.mids.length) return; // the hand changed meanwhile
    const to = dropIndex(d), gap = to === d.index ? getGapActionForDrag(d.index, d.currentX - d.startX) : null;
    if (to !== d.index) {
      soundFX.playTileClack(1.05);
      putGroups(moveTile(handParts, d.tileId, ids[to], to > d.index));
    } else if (gap) {
      const next = new Set(viewerBreaks);
      if (gap.kind === 'add') next.add(gap.breakIndex);
      else next.delete(gap.breakIndex);
      setAutoSortActive(false);
      soundFX.playTileClack(gap.kind === 'add' ? 1.18 : 0.92);
      onReorderHand(ids, normalizeMauveBreaks([...next], ids.length), true);
    }
  };
  /** The other tiles make room where a dragged tile would go. */
  const roomFor = (index: number): React.CSSProperties => {
    if (!handGroups) return {};
    if (!dragState?.moved) return performance.now() - droppedAt.current < 60 ? { transition: 'none' } : {};
    const { index: from, pitch } = dragState, to = dropIndex(dragState);
    const by = index > from && index <= to ? -pitch : index < from && index >= to ? pitch : 0;
    return { translate: `${by}px 0px` };
  };

  const finishTilePointer = (tileId: string, cancelled = false) => {
    const active = dragRef.current;
    dragRef.current = null;
    setDragState(null);
    if (!active) return;
    if (handGroups && (active.moved || cancelled)) {
      dropTile(active, cancelled);
      return;
    }

    const dx = active.currentX - active.startX;
    const absDx = Math.abs(dx);

    if (absDx < 10) {
      soundFX.playTileClack(1);
      if (!clickedRaised(tileId) && !doubleClicked(tileId)) setSelectedTileId((cur) => (cur === tileId ? null : tileId));
      return;
    }

    const gapAction = getGapActionForDrag(active.index, dx);
    if (absDx < 46) {
      if (gapAction) {
        const nextSet = new Set(viewerBreaks);
        if (gapAction.kind === 'add') nextSet.add(gapAction.breakIndex);
        else nextSet.delete(gapAction.breakIndex);
        setAutoSortActive(false);
        soundFX.playTileClack(gapAction.kind === 'add' ? 1.18 : 0.92);
        onReorderHand(
          viewer.concealedHand.map((t) => t.id),
          normalizeMauveBreaks(Array.from(nextSet), viewer.concealedHand.length)
        );
      }
      return;
    }

    const slotWidth = typeof window !== 'undefined' && window.innerWidth < 640 ? 44 : 56;
    const deltaSlots = Math.round(dx / slotWidth);
    if (deltaSlots !== 0) {
      const ids = viewer.concealedHand.map((t) => t.id);
      const targetIdx = Math.max(0, Math.min(ids.length - 1, active.index + deltaSlots));
      if (targetIdx !== active.index) {
        const [moved] = ids.splice(active.index, 1);
        ids.splice(targetIdx, 0, moved);
        setAutoSortActive(false);
        soundFX.playTileClack(1.05);
        onReorderHand(ids, viewerBreaks);
      }
    }
  };

  const applyOptimalPrioritySort = (nextOrder: [MauveSortAxis, MauveSortAxis, MauveSortAxis]) => {
    lastAutoSortInputRef.current = '';
    setAutoSortActive(true);
    const sortedIds = pinSpecials(
      sortMauveHandByPriority(
        sortableHand,
        nextOrder,
        unseenCounts,
        state.ruleConfig
      )
    );
    const currentIds = sortableHand.map((t) => t.id);
    const orderChanged =
      sortedIds.length === currentIds.length &&
      sortedIds.some((id, idx) => id !== currentIds[idx]);
    if (orderChanged || viewerBreaks.length > 0) {
      onReorderHand(sortedIds, []);
    }
  };

  const handleSortButtonActivate = (axis: MauveSortAxis) => {
    const idx = sortOrder.indexOf(axis);
    if (idx === -1) return;
    let nextOrder: [MauveSortAxis, MauveSortAxis, MauveSortAxis] = sortOrder;
    if (idx > 0) {
      const copy: [MauveSortAxis, MauveSortAxis, MauveSortAxis] = [...sortOrder] as [
        MauveSortAxis,
        MauveSortAxis,
        MauveSortAxis,
      ];
      [copy[0], copy[idx]] = [copy[idx], copy[0]];
      nextOrder = copy;
      setSortOrder(nextOrder);
    }
    soundFX.playTileClack(1.18);
    applyOptimalPrioritySort(nextOrder);
  };

  const handleSortPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    axis: MauveSortAxis,
    idx: number
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    slotMidpointsRef.current = sortOrder.map((ax) => {
      const el = sortBtnRefs.current[ax];
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      return rect.left + rect.width / 2;
    });
    const initial: SortDragState = {
      axis,
      originIndex: idx,
      targetIndex: idx,
      startX: e.clientX,
      currentX: e.clientX,
      active: false,
    };
    sortDragRef.current = initial;
    setSortDrag(initial);
  };

  const handleSortPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const cur = sortDragRef.current;
    if (!cur) return;
    const dx = e.clientX - cur.startX;
    const isNowActive = cur.active || Math.abs(dx) >= 7;
    let targetIndex = cur.originIndex;
    if (isNowActive && slotMidpointsRef.current.length === 3) {
      let bestDist = Infinity;
      for (let i = 0; i < 3; i++) {
        const d = Math.abs(e.clientX - slotMidpointsRef.current[i]);
        if (d < bestDist) {
          bestDist = d;
          targetIndex = i;
        }
      }
    }
    const next: SortDragState = {
      ...cur,
      currentX: e.clientX,
      active: isNowActive,
      targetIndex,
    };
    sortDragRef.current = next;
    setSortDrag(next);
  };

  const finishSortPointer = (e?: React.PointerEvent<HTMLButtonElement>) => {
    const active = sortDragRef.current;
    sortDragRef.current = null;
    setSortDrag(null);
    if (!active) return;

    if (active.active) {
      if (active.targetIndex !== active.originIndex) {
        const copy = [...sortOrder];
        const [moved] = copy.splice(active.originIndex, 1);
        copy.splice(active.targetIndex, 0, moved);
        const nextOrder = copy as [MauveSortAxis, MauveSortAxis, MauveSortAxis];
        setSortOrder(nextOrder);
        soundFX.playTileClack(1.22);
        applyOptimalPrioritySort(nextOrder);
      } else {
        setAutoSortActive(true);
      }
      return;
    }

    if (!e || e.type !== 'pointercancel') {
      handleSortButtonActivate(active.axis);
    }
  };

  const handleClearSpaces = () => {
    setAutoSortActive(false);
    soundFX.playTileClack(0.95);
    onReorderHand(
      viewer.concealedHand.map((t) => t.id),
      []
    );
  };

  const handleShuffleHand = () => {
    setAutoSortActive(false);
    const ids = viewer.concealedHand.map((t) => t.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    soundFX.playTileClack(0.95);
    onReorderHand(ids, []);
  };

  const organizeRef = useRef<{ sig: string; variants: ReturnType<typeof organizeVariants>; idx: number }>({ sig: '', variants: [], idx: -1 });
  const [organizeNote, setOrganizeNote] = useState<string | null>(null);
  // Arrange the rack into sets that can still lead to a win; each click moves to the next arrangement.
  const handleOrganizeHand = () => {
    const sig = viewer.concealedHand.map((t) => t.id).sort().join(',') + '#' + viewer.exposedMelds.length;
    const ref = organizeRef.current;
    if (ref.sig !== sig || ref.idx < 0) {
      organizeRef.current = { sig, variants: organizeVariants(viewer.concealedHand, viewer.exposedMelds, state.ruleConfig), idx: -1 };
    }
    const cur = organizeRef.current;
    if (cur.variants.length === 0) {
      setOrganizeNote('No arrangement into sets found');
      setTimeout(() => setOrganizeNote(null), 2500);
      return;
    }
    cur.idx = (cur.idx + 1) % cur.variants.length;
    const v = cur.variants[cur.idx];
    setAutoSortActive(false);
    soundFX.playTileClack(1.0);
    onReorderHand(v.ids, v.breaks);
    setOrganizeNote(`Arrangement ${cur.idx + 1}/${cur.variants.length}`);
    setTimeout(() => setOrganizeNote(null), 2500);
  };

  const handleSpecialsRight = () => {
    const next = !specialsRight;
    setSpecialsRight(next);
    soundFX.playTileClack(1.05);
    // With auto sort on, the sort effect re-runs by itself. With a hand arranged by hand, only the specials move: the rest stays as it is.
    if (!autoSortActive && next) {
      const plain = sortableHand.filter((t) => !t.special).map((t) => t.id);
      const specials = sortableHand.filter((t) => t.special).map((t) => t.id);
      // The newest tile is pinned after these by the table, so specials end up just left of it.
      onReorderHand([...plain, ...specials], viewerBreaks.length ? viewerBreaks : []);
    }
  };

  const exposeOptions = useMemo(
    () => (isMyDiscardTurn && onExposeSet && !viewer.locked && state.wallCount > 0 ? deckExposeOptions(viewer.concealedHand) : []),
    [isMyDiscardTurn, onExposeSet, viewer.locked, state.wallCount, viewer.concealedHand]
  );
  const kongOption = isMyDiscardTurn && state.wallCount > 0 ? findMauveKongOption(viewer, vRule) : null;
  const kongKey = kongOption && viewer.concealedHand.find((t) => t.id === kongOption.tileId)?.key;
  const kongPoints = kongKey ? fourthTilePoints(kongKey) : 0;

  // Lock-in: discard a tile that leaves the hand one tile from winning, then the hand cannot change.
  const lockPlans = useMemo(
    () => (isMyDiscardTurn && !viewer.locked ? findMauveLockPlans(viewer.concealedHand, viewer.exposedMelds, vRule, viewer.draws ?? 0) : new Map()),
    [isMyDiscardTurn, viewer.locked, viewer.concealedHand, viewer.exposedMelds, vRule, viewer.draws]
  );
  const lockableIds = useMemo(() => [...lockPlans.entries()].filter(([, pl]) => pl.ok).map(([id]) => id), [lockPlans]);
  // "Lock anyway?" question (only when no wait can win on a discard) and the note about self-draw-only waits after locking.
  const [lockConfirm, setLockConfirm] = useState<string | null>(null); // the tile it is about
  const [lockNote, setLockNote] = useState<string | null>(null);
  useEffect(() => {
    if (!isMyDiscardTurn) setLockConfirm(null);
  }, [isMyDiscardTurn]);
  useEffect(() => {
    setLockConfirm((id) => (id === discardId ? id : null));
  }, [effectiveSelectedId]);
  useEffect(() => {
    if (!lockNote) return;
    const t = setTimeout(() => setLockNote(null), 9000);
    return () => clearTimeout(t);
  }, [lockNote]);
  const lockedForcedId = isMyDiscardTurn && viewer.locked
    ? lockedDiscardTile(viewer)?.id ?? null
    : null;
  useEffect(() => {
    if (!lockMessage) return;
    const t = setTimeout(() => setLockMessage(null), 8000);
    return () => clearTimeout(t);
  }, [lockMessage]);
  useEffect(() => {
    if (viewer.locked) setLockMessage(null);
  }, [viewer.locked]);
  useEffect(() => {
    if (!isMyDiscardTurn) setLockOnDiscard(false);
  }, [isMyDiscardTurn]);
  const selectedCanLock = Boolean(discardId && lockableIds.includes(discardId));
  const willLockNow = lockOnDiscard && selectedCanLock;

  /** The last single click on a tile of the hand during the discard step: a second one on the same tile, quickly, discards it. */
  const lastClick = useRef({ id: '', at: 0 });
  const doubleClicked = (tileId: string): boolean => {
    const now = Date.now(), last = lastClick.current;
    const twice = isMyDiscardTurn && last.id === tileId && now - last.at < 400 && !(lockedForcedId && lockedForcedId !== tileId);
    lastClick.current = twice || !isMyDiscardTurn ? { id: '', at: 0 } : { id: tileId, at: now };
    if (!twice) return false;
    setSelectedTileId(tileId); // stays the chosen one if a question comes first (locking)
    stepLockUntil.current = 0; // that pause is for the button, where drawing and discarding share one place
    handleDiscard(false, tileId);
    return true;
  };

  /** A click on the tile that is already raised discards it (only with `clickTwiceToDiscard`, on your discard step). */
  const clickedRaised = (tileId: string): boolean => {
    if (!clickTwiceToDiscard || !isMyDiscardTurn || selectedTileId !== tileId) return false;
    if (lockedForcedId && lockedForcedId !== tileId) return false; // a locked hand keeps this one: it goes down again
    stepLockUntil.current = 0; // that pause is for the button, where drawing and discarding share one place
    handleDiscard(false);
    return true;
  };
  const handleDiscard = (lockConfirmed = false, tileId = discardId) => {
    if (!isMyDiscardTurn || Date.now() < stepLockUntil.current) return;
    const id = lockedForcedId ?? tileId;
    if (!id) return;
    const locks = lockOnDiscard && lockableIds.includes(id);
    if (locks && !lockConfirmed) {
      const plan = lockPlans.get(id);
      if (plan && plan.discardWaits.length === 0) {
        setLockConfirm(id); // can only win by drawing the tile: ask first
        return;
      }
      if (plan && plan.selfOnlyWaits.length > 0) setLockNote(`Locked. Self-draw only: ${plan.selfOnlyWaits.join(', ')}.`);
    }
    setLockConfirm(null);
    onDiscardTile(id, locks);
    setSelectedTileId(null);
    setLockOnDiscard(false);
  };

  const dragHint = dragState && !handGroups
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

  const nextClockwiseAfterActiveId =
    state.players[(state.activePlayerIndex + 1) % state.players.length]?.id;

  return (
    <div className="min-h-screen mauve-table-felt flex flex-col mm-root">
      {/* The roll before a cycle (identity system); a fixed layer, nothing underneath moves */}
      <IdentityRollOverlay state={state} settings={idSettings} />
      {/* Discard flight: the tile travels from its spot in the discarder's hand to the discard area */}
      {flight && (
        <motion.div
          key={flight.key}
          aria-hidden="true"
          className="fixed z-[80] pointer-events-none"
          style={{
            left: flight.fromX - 40,
            top: flight.fromY - 52,
            width: 80,
            height: 104,
            transformOrigin: 'center',
          }}
          initial={{ x: 0, y: 0, scale: flight.fromW / 80, rotate: -6 }}
          animate={{
            x: flight.toX - flight.fromX,
            y: flight.toY - flight.fromY,
            scale: flight.toW / 80,
            rotate: 0,
          }}
          transition={{ duration: 0.55, ease: [0.22, 0.8, 0.3, 1] }}
          onAnimationComplete={() => setFlight(null)}
        >
          <MauveTileView tile={flight.tile} size="xl" showCode={false} />
        </motion.div>
      )}

      {/* Compact Top Bar */}
      <header className="sticky top-0 z-30 bg-[#0C2A1D]/92 backdrop-blur-md border-b border-white/10 px-3 sm:px-6 min-h-[60px] py-1.5 flex items-center justify-between gap-4 mm-header">
        <div className="flex items-center gap-3 shrink-0">
          <button type="button" title="Leave the game and go to the main page" onClick={() => { if (window.confirm('Leave this game and go back to the main page?')) onLeave(); }} className="font-display text-3xl sm:text-4xl font-bold leading-none text-[#F5F0E1] whitespace-nowrap shrink-0 mm-title cursor-pointer text-left">
            ChroMaJong
          </button>
          <span className="hidden md:inline text-xs text-[#BCD6C6] whitespace-nowrap truncate tabular-nums">
            Round {state.roundNumber} · {handSetsLabel(state.ruleConfig.targetTiles)} · Need{' '}
            {state.ruleConfig.minWinPoints}+ pts · {state.wallCount} in wall
            {state.playMode === 'online' ? ` · Room ${state.roomId}` : ''}
          </span>
          {idShow && state.identity!.shared && state.identity!.shared.length > 0 && <SharedValuesStrip values={state.identity!.shared} size={idSettings.badgeSize} />}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenTiles}
            className="min-h-[30px] px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#12392A] hover:bg-[#1B5238] border border-white/10 text-xs font-bold text-[#EAF3EC] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Grid2x2 className="w-3.5 h-3.5 text-[#C48A3F]" />
            <span className="hidden sm:inline">Pool</span>
            <span className="font-mono tabular-nums text-[#C48A3F]">{state.wallCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setPinGuide((v) => !v)}
            aria-pressed={pinGuide}
            className={`min-h-[30px] px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              pinGuide
                ? 'bg-[#C82828] text-[#F5F0E1] border-[#C48A3F] font-bold'
                : 'bg-[#12392A] hover:bg-[#1B5238] border-white/10 text-[#EAF3EC]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="max-md:hidden">{pinGuide ? 'Guide On' : 'Guide Off'}</span>
            <span className="md:hidden">Guide</span>
          </button>

          <button
            type="button"
            onClick={onOpenRules}
            aria-label="Rules"
            className="min-h-[30px] min-w-[30px] px-2 rounded-lg bg-[#12392A] hover:bg-[#1B5238] border border-white/10 text-xs font-bold text-[#EAF3EC] inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="min-h-[30px] min-w-[30px] px-2 rounded-lg bg-[#12392A] hover:bg-[#1B5238] border border-white/10 text-[#EAF3EC] inline-flex items-center justify-center shrink-0 transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#8DB8A2]" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave table"
            className="min-h-[30px] px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-bold text-[#DCEBE2] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Mobile Compact Info Strip */}
      <div className="md:hidden px-3 py-1 mm-strip bg-[#0C2A1D]/75 border-b border-white/8 flex items-center justify-between text-[11px] text-[#BCD6C6] tabular-nums">
        <span>
          R{state.roundNumber} · Need {state.ruleConfig.minWinPoints}+ pts
        </span>
        <span>
          {state.playMode === 'online' ? `Room ${state.roomId} · ` : ''}
          {state.wallCount} in wall
        </span>
      </div>

      {/* Main Content Area: Table + Docked Guide Panel */}
      <div className="flex-1 max-w-none w-full mx-auto px-2 sm:px-3 py-2 flex flex-col xl:flex-row gap-3 mm-main">
        <div className="flex-1 min-w-0 flex flex-col gap-1.5 mm-col">
          {/* Opponents Zone */}
          <section aria-label="Opponents" className={`grid gap-2.5 sm:gap-3 ${opponentGridClass} mm-opps`}>
            {opponents.map((opp) => (
              <MauveOpponentSeat
                key={opp.id}
                identity={identityOf(opp.id)}
                idSize={idSettings.badgeSize}
                idDealerChip={idSettings.showDealerChip}
                player={opp}
                showSetLabels={aids.oppSetLabels}
                centerDiscardPool={state.centerDiscardPool}
                colorCodeDiscardsByPlayer={state.colorCodeDiscardsByPlayer}
                latestDiscardTileId={latestDiscardTileId}
                targetTiles={state.ruleConfig.targetTiles}
                secondsLeft={activePlayer?.id === opp.id ? clockSecondsLeft : null}
                flyingTileId={flyingTileId}
                isActive={
                  state.phase !== 'ROUND_OVER' &&
                  state.phase !== 'CLAIM_WINDOW' &&
                  activePlayer?.id === opp.id
                }
                isNextClockwise={
                  state.phase === 'CLAIM_WINDOW'
                    ? state.pendingDiscard?.nextClockwisePlayerId === opp.id
                    : opp.id === nextClockwiseAfterActiveId
                }
              />
            ))}
          </section>

          <div className="contents mm-right">
          {/* Compact Mobile Guide Strip (below xl) */}
          {pinGuide && (
            <div className="md:hidden fixed inset-0 z-40 bg-black/55 mm-guide-backdrop" onClick={() => setPinGuide(false)} aria-hidden="true" />
          )}
          {pinGuide && (
            <section
              aria-label="Scoring Guide and Tile Pool"
              className="mm-guide xl:hidden rounded-xl bg-[#0C2A1D]/88 border border-white/10 p-3.5 space-y-3 max-md:fixed max-md:inset-x-2 max-md:top-12 max-md:bottom-2 max-md:z-50 max-md:overflow-y-auto max-md:bg-[#0C2A1D] max-md:shadow-2xl"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-sm gap-2 flex-wrap">
                  <span className="font-semibold text-[#F5F0E1]">
                    Set tiers &amp; pool ({state.ruleConfig.minWinPoints}+ pts)
                  </span>
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-[#D0E4D8] font-mono tabular-nums">
                    {SET_RULE_ORDER.map((kind) => {
                      const pts = getSetRulePoints(kind, state.ruleConfig);
                      const isOff = kind === 'set_0same' && !state.ruleConfig.allDifferentCountsPoints;
                      return (
                        <span key={kind}>
                          {SET_RULES[kind].label} {isOff ? 'Off' : pts > 0 ? `${pts}pt` : 'on'}
                        </span>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px] text-[#D0E4D8]">
                  {MAUVE_HAND_BONUS_RULES.map((b) => {
                    const odds = getHandBonusProbability(b.id);
                    const isOpen = expandedBonusId === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedBonusId((cur) => (cur === b.id ? null : b.id))}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-left transition-colors tabular-nums ${
                          isOpen
                            ? 'bg-[#14402F] border-[#C48A3F]/60 text-[#F5F0E1]'
                            : 'bg-[#12392A]/75 border-white/10 hover:border-white/25'
                        }`}
                      >
                        <span>{b.label}</span>
                        <span className="font-mono font-bold text-[#C48A3F]">{b.pointsText}</span>
                        <span className="text-[#7FAA94] font-mono">({odds.oneInText})</span>
                      </button>
                    );
                  })}
                </div>
                {expandedBonusId && (
                  <div className="rounded-lg bg-[#12392A] border border-[#C48A3F]/45 p-2.5 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-[#C48A3F]">
                      Example hand —{' '}
                      {MAUVE_HAND_BONUS_RULES.find((r) => r.id === expandedBonusId)?.label}
                    </div>
                    <div className="space-y-2">
                      {getBonusExampleHands(expandedBonusId, state.ruleConfig.targetTiles).map(
                        (ex, exIdx) => (
                          <div
                            key={exIdx}
                            className="rounded-lg bg-[#0C2A1D]/90 border border-white/8 p-2 space-y-1.5"
                          >
                            <div className="text-[10px] text-[#BCD6C6] font-medium">
                              {exIdx + 1}. {ex.tag}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {ex.sets.map((setKeys, sIdx) => (
                                <div
                                  key={sIdx}
                                  className="inline-flex items-center gap-0.5 p-1 rounded-md bg-[#0C2A1D] border border-white/8"
                                >
                                  {setKeys.map((k, tIdx) => (
                                    <MauveTileView
                                      key={tIdx}
                                      tile={TILE_META_BY_KEY[k]}
                                      size="dict"
                                      showCode={false}
                                    />
                                  ))}
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-expanded={poolPanelOpen}
                    onClick={() => setPoolPanelOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5F0E1] hover:text-[#C48A3F] transition-colors"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[#8DB8A2] transition-transform ${
                        poolPanelOpen ? 'rotate-180 text-[#C48A3F]' : ''
                      }`}
                    />
                    <span>Pool Counts ({allMauveTileTypes().length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenTiles}
                    className="text-xs text-[#C48A3F] hover:underline"
                  >
                    Open All {allMauveTileTypes().length}
                  </button>
                </div>

                {poolPanelOpen && (
                  <>
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-black/30 border border-white/10">
                      {TILE_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setPoolColorTab(col)}
                          className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                            poolColorTab === col
                              ? 'bg-[#C82828] text-[#F5F0E1] font-bold'
                              : 'text-[#BCD6C6] hover:text-white'
                          }`}
                        >
                          {COLOR_LABEL[col]} (28)
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                      {allMauveTileTypes().filter((m) => m.color === poolColorTab).map((meta) => {
                        const start = state.initialTileCounts[meta.key] ?? 0;
                        const left = unseenCounts[meta.key] ?? 0;
                        const depleted = left === 0;
                        return (
                          <div
                            key={meta.key}
                            className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${
                              depleted
                                ? 'bg-neutral-800/80 border-neutral-700/60 text-neutral-500 opacity-45 grayscale'
                                : latestDiscardKey === meta.key
                                  ? 'bg-[#C82828]/18 border-[#C48A3F]/65 text-[#F5F0E1]'
                                  : 'bg-[#12392A] border-white/10 text-[#DCEBE2]'
                            }`}
                          >
                            <MauveTileView tile={meta} size="xs" showCode={false} />
                            <span className="font-mono text-xs tabular-nums font-bold">
                              {left}/{start}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </section>
          )}

          {/* Center discard area: fixed height, claim prompts and results overlay it */}
          <section className="relative shrink-0 min-h-[96px] sm:h-[268px] overflow-hidden rounded-2xl bg-[#0C2A1D]/78 border border-white/10 p-3 flex gap-4 text-left mm-center">
            {/* Fixed-slot pile flowing around the big latest discard in the middle; counts on the right */}
            <MauveDiscardPool
              records={
                state.centerDiscardPool
                  ? (discardView === 'player' ? state.discardHistory || [] : displayedCenterDiscards).filter((r) => r.tile.id !== featuredRecord?.tile.id)
                  : []
              }
              colorCode={!!state.colorCodeDiscardsByPlayer}
              view={discardView}
              seats={discardSeats}
              latestId={latestDiscardRecord?.tile.id ?? null}
              toggle={discardToggle}
              center={
                <div
                  className="w-20 h-[104px]"
                  data-latest-discard={featuredRecord || (state.phase === 'CLAIM_WINDOW' && state.pendingDiscard) ? '1' : undefined}
                  style={{
                    opacity:
                      (featuredRecord && flyingTileId === featuredRecord.tile.id) ||
                      (state.phase === 'CLAIM_WINDOW' && state.pendingDiscard && flyingTileId === state.pendingDiscard.tile.id)
                        ? 0
                        : 1,
                  }}
                >
                  {!featuredRecord && state.phase === 'CLAIM_WINDOW' && state.pendingDiscard && (
                    <MauveTileView tile={state.pendingDiscard.tile} size="xl" highlighted title="Discard up for claim" />
                  )}
                  {featuredRecord && (
                    <motion.div
                      layoutId={`pool-${featuredRecord.tile.id}`}
                      transition={{ duration: 0.45, ease: [0.22, 0.8, 0.3, 1] }}
                    >
                      <MauveTileView
                        tile={featuredRecord.tile}
                        size="xl"
                        role="latest"
                        playerColorIndex={
                          state.colorCodeDiscardsByPlayer ? featuredRecord.seatIndex : undefined
                        }
                        highlighted={!state.colorCodeDiscardsByPlayer}
                        title={`Latest discard: ${TILE_META_BY_KEY[featuredRecord.tile.key].label} — ${featuredRecord.playerName}`}
                      />
                    </motion.div>
                  )}
                </div>
              }
            />

          </section>

          {/* Player Workbench */}
          <section
            aria-label="Your Hand"
            className={`mm-hand relative shrink-0 rounded-2xl bg-[#0C2A1D]/92 border border-white/15 p-2 shadow-2xl space-y-1 ${viewer.locked ? 'ring-[3px] ring-[#4F80E8]' : ''}`}
          >
            {noticeText && (
              <div role="status" className="absolute left-1/2 -translate-x-1/2 -top-9 z-30 rounded-lg bg-[#0C2A1D] border border-amber-300/60 px-3 py-1 text-sm font-bold text-amber-300 shadow-xl whitespace-nowrap">
                {noticeText}
              </div>
            )}
            {state.phase === 'ROUND_OVER' && state.winBreakdown && (() => {
              const wb = state.winBreakdown!;
              const won = wb.winType !== 'wall_draw';
              const items: Array<{ label: string; points: number }> = [];
              if (won) {
                if (wb.setPoints) items.push({ label: 'Sets', points: wb.setPoints });
                if (wb.concealedBonus) items.push({ label: 'Concealed', points: wb.concealedBonus });
                if (wb.selfDrawBonus) items.push({ label: 'Self-draw', points: wb.selfDrawBonus });
                if (wb.lockedBonus) items.push({ label: 'Locked', points: wb.lockedBonus });
                for (const hb of wb.handBonuses ?? []) items.push({ label: hb.label, points: hb.points });
                if (wb.isJackpotWin) items.push({ label: 'Jackpot', points: wb.totalAwarded - items.reduce((n, i) => n + i.points, 0) });
                items.sort((x, y) => x.points - y.points);
              }
              // The result covers the finished hand (nothing else moves): winner and sets on the left, scoring on the right. Only the
              // scoring lines and the set rows scroll; the standings and the Deal button are pinned and can never be cut off.
              return (
                <div data-ro="1" data-tx={typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches ? 'round-end' : undefined} className="mm-overlay absolute inset-1 z-50 rounded-xl bg-[#14402F] border border-[#C48A3F]/60 p-3 shadow-2xl flex flex-row gap-4 text-left overflow-hidden">
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2">
                    <div className="shrink-0 text-lg font-bold text-[#F5F0E1] text-center">
                      {won ? (
                        <>
                          {wb.winnerName} wins
                          <span className="text-[#C48A3F]">
                            {' · '}
                            {wb.winType === 'self_draw' ? 'Self Drawn' : `Discarded by ${wb.dealtByPlayerName ?? 'another player'}`}
                          </span>
                        </>
                      ) : (
                        'NO WINNER'
                      )}
                    </div>
                    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col justify-center" style={{ scrollbarWidth: 'thin', scrollbarColor: '#2c5a44 transparent' }}>
                    {won && (
                      <div className="flex flex-wrap items-center justify-center gap-2 py-1">
                        {wb.sets.map((setItem, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-1 p-1.5 rounded-xl bg-[#14402F] border border-emerald-400/35"
                          >
                            {sortTilesAscending(setItem.tiles).map((t) => (
                              <MauveTileView key={t.id} tile={t} size="xs" locked showCode={false} />
                            ))}
                            <span className="ml-1 text-[11px] font-semibold text-[#F5F0E1]/85 whitespace-nowrap">
                              {terseSetLabel(setItem)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    </div>
                    <div className="shrink-0 flex flex-col items-center gap-2">
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      {sortedStandings.map((p, i) => (
                        <span
                          key={p.id}
                          className="px-2.5 py-1 rounded-lg bg-[#12392A] text-xs text-[#F5F0E1] whitespace-nowrap"
                        >
                          {i + 1}. {p.name}{' '}
                          <span className="font-mono tabular-nums font-semibold text-[#C48A3F]">{p.score}</span>
                        </span>
                      ))}
                    </div>
                    {state.playMode !== 'online' || viewer.id === state.hostPlayerId ? (
                      <button
                        type="button"
                        onClick={onNextRound}
                        className="min-h-[44px] px-6 py-2.5 shrink-0 whitespace-nowrap rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1] font-bold text-sm shadow-lg transition-colors"
                      >
                        Deal Round {state.roundNumber + 1}
                      </button>
                    ) : (
                      <p className="text-xs text-[#BCD6C6]">Waiting for host to deal next round...</p>
                    )}
                    </div>
                  </div>
                  {won && (
                    <div className="w-72 shrink-0 min-h-0 rounded-xl bg-[#14402F] border border-white/10 px-4 py-3 flex flex-col mm-score">
                      <div className="shrink-0 text-sm font-bold text-[#BCD6C6] mb-1.5">Scoring</div>
                      <ul className="flex-1 min-h-0 overflow-y-auto space-y-1 text-base text-[#F5F0E1] tabular-nums pr-1" style={{ scrollbarWidth: 'thin', scrollbarColor: '#2c5a44 transparent' }}>
                        {items.map((it, i) => (
                          <li key={i} className="flex items-baseline justify-between gap-3">
                            <span className="flex items-baseline gap-2">
                              <span className="text-[#C48A3F]">•</span>
                              {it.label}
                            </span>
                            <span className="font-bold">{it.points > 0 ? `+${it.points}` : it.points}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="shrink-0 mt-2 pt-2 border-t border-white/15 flex items-baseline justify-between text-lg font-bold text-[#C48A3F] tabular-nums">
                        <span>Total</span>
                        <span>{wb.totalAwarded} pts</span>
                      </div>
                      {(wb.payments ?? []).length > 0 && (
                        <div className="shrink-0 mt-1 text-xs text-[#BCD6C6]">
                          Paid by {(wb.payments ?? []).map((p) => `${p.playerName} ${p.amount}`).join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
            {isPrivacyLocked && (
              <div className="absolute inset-0 z-20 rounded-2xl bg-[#0C2A1D] border border-[#C48A3F]/45 flex flex-col items-center justify-center p-6 text-center gap-3">
                <p className="text-xs text-[#BCD6C6]">Pass &amp; Play Privacy Shield</p>
                <h3 className="text-2xl font-bold text-[#F5F0E1]">
                  Hand device to {viewer.name}
                </h3>
                <button
                  type="button"
                  onClick={onUnlockPrivacy}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1] font-bold text-sm inline-flex items-center gap-2 shadow-lg"
                >
                  <Eye className="w-4 h-4" />
                  <span>Tap to Reveal Hand</span>
                </button>
              </div>
            )}

            {!state.centerDiscardPool && (
              <div className="pb-2.5 border-b border-white/10 h-[88px] overflow-hidden">
                <div className="text-[11px] text-[#8DB8A2] mb-1.5">Your Discards</div>
                <div className="flex flex-wrap items-end gap-1.5">
                  {viewer.discards.map((tile, idx) => {
                    const isTableLatest = latestDiscardTileId === tile.id;
                    const isOwnLatest = idx === viewer.discards.length - 1;
                    return (
                      <MauveTileView
                        key={tile.id}
                        tile={tile}
                        size={isTableLatest ? 'xs' : 'dict'}
                    role={isTableLatest ? 'latest' : 'discard'}
                        showCode={false}
                        playerColorIndex={state.colorCodeDiscardsByPlayer ? viewer.seatIndex : undefined}
                        highlighted={
                          isTableLatest || (isOwnLatest && !state.colorCodeDiscardsByPlayer)
                        }
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* Top label bar: who you are, Lock hand, the turn controls (always there, grayed out when unusable), win / expose buttons, hand tools */}
            <div className="flex flex-col gap-1.5 mm-hand-head" data-collapsed={handCollapsed ? '1' : undefined}>
              <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-sm font-semibold text-[#F5F0E1] inline-flex items-center gap-1.5 w-[236px] shrink-0">
                  {state.colorCodeDiscardsByPlayer && (
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${getSeatColor(viewer.seatIndex).swatchClass}`}
                      aria-hidden="true"
                    />
                  )}
                  {identityOf(viewer.id, true) && <IdentityBadge identity={identityOf(viewer.id, true)} size={idSettings.badgeSize} dealerChip={idSettings.showDealerChip} />}
                  <span className="truncate flex-1 min-w-0">{viewer.name}</span>
                  <span className="font-mono tabular-nums font-extrabold text-2xl text-[#C48A3F] ml-1 whitespace-nowrap min-w-[92px] text-right shrink-0">
                    {viewer.score} pts
                  </span>
                </span>

                <div className="relative shrink-0 mm-lockwrap">
                {lockConfirm && (
                  <span role="alertdialog" className="absolute left-0 top-full mt-1 z-40 w-72 rounded-lg bg-[#0C2A1D] border border-[#C48A3F]/60 p-2.5 text-xs font-bold text-[#F5F0E1] shadow-xl">
                    <span className="block mb-2">You can only win by drawing the tile yourself. Lock anyway?</span>
                    <span className="flex gap-2">
                      <button type="button" onClick={() => handleDiscard(true)} className="px-3 py-1.5 rounded-lg bg-[#1D428A] border border-[#6E8FD6] text-[#F5F0E1]">Lock</button>
                      <button type="button" onClick={() => setLockConfirm(null)} className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/20 text-[#F5F0E1]">Cancel</button>
                    </span>
                  </span>
                )}
                {lockNote && !lockConfirm && (
                  <span role="status" className="absolute left-0 top-full mt-1 z-30 w-72 rounded-lg bg-[#0C2A1D] border border-[#6E8FD6]/60 p-2 text-xs font-bold text-[#DCEBE2] shadow-xl">
                    {lockNote}
                  </span>
                )}
                {!viewer.locked && lockMessage && (
                  <span role="status" className="absolute left-0 top-full mt-1 z-30 w-72 rounded-lg bg-[#0C2A1D] border border-[#C48A3F]/50 p-2 text-xs font-bold text-[#C48A3F] shadow-xl">
                    {lockMessage}
                  </span>
                )}
                  <button
                    type="button"
                    aria-pressed={viewer.locked || lockOnDiscard}
                    disabled={viewer.locked}
                    onClick={() => {
                      if (viewer.locked) return;
                      if (lockOnDiscard) {
                        setLockOnDiscard(false);
                        setLockMessage(null);
                        return;
                      }
                      if (!isMyDiscardTurn) {
                        setLockMessage("Can't lock now: you can lock when you are about to discard.");
                        return;
                      }
                      if (lockableIds.length === 0) {
                        setLockMessage(aids.handCheck ? explainLock(viewer.concealedHand, viewer.exposedMelds, vRule) : "Can't lock: your hand is not one tile from winning.");
                        return;
                      }
                      setLockMessage(null);
                      setLockOnDiscard(true);
                    }}
                    title={lockOnDiscard ? (selectedCanLock ? 'Locking when you discard (+1 if you win)' : 'Select a tile that can lock') : isMyDiscardTurn && lockableIds.length > 0 ? `${lockableIds.length} tile${lockableIds.length === 1 ? '' : 's'} can lock. A locked hand cannot change; winning locked is worth +1.` : 'Lock your hand while you wait for one tile. A locked hand cannot change; winning locked is worth +1.'}
                    className={`min-h-[36px] w-[132px] px-2 py-2 rounded-xl border text-sm font-bold transition-colors whitespace-nowrap overflow-hidden text-ellipsis ${activeDeckGame()?.variant === 'hk' ? 'invisible pointer-events-none' : ''} ${
                      viewer.locked
                        ? 'bg-[#1D428A] border-[#6E8FD6] text-[#F5F0E1] cursor-default'
                        : lockOnDiscard
                          ? 'bg-[#1D428A] border-[#6E8FD6] text-[#F5F0E1]'
                          : 'bg-transparent border-[#1D428A]/60 text-sky-200 hover:bg-[#1D428A]/10'
                    }`}
                  >
                    {viewer.locked ? 'Locked' : lockOnDiscard ? (selectedCanLock ? 'Locking now' : 'Pick a tile') : 'Lock hand'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setHandCollapsed((v) => !v)}
                  aria-expanded={!handCollapsed}
                  title={handCollapsed ? 'Show your sorting and hand tools' : 'Hide your sorting and hand tools'}
                  className="mm-t3toggle hidden"
                >
                  {handCollapsed ? '\u25BE Show hand tools' : '\u25B4 Hide hand tools'}
                </button>
              </div>

              {/* Turn controls: fixed places, grayed out when not usable */}
              <div className="flex items-center justify-center gap-3 shrink-0 justify-self-center">
                {/* One button for both steps: Draw on the draw step, Discard after. A click right after drawing is ignored, so a fast double click can't discard. */}
                <button
                  type="button"
                  disabled={isMyDrawTurn ? isPrivacyLocked || drawPaused : !isMyDiscardTurn || (!lockedForcedId && !discardId)}
                  onClick={() => {
                    if (isMyDrawTurn) {
                      stepLockUntil.current = Date.now() + 800;
                      onDrawTile();
                    } else {
                      handleDiscard(false);
                    }
                  }}
                  className={`min-h-[36px] w-[236px] px-3 py-2 rounded-xl font-bold text-sm whitespace-nowrap overflow-hidden text-ellipsis transition-colors ${
                    (isMyDrawTurn && !isPrivacyLocked && !drawPaused) || (isMyDiscardTurn && (lockedForcedId || discardId))
                      ? 'bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1]'
                      : 'bg-white/10 text-white/35 cursor-not-allowed'
                  }`}
                >
                  {isMyDrawTurn
                    ? `Draw Tile (${state.wallCount} left)`
                    : !isMyDiscardTurn
                      ? 'Discard'
                      : viewer.locked
                        ? 'Locked: discard the drawn tile'
                        : willLockNow
                          ? 'Discard & Lock Hand'
                          : discardId && discardId === newTile?.id
                            ? 'Discard New Tile'
                            : discardId
                              ? 'Discard Selected Tile'
                              : 'Tap a Tile to Discard'}
                </button>
              </div>

              <div className="justify-self-end h-[40px] flex items-center gap-3">
                <span
                  className={`w-14 text-right text-2xl font-extrabold tabular-nums ${
                    (isMyDrawTurn || isMyDiscardTurn) && clockSecondsLeft !== null
                      ? clockSecondsLeft <= 3
                        ? 'text-[#E04848]'
                        : 'text-[#C48A3F]'
                      : 'text-transparent'
                  }`}
                  title={isMyDrawTurn ? 'Time left to draw' : 'Time left to discard'}
                >
                  {(isMyDrawTurn || isMyDiscardTurn) && clockSecondsLeft !== null ? `${clockSecondsLeft}s` : '00s'}
                </span>
                <div className="w-[200px] h-[40px] flex items-center">
                {isMyDiscardTurn && partition && partition.meetsThreshold && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeclareWin();
                    }}
                    className="min-h-[40px] w-full px-3 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#07221A] font-bold text-sm inline-flex items-center gap-2 shadow-lg transition-colors"
                  >
                    <Trophy className="w-4 h-4" />
                    <span className="truncate">Declare Win ({partition.totalSetPoints} pts)!</span>
                  </button>
                )}

              </div>
              </div>
              </div>
              <div className="flex items-center gap-2 min-h-[30px]">
              <div className="flex items-center gap-1.5 flex-1 min-w-0 flex-wrap justify-between">
                <button
                  type="button"
                  disabled={!selectedTileId}
                  onClick={() => moveSelectedTile(-1)}
                  aria-label="Move tile left"
                  className="min-h-[30px] min-w-[30px] px-2 rounded-lg bg-[#12392A] hover:bg-[#1B5238] disabled:opacity-35 border border-white/10 text-[#F5F0E1] inline-flex items-center justify-center transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!selectedTileId}
                  onClick={() => moveSelectedTile(1)}
                  aria-label="Move tile right"
                  className="min-h-[30px] min-w-[30px] px-2 rounded-lg bg-[#12392A] hover:bg-[#1B5238] disabled:opacity-35 border border-white/10 text-[#F5F0E1] inline-flex items-center justify-center transition-colors"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
                <div
                  role="group"
                  aria-label="Sort priority order (drag to reorder or click to swap to 1st)"
                  title="Click a button to swap it to 1st priority, or drag buttons horizontally to set sort priority. Live-sorts with minimal loose tiles unless moved manually."
                  className={`inline-flex items-center gap-1 p-1 rounded-xl border transition-colors ${
                    autoSortActive
                      ? 'bg-[#0C2A1D]/95 border-[#C48A3F]/45'
                      : 'bg-[#0C2A1D]/75 border-white/10'
                  }`}
                >
                  {sortOrder.map((axis, idx) => {
                    const deckG = activeDeckGame();
                    const meta =
                      deckG?.variant === 'hk'
                        ? axis === 'color' ? { ...SORT_AXIS_META.color, label: 'Suit', desc: 'Group by suit (Characters, Dots, Bamboo, then winds and dragons)' }
                          : axis === 'count' ? { ...SORT_AXIS_META.count, desc: 'Group by number (1 to 9)' }
                            : { ...SORT_AXIS_META.shape, label: 'Honors', desc: 'Honors in order' }
                      : deckG && axis === 'count' && !deckG.cfg.props.includes('count')
                        ? { ...SORT_AXIS_META.count, label: 'Fill', desc: 'Group by fill' }
                        : deckG && axis === 'color'
                          ? { ...SORT_AXIS_META.color, desc: 'Group by color' }
                          : deckG && axis === 'shape'
                            ? { ...SORT_AXIS_META.shape, desc: 'Group by shape' }
                            : SORT_AXIS_META[axis];
                    const Icon = meta.Icon;
                    const isPrimary = idx === 0;
                    const isDragged = sortDrag?.active && sortDrag.axis === axis;
                    const dragDx = isDragged ? sortDrag.currentX - sortDrag.startX : 0;
                    const isDropTarget =
                      Boolean(sortDrag?.active) &&
                      sortDrag?.targetIndex === idx &&
                      sortDrag?.originIndex !== idx;

                    return (
                      <motion.button
                        key={axis}
                        ref={(el) => {
                          sortBtnRefs.current[axis] = el;
                        }}
                        layout
                        transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                        type="button"
                        onPointerDown={(e) => handleSortPointerDown(e, axis, idx)}
                        onPointerMove={handleSortPointerMove}
                        onPointerUp={finishSortPointer}
                        onPointerCancel={finishSortPointer}
                        onClick={(e) => {
                          // Keyboard Enter/Space only (pointer clicks handled in onPointerUp)
                          if (e.detail === 0) handleSortButtonActivate(axis);
                        }}
                        style={{
                          x: isDragged ? dragDx : 0,
                          scale: isDragged ? 1.05 : 1,
                          zIndex: isDragged ? 30 : isPrimary ? 2 : 1,
                        }}
                        title={`${idx + 1}. ${meta.desc}${
                          isPrimary
                            ? autoSortActive
                              ? ' · Live 1st priority'
                              : ' · Click to re-enable live sort'
                            : ' · Click to swap with 1st or drag to reorder'
                        }`}
                        className={`touch-none select-none min-h-[34px] px-2.5 sm:px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-grab active:cursor-grabbing transition-colors ${
                          isPrimary && autoSortActive
                            ? 'bg-[#C82828] text-[#F5F0E1] border-[#C48A3F] font-semibold shadow-sm'
                            : isPrimary
                              ? 'bg-[#17452F] hover:bg-[#1B5238] text-[#F5F0E1] border-[#6E8FD6]/60 font-semibold'
                              : 'bg-[#12392A] hover:bg-[#1B5238] text-[#DCEBE2] border-white/10 font-semibold'
                        } ${isDropTarget ? 'ring-2 ring-[#C48A3F]' : ''}`}
                      >
                        <span
                          className={`font-mono text-[10px] leading-none ${
                            isPrimary && autoSortActive ? 'text-[#F5F0E1]/75' : 'text-[#8DB8A2]'
                          }`}
                        >
                          {idx + 1}.
                        </span>
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isPrimary && autoSortActive ? 'text-[#F5F0E1]' : 'text-[#C48A3F]'
                          }`}
                        />
                        <span>{meta.label}</span>
                      </motion.button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={viewerBreaks.length === 0}
                  onClick={handleClearSpaces}
                  className="min-h-[30px] w-[104px] px-2.5 rounded-lg bg-[#12392A] hover:bg-[#1B5238] disabled:opacity-35 disabled:cursor-not-allowed border border-white/10 text-xs text-[#BCD6C6] whitespace-nowrap transition-colors"
                >
                  Clear Spaces
                </button>
                <button
                  type="button"
                  onClick={handleSpecialsRight}
                  aria-pressed={specialsRight}
                  title="On: special tiles (Clover, Moon, Sun) stay at the right end of the hand. Off: they sort like any other tile. It does not change the sort buttons."
                  className={`min-h-[30px] px-2.5 rounded-lg border text-xs font-bold whitespace-nowrap transition-colors ${specialsRight ? 'bg-[#C48A3F] border-[#C48A3F] text-[#1C1C1C]' : 'bg-[#12392A] hover:bg-[#1B5238] border-white/10 text-[#EAF3EC]'}`}
                >
                  Specials right
                </button>
                <span className="relative inline-flex">
                {organizeNote && <span className="absolute left-0 top-full mt-0.5 z-30 text-[10px] text-[#BCD6C6] whitespace-nowrap bg-[#0C2A1D]/95 rounded px-1">{organizeNote}</span>}
                <button
                  type="button"
                  onClick={handleOrganizeHand}
                  title="Arrange the hand into sets that can still make a winning hand. Click again for the next arrangement."
                  className="min-h-[30px] px-2.5 rounded-lg border text-xs font-bold whitespace-nowrap transition-colors bg-[#12392A] hover:bg-[#1B5238] border-white/10 text-[#EAF3EC]"
                >
                  Organize hand
                </button>
                </span>
                <button
                  type="button"
                  onClick={handleShuffleHand}
                  aria-label="Randomize rack"
                  title="Randomize tiles"
                  className="min-h-[30px] min-w-[30px] px-2 rounded-lg bg-[#12392A] hover:bg-[#1B5238] border border-white/10 text-[#EAF3EC] inline-flex items-center justify-center transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
              </div>
              </div>
            </div>

            <div ref={bodyRef} className="mm-fit flex gap-3 items-start" style={{ minHeight: 'var(--bodyh, 190px)' }}>
            {/* Your exposed sets: a column on the left, first row level with the top of the hand */}
            <div className="mm-exp shrink-0 flex flex-col gap-1.5 overflow-hidden" style={{ width: 'var(--expw, 150px)', height: 'var(--bodyh, 190px)', paddingTop: 'var(--exptop, 28px)' }}>
              {viewer.exposedMelds.map((meld) => (
                <div
                  key={meld.id}
                  title={meld.label}
                  className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-emerald-950/65 border border-emerald-400/30 w-fit max-w-full overflow-hidden [&>*]:shrink-0 [&>span]:shrink [&>span]:min-w-0 [&>span]:truncate"
                >
                  {sortTilesAscending(meld.tiles).map((t) => (
                    <MauveTileView key={t.id} tile={t} size="xs" role="playerExposed" locked showCode={false} />
                  ))}
                  {(aids.setLabels || meld.points !== 0) && (
                    <span className="text-[11px] font-mono text-emerald-300 ml-1 whitespace-nowrap">
                      {aids.setLabels ? meld.label : ''}
                      {aids.setLabels && meld.points !== 0 ? ' ' : ''}
                      {meld.points !== 0 ? `+${meld.points}pt` : ''}
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="flex-1 min-w-0">
            {/* Concealed Tile Rack */}
            <div className="relative">
              {dragHint && (
                <div className="absolute top-0 left-0 right-0 text-center text-[11px] font-medium text-[#C48A3F]">
                  {dragHint}
                </div>
              )}

              <div className="flex items-end justify-start sm:justify-center gap-1 sm:gap-2 pt-5 pb-0 px-1 mm-rack">
                {(() => {
                  const elements: React.ReactNode[] = [];
                  let i = 0;

                  while (i < restLen) {
                    const grp = helperEnabled ? rackGroupByStartIdx.get(i) : undefined;
                    if (grp && i + grp.tiles.length <= restLen) {
                      const hasSpaceBefore = viewerBreakSet.has(i);
                      elements.push(
                        <div
                          key={`grp_${grp.setKind}_${i}`}
                          className={`flex flex-col items-center gap-1 shrink-0 ${
                            hasSpaceBefore ? 'ml-4 sm:ml-7' : ''
                          }`}
                        >
                          <span
                            className={`text-[10px] font-mono font-semibold tracking-wide leading-none whitespace-nowrap ${
                              grp.isComplete ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            {grp.label}
                          </span>
                          <div className="flex items-center gap-1 sm:gap-1.5">
                            {grp.tiles.map((tile, off) => {
                              const realIdx = i + off;
                              const isSelected = effectiveSelectedId === tile.id;
                              const isClaimSuggested = suggestedClaimTileIds.has(tile.id);
                              const isDragging = dragState?.tileId === tile.id;
                              const dx = isDragging ? dragState.currentX - dragState.startX : 0;

                              return (
                                <motion.div
                                  key={tile.id}
                                  layoutId={tile.id}
                                  layout="position"
                                  transition={RACK_LAYOUT_TRANSITION}
                                  data-slot={`${viewer.id}:${realIdx}`}
                                  onPointerDown={(e) => handleTilePointerDown(e, tile.id, realIdx)}
                                  onPointerMove={handleTilePointerMove}
                                  onPointerUp={() => finishTilePointer(tile.id)}
                                  onPointerCancel={() => finishTilePointer(tile.id, true)}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    toggleMark(tile.id);
                                  }}
                                  style={{ ...(isDragging ? { x: dx, zIndex: 20 } : {}), ...markStyle(tile.id) }}
                                  className={`relative touch-none select-none shrink-0 transition-[translate] duration-200 ${
                                    isClaimSuggested && !isDragging
                                      ? '-translate-y-3.5 z-10'
                                      : ''
                                  }`}
                                >
                                  <MauveTileView
                                    tile={tile}
                                    size="rack"
                                    role="playerHand"
                                    selected={isSelected}
                                    locked={grp.isComplete && !isSelected}
                                    pairHint={!grp.isComplete && !isSelected}
                                    highlighted={isClaimSuggested && !isSelected}
                                    className="cursor-grab active:cursor-grabbing"
                                  />
                                  {markBadge(tile.id)}
                                </motion.div>
                              );
                            })}
                            {!grp.isComplete &&
                              grp.neededKeys.slice(0, 1).map((neededKey) => (
                                <MauveMissingTileHint
                                  key={`need_${neededKey}`}
                                  tileKey={neededKey}
                                  remaining={unseenCounts[neededKey] ?? 0}
                                />
                              ))}
                          </div>
                        </div>
                      );
                      i += grp.tiles.length;
                      continue;
                    }

                    const tile = viewer.concealedHand[i];
                    const realIdx = i;
                    const isSelected = effectiveSelectedId === tile.id;
                    const isClaimSuggested = suggestedClaimTileIds.has(tile.id);
                    const isDragging = dragState?.tileId === tile.id;
                    const dx = isDragging ? dragState.currentX - dragState.startX : 0;
                    const hasSpaceBefore = viewerBreakSet.has(realIdx);

                    elements.push(
                      <motion.div
                        key={tile.id}
                        layoutId={tile.id}
                        layout="position"
                        transition={RACK_LAYOUT_TRANSITION}
                        data-slot={`${viewer.id}:${realIdx}`}
                        onPointerDown={(e) => handleTilePointerDown(e, tile.id, realIdx)}
                        onPointerMove={handleTilePointerMove}
                        onPointerUp={() => finishTilePointer(tile.id)}
                        onPointerCancel={() => finishTilePointer(tile.id, true)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          toggleMark(tile.id);
                        }}
                        style={{ ...(isDragging ? { x: dx, zIndex: 20 } : roomFor(realIdx)), ...markStyle(tile.id) }}
                        className={`relative touch-none select-none shrink-0 transition-[translate] duration-200 ${
                          hasSpaceBefore ? 'ml-4 sm:ml-7' : ''
                        } ${
                          isClaimSuggested && !isDragging
                            ? '-translate-y-3.5 z-10'
                            : ''
                        }`}
                      >
                        <MauveTileView
                          tile={tile}
                          size="rack"
                          role="playerHand"
                          selected={isSelected}
                          highlighted={isClaimSuggested && !isSelected}
                          className="cursor-grab active:cursor-grabbing"
                        />
                        {markBadge(tile.id)}
                        {needsUnder(tile.id)}
                      </motion.div>
                    );
                    i++;
                  }

                  if (newTile) {
                    const isSelected = effectiveSelectedId === newTile.id;
                    const isDragging = handGroups && dragState?.tileId === newTile.id;
                    elements.push(
                      <motion.div
                        key={newTile.id}
                        layoutId={newTile.id}
                        layout="position"
                        transition={RACK_LAYOUT_TRANSITION}
                        data-slot={`${viewer.id}:new`}
                        {...(handGroups ? {
                          onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => handleTilePointerDown(e, newTile.id, restLen),
                          onPointerMove: handleTilePointerMove,
                          onPointerUp: () => finishTilePointer(newTile.id),
                          onPointerCancel: () => finishTilePointer(newTile.id, true),
                        } : {
                          onClick: () => {
                            soundFX.playTileClack(1);
                            if (!clickedRaised(newTile.id) && !doubleClicked(newTile.id)) setSelectedTileId(newTile.id);
                          },
                        })}
                        title="Newly drawn tile"
                        onContextMenu={(e) => {
                          e.preventDefault();
                          toggleMark(newTile.id);
                        }}
                        style={{ ...(isDragging ? { x: dragState.currentX - dragState.startX, zIndex: 20 } : roomFor(restLen)), ...markStyle(newTile.id) }}
                        className="relative mauve-new-tile touch-none select-none shrink-0 ml-6 sm:ml-12 mr-1 origin-bottom scale-110 cursor-pointer"
                      >
                        <MauveTileView
                          tile={newTile}
                          size="rack"
                          role="drawn"
                          selected={isSelected}
                          className="cursor-pointer"
                        />
                        {markBadge(newTile.id)}
                      </motion.div>
                    );
                  }

                  // Keep the new tile's place reserved so drawing never shifts the tiles (or groups) already in the hand.
                  if (!newTile && handGroups && viewer.concealedHand.length % 3 === 2) {
                    // The new tile was moved in between the others: only its distance from them is left.
                    elements.push(<div key="new-tile-moved" data-moved-gap="1" aria-hidden className="shrink-0" style={{ width: `calc(52px - var(--t3gap, 6px))` }} />);
                  } else if (!newTile && viewer.concealedHand.length > 0) {
                    elements.push(
                      <div
                        key="new-tile-reserve"
                        aria-hidden
                        className="invisible pointer-events-none shrink-0 ml-6 sm:ml-12 mr-1 scale-110"
                      >
                        <MauveTileView tile={viewer.concealedHand[0]} size="rack" role="drawn" showCode={false} />
                      </div>
                    );
                  }

                  return elements;
                })()}
              </div>

              {(draftIds.length === 2 || markAnalysis) && (
                <div className="absolute bottom-full right-0 mb-2 z-40 max-h-[60vh] overflow-y-auto">
                  {draftIds.length === 2 ? (
                    <MarkPicker
                      options={draftOptions}
                      chosenKey={draftOptions[0]?.key ?? null}
                      onPick={(key) => commitDraft(key)}
                    />
                  ) : (
                    markAnalysis && (
                      <MarkSummary analysis={markAnalysis} minPoints={state.ruleConfig.minWinPoints} />
                    )
                  )}
                </div>
              )}
            </div>

            {/* Play aids: switch on/off while playing */}
            <div className="mm-aids relative flex flex-col gap-1 min-w-0 pt-2">
              <div className="flex items-center gap-2 h-[52px] overflow-visible">
            {state.phase === 'CLAIM_WINDOW' && state.pendingDiscard && (
              <div className="w-full flex flex-row items-center gap-2">
                <div className="flex items-center gap-2">
                  {claimSecondsLeft > 0 && (
                    <div className="text-left" title="Claim window">
                      <div className="text-base font-mono tabular-nums font-bold text-[#C48A3F]">
                        {claimSecondsLeft}s
                      </div>
                    </div>
                  )}
                </div>

                {!isPrivacyLocked && (claimOptions.canWin || claimOptions.melds.length > 0) ? (
                  <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                      {claimOptions.canWin && (
                        <button
                          type="button"
                          onMouseEnter={() =>
                            claimOptions.winClaimConcealedIds.length > 0 &&
                            setHoveredClaimIds(claimOptions.winClaimConcealedIds)
                          }
                          onMouseLeave={() => setHoveredClaimIds(null)}
                          onFocus={() =>
                            claimOptions.winClaimConcealedIds.length > 0 &&
                            setHoveredClaimIds(claimOptions.winClaimConcealedIds)
                          }
                          onBlur={() => setHoveredClaimIds(null)}
                          onClick={() => {
                            onClaimWin();
                          }}
                          className="min-h-[40px] px-4 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-[#07221A] font-bold text-sm inline-flex items-center gap-2 shadow-lg transition-colors"
                        >
                          <Trophy className="w-4 h-4" />
                          <span>
                            {claimOptions.isJackpotWin
                              ? `Jackpot! Claim to Win (${claimOptions.winPoints} pts)!`
                              : `Claim to Win (${claimOptions.winPoints} pts)!`}
                          </span>
                        </button>
                      )}

                      {claimOptions.melds.map((opt) => (
                        <button
                          key={`${opt.setKind}:${opt.usedConcealedIds.join(',')}`}
                          type="button"
                          onMouseEnter={() => setHoveredClaimIds(opt.usedConcealedIds)}
                          onMouseLeave={() => setHoveredClaimIds(null)}
                          onFocus={() => setHoveredClaimIds(opt.usedConcealedIds)}
                          onBlur={() => setHoveredClaimIds(null)}
                          onClick={() => {
                            soundFX.playClaimAlert();
                            onClaimMeld(opt.setKind, opt.usedConcealedIds);
                          }}
                          title={claimWarn(opt)?.text}
                          className="h-[44px] px-3 py-1 rounded-xl bg-[#C82828] hover:bg-[#DB3A3A] text-[#F5F0E1] font-bold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors"
                        >
                          <span className="flex items-center gap-0.5">
                            {sortTilesAscending(opt.tiles).map((t) => (
                              <MauveTileView key={t.id} tile={t} size="xs" showCode={false} />
                            ))}
                          </span>
                          <span>
                            {opt.label}{opt.points !== 0 ? ` (+${opt.points}pt)` : ''}
                            {(() => {
                              const cw = claimWarn(opt);
                              return cw ? (
                                <span className={`inline ml-1 text-[10px] font-semibold whitespace-nowrap ${cw.bad ? 'text-[#FFD2D2]' : 'text-[#FFE3A3]'}`}>{cw.text}</span>
                              ) : null;
                            })()}
                          </span>
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={onPassClaim}
                        className="min-h-[40px] px-4 py-1.5 rounded-xl bg-white/10 hover:bg-white/18 text-[#F5F0E1] text-xs sm:text-sm font-bold transition-colors"
                      >
                        Pass
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#8DB8A2]">Checking table for claims...</p>
                )}
              </div>
            )}

                {exposeOptions.map((o) => (
                  <button
                    key={o.tiles.map((t) => t.id).join(',')}
                    type="button"
                    onClick={() => {
                      soundFX.playTileClack(1.1);
                      onExposeSet?.(o.tiles.map((t) => t.id));
                    }}
                    title="Expose this set from your hand, then draw a replacement tile."
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#C48A3F] hover:bg-[#D69C50] text-[#1C1C1C] font-bold text-sm transition-colors"
                  >
                    Expose {o.label} (+{o.points})
                  </button>
                ))}

                {kongOption && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playTileClack(1.1);
                      onAddKong();
                    }}
                    title={`Add the 4th tile to your Triple${kongPoints ? `: +${kongPoints} ${kongPoints === 1 ? 'point' : 'points'}` : ''}, then draw a replacement tile.`}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#C48A3F] hover:bg-[#D69C50] text-[#1C1C1C] font-bold text-sm transition-colors"
                  >
                    Add 4th tile{kongPoints ? ` (+${kongPoints})` : ''}
                  </button>
                )}

              </div>

              {typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode') && (
                <div data-no-apptext className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const safe = (_k: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v instanceof Map ? Object.fromEntries(v) : v instanceof Set ? [...v] : typeof v === 'function' ? undefined : v);
                      const { wall, ...rest } = state as unknown as Record<string, unknown>;
                      const dump = {
                        copiedAt: new Date().toISOString(),
                        viewerId: viewer.id,
                        deck: activeDeckGame()?.name ?? 'built-in',
                        wallCount: Array.isArray(wall) ? wall.length : wall,
                        state: rest,
                        ui: { selectedTileId, markGroups, draftIds, handCheck, claimOptions, lockableIds },
                      };
                      let text = '';
                      try {
                        text = JSON.stringify(dump, safe, 1);
                      } catch (e) {
                        text = `Could not serialize: ${String(e)}`;
                      }
                      const done = (ok: boolean) => {
                        setStateCopied(ok ? 'Copied' : 'Copy failed');
                        window.dispatchEvent(new CustomEvent('chroma:state-copied', { detail: ok ? 'Copied' : 'Copy failed' }));
                        setTimeout(() => setStateCopied(''), 2500);
                      };
                      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
                      else {
                        const ta = document.createElement('textarea');
                        ta.value = text;
                        document.body.appendChild(ta);
                        ta.select();
                        done(document.execCommand('copy'));
                        ta.remove();
                      }
                    }}
                    data-copy-state-btn
                    className={`px-2 py-0.5 rounded-full text-[10px] border border-[#5cc9ff] text-[#5cc9ff] ${devVals.chkUiGameStateCopy === true ? '' : 'hidden'}`}
                  >
                    Copy game state
                  </button>
                  {stateCopied && <span className="text-[10px] text-[#BCD6C6]">{stateCopied}</span>}
                </div>
              )}
              {aids.handCheck && <HandCheckStrip compact={1} result={handCheck} unseen={unseenCounts} totals={state.initialTileCounts} />}
              {isMyDiscardTurn && keepWarning && <div className="text-[11px] font-semibold text-[#ff8a8a]">{keepWarning}</div>}
              {markWarnings.map((w) => (
                <div key={w} className="text-[11px] font-semibold text-[#ff8a8a]">
                  {w}
                </div>
              ))}
            </div>
            </div>

            {/* The hand types that can still be won: a tab on the right edge of the screen that slides over the game */}
            <HandTypesTab items={typesLeft} width={typesPx} setWidth={setTypesPx} />
            </div>
          </section>
          </div>
        </div>

        {/* Desktop Docked Set Guide & 84-Tile Pool Counts (xl+) */}
        {pinGuide && (
          <aside
            aria-label="Set guide and tile pool"
            className="hidden xl:flex xl:w-80 shrink-0 flex-col rounded-2xl bg-[#0C2A1D]/92 border border-white/12 p-4 space-y-3.5 self-start sticky top-16 max-h-[calc(100vh-5rem)] overflow-y-auto"
          >
            <div className="border-b border-white/10 pb-2">
              <div className="text-base font-semibold text-[#F5F0E1]">Set scoring guide</div>
              <div className="text-xs text-[#BCD6C6] mt-0.5 tabular-nums">
                {handSetsLabel(state.ruleConfig.targetTiles)} · {state.ruleConfig.minWinPoints}+ pts
                to win
              </div>
            </div>

            {isDeckMode() && <DeckGuide minPts={state.ruleConfig.minWinPoints} />}
            <div className={isDeckMode() ? 'hidden' : 'contents'}>
            <div className="space-y-2">
              {SET_RULE_ORDER.map((kind) => {
                const rule = SET_RULES[kind];
                const pts = getSetRulePoints(kind, state.ruleConfig);
                const sample = SET_SAMPLE_KEYS[kind].map((k) => TILE_META_BY_KEY[k]);
                const odds = getSingleSetProbability(kind, state.ruleConfig.copiesPerTile, state.ruleConfig.specialCopiesPerTile);
                const isExpanded = expandedGuideKind === kind;
                const examples = SET_EXAMPLE_COMBOS[kind];
                const isAllDiffOff =
                  kind === 'set_0same' && !state.ruleConfig.allDifferentCountsPoints;
                const scopeLabel = isAllDiffOff
                  ? 'Disabled'
                  : rule.claimScope === 'any_pong'
                    ? 'Any claim'
                    : kind === 'set_0same' && !state.ruleConfig.allDifferentNextPlayerOnly
                      ? 'Any player'
                      : 'Next player';
                return (
                  <div
                    key={rule.kind}
                    className={`rounded-xl bg-[#12392A] border transition-colors ${
                      isExpanded ? 'border-[#C48A3F]/55' : 'border-white/10 hover:border-white/20'
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedGuideKind((cur) => (cur === kind ? null : kind))}
                      className="w-full p-2.5 space-y-1.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F5F0E1] inline-flex items-center gap-1">
                          <span>{rule.label}</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-[#8DB8A2] transition-transform ${
                              isExpanded ? 'rotate-180 text-[#C48A3F]' : ''
                            }`}
                          />
                        </span>
                        <span className="font-mono tabular-nums text-xs font-bold text-[#C48A3F]">
                          {isAllDiffOff ? 'Off' : pts > 0 ? `${pts} ${pts === 1 ? 'pt' : 'pts'}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {sample.map((t, idx) => (
                            <MauveTileView key={idx} tile={t} size="dict" showCode={false} />
                          ))}
                        </div>
                        <span className="text-[11px] text-[#B0D0BE] text-right leading-tight">
                          {scopeLabel}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#BCD6C6]">
                        3 random tiles: 1 in {Math.round(odds.oneIn).toLocaleString()} ({odds.percentText})
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-2.5 pb-2.5 pt-2 border-t border-white/10 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#C48A3F]">
                          5 Example Combinations
                        </div>
                        <div className="space-y-1.5">
                          {examples.map((combo, cIdx) => (
                            <div
                              key={cIdx}
                              className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#0C2A1D]/90 border border-white/8"
                            >
                              <span className="text-[10px] font-mono text-[#7FAA94] w-3">
                                {cIdx + 1}.
                              </span>
                              <div className="flex items-center gap-1">
                                {combo.map((key, tIdx) => (
                                  <MauveTileView
                                    key={tIdx}
                                    tile={TILE_META_BY_KEY[key]}
                                    size="dict"
                                    showCode={false}
                                  />
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Point Guide (Lowest to Highest with Probabilities & 3 Full Winning Hand Examples) */}
            <div className="rounded-xl bg-[#12392A]/85 border border-white/10 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#C48A3F]">Bonus Point Guide</div>
                <span className="text-[10px] text-[#8DB8A2]">Tap for 3 hands</span>
              </div>
              <ul className="space-y-1.5 text-[11px] text-[#D0E4D8] leading-snug">
                {MAUVE_HAND_BONUS_RULES.map((b) => {
                  const odds = getHandBonusProbability(b.id);
                  const isBonusExpanded = expandedBonusId === b.id;
                  const examples = isBonusExpanded
                    ? getBonusExampleHands(b.id, state.ruleConfig.targetTiles)
                    : [];
                  return (
                    <li
                      key={b.id}
                      className={`rounded-lg border transition-colors ${
                        isBonusExpanded
                          ? 'bg-[#14402F] border-[#C48A3F]/55'
                          : 'bg-[#14402F]/70 border-white/8 hover:border-white/20'
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={isBonusExpanded}
                        onClick={() => setExpandedBonusId((cur) => (cur === b.id ? null : b.id))}
                        className="w-full px-2 py-1.5 text-left space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#F5F0E1] inline-flex items-center gap-1 font-medium">
                            <span>{b.label}</span>
                            <ChevronDown
                              className={`w-3 h-3 text-[#8DB8A2] shrink-0 transition-transform ${
                                isBonusExpanded ? 'rotate-180 text-[#C48A3F]' : ''
                              }`}
                            />
                          </span>
                          <span className="font-mono font-bold text-[#C48A3F] shrink-0">
                            {b.pointsText}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-[#8DB8A2]">
                          Share of wins (sim): {odds.oneInText}
                        </div>
                      </button>

                      {isBonusExpanded && (
                        <div className="px-2 pb-2 pt-1.5 border-t border-white/10 space-y-1.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#C48A3F]">
                            3 Full Winning Hand Examples
                          </div>
                          <div className="space-y-1.5">
                            {examples.map((ex, exIdx) => (
                              <div
                                key={exIdx}
                                className="rounded-lg bg-[#0C2A1D] border border-white/8 p-1.5 space-y-1"
                              >
                                <div className="text-[10px] text-[#BCD6C6] font-medium">
                                  {exIdx + 1}. {ex.tag}
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {ex.sets.map((setKeys, sIdx) => (
                                    <div
                                      key={sIdx}
                                      className="inline-flex items-center gap-0.5 p-0.5 rounded bg-[#0C2A1D] border border-white/8"
                                    >
                                      {setKeys.map((k, tIdx) => (
                                        <MauveTileView
                                          key={tIdx}
                                          tile={TILE_META_BY_KEY[k]}
                                          size="dict"
                                          showCode={false}
                                        />
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
            </div>

            {/* Collapsible Pool Counts for 84 Tile Combinations (collapsed by default) */}
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={poolPanelOpen}
                  onClick={() => setPoolPanelOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#F5F0E1] hover:text-[#C48A3F] transition-colors"
                >
                  <ChevronDown
                    className={`w-4 h-4 text-[#8DB8A2] transition-transform ${
                      poolPanelOpen ? 'rotate-180 text-[#C48A3F]' : ''
                    }`}
                  />
                  <span>Pool Counts ({allMauveTileTypes().length})</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenTiles}
                  className="text-xs text-[#C48A3F] hover:underline"
                >
                  Full Matrix
                </button>
              </div>

              {poolPanelOpen && (
                <>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-black/30 border border-white/10">
                    {TILE_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setPoolColorTab(col)}
                        className={`py-1 rounded-md text-xs font-bold transition-colors ${
                          poolColorTab === col
                            ? 'bg-[#C82828] text-[#F5F0E1]'
                            : 'text-[#BCD6C6] hover:text-white'
                        }`}
                      >
                        {COLOR_LABEL[col]} (28)
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {allMauveTileTypes().filter((m) => m.color === poolColorTab).map((meta) => {
                      const start = state.initialTileCounts[meta.key] ?? 0;
                      const left = unseenCounts[meta.key] ?? 0;
                      const depleted = left === 0;
                      return (
                        <div
                          key={meta.key}
                          title={`${meta.label}: ${left}/${start} unseen`}
                          className={`px-1.5 py-1 rounded-lg border flex items-center justify-between gap-1 ${
                            depleted
                              ? 'bg-neutral-800/80 border-neutral-700/60 text-neutral-500 opacity-45 grayscale'
                              : latestDiscardKey === meta.key
                                ? 'bg-[#C82828]/18 border-[#C48A3F]/65 text-[#F5F0E1]'
                                : 'bg-[#12392A] border-white/10 text-[#DCEBE2]'
                          }`}
                        >
                          <MauveTileView tile={meta} size="xs" showCode={false} />
                          <span
                            className={`text-[11px] font-mono tabular-nums font-bold ${
                              depleted ? 'line-through text-neutral-500' : ''
                            }`}
                          >
                            {left}/{start}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
