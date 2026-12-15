/// <reference lib="webworker" />
import { activateDeck, runConstructor, type ConstructorSpec, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';

self.onmessage = (e: MessageEvent<{ jobId: number; spec: ConstructorSpec; deck: DeckSpec; allDiff?: boolean; dealSize?: number; balance?: Record<string, number>; config: DeckConfig; scoring: DeckScoring }>) => {
  const { jobId, spec, deck, allDiff, dealSize, balance, config, scoring } = e.data;
  try {
    activateDeck(config, scoring);
    const result = runConstructor(
      spec,
      deck,
      (f) => {
        (self as unknown as Worker).postMessage({ jobId, progress: f });
      },
      { allDiff, dealSize, balance }
    );
    (self as unknown as Worker).postMessage({ jobId, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ jobId, error: String(err) });
  }
};
