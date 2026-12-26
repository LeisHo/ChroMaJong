import { RESULTS_KEY, mergeResultCaches } from './resultCache.ts';
import { markSavesDirty } from './githubSync.ts';

/**
 * Calculated results that ship with the app (public/devpanel/results-seed.json). Each seed is applied to this browser's
 * saved results once: a seeded result joins the saved ones (the newest copy of the same entry wins, the examples of both are kept, up to 50);
 * nothing saved is removed. The browser's own Save then uploads them to GitHub.
 */
export async function applyResultsSeed(): Promise<void> {
  try {
    // "no-cache" = ask the server if the file changed (a 304 costs nothing); the file can be big.
    const r = await fetch('/devpanel/results-seed.json', { cache: 'no-cache' });
    if (!r.ok) return;
    // One seed ({id, entries}) or several in one file ({seeds: [{id, entries}, ...]}): each one is applied once per browser, by its own id.
    const file = (await r.json()) as { id?: string; entries?: Record<string, unknown>; seeds?: Array<{ id?: string; entries?: Record<string, unknown> }> };
    const seeds = file.seeds ?? [file];
    let before = localStorage.getItem(RESULTS_KEY);
    const start = before;
    for (const seed of seeds) {
      if (!seed.id || !seed.entries) continue;
      const flag = `chromajong.seeded.results.${seed.id}`;
      if (localStorage.getItem(flag)) continue;
      localStorage.setItem(flag, '1');
      // Add-only: the seeded entries join the saved ones; where both hold the same entry the newest wins and the examples of both are kept.
      // The seeded entries keep their own calculation times, so a result or pointer made in this browser after the seed was built wins (its examples are still joined).
      before = mergeResultCaches(before, JSON.stringify(seed.entries));
    }
    if (before !== start && before !== null) {
      localStorage.setItem(RESULTS_KEY, before);
      markSavesDirty(); // the page reloads right away: the next start uploads it
      // Open pages keep results in memory: start over once so they show the new ones.
      location.reload();
    }
  } catch {
    // no seed file (or offline): nothing to do
  }
}
