import { useSyncExternalStore } from 'react';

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
}
export interface CustomPanel {
  id: string;
  title: string;
  body: string;
}
export interface PanelLayout {
  rects: PanelRect[];
  custom: CustomPanel[];
}

const KEY = 'chromajong.panelLayout.v1';
let local: PanelLayout | null = null;
let remote: PanelLayout | null = null;
const subs = new Set<() => void>();
try {
  const raw = localStorage.getItem(KEY);
  if (raw) local = JSON.parse(raw) as PanelLayout;
} catch {
  local = null;
}
const valid = (l: unknown): l is PanelLayout => !!l && typeof l === 'object' && Array.isArray((l as PanelLayout).rects) && Array.isArray((l as PanelLayout).custom);
const emit = () => subs.forEach((f) => f());

/** What is shown: this browser's own layout, else the one saved with the dev panel settings. */
export const getPanelLayout = (): PanelLayout | null => local ?? remote;
export const getLocalPanelLayout = (): PanelLayout | null => local;
export function setRemotePanelLayout(l: unknown): void {
  if (valid(l)) {
    remote = l;
    emit();
  }
}
export function setPanelLayout(l: PanelLayout | null): void {
  local = l;
  try {
    if (l) localStorage.setItem(KEY, JSON.stringify(l));
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  emit();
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
if (typeof window !== 'undefined') (window as unknown as { chromaPanelLayout: unknown }).chromaPanelLayout = { get: getLocalPanelLayout };
