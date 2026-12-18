import { DEFAULT_CONFIG } from '../shared/deckConfig.ts';
import { DEFAULT_DECK } from '../shared/mauveProbability.ts';
import { normalizeScoring } from '../shared/deckScoring.ts';
import type { DeckGameDef } from '../shared/deckGame.ts';
import { scoringWithProps } from './components/sketcher/deckMigrate.ts';

const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
export const MAIN_DECK_KEY = 'chromajong.mainDeckId';

/** Decks saved in the Set Sketcher, ready for the main game (rules, tiles and deal size as saved). */
export function loadPlayableDecks(): DeckGameDef[] {
  try {
    const raw = localStorage.getItem(VARIANTS_KEY);
    if (!raw) return [];
    const st = JSON.parse(raw) as { variants?: Array<{ id: string; name: string; workspace: Record<string, unknown> }> };
    return (st.variants ?? []).map((v) => {
      const ws = v.workspace as { config?: typeof DEFAULT_CONFIG; scoring?: unknown; deck?: typeof DEFAULT_DECK; dealSize?: number };
      const config = ws.config ?? DEFAULT_CONFIG;
      const scoring = scoringWithProps(normalizeScoring(ws.scoring as never), config.props);
      return { id: v.id, name: v.name, cfg: config, scoring, deck: ws.deck ?? { ...DEFAULT_DECK }, dealSize: ws.dealSize ?? 12, allDiff: false };
    });
  } catch {
    return [];
  }
}

export function selectedMainDeck(): DeckGameDef | null {
  try {
    const id = localStorage.getItem(MAIN_DECK_KEY);
    if (!id) return null;
    return loadPlayableDecks().find((d) => d.id === id) ?? null;
  } catch {
    return null;
  }
}

/** The main game's deck: the one set in the dev panel (Game Setup > Rules > Main deck), else the deck named "Pair copy", else the built-in game. Only the dev panel changes it. */
export function resolveMainDeck(decks: DeckGameDef[], devVals: Record<string, string | number | boolean>): DeckGameDef | null {
  const id = devVals.selectGsMainDeck;
  if (typeof id === 'string' && id) {
    const d = decks.find((x) => x.id === id);
    if (d) return d;
  }
  return decks.find((d) => d.name.trim().toLowerCase() === 'pair copy') ?? null;
}
