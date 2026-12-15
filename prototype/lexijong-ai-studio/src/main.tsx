import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {TileStylePanel} from './components/sketcher/TileStylePanel.tsx';
import {SyncStatus} from './components/sketcher/SyncStatus.tsx';
import {startSync} from './components/sketcher/githubSync.ts';
import { initDevSettings, loadDevPanelIfAllowed } from './devpanel/devSettings.ts';
import './index.css';

initDevSettings();
loadDevPanelIfAllowed();
startSync();

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <TileStylePanel />
    <SyncStatus />
  </>
);
