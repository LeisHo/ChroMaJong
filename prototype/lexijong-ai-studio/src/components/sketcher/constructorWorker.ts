/// <reference lib="webworker" />
import { activateDeck, countDealsExact, estimateByDeals, runConstructor, withoutSevenPairs, type ConstructorSpec, type DeckSpec } from '../../../shared/mauveProbability.ts';
import { buildExamples, scoringForBuild } from '../../../shared/exampleBuilder.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';

self.onmessage = (e: MessageEvent<{ gen?: { want: number; existing: string[][][]; name?: string; oddsById?: Record<string, number>; unpaid?: boolean }; jobId: number; spec: ConstructorSpec; deck: DeckSpec; allDiff?: boolean; dealSize?: number; balance?: Record<string, number>; studyId?: string; maxExamples?: number; config: DeckConfig; scoring: DeckScoring }>) => {
  const { gen, jobId, spec, deck, allDiff, dealSize, balance, studyId, maxExamples, config, scoring } = e.data;
  try {
    if (gen) {
      // Generate examples: build hands straight from the rules (no counting, no odds).
      activateDeck(config, scoringForBuild(scoring, { id: studyId ?? '', name: gen.name, spec }));
      const out = buildExamples(spec, deck, { allDiff, studyId: studyId ?? '', want: gen.want, existing: gen.existing, maxMs: 2500, oddsById: gen.oddsById, unpaid: gen.unpaid });
      (self as unknown as Worker).postMessage({ jobId, generated: out });
      return;
    }
    activateDeck(config, scoring);
    const result = runConstructor(
      spec,
      deck,
      (f) => {
        (self as unknown as Worker).postMessage({ jobId, progress: f });
      },
      { allDiff, dealSize, balance, studyId, maxExamples }
    );
    if (result.truncated && dealSize) {
      // The count stopped at its limit, so its number is only part of the answer and is never shown as the odds. First try to count the dealt hands exactly
      // (whole hands, each counted once, with pruning); if that is too big, check many random deals (each one exactly) and give the odds as an estimate.
      let last = 0;
      const tick = (f: number, phase: string) => {
        if (Date.now() - last < 250) return;
        last = Date.now();
        (self as unknown as Worker).postMessage({ jobId, progress: f, phase });
      };
      const ex = countDealsExact(spec, deck, dealSize, { maxMs: 60_000, maxLeaves: 3e8, onProgress: (f) => tick(f, 'counting') });
      if (ex) {
        result.p = ex.p;
        result.ways = ex.ways;
        result.total = ex.total;
        result.truncated = false;
        (result as { exactCount?: boolean }).exactCount = true;
      } else {
        const est = estimateByDeals(spec, deck, dealSize, 1_000_000_000, 12345, { maxMs: 60_000, onProgress: (f) => tick(f, 'sampling') });
        if (est) result.sampled = est;
      }
    }
    // Seven-pairs hands are examples of Nico types only.
    if (Array.isArray(result.examples)) result.examples = withoutSevenPairs(spec, result.examples as string[][][]);
    if (result.diverseExample && withoutSevenPairs(spec, [result.diverseExample as string[][]]).length === 0) result.diverseExample = undefined;
    (self as unknown as Worker).postMessage({ jobId, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ jobId, error: String(err) });
  }
};
