import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { computeUnseenLetterCounts } from '../shared/gameEngine.ts';
import { computeUnseenMauveCounts } from '../shared/mauveEngine.ts';
import type { LexiconThemeId } from '../shared/types.ts';
import {
  LobbyScreen,
  type GameEdition,
  type MauveSetupRuleFlags,
  type SetupRuleFlags,
} from './components/LobbyScreen.tsx';
import { MauveRulesModal, MauveTileBagModal } from './components/MauveModals.tsx';
import { MauveTableArena } from './components/MauveTableArena.tsx';
import { LexiconModal, RulesModal, TileBagModal } from './components/Modals.tsx';
import { TableArena } from './components/TableArena.tsx';
import { SetSketcher } from './components/sketcher/SetSketcher.tsx';
import { HandVisualizer } from './components/viz/HandVisualizer.tsx';
import { Sketchpad } from './components/pad/Sketchpad.tsx';
import { goPage } from './components/DevPageButtons.tsx';
import { useLocalGame } from './hooks/useLocalGame.ts';
import { TileSkinContext } from './components/tileSkin.ts';
import { isDeckMode } from '../shared/deckGame.ts';
import { buildDeckSkin } from './components/sketcher/PlayGame.tsx';
import { useLocalMauveGame, type LocalMauveSetupConfig } from './hooks/useLocalMauveGame.ts';
import { useOnlineGame } from './hooks/useOnlineGame.ts';
import { soundFX } from './utils/sound.ts';
import { table3dOn, TABLE3D_PLAYERS } from './utils/table3d.ts';

// The 3D table and its models load only when they are needed.
const Table3DPage = lazy(() => import('./components/table3d/Table3DPage.tsx'));

export default function App() {
  const initialRoomCode = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase();
  }, []);

  const localLexiGame = useLocalGame();
  const localMauveGame = useLocalMauveGame();
  const onlineGame = useOnlineGame();

  const [gameEdition, setGameEdition] = useState<GameEdition>('mauve');
  // The set sketcher, hand visualizer and sketchpad are dev mode pages: outside dev mode their addresses open the startup page.
  const devMode = typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
  const [showSketcher, setShowSketcher] = useState(
    () => devMode && typeof window !== 'undefined' && window.location.hash === '#sketcher'
  );
  // Fetch and decode the sound recordings as soon as the app opens, so the first shuffle or draw isn't late.
  useEffect(() => {
    soundFX.preload();
    if (table3dOn()) void import('./components/table3d/Table3DPage.tsx').catch(() => {}); // the game opens on it: ready sooner
  }, []);

  useEffect(() => {
    const onHash = () => setShowSketcher(devMode && window.location.hash === '#sketcher');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const closeSketcher = () => {
    history.pushState('', document.title, window.location.pathname + window.location.search);
    setShowSketcher(false);
  };
  const [showViz, setShowViz] = useState(
    () => devMode && typeof window !== 'undefined' && window.location.hash === '#visualizer'
  );
  useEffect(() => {
    const onHash = () => setShowViz(devMode && window.location.hash === '#visualizer');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const closeViz = () => {
    history.pushState('', document.title, window.location.pathname + window.location.search);
    setShowViz(false);
  };
  const [showPad, setShowPad] = useState(
    () => devMode && typeof window !== 'undefined' && window.location.hash === '#sketchpad'
  );
  useEffect(() => {
    const onHash = () => setShowPad(devMode && window.location.hash === '#sketchpad');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const [showTable3d, setShowTable3d] = useState(
    () => devMode && typeof window !== 'undefined' && window.location.hash === '#table3d'
  );
  useEffect(() => {
    const onHash = () => setShowTable3d(devMode && window.location.hash === '#table3d');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  /** The game that is played on the 3D table, as set up on the startup page. */
  const [game3d, setGame3d] = useState<LocalMauveSetupConfig | null>(null);
  const [muted, setMuted] = useState(false);
  const [tilesModalOpen, setTilesModalOpen] = useState(false);
  const [rulesModalEdition, setRulesModalEdition] = useState<GameEdition | null>(null);
  const [lexiconModalTheme, setLexiconModalTheme] = useState<LexiconThemeId | null>(null);

  // Active game resolution: check online first, then local Mauve, then local LexiJong
  const isOnlineMauveActive = Boolean(
    onlineGame.mauveState && onlineGame.mauveState.phase !== 'LOBBY'
  );
  const activeMauveState = isOnlineMauveActive
    ? onlineGame.mauveState
    : localMauveGame.state;
  const activeMauveViewerId = isOnlineMauveActive
    ? onlineGame.playerId
    : localMauveGame.viewerId;

  // A sketcher deck in play: its tiles are drawn with the deck's own art.
  const deckSkin = useMemo(
    () => (!isOnlineMauveActive && activeMauveState && isDeckMode() ? buildDeckSkin() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOnlineMauveActive, Boolean(activeMauveState), activeMauveState?.roundNumber]
  );

  const isOnlineLexiActive = Boolean(onlineGame.state && onlineGame.state.phase !== 'LOBBY');
  const activeLexiState = isOnlineLexiActive ? onlineGame.state : localLexiGame.state;
  const activeLexiViewerId = isOnlineLexiActive ? onlineGame.playerId : localLexiGame.viewerId;

  const lexiUnseenCounts = useMemo(() => {
    if (!activeLexiState || !activeLexiViewerId) return {};
    return computeUnseenLetterCounts(activeLexiState, activeLexiViewerId);
  }, [activeLexiState, activeLexiViewerId]);

  const mauveUnseenCounts = useMemo(() => {
    if (!activeMauveState || !activeMauveViewerId) return null;
    return computeUnseenMauveCounts(activeMauveState, activeMauveViewerId);
  }, [activeMauveState, activeMauveViewerId]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundFX.setMuted(next);
  };

  // Start LexiJong Local
  const handleStartSolo = (
    themeId: LexiconThemeId,
    playerCount: number,
    playerName: string,
    rules: SetupRuleFlags
  ) => {
    const names = [playerName.trim() || 'You'];
    for (let i = 1; i < playerCount; i++) names.push('');
    localLexiGame.startLocalGame({
      playMode: 'solo',
      themeId,
      playerNames: names,
      showLexiconOnScreen: rules.showLexiconOnScreen,
      wordHelperEnabledByIndex: rules.wordHelperEnabledByIndex,
      centerDiscardPool: rules.centerDiscardPool,
      centerDiscardAlpha: rules.centerDiscardAlpha,
      colorCodeDiscardsByPlayer: rules.colorCodeDiscardsByPlayer,
    });
  };

  const handleStartPassAndPlay = (
    themeId: LexiconThemeId,
    playerNames: string[],
    rules: SetupRuleFlags
  ) => {
    localLexiGame.startLocalGame({
      playMode: 'pass_and_play',
      themeId,
      playerNames,
      showLexiconOnScreen: rules.showLexiconOnScreen,
      wordHelperEnabledByIndex: rules.wordHelperEnabledByIndex,
      centerDiscardPool: rules.centerDiscardPool,
      centerDiscardAlpha: rules.centerDiscardAlpha,
      colorCodeDiscardsByPlayer: rules.colorCodeDiscardsByPlayer,
    });
  };

  /** A sketcher deck replaces the built-in tiles and rules; its own minimum and maximum points apply. */
  const deckSetup = (rules: MauveSetupRuleFlags) =>
    rules.deck
      ? {
          deck: rules.deck,
          presetId: rules.deck.dealSize <= 9 ? ('quick_9' as const) : ('standard_12' as const),
          minWinPoints: rules.deck.scoring.minWinPoints,
          maxPoints: rules.deck.scoring.maxPoints && rules.deck.scoring.maxPoints > 0 ? rules.deck.scoring.maxPoints : 200,
          allDifferentCountsPoints: rules.deck.allDiff,
        }
      : {};

  // Start Mauve Jaune Local
  const handleStartMauveSolo = (
    playerCount: number,
    playerName: string,
    rules: MauveSetupRuleFlags
  ) => {
    const names = [playerName.trim() || 'You'];
    for (let i = 1; i < playerCount; i++) names.push('');
    const setup: LocalMauveSetupConfig = {
      playMode: 'solo',
      presetId: rules.presetId,
      minWinPoints: rules.minWinPoints,
      maxPoints: rules.maxPoints,
      specialCopiesPerTile: rules.specialCopiesPerTile,
      allDifferentNextPlayerOnly: rules.allDifferentNextPlayerOnly,
      allDifferentCountsPoints: rules.allDifferentCountsPoints,
      playerNames: names,
      showRulesOnScreen: rules.showRulesOnScreen,
      helperEnabledByIndex: rules.helperEnabledByIndex,
      centerDiscardPool: rules.centerDiscardPool,
      centerDiscardSorted: rules.centerDiscardSorted,
      colorCodeDiscardsByPlayer: rules.colorCodeDiscardsByPlayer,
      clock: rules.clock,
      ...deckSetup(rules),
    };
    if (table3dOn() && names.length === TABLE3D_PLAYERS) setGame3d(setup);
    else localMauveGame.startLocalMauveGame(setup);
  };

  const handleStartMauvePassAndPlay = (
    playerNames: string[],
    rules: MauveSetupRuleFlags
  ) => {
    localMauveGame.startLocalMauveGame({
      playMode: 'pass_and_play',
      presetId: rules.presetId,
      minWinPoints: rules.minWinPoints,
      maxPoints: rules.maxPoints,
      specialCopiesPerTile: rules.specialCopiesPerTile,
      allDifferentNextPlayerOnly: rules.allDifferentNextPlayerOnly,
      allDifferentCountsPoints: rules.allDifferentCountsPoints,
      playerNames,
      showRulesOnScreen: rules.showRulesOnScreen,
      helperEnabledByIndex: rules.helperEnabledByIndex,
      centerDiscardPool: rules.centerDiscardPool,
      centerDiscardSorted: rules.centerDiscardSorted,
      colorCodeDiscardsByPlayer: rules.colorCodeDiscardsByPlayer,
      clock: rules.clock,
      ...deckSetup(rules),
    });
  };

  const handleLeave = () => {
    if (isOnlineMauveActive || isOnlineLexiActive) {
      onlineGame.leaveRoom();
    } else if (activeMauveState) {
      localMauveGame.resetLocalMauve();
    } else {
      localLexiGame.resetLocal();
    }
  };

  const leave3d = useCallback(() => setGame3d(null), []);
  if (showSketcher) {
    return <SetSketcher onBack={closeSketcher} />;
  }
  if (showViz) {
    return <HandVisualizer onBack={closeViz} />;
  }
  if (showPad) {
    return <Sketchpad />;
  }
  const loading3d = <div className="fixed inset-0 grid place-items-center bg-[#13211b] text-sm text-[#BCD6C6]">Loading the 3D table…</div>;
  if (showTable3d) {
    return (
      <Suspense fallback={loading3d}>
        <Table3DPage onBack={() => goPage('main')} />
      </Suspense>
    );
  }
  if (game3d) {
    return (
      <Suspense fallback={loading3d}>
        {/* A device that can't show it plays the same game on the flat table. */}
        <Table3DPage main={game3d} onBack={leave3d} onNo3d={() => { setGame3d(null); localMauveGame.startLocalMauveGame(game3d); }} />
      </Suspense>
    );
  }

  return (
    <TileSkinContext.Provider value={deckSkin}>
      {activeMauveState ? (
        <MauveTableArena
          state={activeMauveState}
          viewerId={activeMauveViewerId}
          privacyLockedForId={isOnlineMauveActive ? null : localMauveGame.privacyLockedForId}
          muted={muted}
          onToggleMute={handleToggleMute}
          onUnlockPrivacy={localMauveGame.unlockPrivacy}
          onDrawTile={() =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_draw_tile' })
              : localMauveGame.performDraw()
          }
          onDiscardTile={(tileId, lock) =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_discard_tile', tileId, lock })
              : localMauveGame.performDiscard(tileId, lock)
          }
          onDeclareWin={() =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_declare_win' })
              : localMauveGame.declareWin()
          }
          onExposeSet={isOnlineMauveActive ? undefined : (ids) => localMauveGame.exposeSet(ids)}
          onAddKong={() =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_add_kong' })
              : localMauveGame.addKong()
          }
          onClaimWin={() =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_claim_win' })
              : localMauveGame.claimWin(activeMauveViewerId)
          }
          onClaimMeld={(setKind, usedConcealedIds) =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_claim_meld', setKind, usedConcealedIds })
              : localMauveGame.claimMeld(activeMauveViewerId, setKind, usedConcealedIds)
          }
          onPassClaim={() =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_pass_claim' })
              : localMauveGame.passClaim(activeMauveViewerId)
          }
          onReorderHand={(tileIds, breaks) =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_reorder_hand', tileIds, breaks })
              : localMauveGame.reorderHand(activeMauveViewerId, tileIds, breaks)
          }
          onNextRound={() =>
            isOnlineMauveActive
              ? onlineGame.sendMessage({ type: 'mauve_next_round' })
              : localMauveGame.nextRound()
          }
          onLeave={handleLeave}
          onOpenTiles={() => setTilesModalOpen(true)}
          onOpenRules={() => setRulesModalEdition('mauve')}
        />
      ) : activeLexiState ? (
        <TableArena
          state={activeLexiState}
          viewerId={activeLexiViewerId}
          privacyLockedForId={isOnlineLexiActive ? null : localLexiGame.privacyLockedForId}
          muted={muted}
          onToggleMute={handleToggleMute}
          onUnlockPrivacy={localLexiGame.unlockPrivacy}
          onDrawTile={() =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'draw_tile' })
              : localLexiGame.performDraw()
          }
          onDiscardTile={(tileId) =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'discard_tile', tileId })
              : localLexiGame.performDiscard(tileId)
          }
          onSkipDiscard={() =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'skip_discard' })
              : localLexiGame.skipDiscard()
          }
          onDeclareWin={() =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'declare_win' })
              : localLexiGame.declareWin()
          }
          onClaimWin={() =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'claim_win' })
              : localLexiGame.claimWin(activeLexiViewerId)
          }
          onClaimMeld={(word, usedConcealedIds) =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'claim_meld', word, usedConcealedIds })
              : localLexiGame.claimMeld(activeLexiViewerId, word, usedConcealedIds)
          }
          onPassClaim={() =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'pass_claim' })
              : localLexiGame.passClaim(activeLexiViewerId)
          }
          onReorderHand={(tileIds, breaks) =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'reorder_hand', tileIds, breaks })
              : localLexiGame.reorderHand(activeLexiViewerId, tileIds, breaks)
          }
          onNextRound={() =>
            isOnlineLexiActive
              ? onlineGame.sendMessage({ type: 'next_round' })
              : localLexiGame.nextRound()
          }
          onLeave={handleLeave}
          onOpenTiles={() => setTilesModalOpen(true)}
          onOpenRules={() => setRulesModalEdition('lexijong')}
        />
      ) : (
        <LobbyScreen
          initialRoomCode={initialRoomCode}
          gameEdition={gameEdition}
          onChangeGameEdition={setGameEdition}
          onlineState={onlineGame.state}
          mauveOnlineState={onlineGame.mauveState}
          onlinePlayerId={onlineGame.playerId}
          onlineError={onlineGame.error}
          onStartSolo={handleStartSolo}
          onStartPassAndPlay={handleStartPassAndPlay}
          onStartMauveSolo={handleStartMauveSolo}
          onStartMauvePassAndPlay={handleStartMauvePassAndPlay}
          onCreateOnline={onlineGame.createRoom}
          onCreateMauveOnline={onlineGame.createMauveRoom}
          onJoinOnline={onlineGame.joinRoom}
          onLeaveOnline={onlineGame.leaveRoom}
          onOnlineAction={(msg) => onlineGame.sendMessage(msg)}
          onOpenRules={(ed) => setRulesModalEdition(ed)}
          onOpenLexicon={(tid) => setLexiconModalTheme(tid)}
        />
      )}

      {activeMauveState && mauveUnseenCounts && (
        <MauveTileBagModal
          open={tilesModalOpen}
          onClose={() => setTilesModalOpen(false)}
          initialCounts={activeMauveState.initialTileCounts}
          unseenCounts={mauveUnseenCounts}
          wallCount={activeMauveState.wallCount}
        />
      )}

      {activeLexiState && !activeMauveState && (
        <TileBagModal
          open={tilesModalOpen}
          onClose={() => setTilesModalOpen(false)}
          initialCounts={activeLexiState.initialLetterCounts}
          unseenCounts={lexiUnseenCounts}
          wallCount={activeLexiState.wallCount}
        />
      )}

      {lexiconModalTheme && (
        <LexiconModal
          open={Boolean(lexiconModalTheme)}
          onClose={() => setLexiconModalTheme(null)}
          themeId={lexiconModalTheme}
        />
      )}

      <MauveRulesModal
        open={rulesModalEdition === 'mauve'}
        onClose={() => setRulesModalEdition(null)}
        ruleConfig={activeMauveState?.ruleConfig}
      />

      <RulesModal
        open={rulesModalEdition === 'lexijong'}
        onClose={() => setRulesModalEdition(null)}
      />
    </TileSkinContext.Provider>
  );
}
