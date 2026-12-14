import { useSyncExternalStore } from 'react';

/** Visual-only choice for how outline and hatch tiles are drawn: 'a' = classic, 'b' = filled-background outline and concentric rings. */
export type TileStyle = 'a' | 'b';
const KEY = 'chromajong.tileStyle';
const listeners = new Set<() => void>();

function read(): TileStyle {
  try {
    return localStorage.getItem(KEY) === 'b' ? 'b' : 'a';
  } catch {
    return 'a';
  }
}
let current: TileStyle = typeof window === 'undefined' ? 'a' : read();

export function setTileStyle(s: TileStyle): void {
  current = s;
  try {
    localStorage.setItem(KEY, s);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export function useTileStyle(): TileStyle {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => 'a'
  );
}

/** Small corner button that flips the outline / hatch rendering. */
export function TileStyleToggle() {
  const style = useTileStyle();
  return (
    <button
      type="button"
      onClick={() => setTileStyle(style === 'a' ? 'b' : 'a')}
      title="Switch how outline and hatch tiles are drawn"
      className="fixed bottom-2 right-2 z-[60] px-2 py-1 rounded-md bg-black/40 hover:bg-black/60 text-[10px] font-semibold tracking-wide text-[#F5F0E1]/80 backdrop-blur-sm"
    >
      Tile style {style.toUpperCase()}
    </button>
  );
}
