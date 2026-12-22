import { useSyncExternalStore } from 'react';

/**
 * How outline and hatch tiles are drawn. Style A (classic) was removed on 2026-12-22 (Leis): everything draws as B, whatever an old
 * save says. The type still lists 'a' so old saved values read without errors; they are treated as 'b'.
 */
export type TileStyle = 'a' | 'b';
const KEY = 'chromajong.tileStyle';
const listeners = new Set<() => void>();

function read(): TileStyle {
  try {
    if (localStorage.getItem(KEY) !== 'b') localStorage.setItem(KEY, 'b'); // an old A is saved as B (synced)
  } catch {
    /* ignore */
  }
  return 'b';
}
let current: TileStyle = 'b';
if (typeof window !== 'undefined') current = read();

export function setTileStyle(_s: TileStyle): void {
  current = 'b';
  try {
    if (localStorage.getItem(KEY) !== 'b') localStorage.setItem(KEY, 'b');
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
    () => 'b'
  );
}
