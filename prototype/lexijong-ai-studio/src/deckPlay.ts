import { DEFAULT_CONFIG } from '../shared/deckConfig.ts';
import { withOneTimeFixes } from './components/sketcher/oneTimeFixes.ts';
import { DEFAULT_DECK } from '../shared/mauveProbability.ts';
import { normalizeScoring } from '../shared/deckScoring.ts';
import type { DeckGameDef } from '../shared/deckGame.ts';
import { getRemoteMainDeck } from './devpanel/devSettings.ts';
import { scoringWithProps } from './components/sketcher/deckMigrate.ts';
import { calcKey, getCachedResult } from './components/sketcher/resultCache.ts';
import { getDevValues } from './devpanel/devSettings.ts';

const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
export const MAIN_DECK_KEY = 'chromajong.mainDeckId';

type Variant = { id: string; name: string; workspace: Record<string, unknown>; examples?: Record<string, { examples: string[][][]; diverse?: string[][] }> };

/** A saved sketcher deck as the main game's deck definition. */
export function deckFromVariant(v: Variant): DeckGameDef {
  const ws = v.workspace as { constructors?: NonNullable<DeckGameDef['studies']>; config?: typeof DEFAULT_CONFIG; scoring?: unknown; deck?: typeof DEFAULT_DECK; dealSize?: number };
  const config = ws.config ?? DEFAULT_CONFIG;
  const base = scoringWithProps(normalizeScoring(ws.scoring as never), config.props);
  // A set of 4 whose "who can claim" is left on "Game default" can be claimed by anyone (older saves stored it as Nobody).
  const rowsArr = ((ws as { rows?: Array<{ id: string; claim?: string }> }).rows ?? []);
  const claimRules = (base.claimRules ?? []).map((r) => {
    if (r.scope !== 'none' || !r.rowId || (r.slot?.size ?? 3) < 4) return r;
    const explicit = r.rowId.startsWith('con:') ? (ws.constructors ?? []).find((c) => c.id === r.rowId.slice(4)) as { claim?: string } | undefined : rowsArr.find((x) => x.id === r.rowId);
    return explicit && !explicit.claim ? { ...r, scope: 'any' as const } : r;
  });
  const scoring = { ...base, claimRules };
  // Examples saved with the main deck (from the sketcher's calculated results), so a browser that never calculated them shows them at once.
  // (The user's private descriptions are left out: players never get them.)
  const studies = ws.constructors?.map((st0) => {
    const { userDescription: _private, ...st } = st0 as typeof st0 & { userDescription?: string };
    return v.examples?.[st.id] ? { ...st, savedExamples: v.examples[st.id] } : st;
  });
  const rows = (rowsArr as Array<{ id: string; name?: string; description?: string; points?: number }>).map((r) => ({ id: r.id, name: r.name ?? '', description: r.description, points: r.points }));
  return { id: v.id, name: v.name, cfg: config, scoring, deck: ws.deck ?? { ...DEFAULT_DECK }, dealSize: ws.dealSize ?? 12, allDiff: true, studies, rows };
}

/** Decks saved in the Set Sketcher, ready for the main game (rules, tiles and deal size as saved). */
export function loadPlayableDecks(): DeckGameDef[] {
  try {
    const raw = localStorage.getItem(VARIANTS_KEY);
    if (!raw) return [];
    const st = JSON.parse(raw) as { variants?: Variant[] };
    return withOneTimeFixes(st.variants ?? []).map(deckFromVariant);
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

/**
 * The main game's deck, the same for every player: the one chosen in the dev panel (Game Setup > Rules > Main deck), else the
 * deck with id deck_a0y4kyxufza (named "Pair copy" at first, now "Cantonese"). Decks this browser has win; otherwise the copy saved with the dev panel settings on GitHub is used.
 */
/** The deck the main game uses when none is chosen in the dev panel (was "Pair copy", now "Cantonese"). */
export const DEFAULT_MAIN_DECK_ID = 'deck_j965e8ahq7d'; // Cantonese - STUDY (Leis, 12-25)

export function resolveMainDeck(decks: DeckGameDef[], devVals: Record<string, string | number | boolean>): DeckGameDef | null {
  const id = devVals.selectGsMainDeck;
  if (typeof id === 'string' && id) {
    const d = decks.find((x) => x.id === id);
    if (d) return d;
  }
  const remote = getRemoteMainDeck();
  const wanted = typeof id === 'string' && id ? remote : null;
  if (wanted && wanted.id === id) return deckFromVariant(withOneTimeFixes([wanted])[0]);
  // The default is found by its id (the deck was renamed Cantonese); the old name is only a last resort.
  const pair = decks.find((d) => d.id === DEFAULT_MAIN_DECK_ID) ?? decks.find((d) => d.name.trim().toLowerCase() === 'pair copy');
  if (pair && !(typeof id === 'string' && id)) return pair;
  if (remote) return deckFromVariant(withOneTimeFixes([remote])[0]);
  return pair ?? null;
}


/**
 * The few examples of each set type and hand type of the main deck, taken from this browser's calculated results. The dev panel
 * Save uploads them with the main deck, so players see examples at once instead of searching for them.
 */
export function mainDeckExamples(): Record<string, { examples: string[][][]; diverse?: string[][] }> | null {
  try {
    const deck = resolveMainDeck(loadPlayableDecks(), getDevValues());
    if (!deck?.studies) return null;
    const out: Record<string, { examples: string[][][]; diverse?: string[][] }> = {};
    for (const st of deck.studies) {
      if (st.off) continue;
      const hit = getCachedResult(calcKey(st.spec, deck.deck, deck.allDiff, deck.dealSize, deck.cfg, deck.scoring));
      const r = hit?.result;
      if (!r) {
        if (st.savedExamples) out[st.id] = st.savedExamples; // keep what was saved before
        continue;
      }
      const examples = (r.examples ?? []).slice(0, 50) as string[][][];
      if (examples.length || r.diverseExample) out[st.id] = { examples, diverse: r.diverseExample as string[][] | undefined };
    }
    return out;
  } catch {
    return null;
  }
}
if (typeof window !== 'undefined') (window as unknown as { chromaMainDeckExamples: unknown }).chromaMainDeckExamples = mainDeckExamples;
