import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {TileStylePanel} from './components/sketcher/TileStylePanel.tsx';
import {SyncStatus} from './components/sketcher/SyncStatus.tsx';
import {startSync} from './components/sketcher/githubSync.ts';
import './index.css';

startSync();

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <TileStylePanel />
    <SyncStatus />
  </>
);
