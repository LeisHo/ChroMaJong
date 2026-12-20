import { RESULTS_KEY } from './resultCache.ts';

/**
 * Calculated results that ship with the app (public/devpanel/results-seed.json). Each seed is applied to this browser's
 * saved results once: a seeded result replaces the saved one for the same hand type (new examples replace the old ones, up to 50);
 * every other saved result is left alone. The browser's own Save then uploads them to GitHub.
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
    const all = JSON.parse(before ?? '{}') as Record<string, unknown>;
    Object.assign(all, seed.entries);
    const after = JSON.stringify(all);
    if (after !== before) {
      localStorage.setItem(RESULTS_KEY, after);
      // Open pages keep results in memory: start over once so they show the new ones.
      location.reload();
    }
  } catch {
    // no seed file (or offline): nothing to do
  }
}
