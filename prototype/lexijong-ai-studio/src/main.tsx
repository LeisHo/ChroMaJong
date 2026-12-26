// Must stay the first import: from here on every read or write of the big saves goes through the tile library (see tileLibrary.ts).
import './installStorage.ts';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {TileStylePanel} from './components/sketcher/TileStylePanel.tsx';
import {SyncStatus} from './components/sketcher/SyncStatus.tsx';
import {DevQuickButtons} from './components/DevQuickButtons.tsx';
import {DevPageButtons} from './components/DevPageButtons.tsx';
import {AnnotationLayer} from './components/DevAnnotations.tsx';
import {startSync} from './components/sketcher/githubSync.ts';
import {restorePairCopyDeck, restorePairCopyResults} from './components/sketcher/restoreDeck.ts';
import {restoreLostDecks} from './components/sketcher/restoreLostDecks.ts';
import { seedSingleColorDeck } from './components/sketcher/singleColorDeck.ts';
import { seedReworkedDeck } from './components/sketcher/reworkedHandTypesDeck.ts';
import { seedOnePropertyDeck } from './components/sketcher/onePropertyDeck.ts';
import { seedExpandedDeck } from './components/sketcher/expandedDeck.ts';
import { seedJackpotHandTypes } from './components/sketcher/jackpotHandTypes.ts';
import {applyResultsSeed} from './components/sketcher/resultsSeed.ts';
import { initDevSettings, loadDevPanelIfAllowed } from './devpanel/devSettings.ts';
import { initAppText } from './devpanel/appText.ts';
import { initEditGuard } from './devpanel/editGuard.ts';
import { initTileFit } from './devpanel/tileFit.ts';
import { initUndoHistory } from './devpanel/undoHistory.ts';
import './index.css';

initDevSettings();
loadDevPanelIfAllowed();
initAppText();
initEditGuard();
initTileFit();
initUndoHistory();
void applyResultsSeed();
startSync();
// One-time: puts the deck "Pair copy" back (after startSync so the change is uploaded); see restoreDeck.ts.
restorePairCopyDeck();
restoreLostDecks();
seedSingleColorDeck();
seedReworkedDeck();
seedJackpotHandTypes();
seedOnePropertyDeck();
seedExpandedDeck();
void restorePairCopyResults();

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <TileStylePanel />
    <SyncStatus />
    <DevQuickButtons />
    <DevPageButtons />
    <AnnotationLayer />
  </>
);
