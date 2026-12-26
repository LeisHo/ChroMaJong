import { mergeResultCaches, RESULTS_KEY } from './resultCache.ts';
import { bundleLib, decodeWith, rawSave, TILE_LIB_KEY } from './tileLibrary.ts';
/** Everything the sketcher keeps in the browser (decks, studies, tile looks and styles, results), as one JSON bundle. */
export const BUNDLE_APP = 'chromajong-saves';
export interface SavesBundle {
  app: typeof BUNDLE_APP;
  version: 1;
  exportedAt: string;
  keys: Record<string, string>;
  /** Upload only: exportedAt of the GitHub copy this one was built on; the server refuses an upload when GitHub has moved on (removed before storing). */
  baseSynced?: string | null;
  /** Upload only, kept in GitHub's copy: the deck ids this save holds, and the ones that were really deleted (the server refuses a save that drops any other deck). */
  deckIds?: string[];
  deckGone?: string[];
  /** Kept in GitHub's copy: when (server clock, ms) each save was last edited by the device that uploaded it. Decides which change is the latest when two devices changed the same thing. */
  editedAt?: Record<string, number>;
}
export const SYNC_KEY = 'chromajong.syncmeta';
/** Result caches of older versions are never read again; keeping them out keeps the bundle small (Vercel limits a request to 4.5 MB). */
const OLD_CACHE = /^mauvejaune\.sketcher\.results\.v[123]$/;
export const isSaveKey = (k: string) => (k.startsWith('mauvejaune.') || k.startsWith('chromajong.')) && !k.includes('online_session') && !k.startsWith('chromajong.sync') && !OLD_CACHE.test(k);

export function collectSaves(): SavesBundle {
  const keys: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    // Compact text as stored (tile numbers + the tile library that explains them), so the bundle stays small.
    if (k && isSaveKey(k)) keys[k] = rawSave(k) ?? '';
  }
  return { app: BUNDLE_APP, version: 1, exportedAt: new Date().toISOString(), keys };
}

/** One save of a bundle as plain text (bundles of older versions hold plain text already; newer ones hold tile numbers). */
export const bundlePlain = (b: Pick<SavesBundle, 'keys'>, k: string): string | undefined => {
  const v = b.keys?.[k];
  return typeof v === 'string' ? decodeWith(v, bundleLib(b.keys)) : undefined;
};

export function parseBundle(text: string): SavesBundle {
  const b = JSON.parse(text) as Partial<SavesBundle>;
  if (b.app !== BUNDLE_APP || typeof b.keys !== 'object' || b.keys === null) throw new Error('This is not a ChroMaJong saves file.');
  return b as SavesBundle;
}

/** Writes the bundle into this browser (replacing the same keys) and returns how many keys were written. */
export function applySaves(b: SavesBundle): number {
  let n = 0;
  // A phone's browser keeps only about 5 MB per site. When a key does not fit, the old browser backup (it can be as big as the saves
  // themselves) is dropped to make room, and a key that still does not fit no longer stops the keys after it.
  const put = (k: string, v: string): boolean => {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch {
      try {
        localStorage.removeItem('chromajong.syncbackup');
        localStorage.setItem(k, v);
        return true;
      } catch {
        console.warn('ChroMaJong saves: no room in this browser for', k, v.length, 'characters');
        return false;
      }
    }
  };
  // Results first: they are what the collapsed hand type cards show.
  // The tile library of this browser is never replaced (its numbers must keep their meaning): incoming values are turned back into
  // plain text with the bundle's own library, and the browser compacts them again with its own.
  const lib = bundleLib(b.keys);
  const entries = Object.entries(b.keys).sort(([a], [c]) => Number(c === RESULTS_KEY) - Number(a === RESULTS_KEY));
  for (let [k, v] of entries) {
    if (!isSaveKey(k) || typeof v !== 'string' || k === TILE_LIB_KEY) continue;
    v = decodeWith(v, lib);
    // The result cache is only ever added to: calculations from both copies are kept.
    if (put(k, k === RESULTS_KEY ? mergeResultCaches(localStorage.getItem(k), v) : v)) n++;
  }
  return n;
}

export function downloadSaves(): number {
  const b = collectSaves();
  const blob = new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `chromajong-saves-${b.exportedAt.slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  return Object.keys(b.keys).length;
}
