import { DEFAULT_CONFIG } from '../shared/deckConfig.ts';
import { DEFAULT_DECK } from '../shared/mauveProbability.ts';
import { normalizeScoring } from '../shared/deckScoring.ts';
import type { DeckGameDef } from '../shared/deckGame.ts';
import { getRemoteMainDeck } from './devpanel/devSettings.ts';
import { scoringWithProps } from './components/sketcher/deckMigrate.ts';

const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
export const MAIN_DECK_KEY = 'chromajong.mainDeckId';

type Variant = { id: string; name: string; workspace: Record<string, unknown> };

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
  return { id: v.id, name: v.name, cfg: config, scoring, deck: ws.deck ?? { ...DEFAULT_DECK }, dealSize: ws.dealSize ?? 12, allDiff: false, studies: ws.constructors };
}

/** Decks saved in the Set Sketcher, ready for the main game (rules, tiles and deal size as saved). */
export function loadPlayableDecks(): DeckGameDef[] {
  try {
    const raw = localStorage.getItem(VARIANTS_KEY);
    if (!raw) return [];
    const st = JSON.parse(raw) as { variants?: Variant[] };
    return (st.variants ?? []).map(deckFromVariant);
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
 * deck named "Pair copy". Decks this browser has win; otherwise the copy saved with the dev panel settings on GitHub is used.
 */
export function resolveMainDeck(decks: DeckGameDef[], devVals: Record<string, string | number | boolean>): DeckGameDef | null {
  const id = devVals.selectGsMainDeck;
  if (typeof id === 'string' && id) {
    const d = decks.find((x) => x.id === id);
    if (d) return d;
  }
  const remote = getRemoteMainDeck();
  const wanted = typeof id === 'string' && id ? remote : null;
  if (wanted && wanted.id === id) return deckFromVariant(wanted);
  const pair = decks.find((d) => d.name.trim().toLowerCase() === 'pair copy');
  if (pair && !(typeof id === 'string' && id)) return pair;
  if (remote) return deckFromVariant(remote);
  return pair ?? null;
}
