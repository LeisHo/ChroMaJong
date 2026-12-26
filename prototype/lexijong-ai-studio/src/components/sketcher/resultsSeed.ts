import { RESULTS_KEY, mergeResultCaches } from './resultCache.ts';
import { markSavesDirty } from './githubSync.ts';

/**
 * Calculated results that ship with the app (public/devpanel/results-seed.json). Each seed is applied to this browser's
 * saved results once: a seeded result joins the saved ones (the newest copy of the same entry wins, the examples of both are kept, up to 50);
 * nothing saved is removed. The browser's own Save then uploads them to GitHub.
 */
export async function applyResultsSeed(): Promise<void> {
  try {
    const r = await fetch('/devpanel/results-seed.json', { cache: 'no-store' });
    if (!r.ok) return;
    const seed = (await r.json()) as { id?: string; entries?: Record<string, unknown> };
    if (!seed.id || !seed.entries) return;
    const flag = `chromajong.seeded.results.${seed.id}`;
    if (localStorage.getItem(flag)) return;
    localStorage.setItem(flag, '1');
    const before = localStorage.getItem(RESULTS_KEY);
    // Add-only: the seeded entries join the saved ones; where both hold the same entry the newest wins and the examples of both are kept.
    // The seeded entries keep their own calculation times, so a result or pointer made in this browser after the seed was built wins (its examples are still joined).
    const after = mergeResultCaches(before, JSON.stringify(seed.entries));
    if (after !== before) {
      localStorage.setItem(RESULTS_KEY, after);
      markSavesDirty(); // the page reloads right away: the next start uploads it
      // Open pages keep results in memory: start over once so they show the new ones.
      location.reload();
    }
  } catch {
    // no seed file (or offline): nothing to do
  }
}
