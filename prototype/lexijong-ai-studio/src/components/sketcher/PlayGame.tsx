import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MauveTableArena } from '../MauveTableArena.tsx';
import { TileSkinContext } from '../tileSkin.ts';
import type { TileSkin } from '../tileSkin.ts';
import { SketchGlyph } from './SketchTile.tsx';
import { useLocalMauveGame } from '../../hooks/useLocalMauveGame.ts';
import { MAUVE_SCORING } from '../../../shared/mauveScoring.ts';
import { TYPES, valuesOf } from '../../../shared/deckConfig.ts';
import type { BaseProp, DeckConfig, ModelTile } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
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

export function whyNotPlayable(cfg: DeckConfig, deck: DeckSpec, dealSize: number): string | null {
  if (cfg.props.length !== 3) return 'needs exactly 3 properties';
  for (const p of cfg.props) if (valuesOf(cfg, p as BaseProp).length !== 3) return 'each property needs exactly 3 values';
  if ((cfg.extra ?? []).length > 0) return 'single extra tiles';
  if (cfg.specials.length !== 3) return 'needs exactly 3 specials';
  if (dealSize !== 12 && dealSize !== 9) return 'deal size must be 12 or 9';
  if (deck.perTile && Object.keys(deck.perTile).length > 0) return 'per-tile copy overrides';
  return null;
}

type Skinned = Pick<ModelTile, 'key'>;

function buildSkin(cfg: DeckConfig): TileSkin {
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
    return TYPES.find((m) => m.special === d.symbol && m.color === d.color);
  });
  const cache = new Map<string, ReturnType<TileSkin>>();
  return (tile) => {
    let m: ModelTile | undefined;
    if (tile.special) m = specials[GAME_SPECIALS.indexOf(tile.special)];
    else {
      const c = GAME_COLORS.indexOf(tile.color);
      const s = GAME_SHAPES.indexOf(tile.shape);
      m = byGame.get(`${c}_${tile.count - 1}_${s}`);
    }
    if (!m) return null;
    const k = m.key;
    if (!cache.has(k)) cache.set(k, <SketchGlyph tile={m} />);
    return cache.get(k) ?? null;
  };
}

/** Put the deck's scoring into the game's table for the duration of the test, then restore it. */
function applyScoring(s: DeckScoring, deck: DeckSpec): () => void {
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
  return () => {
    for (const k of keys) M[k] = saved[k];
  };
}

export function PlayGame({
  cfg, deck, dealSize, scoring, allDiff, onClose,
}: { cfg: DeckConfig; deck: DeckSpec; dealSize: number; scoring: DeckScoring; allDiff: boolean; onClose: () => void }) {
  const game = useLocalMauveGame();
  const skin = useMemo(() => buildSkin(cfg), [cfg]);
  const [muted, setMuted] = useState(true);
  const startedRef = useRef(false);
  const restoreRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    restoreRef.current = applyScoring(scoring, deck);
    game.startLocalMauveGame({
      playMode: 'solo',
      presetId: dealSize === 9 ? 'quick_9' : 'standard_12',
      minWinPoints: scoring.minWinPoints,
      specialCopiesPerTile: deck.specialCopies,
      allDifferentNextPlayerOnly: true,
      allDifferentCountsPoints: allDiff,
      playerNames: ['You', '', '', ''],
      showRulesOnScreen: false,
      helperEnabledByIndex: [false, false, false, false],
      centerDiscardPool: true,
      centerDiscardSorted: false,
      colorCodeDiscardsByPlayer: false,
    });
    return () => {
      restoreRef.current?.();
      restoreRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const leave = useCallback(() => {
    game.resetLocalMauve();
    onClose();
  }, [game, onClose]);

  if (!game.state) return null;
  const viewer = game.viewerId;
  return (
    <div className="fixed inset-0 z-[70] overflow-auto bg-[#0f2a1c]">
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
          onOpenTiles={() => undefined}
          onOpenRules={() => undefined}
        />
      </TileSkinContext.Provider>
    </div>
  );
}
