import { PAIR_COPY_DECK } from './restorePairCopyDeck.ts';
import { RESULTS_KEY } from './resultCache.ts';
import { whenSyncSettled } from './githubSync.ts';

/**
 * One-time restore (2026-12-21): the deck "Pair copy", exactly as saved at 10:47 PM EST, goes back into the deck list, and any of its
 * 18 calculated hand types that the results cache no longer holds are added back. Nothing else is touched: other decks, studies, settings and
 * results stay as they are, the active deck does not change, and a deck of the same id that is already there is left alone.
 * Runs once per account: the flag is a synced save, so after any device has run it (or the deck was deleted again on purpose) it never runs again.
 */
const DECK_FLAG = 'chromajong.seeded.restore.paircopy.20261221';
const RESULTS_FLAG = 'chromajong.seeded.restore.paircopy.results.20261221';
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
const STUDIES_KEY = 'mauvejaune.sketcher.studies.v1';
const STUDIES_FLAG = 'chromajong.seeded.studies.cleared.20261222';

/**
 * One-time (2026-12-22, Leis): the Save study feature is gone, a deck is the save. The old saved studies (53, backed up in project files
 * as saves/old-studies-backup-2026-12-22.json) are cleared as a normal synced change, so no other browser can bring them back.
 * Decks, results, looks and settings are not touched.
 */
function clearOldStudies(): void {
  try {
    if (localStorage.getItem(STUDIES_FLAG)) return;
    if (localStorage.getItem(STUDIES_KEY) !== null && localStorage.getItem(STUDIES_KEY) !== '[]') localStorage.setItem(STUDIES_KEY, '[]');
    localStorage.setItem(STUDIES_FLAG, '1');
  } catch {
    /* next start */
  }
}

export function restorePairCopyDeck(): void {
  void (async () => {
    // Wait for the first check with GitHub: the saves (this restore's flags included) may only arrive with it. If it fails, try next start.
    if (localStorage.getItem(DECK_FLAG) && localStorage.getItem(RESULTS_FLAG) && localStorage.getItem(STUDIES_FLAG)) return;
    if (!(await whenSyncSettled())) return;
    clearOldStudies();
    restorePairCopyDeckNow();
    void restorePairCopyResults();
  })();
}

function restorePairCopyDeckNow(): void {
  try {
    if (localStorage.getItem(DECK_FLAG)) return;
    const raw = localStorage.getItem(VARIANTS_KEY);
    if (!raw) return; // a browser with no deck list yet gets its decks from GitHub; it asks again after that
    const st = JSON.parse(raw) as { activeId?: string; variants?: Array<{ id: string }> };
    if (!st || !Array.isArray(st.variants) || st.variants.length === 0) return;
    if (!st.variants.some((v) => v.id === PAIR_COPY_DECK.id)) {
      st.variants.push(PAIR_COPY_DECK as unknown as { id: string });
      localStorage.setItem(VARIANTS_KEY, JSON.stringify(st));
    }
    localStorage.setItem(DECK_FLAG, '1');
  } catch {
    /* leave it for the next start */
  }
}

/** Adds back the deck's calculated results that are missing (checked once the deck is back; waits for the network once). */
export async function restorePairCopyResults(): Promise<void> {
  try {
    if (!localStorage.getItem(DECK_FLAG) || localStorage.getItem(RESULTS_FLAG)) return;
    const r = await fetch('/devpanel/restore-pair-copy-results.json', { cache: 'no-store' });
    if (!r.ok) return;
    const seed = (await r.json()) as { entries?: Record<string, { t: number }> };
    if (!seed.entries) return;
    const all = JSON.parse(localStorage.getItem(RESULTS_KEY) ?? '{}') as Record<string, { t: number }>;
    let added = 0;
    for (const [k, e] of Object.entries(seed.entries)) {
      if (all[k]) continue;
      all[k] = { ...e, t: Date.now() }; // restored now, so it is not the next one to be trimmed
      added++;
    }
    if (added) localStorage.setItem(RESULTS_KEY, JSON.stringify(all));
    localStorage.setItem(RESULTS_FLAG, '1');
  } catch {
    /* offline: tried again next start */
  }
}
