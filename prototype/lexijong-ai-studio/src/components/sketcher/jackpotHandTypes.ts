import { whenSyncSettled } from './githubSync.ts';
import { SINGLE_COLOR_DECK_ID } from './singleColorDeck.ts';
import { REWORKED_DECK_ID } from './reworkedHandTypesDeck.ts';

/**
 * One-time addition (Leis, 12-26 EST, voice): four Jackpot hand types in "Cantonese - COLOR" and "Cantonese - STUDY (single color)".
 * The hand (14 tiles; rules in shared/jackpot.ts): the Specials set (all four different specials), one set of three in each
 * regular color with all shapes and all fills different inside each set (a P1 set), and one 14th tile, the only repeat.
 *   Jackpot+     the 14th tile is a second copy of a special in the player's own color (needs the game's identity, else it never pays)
 *   Jackpot any  the 14th tile is a special or a regular tile that shares the player's color, shape or fill (needs identity)
 * They are added SWITCHED OFF (Leis, 12-26 EST: "push the jackpot hands but make them inactive"); turn each on by hand in the sketcher. All four pay max points for now: the deck's max points when it has one, else JACKPOT_POINTS. Change the number in the hand type's Points box.
 * The concealed ones come first, so when both fit the concealed one is shown and paid once (equal points). Only these hand types are added, once per deck (a flag per deck: deleting one later keeps it deleted); nothing else in the deck is touched.
 */
export const JACKPOT_POINTS = 30;
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
const flagFor = (deckId: string): string => `chromajong.seeded.jackpot.${deckId}.20261226`;
const jpFlag = `chromajong.seeded.jp.${REWORKED_DECK_ID}.20261226`;
const SUFFIX: Record<string, string> = { [SINGLE_COLOR_DECK_ID]: '_sc', [REWORKED_DECK_ID]: '_rw' };

type Any = Record<string, any>;
const anyProps = (): Any => ({ color: { rel: 'any', values: [] }, count: { rel: 'any', values: [] }, shape: { rel: 'any', values: [] }, fill: { rel: 'any', values: [] } });
const slot = (size: number, kinds: string[], specials: 'allow' | 'exclude' | 'only', props: Any = anyProps()): Any => ({ size, kinds, specials, props, sequence: false, sharedCounts: [] });

const BASE = 'Nothing but the winning tile may be claimed when concealed; otherwise sets, the Specials set too, may be claimed under the deck\'s normal claim rules. ';
const VERSIONS: Array<{ key: string; name: string; extra: 'special' | 'color' | 'any'; concealed: boolean; description: string; userDescription: string }> = [
  {
    key: 'plusc', name: 'Jackpot+ Concealed', extra: 'color', concealed: true,
    description: 'Specials set + a red, a blue and a yellow set + a special in your color; nothing claimed',
    userDescription: 'The whole hand is concealed (nothing claimed, not even the Specials set; only the winning tile may be claimed). 14 tiles: all four different specials together, one red set, one blue set and one yellow set (inside each set every shape is different and every fill is different), and a 14th tile that is a second copy of the special in your own color (Plus red, Swirl blue, Squiggle yellow, Clover green). Needs a player color from the game identities. Pays max points.',
  },
  {
    key: 'anyc', name: 'Jackpot any Concealed', extra: 'any', concealed: true,
    description: 'Specials set + a red, a blue and a yellow set + a 14th tile sharing your color, shape or fill; nothing claimed',
    userDescription: 'The whole hand is concealed (nothing claimed, not even the Specials set; only the winning tile may be claimed). The same as Jackpot+ Concealed, but the 14th tile may be a special or a regular tile that matches you in color, shape or fill (one is enough). A special matches a shape only when you are that special; a Clover matches any fill. Needs a player identity. Pays max points.',
  },
  {
    key: 'plus', name: 'Jackpot+', extra: 'color', concealed: false,
    description: 'Specials set + a red, a blue and a yellow set + a special in your color',
    userDescription: 'The same hand as Jackpot+ Concealed, but sets (the Specials set too) may be claimed under the normal claim rules. If the Specials set is claimed or laid down, its replacement tile is the spare tile of the hand (15 tiles in hand, like any hand with a set of 4). Pays max points.',
  },
  {
    key: 'any', name: 'Jackpot any', extra: 'any', concealed: false,
    description: 'Specials set + a red, a blue and a yellow set + a 14th tile sharing your color, shape or fill',
    userDescription: 'The same hand as Jackpot any Concealed, but sets (the Specials set too) may be claimed under the normal claim rules. If the Specials set is claimed or laid down, its replacement tile is the spare tile of the hand. Pays max points.',
  },
];

export function jackpotHandTypes(suffix: string, points: number): Any[] {
  const set4 = slot(4, ['pure_triple', 'set_2same', 'set_1same'], 'only', { ...anyProps(), color: { rel: 'diff', values: [] }, shape: { rel: 'diff', values: [] }, fill: { rel: 'diff', values: [] } });
  const colored = (c: string): Any => slot(3, ['set_1same'], 'exclude', { ...anyProps(), color: { rel: 'same', values: [c] }, shape: { rel: 'diff', values: [] }, fill: { rel: 'diff', values: [] } });
  const one = slot(1, ['pure_triple', 'set_2same', 'set_1same'], 'allow');
  return VERSIONS.map((v) => ({
    id: `c_jackpot_${v.key}${suffix}`, name: v.name, kind: 'hand', points, migrated4: true,
    description: v.description, userDescription: v.userDescription,
    spec: {
      numSets: 5, uniform: false, slots: [set4, colored('red'), colored('blue'), colored('yellow'), one],
      hand: { props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, jackpot: { extra: v.extra, ...(v.concealed ? { concealed: true } : {}) } },
      bySize: true, sharedAll: false,
    },
  }));
}


/** Add the three Jackpot hand types to one deck (returns false when the deck already has them). */
export function addJackpotTo(deck: Any, suffix: string): boolean {
  const ws: Any = deck.workspace;
  if (!ws) return false;
  const cons: Any[] = (ws.constructors ??= []);
  const sc: Any = (ws.scoring ??= {});
  const max = Number(sc.maxPoints) > 0 ? Number(sc.maxPoints) : JACKPOT_POINTS;
  let changed = false;
  for (const c of jackpotHandTypes(suffix, max)) {
    if (cons.some((x) => x.id === c.id)) continue;
    // Switched off when added (Leis, 12-26 EST): an off type has no hand rule, so it never pays, is not in hints, the startup page or How to play.
    // Switching it on in the sketcher builds its hand rule from the type (the same way as for every other hand type).
    cons.push({ ...c, off: true });
    changed = true;
  }
  return changed;
}


/**
 * JP and JJ hands (Leis, voice, 12-26 10:50-10:55 AM EST), COLOR deck only (names: JP / JP Special = Specials set kept in hand, 14 tiles; JJ / JJ Special = Specials set claimed or laid down, 15 tiles, ends with a pair; the your-color pair is not offered): 15 tiles = the Specials set (one of each special) + three all-different (P0) sets of regular
 * tiles with no repeated tile + a pair. The pair: JP = any special, JP Special = the player's own special, JP Color = any tile in the player's color
 * (a regular pair tile may not repeat a tile of the sets). JP versions (Leis, 10:54 AM EST): 14 tiles, nothing exposed, the Specials set stays in the hand and the
 * 14th tile is one loose special (any / your own) instead of a pair; the plain versions: the Specials set is laid down or claimed (replacement tile) and the hand ends with a pair. Points are left blank for Leis to set. Added switched off.
 * Open: the winning tile may only be claimed if it finishes the Specials set (not enforced: with the set already laid down it never can).
 */
const JP_VERSIONS: Array<{ key: string; name: string; pair: 'special' | 'own' | 'color'; concealed: boolean; pairText: string }> = [
  { key: 'jp', name: 'JP', pair: 'special', concealed: true, pairText: 'one loose tile that is a second copy of any special' },
  { key: 'jps', name: 'JP Special', pair: 'own', concealed: true, pairText: 'one loose tile that is a second copy of your own special (the special of your player identity)' },
  { key: 'jj', name: 'JJ', pair: 'special', concealed: false, pairText: 'a pair of any special tile' },
  { key: 'jjs', name: 'JJ Special', pair: 'own', concealed: false, pairText: 'a pair of your own special tile (the special of your player identity)' },
];

export function jpHandTypes(suffix: string): Any[] {
  const set4 = slot(4, ['pure_triple', 'set_2same', 'set_1same'], 'only', { ...anyProps(), color: { rel: 'diff', values: [] }, shape: { rel: 'diff', values: [] }, fill: { rel: 'diff', values: [] } });
  const p0 = (): Any => slot(3, ['set_0same'], 'exclude', { ...anyProps(), color: { rel: 'diff', values: [] }, shape: { rel: 'diff', values: [] }, fill: { rel: 'diff', values: [] } });
  const pair = slot(2, ['pure_triple', 'set_2same', 'set_1same'], 'allow');
  pair.sharedCounts = [3];
  return JP_VERSIONS.map((v) => ({
    id: `c_${v.key}${suffix}`, name: v.name, kind: 'hand', migrated4: true,
    description: `Specials set + three all-different sets (no repeated tile) + ${v.pairText}${v.concealed ? '; the Specials set is not claimed' : ''}`,
    userDescription: `${v.concealed ? '14 tiles, nothing laid down or claimed: ' : '15 tiles: '}the Specials set (one of each special${v.concealed ? ', kept in your hand' : ', laid down or claimed under the normal claim rules'}), three all-different sets of regular tiles (every tile a different color, shape and fill inside its set) with no repeated tile among them, and ${v.pairText}.${v.concealed ? ' The loose tile is a copy of a special, so it does not count as a repeated tile.' : ' A regular pair tile may not repeat a tile of the three sets. The three all-different sets and the pair stay concealed.'} Only the winning tile may be claimed, and only if it finishes the Specials set. ${v.pair === 'special' ? '' : 'Needs a player identity special, else it never pays. '}Points are for Leis to set.`,
    spec: {
      numSets: 5, uniform: false, slots: [set4, p0(), p0(), p0(), v.concealed ? slot(1, ['pure_triple', 'set_2same', 'set_1same'], 'only') : pair],
      hand: { props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, jackpot: { extra: 'special', kind: 'jp', pair: v.pair, ...(v.concealed ? { concealed: true } : {}) } },
      bySize: true, sharedAll: false,
    },
  }));
}

/** Add the four JP/JJ hand types to a deck, switched off (returns false when all are there already). */
export function addJpTo(deck: Any, suffix: string): boolean {
  const ws: Any = deck.workspace;
  if (!ws) return false;
  const cons: Any[] = (ws.constructors ??= []);
  let changed = false;
  for (const c of jpHandTypes(suffix)) {
    if (cons.some((x) => x.id === c.id)) continue;
    cons.push({ ...c, off: true });
    changed = true;
  }
  return changed;
}

export function seedJackpotHandTypes(): void {
  void (async () => {
    try {
      const ids = Object.keys(SUFFIX);
      if (ids.every((id) => localStorage.getItem(flagFor(id))) && localStorage.getItem(jpFlag)) return;
      if (!(await whenSyncSettled())) return;
      const raw = localStorage.getItem(VARIANTS_KEY);
      if (!raw) return;
      const st = JSON.parse(raw) as { variants?: Any[] };
      if (!Array.isArray(st.variants)) return;
      let changed = false;
      const jpDeck = st.variants.find((v) => v.id === REWORKED_DECK_ID);
      if (jpDeck && !localStorage.getItem(jpFlag)) {
        // same rule as below: the flag is set only on a start where the types are already stored
        if (addJpTo(jpDeck, '_rw')) changed = true;
        else localStorage.setItem(jpFlag, '1');
      }
      for (const id of ids) {
        if (localStorage.getItem(flagFor(id))) continue;
        const deck = st.variants.find((v) => v.id === id);
        if (!deck) continue; // the deck is not there (yet): try next start
        // The flag is set only on a start where the four types are already stored: a page that opened before this ran (DECK EDIT) can still
        // write its old list over ours, and with the flag set at once they would never come back. Adding again is harmless (nothing is added twice).
        if (addJackpotTo(deck, SUFFIX[id])) changed = true;
        else localStorage.setItem(flagFor(id), '1');
      }
      if (changed) {
        const tries = Number(sessionStorage.getItem('chromajong.jackpotseed.tries') ?? '0');
        if (tries >= 3) return; // never reload in a loop
        sessionStorage.setItem('chromajong.jackpotseed.tries', String(tries + 1));
        localStorage.setItem(VARIANTS_KEY, JSON.stringify(st));
        window.location.reload();
      }
    } catch {
      /* tried again next start */
    }
  })();
}
