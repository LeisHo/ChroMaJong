import { useSyncExternalStore } from 'react';
import { setTileStyle } from '../../utils/tileStyle.tsx';
import { legacyTileLook, loadTileLook, setLookPersist, type TileLook } from './tileLook.ts';

/**
 * Named tile styles. A style is how outline and hatch tiles are drawn (A or B) plus the tile look (sizes, spacing,
 * outline, hatch, colors, border) from the Tile look panel. Picking one switches both; editing the look saves into the
 * style that is picked. A and B are built in and cannot be deleted.
 */
export interface TileStyleDef {
  id: string;
  name: string;
  base: 'a' | 'b';
  look: TileLook;
  builtin?: boolean;
}
interface State {
  styles: TileStyleDef[];
  activeId: string;
}

const KEY = 'mauvejaune.tilestyles.v1';
const EMPTY_LOOK: TileLook = { colors: {}, shapes: {}, fills: {} };
const listeners = new Set<() => void>();

function init(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as State;
      if (Array.isArray(p.styles) && p.styles.length > 0) return { styles: p.styles, activeId: p.styles.some((x) => x.id === p.activeId) ? p.activeId : p.styles[0].id };
    }
  } catch {
    /* fall through */
  }
  const now = (() => {
    try {
      return localStorage.getItem('chromajong.tileStyle') === 'b' ? 'b' : 'a';
    } catch {
      return 'a';
    }
  })() as 'a' | 'b';
  const legacy = legacyTileLook();
  return {
    styles: [
      { id: 'a', name: 'Style A', base: 'a', look: now === 'a' ? legacy : EMPTY_LOOK, builtin: true },
      { id: 'b', name: 'Style B', base: 'b', look: now === 'b' ? legacy : EMPTY_LOOK, builtin: true },
    ],
    activeId: now,
  };
}

let state: State = typeof window === 'undefined' ? { styles: [], activeId: 'a' } : init();

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}
function set(next: State): void {
  state = next;
  save();
  listeners.forEach((l) => l());
}
const activeStyle = (): TileStyleDef | undefined => state.styles.find((x) => x.id === state.activeId);

export function activateTileStyle(id: string): void {
  const st = state.styles.find((x) => x.id === id);
  if (!st) return;
  state = { ...state, activeId: id };
  setTileStyle(st.base);
  loadTileLook(st.look);
  save();
  listeners.forEach((l) => l());
}
export function addTileStyle(name: string): void {
  const cur = activeStyle();
  const id = `s${Date.now().toString(36)}`;
  const st: TileStyleDef = { id, name: name.trim() || 'New style', base: cur?.base ?? 'a', look: cur?.look ?? EMPTY_LOOK };
  state = { ...state, styles: [...state.styles, st] };
  activateTileStyle(id);
}
export function deleteTileStyle(id: string): void {
  const st = state.styles.find((x) => x.id === id);
  if (!st || st.builtin) return;
  const styles = state.styles.filter((x) => x.id !== id);
  if (state.activeId === id) {
    state = { ...state, styles };
    activateTileStyle(styles[0].id);
  } else set({ ...state, styles });
}
export function renameTileStyle(id: string, name: string): void {
  set({ ...state, styles: state.styles.map((x) => (x.id === id ? { ...x, name } : x)) });
}
export function setTileStyleBase(id: string, base: 'a' | 'b'): void {
  set({ ...state, styles: state.styles.map((x) => (x.id === id ? { ...x, base } : x)) });
  if (id === state.activeId) setTileStyle(base);
}

// Edits of the tile look go into the picked style.
setLookPersist((look) => {
  set({ ...state, styles: state.styles.map((x) => (x.id === state.activeId ? { ...x, look } : x)) });
});
// Start with the saved style in place.
if (typeof window !== 'undefined') {
  const a = activeStyle();
  if (a) {
    setTileStyle(a.base);
    loadTileLook(a.look);
  }
}

export function useTileStyles(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state
  );
}
