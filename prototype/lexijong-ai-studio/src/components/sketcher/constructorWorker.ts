/// <reference lib="webworker" />
import { activateDeck, estimateByDeals, runConstructor, type ConstructorSpec, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';

self.onmessage = (e: MessageEvent<{ jobId: number; spec: ConstructorSpec; deck: DeckSpec; allDiff?: boolean; dealSize?: number; balance?: Record<string, number>; studyId?: string; maxExamples?: number; config: DeckConfig; scoring: DeckScoring }>) => {
  const { jobId, spec, deck, allDiff, dealSize, balance, studyId, maxExamples, config, scoring } = e.data;
  try {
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
