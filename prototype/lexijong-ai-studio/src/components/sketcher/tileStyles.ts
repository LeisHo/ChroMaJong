import { useSyncExternalStore } from 'react';
import { setTileStyle } from '../../utils/tileStyle.tsx';
import { commitLookToDeck, getTileLook, hasDeckLookSink, legacyTileLook, loadTileLook, setLookPersist, setStyleLookFallback, type TileLook } from './tileLook.ts';

/**
 * Named tile styles. A style is how outline and hatch tiles are drawn (A or B) plus the tile look (sizes, spacing,
 * outline, hatch, colors, border) from the Tile look panel. Picking one switches both; editing the look saves into the
 * style that is picked. Style B is built in and cannot be deleted (Style A was removed).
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
      if (Array.isArray(p.styles) && p.styles.length > 0) {
        // Style A is gone: its entry is dropped (it only held the plain defaults) and every style draws as B.
        const kept = p.styles.filter((x) => x.id !== 'a').map((x) => ({ ...x, base: 'b' as const }));
        const styles = kept.length ? kept : [{ id: 'b', name: 'Style B', base: 'b' as const, look: EMPTY_LOOK, builtin: true }];
        return { styles, activeId: styles.some((x) => x.id === p.activeId) ? p.activeId : styles[0].id };
      }
    }
  } catch {
    /* fall through */
  }
  const legacy = legacyTileLook();
  return {
    styles: [{ id: 'b', name: 'Style B', base: 'b', look: legacy, builtin: true }],
    activeId: 'b',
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
  // While a deck is edited, picking a style copies its look into that deck (later edits stay in the deck).
  if (hasDeckLookSink()) commitLookToDeck(st.look);
  save();
  listeners.forEach((l) => l());
}
export function addTileStyle(name: string): void {
  const cur = activeStyle();
  const id = `s${Date.now().toString(36)}`;
  const st: TileStyleDef = { id, name: name.trim() || 'New style', base: 'b', look: hasDeckLookSink() ? getTileLook() : cur?.look ?? EMPTY_LOOK };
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
export function setTileStyleBase(id: string, _base: 'a' | 'b'): void {
  set({ ...state, styles: state.styles.map((x) => (x.id === id ? { ...x, base: 'b' as const } : x)) });
  if (id === state.activeId) setTileStyle('b');
}

setStyleLookFallback(() => activeStyle()?.look ?? EMPTY_LOOK);
// Edits of the tile look go into the picked style (when no deck is being edited).
setLookPersist((look) => {
  set({ ...state, styles: state.styles.map((x) => (x.id === state.activeId ? { ...x, look } : x)) });
});
// Start with the saved style in place.
if (typeof window !== 'undefined') {
  save(); // writes the cleaned list (Style A gone, everything B); a no-op when nothing changed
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
