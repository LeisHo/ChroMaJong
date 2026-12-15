import { useSyncExternalStore } from 'react';
import type { ModelTile } from '../../../shared/deckConfig.ts';

/** What a click on a deck tile hands over while the tile look panel is waiting for one (its eye dropper). */
export interface PickedTile {
  tile: ModelTile;
  /** The tile's border settings as applied now (undefined = the usual). */
  borderColor: string | undefined;
  borderMul: number | undefined;
}

let handler: ((p: PickedTile) => void) | null = null;
const listeners = new Set<() => void>();
const notify = () => {
  if (typeof document !== 'undefined') document.body.classList.toggle('tile-picking', handler !== null);
  listeners.forEach((l) => l());
};

export function startTilePick(h: (p: PickedTile) => void): void {
  handler = h;
  notify();
}
export function stopTilePick(): void {
  handler = null;
  notify();
}
export const isTilePicking = (): boolean => handler !== null;
/** A tile was clicked: gives it to the waiting eye dropper. Returns true when it was used (the click then does nothing else). */
export function handleTilePick(p: PickedTile): boolean {
  if (!handler) return false;
  const h = handler;
  handler = null;
  notify();
  h(p);
  return true;
}
export function useTilePicking(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isTilePicking,
    () => false
  );
}
