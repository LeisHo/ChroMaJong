/// <reference lib="webworker" />
import { activateDeck, estimateByDeals, runConstructor, type ConstructorSpec, type DeckSpec } from '../../../shared/mauveProbability.ts';
import { buildExamples, scoringForBuild } from '../../../shared/exampleBuilder.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';

self.onmessage = (e: MessageEvent<{ gen?: { want: number; existing: string[][][]; name?: string }; jobId: number; spec: ConstructorSpec; deck: DeckSpec; allDiff?: boolean; dealSize?: number; balance?: Record<string, number>; studyId?: string; maxExamples?: number; config: DeckConfig; scoring: DeckScoring }>) => {
  const { gen, jobId, spec, deck, allDiff, dealSize, balance, studyId, maxExamples, config, scoring } = e.data;
  try {
    if (gen) {
      // Generate examples: build hands straight from the rules (no counting, no odds).
      activateDeck(config, scoringForBuild(scoring, { id: studyId ?? '', name: gen.name, spec }));
      const out = buildExamples(spec, deck, { allDiff, studyId: studyId ?? '', want: gen.want, existing: gen.existing, maxMs: 2500 });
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
      // The exact count stopped at its limit: check random deals instead (each checked exactly) so the odds are still usable.
      let last = 0;
      const est = estimateByDeals(spec, deck, dealSize, 6_000_000, 12345, {
        maxMs: 20_000,
        onProgress: (f) => {
          if (Date.now() - last < 250) return;
          last = Date.now();
          (self as unknown as Worker).postMessage({ jobId, progress: f, phase: 'sampling' });
        },
      });
      if (est) result.sampled = est;
    }
    (self as unknown as Worker).postMessage({ jobId, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ jobId, error: String(err) });
  }
};
