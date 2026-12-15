import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MauveTableArena } from '../MauveTableArena.tsx';
import { MauveRulesModal, MauveTileBagModal } from '../MauveModals.tsx';
import { computeUnseenMauveCounts } from '../../../shared/mauveEngine.ts';
import { DEFAULT_MAUVE_CLOCK } from '../../../shared/mauveClock.ts';
import { TileSkinContext } from '../tileSkin.ts';
import type { TileSkin } from '../tileSkin.ts';
import { SketchGlyph } from './SketchTile.tsx';
import { useLocalMauveGame } from '../../hooks/useLocalMauveGame.ts';
import { MAUVE_SCORING } from '../../../shared/mauveScoring.ts';
import { TYPES, valuesOf } from '../../../shared/deckConfig.ts';
import type { BaseProp, DeckConfig, ModelTile } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import { claimScopeFor, copiesOf, customRuleBonuses } from '../../../shared/mauveProbability.ts';
import type { DeckSpec } from '../../../shared/mauveProbability.ts';

/**
 * Test play in the real game table. The game's engine has a fixed 3 x 3 x 3 deck, so a sketcher deck with three
 * properties of three values each (and three specials) is played by translating its values onto the game's slots:
 * value 1 of the first color/number/shape set = red / 1 / circle, and so on. The tiles are drawn with the deck's own
 * art through a skin. Other decks use the light test game.
 */

const GAME_COLORS = ['red', 'blue', 'yellow'];
const GAME_SHAPES = ['circle', 'triangle', 'square'];
const GAME_SPECIALS = ['clover', 'moon', 'sun'];
type Slot = 'color' | 'count' | 'shape';

/** Which game slot each deck property fills (color/number/shape keep theirs; fill takes the free one). */
function slotAssignment(cfg: DeckConfig): Record<string, Slot> | null {
  const out: Record<string, Slot> = {};
  const used = new Set<Slot>();
  for (const p of cfg.props) {
    if (p === 'color' || p === 'count' || p === 'shape') {
      out[p] = p;
      used.add(p);
    }
  }
  for (const p of cfg.props) {
    if (out[p]) continue;
    const free = (['color', 'count', 'shape'] as Slot[]).find((s) => !used.has(s));
    if (!free) return null;
    out[p] = free;
    used.add(free);
  }
  return out;
}

export function whyNotPlayable(cfg: DeckConfig, deck: DeckSpec, dealSize: number, scoring?: DeckScoring): string | null {
  if (cfg.props.length !== 3) return 'needs exactly 3 properties';
  for (const p of cfg.props) if (valuesOf(cfg, p as BaseProp).length > 3) return 'a property has more than 3 values';
  if ((cfg.extra ?? []).length > 0) return 'single extra tiles';
  if (cfg.specials.length > 3) return 'more than 3 specials';
  if (dealSize < 3) return 'deal size is too small';
  if (scoring && scoring.customSetRules.some((r) => r.makesSet)) return 'set rows that make new kinds of sets';
  if (!slotAssignment(cfg)) return 'unsupported properties';
  const total = Object.values(buildMaps(cfg, deck).copies).reduce((a, b) => a + b, 0);
  if (total < 60) return 'too few tiles for 4 players (needs 60 or more)';
  return null;
}

type Skinned = Pick<ModelTile, 'key'>;

/** Game tile -> deck tile (null when the deck has no such tile). */
function buildMaps(cfg: DeckConfig, deck: DeckSpec) {
  const slots = slotAssignment(cfg)!;
  const byGame = new Map<string, ModelTile>();
  for (const m of TYPES) {
    if (m.special) continue;
    const idx: Record<Slot, number> = { color: 0, count: 0, shape: 0 };
    for (const p of cfg.props) idx[slots[p]] = valuesOf(cfg, p as BaseProp).indexOf(m.props[p]);
    byGame.set(`${idx.color}_${idx.count}_${idx.shape}`, m);
  }
  const specials = GAME_SPECIALS.map((_g, i) => {
    const d = cfg.specials[i];
    return d ? TYPES.find((m) => m.special === d.symbol && m.color === d.color && m.specialFill === d.fill) : undefined;
  });
  const modelOf = (tile: { special?: string; color: string; count: number; shape: string }): ModelTile | undefined => {
    if (tile.special) return specials[GAME_SPECIALS.indexOf(tile.special)];
    return byGame.get(`${GAME_COLORS.indexOf(tile.color)}_${tile.count - 1}_${GAME_SHAPES.indexOf(tile.shape)}`);
  };
  const copies: Record<string, number> = {};
  for (const c of GAME_COLORS) for (let n = 1; n <= 3; n++) for (const sh of GAME_SHAPES) {
    const m = modelOf({ color: c, count: n, shape: sh });
    copies[`${c}_${n}_${sh}`] = m ? copiesOf(TYPES.indexOf(m), deck) : 0;
  }
  GAME_SPECIALS.forEach((g, i) => {
    const m = specials[i];
    const key = g === 'clover' ? 'red_1_clover' : g === 'moon' ? 'blue_1_moon' : 'yellow_1_sun';
    copies[key] = m ? copiesOf(TYPES.indexOf(m), deck) : 0;
  });
  return { modelOf, copies };
}

function buildSkin(modelOf: ReturnType<typeof buildMaps>['modelOf']): TileSkin {
  const cache = new Map<string, ReturnType<TileSkin>>();
  return (tile) => {
    const m = modelOf(tile);
    if (!m) return null;
    const k = m.key;
    if (!cache.has(k)) cache.set(k, <SketchGlyph tile={m} />);
    return cache.get(k) ?? null;
  };
}

/** Put the deck's scoring into the game's table for the duration of the test, then restore it. */
function applyScoring(s: DeckScoring, deck: DeckSpec, maps: ReturnType<typeof buildMaps>): () => void {
  const M = MAUVE_SCORING as unknown as Record<string, unknown>;
  const keys = [
    'copiesPerTile', 'baseWinPoints', 'specialTripleBaseExtra', 'concealed', 'selfDraw', 'lockedWin',
    'allOneMatch', 'allTwoMatch', 'allAllDifferent', 'twoValues', 'singleValue', 'pureTripleTiers',
    'specialTripleTiers', 'pureAndSpecialTiersStack', 'jackpot', 'setBasePoints', 'allDifferentOnOverrides',
  ];
  const saved = JSON.parse(JSON.stringify(Object.fromEntries(keys.map((k) => [k, M[k]]))));
  M.copiesPerTile = deck.copiesPerTile;
  M.baseWinPoints = s.baseWinPoints;
  M.specialTripleBaseExtra = s.specialTripleBaseExtra;
  M.concealed = s.concealed;
  M.selfDraw = s.selfDraw;
  M.lockedWin = s.lockedWin;
  M.allOneMatch = s.allKind.set_1same ?? 0;
  M.allTwoMatch = s.allKind.set_2same ?? 0;
  M.allAllDifferent = s.allKind.set_0same ?? 0;
  M.twoValues = s.twoValues;
  M.singleValue = { color: s.singleValue.color ?? 0, count: s.singleValue.count ?? 0, shape: s.singleValue.shape ?? 0 };
  M.pureTripleTiers = { ...s.pureTripleTiers };
  M.specialTripleTiers = { 1: s.specialTripleTiers[1], 2: s.specialTripleTiers[2], 3: s.specialTripleTiers[3] };
  M.pureAndSpecialTiersStack = s.pureAndSpecialTiersStack;
  M.setBasePoints = { ...(MAUVE_SCORING.setBasePoints as Record<string, number>), pure_triple: s.setBasePoints.pure_triple ?? 0, set_2same: s.setBasePoints.set_2same ?? 0, set_1same: s.setBasePoints.set_1same ?? 0, set_0same: s.setBasePoints.set_0same ?? 0 };
  M.jackpot = { ...(MAUVE_SCORING.jackpot as object), enabled: s.jackpot.enabled, points: s.jackpot.points, winningTileMustBeSelfDrawn: s.jackpot.winningTileMustBeSelfDrawn };
  M.testDeckCopies = maps.copies;
  M.claimOverride = (s.claimRules ?? []).length > 0
    ? (tiles: Array<{ special?: string; color: string; count: number; shape: string }>) => claimScopeFor(tiles.map((t) => maps.modelOf(t)?.key ?? ''))
    : null;
  const hasCustom = s.customSetRules.length > 0 || (s.customHandRules ?? []).length > 0;
  M.extraBonuses = hasCustom
    ? (sets: Array<{ tiles: Array<{ special?: string; color: string; count: number; shape: string }> }>) =>
        customRuleBonuses(sets.map((st) => st.tiles.map((t) => maps.modelOf(t)?.key ?? '')))
    : null;
  return () => {
    for (const k of keys) M[k] = saved[k];
    M.testDeckCopies = null;
    M.claimOverride = null;
    M.extraBonuses = null;
  };
}

export function PlayGame({
  cfg, deck, dealSize, scoring, allDiff, onClose,
}: { cfg: DeckConfig; deck: DeckSpec; dealSize: number; scoring: DeckScoring; allDiff: boolean; onClose: () => void }) {
  const game = useLocalMauveGame();
  const maps = useMemo(() => buildMaps(cfg, deck), [cfg, deck]);
  const skin = useMemo(() => buildSkin(maps.modelOf), [maps]);
  const [muted, setMuted] = useState(true);
  const [tilesOpen, setTilesOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    // Strict mode runs effects twice (set up, clean up, set up): the deck's scoring must be in place after the last
    // set-up, and the game must start only once.
    const restore = applyScoring(scoring, deck, maps);
    if (!startedRef.current) {
      startedRef.current = true;
      game.startLocalMauveGame({
        playMode: 'solo',
        presetId: dealSize <= 9 ? 'quick_9' : 'standard_12',
        minWinPoints: scoring.minWinPoints,
        specialCopiesPerTile: deck.specialCopies,
        allDifferentNextPlayerOnly: true,
        allDifferentCountsPoints: allDiff,
        playerNames: ['You', '', '', ''],
        showRulesOnScreen: true,
        helperEnabledByIndex: [true, false, false, false],
        centerDiscardPool: true,
        centerDiscardSorted: false,
        colorCodeDiscardsByPlayer: true,
        clock: DEFAULT_MAUVE_CLOCK,
      });
    }
    return restore;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const leave = useCallback(() => {
    game.resetLocalMauve();
    onClose();
  }, [game, onClose]);

  if (!game.state) return null;
  const viewer = game.viewerId;
  const approx = dealSize !== 12 && dealSize !== 9;
  return (
    <div className="fixed inset-0 z-[70] overflow-auto bg-[#0f2a1c]">
      {approx && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[80] px-3 py-1.5 rounded-lg bg-amber-400/15 border border-amber-400/40 text-[11px] text-amber-200 max-w-[90vw] text-center">
          Test table: the game wins with {dealSize <= 9 ? '3' : '4'} sets (no pair or extra tiles), so your {dealSize}-tile deal is played as {dealSize <= 9 ? 9 : 12} tiles. Hand types that need a pair don't pay here.
        </div>
      )}
      <TileSkinContext.Provider value={skin}>
        <MauveTableArena
          state={game.state}
          viewerId={viewer}
          privacyLockedForId={game.privacyLockedForId}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          onUnlockPrivacy={game.unlockPrivacy}
          onDrawTile={() => game.performDraw()}
          onDiscardTile={(id, lock) => game.performDiscard(id, lock)}
          onDeclareWin={() => game.declareWin()}
          onAddKong={() => game.addKong()}
          onClaimWin={() => game.claimWin(viewer)}
          onClaimMeld={(k, ids) => game.claimMeld(viewer, k, ids)}
          onPassClaim={() => game.passClaim(viewer)}
          onReorderHand={(ids, br) => game.reorderHand(viewer, ids, br)}
          onNextRound={() => game.nextRound()}
          onLeave={leave}
          onOpenTiles={() => setTilesOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
        />
        <MauveTileBagModal
          open={tilesOpen}
          onClose={() => setTilesOpen(false)}
          initialCounts={game.state.initialTileCounts}
          unseenCounts={computeUnseenMauveCounts(game.state, viewer)}
          wallCount={game.state.wallCount}
        />
        <MauveRulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} ruleConfig={game.state.ruleConfig} />
      </TileSkinContext.Provider>
    </div>
  );
}
