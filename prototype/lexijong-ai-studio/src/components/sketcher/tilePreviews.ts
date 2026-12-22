import { useEffect, useState } from 'react';

/**
 * Saved tile previews (Tile look): a frozen picture of the tile exactly as it looked when saved (colors, shape, fill, border and the rest of the look).
 * Later look changes never alter a saved preview. They are reference only: nothing in decks, the game or the tile library reads them.
 * The list is a save key (mauvejaune.*), so it syncs with the other sketcher data; which ones are shown is a per-browser view setting.
 */
export const TILE_PREVIEWS_KEY = 'mauvejaune.tilelook.previews.v1';
const SHOWN_KEY = 'cmj.ui.lookpreviews';

export interface SavedTilePreview {
  id: string;
  name: string;
  /** The tile's drawing (SVG markup) as it was; ids inside are unique to this preview. */
  html: string;
  /** What the tile was, in words (shape, color, fill, count). */
  label: string;
  savedAt: string;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function loadTilePreviews(): SavedTilePreview[] {
  try {
    const v = JSON.parse(localStorage.getItem(TILE_PREVIEWS_KEY) ?? '[]');
    return Array.isArray(v) ? (v as SavedTilePreview[]).filter((p) => p && typeof p.id === 'string' && typeof p.html === 'string') : [];
  } catch {
    return [];
  }
}
export function saveTilePreviews(list: SavedTilePreview[]): void {
  try {
    localStorage.setItem(TILE_PREVIEWS_KEY, JSON.stringify(list));
  } catch {
    // storage full: the list stays as it was
  }
  notify();
}
export function loadShownPreviews(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function saveShownPreviews(ids: string[]): void {
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
  notify();
}

export function useTilePreviews(): { list: SavedTilePreview[]; shown: string[] } {
  const [state, setState] = useState(() => ({ list: loadTilePreviews(), shown: loadShownPreviews() }));
  useEffect(() => {
    const on = () => setState({ list: loadTilePreviews(), shown: loadShownPreviews() });
    listeners.add(on);
    window.addEventListener('storage', on);
    return () => {
      listeners.delete(on);
      window.removeEventListener('storage', on);
    };
  }, []);
  return state;
}

/** Give every id in a drawing a prefix of its own (and the references to it), so saved drawings never clash with each other or with the live tile. */
export function uniquifyIds(html: string, prefix: string): string {
  const ids = [...new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))].sort((a, b) => b.length - a.length);
  let out = html;
  for (const id of ids) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`id="${esc}"`, 'g'), `id="${prefix}${id}"`).replace(new RegExp(`#${esc}(?=[)"'])`, 'g'), `#${prefix}${id}`);
  }
  return out;
}

/** The saved drawing is plain SVG: anything that could run code is removed before it is shown. */
export function cleanPreviewHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/javascript:/gi, '');
}
