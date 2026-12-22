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
  sizes?: Record<string, { c?: number; h?: number; j?: boolean; g?: string }>;
  /** 1 once the 2026-12-22 row rules were applied: a box starts its own row unless its size entry says j (joined to the box before it). */
  rows?: number;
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
/** 2026-12-22: boxes no longer wrap by themselves: each box is on its own row unless it is joined to the box before it (size entry j).
 *  Layouts saved earlier got their rows only through automatic wrapping, so they simply become stacked. A set's title, description and display
 *  that were all narrowed to the same width (they had landed in one row) go back to full width, in the order title, description, display. */
function migrateRows(l: BlockLayout): void {
  if (l.rows) return;
  const list = l.panels.deck;
  const sizes = { ...(l.sizes ?? {}) };
  if (Array.isArray(list)) {
    let out = [...list];
    for (const x of list) {
      if (!x.startsWith('deck.set.') || !x.endsWith('.t')) continue;
      const base = x.slice(0, -2);
      const d = `${base}.d`;
      const ids = [x, base, d];
      const cs = ids.map((i) => sizes[i]?.c);
      if (!out.includes(base) || !out.includes(d) || cs[0] === undefined || cs[0] >= 12 || cs[1] !== cs[0] || cs[2] !== cs[0]) continue;
      for (const i of ids) {
        const e = { ...sizes[i] };
        delete e.c;
        if (e.h === undefined) delete sizes[i];
        else sizes[i] = e;
      }
      const at = out.indexOf(x);
      out = out.filter((i) => i !== base && i !== d);
      out.splice(out.indexOf(x) + 1, 0, d, base);
      void at;
    }
    l.panels = { ...l.panels, deck: out };
  }
  l.sizes = sizes;
  l.rows = 1;
}
export function setRemoteBlockLayout(l: unknown): void {
  if (valid(l)) {
    migrateHandExample(l);
    migrateRows(l);
    remote = { panels: l.panels, hidden: Array.isArray(l.hidden) ? l.hidden : [], clones: l.clones && typeof l.clones === 'object' ? l.clones : {}, sizes: (l as BlockLayout).sizes && typeof (l as BlockLayout).sizes === 'object' ? (l as BlockLayout).sizes : {}, rows: 1 };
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
