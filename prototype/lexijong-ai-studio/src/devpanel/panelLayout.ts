import { useSyncExternalStore } from 'react';
import { storeChanged } from './changeBus.ts';

/**
 * Startup page panel layout (dev panel "Panel sizing mode"). x and w are fractions of the container width, y and h are pixels,
 * so the layout scales with the window. Saved in this browser and with the dev panel Save (for everyone). No layout = the
 * original responsive grid.
 */
export interface PanelRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The height was dragged by hand: the panel keeps exactly this height (taller than its content leaves it empty; shorter squeezes the inner spacing). Unset = height follows the content. */
  fixedH?: boolean;
  /** Locked in panel sizing mode: it cannot be moved or resized, and no other panel pushes it; neighbours stop at the gap. */
  locked?: boolean;
  /** Panels with the same group id move together when one of them is dragged. */
  group?: string;
}
export interface CustomPanel {
  id: string;
  title: string;
  body: string;
}
export interface PanelLayout {
  rects: PanelRect[];
  custom: CustomPanel[];
  /** Width of the How to play panel as a fraction of the window width (it stays centered). Unset = the default width. */
  howToW?: number;
}

let local: PanelLayout | null = null;
let remote: PanelLayout | null = null;
const subs = new Set<() => void>();
const valid = (l: unknown): l is PanelLayout => !!l && typeof l === 'object' && Array.isArray((l as PanelLayout).rects) && Array.isArray((l as PanelLayout).custom);
const emit = () => subs.forEach((f) => f());

/** What is shown: this browser's own layout, else the one saved with the dev panel settings. */
let cleared = false;
export const getPanelLayout = (): PanelLayout | null => (cleared ? null : local ?? remote);
export const getLocalPanelLayout = (): PanelLayout | null => local;
export function setRemotePanelLayout(l: unknown): void {
  if (valid(l)) {
    remote = l;
    emit();
  }
}
/** True once the saved settings have been fetched (or failed), so sizing mode never captures the grid over a layout still on its way. */
let settled = typeof window === 'undefined';
export function markPanelLayoutSettled(): void {
  settled = true;
  emit();
}
export function usePanelLayoutSettled(): boolean {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => settled,
    () => settled
  );
}
export function setPanelLayout(l: PanelLayout | null): void {
  local = l;
  cleared = l === null; // Reset layout: the original grid, even over a saved layout, until the next Save
  // In memory only: lost on reload unless the dev panel Save uploads it.
  emit();
  storeChanged();
}
export function usePanelLayout(): PanelLayout | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getPanelLayout,
    getPanelLayout
  );
}
if (typeof window !== 'undefined') (window as unknown as { chromaPanelLayout: unknown }).chromaPanelLayout = { get: getPanelLayout };
