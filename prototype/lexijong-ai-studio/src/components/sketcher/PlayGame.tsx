import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MauveTableArena } from '../MauveTableArena.tsx';
import { MauveRulesModal, MauveTileBagModal } from '../MauveModals.tsx';
import { computeUnseenMauveCounts } from '../../../shared/mauveEngine.ts';
import { DEFAULT_MAUVE_CLOCK } from '../../../shared/mauveClock.ts';
import { TileSkinContext } from '../tileSkin.ts';
import type { TileSkin } from '../tileSkin.ts';
import { GameTileFace, SketchGlyph, tileHasHatchRing } from './SketchTile.tsx';
import { useLocalMauveGame } from '../../hooks/useLocalMauveGame.ts';
import { TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import { copiesOf } from '../../../shared/mauveProbability.ts';
import type { DeckSpec } from '../../../shared/mauveProbability.ts';
import { clearDeckCaches, type DeckGameDef } from '../../../shared/deckGame.ts';

/**
 * Play any sketcher deck in the real game table. The engine runs in deck mode (shared/deckGame.ts): the deck's own
 * tiles, set rules, hand types and scoring decide sets, claims and wins. Tiles are drawn with the deck's own art
 * through a skin. Rules the sketcher cannot build (who may claim a win, locking, the 4th-tile bonus) stay the game's.
 */

/** Why a deck cannot be played at all (null = it can). */
export function whyNotPlayable(cfg: DeckConfig, deck: DeckSpec, dealSize: number, _scoring?: DeckScoring): string | null {
  if (dealSize < 3) return 'deal size is too small';
  if (cfg.props.length === 0 || TYPES.length === 0) return 'the deck has no tiles';
  const total = TYPES.reduce((a, _m, i) => a + copiesOf(i, deck), 0);
  if (total < dealSize * 4 + 8) return `too few tiles for 4 players (needs ${dealSize * 4 + 8} or more)`;
  return null;
}

/** The deck as the live game takes it. */
export function makeDeckGameDef(id: string, name: string, cfg: DeckConfig, scoring: DeckScoring, deck: DeckSpec, dealSize: number, allDiff: boolean): DeckGameDef {
  return { id, name, cfg, scoring, deck, dealSize, allDiff };
}

export function buildDeckSkin(): TileSkin {
  const cache = new Map<string, ReturnType<TileSkin>>();
  const skin: TileSkin = (tile, size) => {
    const m = tile ? TYPES[TYPE_INDEX[tile.key]] : undefined;
    if (!m) return null;
    if (tileHasHatchRing(m)) return <GameTileFace tile={m} size={size} />;
    const k = m.key;
    if (!cache.has(k)) cache.set(k, <SketchGlyph tile={m} />);
    return cache.get(k) ?? null;
  };
  skin.noBorder = (tile) => {
    const m = tile ? TYPES[TYPE_INDEX[tile.key]] : undefined;
    return Boolean(m) && tileHasHatchRing(m!);
  };
  return skin;
}

export function PlayGame({
  cfg, deck, dealSize, scoring, allDiff, onClose, name = 'Deck',
}: { cfg: DeckConfig; deck: DeckSpec; dealSize: number; scoring: DeckScoring; allDiff: boolean; onClose: () => void; name?: string }) {
  const game = useLocalMauveGame();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const skin = useMemo(() => buildDeckSkin(), [cfg, deck]);
  const [muted, setMuted] = useState(true);
  const [tilesOpen, setTilesOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    // Strict mode runs effects twice: the game must start only once.
    if (!startedRef.current) {
      startedRef.current = true;
      clearDeckCaches();
      game.startLocalMauveGame({
        playMode: 'solo',
        presetId: dealSize <= 9 ? 'quick_9' : 'standard_12',
        minWinPoints: scoring.minWinPoints,
        maxPoints: scoring.maxPoints && scoring.maxPoints > 0 ? scoring.maxPoints : 200,
        allDifferentNextPlayerOnly: true,
        allDifferentCountsPoints: allDiff,
        playerNames: ['You', '', '', ''],
        showRulesOnScreen: true,
        helperEnabledByIndex: [true, false, false, false],
        centerDiscardPool: true,
        centerDiscardSorted: false,
        colorCodeDiscardsByPlayer: true,
        clock: DEFAULT_MAUVE_CLOCK,
        deck: makeDeckGameDef('play', name, cfg, scoring, deck, dealSize, allDiff),
      });
    }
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
