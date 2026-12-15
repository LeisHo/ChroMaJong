import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {TileStylePanel} from './components/sketcher/TileStylePanel.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <TileStylePanel />
  </>
);
