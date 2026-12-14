import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {TileStyleToggle} from './utils/tileStyle.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <TileStyleToggle />
  </>
);
