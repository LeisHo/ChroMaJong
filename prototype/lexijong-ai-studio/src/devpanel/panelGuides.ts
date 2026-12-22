import { useSyncExternalStore } from 'react';

/** Guide overlays of Panel sizing mode (Dev tools buttons): the snap grid and the gap lines. Remembered in this browser, never shown outside the mode. */
const KEY = 'chromajong.panelguides.v1';
export type Guides = { grid: boolean; gaps: boolean };
const read = (): Guides => {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { grid: o.grid === true, gaps: o.gaps === true };
  } catch {
    return { grid: false, gaps: false };
  }
};
let cur: Guides = typeof localStorage === 'undefined' ? { grid: false, gaps: false } : read();
const subs = new Set<() => void>();
export function setGuide(k: keyof Guides, v: boolean): void {
  cur = { ...cur, [k]: v };
  try {
    localStorage.setItem(KEY, JSON.stringify(cur));
  } catch {
    /* ignore */
  }
  subs.forEach((f) => f());
}
export const useGuides = (): Guides =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => cur,
  );
