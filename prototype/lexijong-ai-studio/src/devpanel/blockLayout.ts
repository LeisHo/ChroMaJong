import { useSyncExternalStore } from 'react';
import { storeChanged } from './changeBus.ts';

/**
 * Where the startup page's objects (a text, a display, a setting group...) sit: which panel and in which order, plus the
 * copies and deletions made in panel sizing mode. Memory only until the dev panel Save uploads it (extra.blockLayout).
 *  - panels: panel id -> instance ids in order. A block that is in no list sits in its home panel, in page order.
 *  - hidden: blocks deleted from the page.
 *  - clones: copy id ("base#n") -> id of the block it copies.
 *  - sizes: instance id -> c = width in columns of a 12-column row (default 12, the full row; objects side by side share the row),
 *    h = minimum height in px (snapped). Boxes that fit side by side sit side by side, in order.
 */
export interface BlockLayout {
  panels: Record<string, string[]>;
  hidden: string[];
  clones: Record<string, string>;
  sizes?: Record<string, { c?: number; h?: number }>;
}
let local: BlockLayout | null = null;
let remote: BlockLayout | null = null;
let cleared = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const valid = (l: unknown): l is BlockLayout => !!l && typeof l === 'object' && !!(l as BlockLayout).panels && typeof (l as BlockLayout).panels === 'object';

export const getBlockLayout = (): BlockLayout | null => (cleared ? null : local ?? remote);
export function setBlockLayout(l: BlockLayout | null): void {
  local = l;
  cleared = l === null;
  emit();
  storeChanged();
}
/** 2026-12-22: "Combine sets to build a hand" (header, text, example display) sits right above Hand types. Layouts saved before that have it at the end of the panel:
 *  they are moved once (the header's presence in the saved list marks a layout that has been dealt with). */
function migrateHandExample(l: BlockLayout): void {
  const list = l.panels.deck;
  const HEX = 'deck.handex-h';
  if (!Array.isArray(list) || list.includes(HEX) || (Array.isArray(l.hidden) && l.hidden.includes(HEX))) return;
  const at = list.indexOf('deck.handtypes-h');
  if (at < 0) return;
  const mine = ['deck.hand-text', 'deck.hand', 'deck.hand-points'];
  const rest = list.filter((x) => !mine.includes(x));
  const spot = rest.indexOf('deck.handtypes-h');
  l.panels = { ...l.panels, deck: [...rest.slice(0, spot), HEX, ...mine.filter((x) => list.includes(x) || x !== 'deck.hand-points'), ...rest.slice(spot)] };
}
export function setRemoteBlockLayout(l: unknown): void {
  if (valid(l)) {
    migrateHandExample(l);
    remote = { panels: l.panels, hidden: Array.isArray(l.hidden) ? l.hidden : [], clones: l.clones && typeof l.clones === 'object' ? l.clones : {}, sizes: (l as BlockLayout).sizes && typeof (l as BlockLayout).sizes === 'object' ? (l as BlockLayout).sizes : {} };
    emit();
  }
}
export function useBlockLayout(): BlockLayout | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getBlockLayout,
    getBlockLayout
  );
}
if (typeof window !== 'undefined') {
  (window as unknown as { chromaBlockLayout: unknown }).chromaBlockLayout = { get: getBlockLayout };
  window.addEventListener('chroma:reset-panels', () => setBlockLayout(null));
}
