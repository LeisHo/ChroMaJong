import type { LexiconThemeId, LexiconTier } from './types.ts';

export interface LexiconThemeMeta {
  id: LexiconThemeId;
  name: string;
  tier: LexiconTier;
  tagline: string;
  ruleSummary: string;
  targetTiles: number;
  words: string[];
  wordsByLength: Record<number, string[]>;
  sentenceGrammar?: {
    pluralSubjects: string[];
    singularSubjects: string[];
    pluralVerbs: string[];
    singularVerbs: string[];
    objects: string[];
  };
}

export const SCRABBLE_POINTS: Record<string, number> = {
  A: 1, E: 1, I: 1, O: 1, U: 1, L: 1, N: 1, S: 1, T: 1, R: 1,
  D: 2, G: 2,
  B: 3, C: 3, M: 3, P: 3,
  F: 4, H: 4, V: 4, W: 4, Y: 4,
  K: 5,
  J: 8, X: 8,
  Q: 10, Z: 10,
};

const SEASONS_WORDS = ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'];

const ORBIT_WORDS = ['SUN', 'MOON', 'MARS', 'VENUS', 'EARTH', 'SATURN'];

const CARDS_WORDS = ['ACE', 'KING', 'CLUBS', 'QUEEN', 'SPADES', 'HEARTS'];

const COFFEE_WORDS = ['TEA', 'MILK', 'CAKE', 'LATTE', 'MOCHA', 'SCONE', 'BAGEL', 'COFFEE'];

const COLOR_WORDS = [
  'RED',
  'ORANGE',
  'YELLOW',
  'GREEN',
  'BLUE',
  'INDIGO',
  'VIOLET',
  'WHITE',
  'BLACK',
];

const GEM_WORDS = [
  'GEM',
  'RUBY',
  'JADE',
  'OPAL',
  'ONYX',
  'PEARL',
  'AMBER',
  'TOPAZ',
  'QUARTZ',
  'GARNET',
];

const FAUNA_WORDS = [
  'FOX', 'OWL', 'ELK',
  'BEAR', 'DEER', 'WOLF', 'HAWK', 'LYNX',
  'OTTER', 'MOOSE', 'RAVEN',
  'BADGER', 'FALCON',
];

const OCEAN_WORDS = [
  'SEA', 'EEL', 'KOI',
  'CRAB', 'SEAL', 'KELP', 'REEF', 'WAVE',
  'SHARK', 'WHALE', 'CORAL', 'SQUID',
  'WALRUS', 'TURTLE',
];

const KITCHEN_WORDS = [
  'FIG', 'OAT', 'YAM', 'TEA',
  'MISO', 'PLUM', 'LIME', 'RICE', 'BRIE', 'SOUP',
  'BASIL', 'CURRY', 'MANGO', 'OLIVE', 'PASTA',
  'GARLIC', 'PEPPER', 'GINGER',
];

const SENTENCE_GRAMMAR = {
  pluralSubjects: ['WE', 'CATS', 'DOGS', 'OWLS'],
  singularSubjects: ['FOX', 'MOM'],
  pluralVerbs: ['EAT', 'SEE', 'LOVE', 'BAKE'],
  singularVerbs: ['EATS', 'SEES', 'BAKES'],
  objects: ['IT', 'PIE', 'HAM', 'CAKE', 'MILK', 'FISH', 'GOLD'],
};

function dedupeAndSort(words: string[]): string[] {
  const unique = Array.from(
    new Set(words.map((w) => w.trim().toUpperCase()).filter((w) => /^[A-Z]+$/.test(w)))
  );
  return unique.sort((a, b) => a.length - b.length || a.localeCompare(b));
}

function groupByLength(words: string[]): Record<number, string[]> {
  const grouped: Record<number, string[]> = {};
  for (const w of words) {
    if (!grouped[w.length]) grouped[w.length] = [];
    grouped[w.length].push(w);
  }
  return grouped;
}

const sentenceAllWords = dedupeAndSort([
  ...SENTENCE_GRAMMAR.pluralSubjects,
  ...SENTENCE_GRAMMAR.singularSubjects,
  ...SENTENCE_GRAMMAR.pluralVerbs,
  ...SENTENCE_GRAMMAR.singularVerbs,
  ...SENTENCE_GRAMMAR.objects,
]);

const makeTheme = (
  id: LexiconThemeId,
  name: string,
  tier: LexiconTier,
  tagline: string,
  targetTiles: number,
  rawWords: string[],
  sentenceGrammar?: LexiconThemeMeta['sentenceGrammar']
): LexiconThemeMeta => {
  const words = dedupeAndSort(rawWords);
  return {
    id,
    name,
    tier,
    tagline,
    ruleSummary: sentenceGrammar
      ? `Form a 3-word sentence (Subject + Verb + Object) totaling ${targetTiles} tiles.`
      : `Combine valid words (3+ letters each) to total ${targetTiles} tiles.`,
    targetTiles,
    words,
    wordsByLength: groupByLength(words),
    sentenceGrammar,
  };
};

export const LEXICON_THEMES: Record<LexiconThemeId, LexiconThemeMeta> = {
  seasons: makeTheme(
    'seasons',
    'Four Seasons',
    'Small',
    'Spring, Summer, Autumn, Winter',
    12,
    SEASONS_WORDS
  ),
  orbit: makeTheme(
    'orbit',
    'Solar Orbit',
    'Small',
    'Sun, Moon & inner planets',
    9,
    ORBIT_WORDS
  ),
  cards: makeTheme(
    'cards',
    'Card Honors',
    'Small',
    'Suits & court ranks',
    9,
    CARDS_WORDS
  ),
  coffee: makeTheme(
    'coffee',
    'Coffee & Pastry',
    'Medium',
    'Cafe drinks & bakery staples',
    9,
    COFFEE_WORDS
  ),
  colors: makeTheme(
    'colors',
    'Core Colors',
    'Medium',
    'Rainbow shades, white & black',
    9,
    COLOR_WORDS
  ),
  gems: makeTheme(
    'gems',
    'Gemstones',
    'Medium',
    'Precious stones & minerals',
    9,
    GEM_WORDS
  ),
  fauna: makeTheme(
    'fauna',
    'Woodland Fauna',
    'Hard',
    'Forest mammals & birds of prey',
    10,
    FAUNA_WORDS
  ),
  ocean: makeTheme(
    'ocean',
    'Ocean & Tide',
    'Hard',
    'Marine life & coastal swells',
    10,
    OCEAN_WORDS
  ),
  kitchen: makeTheme(
    'kitchen',
    'World Kitchen',
    'Hardest',
    'Pantry staples, herbs & spices',
    10,
    KITCHEN_WORDS
  ),
  sentences: makeTheme(
    'sentences',
    '3-Word Sentences',
    'Hardest',
    'Subject + Verb + Object',
    10,
    sentenceAllWords,
    SENTENCE_GRAMMAR
  ),
};

export const LEXICON_ORDER: LexiconThemeId[] = [
  'seasons',
  'orbit',
  'cards',
  'coffee',
  'colors',
  'gems',
  'fauna',
  'ocean',
  'kitchen',
  'sentences',
];

export function getLongestLexiconWordLength(themeId: LexiconThemeId): number {
  const words = LEXICON_THEMES[themeId].words;
  return words.reduce((max, w) => Math.max(max, w.length), 0);
}

/**
 * Generates a finite letter pool containing ONLY letters that appear in the
 * active target lexicon. Scales inversely with dictionary frequency:
 * less frequent letters get more tiles (up to 12), most frequent get the minimum (6).
 * Vowels (A, E, I, O, U) receive a +40% tile count boost.
 */
export function buildThemeLetterCounts(themeId: LexiconThemeId, _playerCount: number): Record<string, number> {
  const MIN_COUNT = 6;
  const MAX_COUNT = 12;
  const VOWELS = 'AEIOU';
  const theme = LEXICON_THEMES[themeId];
  const freq: Record<string, number> = {};

  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    freq[ch] = 0;
  }

  for (const word of theme.words) {
    for (const ch of word) {
      freq[ch] = (freq[ch] || 0) + 1;
    }
  }

  const activeLetters = Object.keys(freq).filter((ch) => freq[ch] > 0);
  const counts: Record<string, number> = {};
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    counts[ch] = 0;
  }

  if (activeLetters.length === 0) return counts;

  const freqs = activeLetters.map((ch) => freq[ch]);
  const minFreq = Math.min(...freqs);
  const maxFreq = Math.max(...freqs);

  for (const ch of activeLetters) {
    let base: number;
    if (maxFreq === minFreq) {
      base = Math.round((MIN_COUNT + MAX_COUNT) / 2);
    } else {
      const t = (maxFreq - freq[ch]) / (maxFreq - minFreq);
      base = Math.round(MIN_COUNT + t * (MAX_COUNT - MIN_COUNT));
    }
    counts[ch] = VOWELS.includes(ch) ? Math.round(base * 1.4) : base;
  }

  return counts;
}
