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

/**
 * While the tile look panel is open it follows the tile clicked in "All tiles": the panel switches to that tile's type
 * (color, shape, count, fill or special) so it can be edited at once.
 */
let follow: ((t: ModelTile) => void) | null = null;
let looked: string | null = null;
export function setLookFollow(h: ((t: ModelTile) => void) | null): void {
  follow = h;
  if (!h) looked = null;
  listeners.forEach((l) => l());
}
/** A tile in All tiles was clicked: hands it to the open tile look panel. Returns true when the panel took it. */
export function followTilePick(tile: ModelTile): boolean {
  if (!follow) return false;
  looked = tile.key;
  follow(tile);
  listeners.forEach((l) => l());
  return true;
}
/** Key of the tile the tile look panel is showing (null while the panel is closed or nothing was picked). */
export function useLookedKey(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (follow ? looked : null),
    () => null
  );
}
