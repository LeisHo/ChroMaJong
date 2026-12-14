import { LEXICON_THEMES, SCRABBLE_POINTS, buildThemeLetterCounts } from './lexicons.ts';
import type {
  ExposedMeld,
  GameRoomState,
  HandComboOption,
  LexiconThemeId,
  MeldOption,
  PivotWordResult,
  PlayerState,
  Tile,
  TileSlot,
  WaitSuggestion,
  WordGroupView,
} from './types.ts';

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function normalizeBreaks(breaks: number[], handLength: number): number[] {
  return Array.from(
    new Set(breaks.filter((b) => Number.isInteger(b) && b >= 1 && b < handLength))
  ).sort((a, b) => a - b);
}

export function remapBreaksAfterRemoval(
  breaks: number[],
  oldLength: number,
  removedIndices: Set<number>
): number[] {
  const breakSet = new Set(breaks);
  const next: number[] = [];
  let newIdx = 0;
  let sawBreakSinceLastKept = false;
  let hadKept = false;

  for (let oldIdx = 0; oldIdx < oldLength; oldIdx++) {
    if (hadKept && breakSet.has(oldIdx)) {
      sawBreakSinceLastKept = true;
    }
    if (!removedIndices.has(oldIdx)) {
      if (hadKept && sawBreakSinceLastKept) {
        next.push(newIdx);
      }
      hadKept = true;
      sawBreakSinceLastKept = false;
      newIdx++;
    }
  }
  return next;
}

export function createDeckForTheme(themeId: LexiconThemeId, playerCount: number): {
  deck: Tile[];
  initialCounts: Record<string, number>;
} {
  const initialCounts = buildThemeLetterCounts(themeId, playerCount);
  const deck: Tile[] = [];
  let seq = 1;

  for (const [letter, count] of Object.entries(initialCounts)) {
    for (let i = 0; i < count; i++) {
      deck.push({
        id: `tile_${seq++}_${letter}`,
        letter,
        points: SCRABBLE_POINTS[letter] ?? 1,
      });
    }
  }

  return {
    deck: shuffleArray(deck),
    initialCounts,
  };
}

export function countLetters(tiles: Tile[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const tile of tiles) {
    counts[tile.letter] = (counts[tile.letter] || 0) + 1;
  }
  return counts;
}

export function canFormWordFromCounts(counts: Record<string, number>, word: string): boolean {
  const needed: Record<string, number> = {};
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    needed[ch] = (needed[ch] || 0) + 1;
    if (needed[ch] > (counts[ch] || 0)) {
      return false;
    }
  }
  return true;
}

export function subtractWordFromCounts(counts: Record<string, number>, word: string): Record<string, number> {
  const next = { ...counts };
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    next[ch] = (next[ch] || 0) - 1;
  }
  return next;
}

export function pickTilesForWord(pool: Tile[], word: string): Tile[] | null {
  const usedIds = new Set<string>();
  const picked: Tile[] = [];
  for (const ch of word) {
    const match = pool.find((t) => t.letter === ch && !usedIds.has(t.id));
    if (!match) return null;
    usedIds.add(match.id);
    picked.push(match);
  }
  return picked;
}

function solveSentencePartition(
  concealedTiles: Tile[],
  exposedMelds: ExposedMeld[]
): { words: string[]; tilesByWord: Tile[][] } | null {
  const theme = LEXICON_THEMES.sentences;
  const grammar = theme.sentenceGrammar;
  if (!grammar) return null;

  const totalCount =
    concealedTiles.length + exposedMelds.reduce((sum, m) => sum + m.tiles.length, 0);
  if (totalCount < theme.targetTiles) return null;
  if (exposedMelds.length > 3) return null;

  const exposedWords = exposedMelds.map((m) => m.word);
  const concealedCounts = countLetters(concealedTiles);

  const checkRoleAssignment = (
    subj: string,
    verb: string,
    obj: string
  ): { words: string[]; tilesByWord: Tile[][] } | null => {
    if (subj.length + verb.length + obj.length !== totalCount) return null;

    // Every exposed meld word must match one of the three sentence slots (distinctly)
    const slots = [subj, verb, obj];
    const slotTaken = [false, false, false];
    const slotTiles: Array<Tile[] | null> = [null, null, null];

    for (const meld of exposedMelds) {
      const idx = slots.findIndex((w, i) => !slotTaken[i] && w === meld.word);
      if (idx === -1) return null;
      slotTaken[idx] = true;
      slotTiles[idx] = meld.tiles;
    }

    // Remaining unexposed slots must be formed exactly from concealedTiles
    let remainingCounts = { ...concealedCounts };
    let remainingPool = [...concealedTiles];
    for (let i = 0; i < 3; i++) {
      if (slotTaken[i]) continue;
      if (!canFormWordFromCounts(remainingCounts, slots[i])) return null;
      remainingCounts = subtractWordFromCounts(remainingCounts, slots[i]);
      const picked = pickTilesForWord(remainingPool, slots[i]);
      if (!picked) return null;
      slotTiles[i] = picked;
      const pickedIds = new Set(picked.map((t) => t.id));
      remainingPool = remainingPool.filter((t) => !pickedIds.has(t.id));
    }

    if (remainingPool.length !== 0) return null;
    if (exposedWords.length > 0) {
      // Already matched all exposed melds
    }

    return {
      words: slots,
      tilesByWord: slotTiles as Tile[][],
    };
  };

  // Search plural combos
  for (const subj of grammar.pluralSubjects) {
    for (const verb of grammar.pluralVerbs) {
      const objLen = totalCount - subj.length - verb.length;
      if (objLen < 2) continue;
      for (const obj of grammar.objects) {
        if (obj.length !== objLen) continue;
        const res = checkRoleAssignment(subj, verb, obj);
        if (res) return res;
      }
    }
  }

  // Search singular combos
  for (const subj of grammar.singularSubjects) {
    for (const verb of grammar.singularVerbs) {
      const objLen = totalCount - subj.length - verb.length;
      if (objLen < 2) continue;
      for (const obj of grammar.objects) {
        if (obj.length !== objLen) continue;
        const res = checkRoleAssignment(subj, verb, obj);
        if (res) return res;
      }
    }
  }

  return null;
}

export function findWinningPartition(
  concealedTiles: Tile[],
  exposedMelds: ExposedMeld[],
  themeId: LexiconThemeId
): { words: string[]; tilesByWord: Tile[][] } | null {
  const theme = LEXICON_THEMES[themeId];
  const exposedCount = exposedMelds.reduce((sum, m) => sum + m.tiles.length, 0);
  if (concealedTiles.length + exposedCount < theme.targetTiles) {
    return null;
  }

  if (themeId === 'sentences') {
    return solveSentencePartition(concealedTiles, exposedMelds);
  }

  // Standard word-set modes: partition remaining concealedTiles into valid words (length >= 3)
  const remainingTarget = concealedTiles.length;
  if (remainingTarget === 0) {
    return {
      words: exposedMelds.map((m) => m.word),
      tilesByWord: exposedMelds.map((m) => m.tiles),
    };
  }

  const counts = countLetters(concealedTiles);
  const candidateWords = theme.words.filter(
    (w) => w.length >= 3 && w.length <= remainingTarget && canFormWordFromCounts(counts, w)
  );

  const search = (
    remCount: number,
    remCounts: Record<string, number>,
    startIndex: number
  ): string[] | null => {
    if (remCount === 0) return [];
    if (remCount < 3) return null;

    for (let i = startIndex; i < candidateWords.length; i++) {
      const word = candidateWords[i];
      if (word.length > remCount) continue;
      const nextRem = remCount - word.length;
      if (nextRem > 0 && nextRem < 3) continue;
      if (!canFormWordFromCounts(remCounts, word)) continue;

      const nextCounts = subtractWordFromCounts(remCounts, word);
      const tail = search(nextRem, nextCounts, i);
      if (tail !== null) {
        return [word, ...tail];
      }
    }
    return null;
  };

  const foundWords = search(remainingTarget, counts, 0);
  if (!foundWords) return null;

  let pool = [...concealedTiles];
  const concealedGroups: Tile[][] = [];
  for (const w of foundWords) {
    const picked = pickTilesForWord(pool, w);
    if (!picked) return null;
    concealedGroups.push(picked);
    const usedIds = new Set(picked.map((t) => t.id));
    pool = pool.filter((t) => !usedIds.has(t.id));
  }

  return {
    words: [...exposedMelds.map((m) => m.word), ...foundWords],
    tilesByWord: [...exposedMelds.map((m) => m.tiles), ...concealedGroups],
  };
}

export function findValidMeldsForDiscard(
  concealedTiles: Tile[],
  exposedMelds: ExposedMeld[],
  discardTile: Tile,
  themeId: LexiconThemeId
): MeldOption[] {
  const theme = LEXICON_THEMES[themeId];
  const combined = [...concealedTiles, discardTile];
  const counts = countLetters(combined);

  // Must leave at least 1 concealed tile to discard after exposing the meld
  const maxWordLength = concealedTiles.length; // combined.length - 1
  if (maxWordLength < 3) return [];

  if (themeId === 'sentences' && exposedMelds.length >= 2) {
    // Exposing a 3rd meld leaves 10 - totalExposed tiles; if it's not a win, you can't have 3 melds + leftover
    // Only allow if exposedMelds.length < 2 unless total equals 9 (never since max sentence word <= 6)
    return [];
  }

  const options: MeldOption[] = [];
  for (const word of theme.words) {
    if (word.length < 3 || word.length > maxWordLength) continue;
    if (!word.includes(discardTile.letter)) continue;
    if (!canFormWordFromCounts(counts, word)) continue;

    // Pick tiles prioritizing discardTile first for its matching letter
    let usedDiscard = false;
    const usedConcealedIds: string[] = [];
    const meldTiles: Tile[] = [];
    let valid = true;

    for (const ch of word) {
      if (!usedDiscard && ch === discardTile.letter) {
        usedDiscard = true;
        meldTiles.push(discardTile);
      } else {
        const match = concealedTiles.find(
          (t) => t.letter === ch && !usedConcealedIds.includes(t.id)
        );
        if (!match) {
          valid = false;
          break;
        }
        usedConcealedIds.push(match.id);
        meldTiles.push(match);
      }
    }

    if (!valid || !usedDiscard) continue;

    // Ensure remaining target tile count after exposing this meld can still be completed by words in this theme
    const currentExposedLen = exposedMelds.reduce((s, m) => s + m.tiles.length, 0);
    const remAfterMeld = theme.targetTiles - (currentExposedLen + word.length);
    if (remAfterMeld <= 0) continue;

    if (themeId !== 'sentences') {
      const lengths = Array.from(new Set(theme.words.map((w) => w.length)));
      const dp = new Array<boolean>(remAfterMeld + 1).fill(false);
      dp[0] = true;
      for (let i = 1; i <= remAfterMeld; i++) {
        for (const l of lengths) {
          if (i >= l && dp[i - l]) {
            dp[i] = true;
            break;
          }
        }
      }
      if (!dp[remAfterMeld]) continue;
    }

    // In sentences mode, verify the exposed meld set is compatible with at least one valid sentence structure
    if (themeId === 'sentences' && theme.sentenceGrammar) {
      const g = theme.sentenceGrammar;
      const nextExposedWords = [...exposedMelds.map((m) => m.word), word];
      const totalExposedLen = nextExposedWords.reduce((s, w) => s + w.length, 0);
      if (totalExposedLen >= theme.targetTiles) continue;

      const isCompatible = (
        subjects: string[],
        verbs: string[]
      ): boolean => {
        // Check if nextExposedWords (1 or 2 words) can fit into distinct [Subject, Verb, Object] slots
        if (nextExposedWords.length === 1) {
          const w = nextExposedWords[0];
          return subjects.includes(w) || verbs.includes(w) || g.objects.includes(w);
        }
        const [w1, w2] = nextExposedWords;
        const pairs: Array<[boolean, boolean]> = [
          [subjects.includes(w1), verbs.includes(w2)],
          [subjects.includes(w2), verbs.includes(w1)],
          [subjects.includes(w1), g.objects.includes(w2)],
          [subjects.includes(w2), g.objects.includes(w1)],
          [verbs.includes(w1), g.objects.includes(w2)],
          [verbs.includes(w2), g.objects.includes(w1)],
        ];
        return pairs.some(([a, b]) => a && b);
      };

      if (
        !isCompatible(g.pluralSubjects, g.pluralVerbs) &&
        !isCompatible(g.singularSubjects, g.singularVerbs)
      ) {
        continue;
      }
    }

    options.push({
      word,
      usedConcealedIds,
      tiles: meldTiles,
    });
  }

  // Sort longest words first, then alphabetically
  return options.sort((a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word));
}

export function computeUnseenLetterCounts(
  state: GameRoomState,
  viewerPlayerId: string
): Record<string, number> {
  const remaining = { ...state.initialLetterCounts };

  for (const player of state.players) {
    // Subtract all public discards
    for (const d of player.discards) {
      if (remaining[d.letter] > 0) remaining[d.letter]--;
    }
    // Subtract all exposed melds
    for (const meld of player.exposedMelds) {
      for (const t of meld.tiles) {
        if (remaining[t.letter] > 0) remaining[t.letter]--;
      }
    }
    // Subtract viewer's own concealed hand
    if (player.id === viewerPlayerId) {
      for (const t of player.concealedHand) {
        if (remaining[t.letter] > 0) remaining[t.letter]--;
      }
    }
  }

  if (state.pendingDiscard) {
    const ch = state.pendingDiscard.tile.letter;
    if (remaining[ch] > 0) remaining[ch]--;
  }

  return remaining;
}

export function findWaitsForHand(
  concealedTiles: Tile[],
  exposedMelds: ExposedMeld[],
  themeId: LexiconThemeId,
  unseenCounts: Record<string, number>
): WaitSuggestion[] {
  const exposedCount = exposedMelds.reduce((s, m) => s + m.tiles.length, 0);
  if (concealedTiles.length + exposedCount < LEXICON_THEMES[themeId].targetTiles - 1) {
    return [];
  }

  const waits: WaitSuggestion[] = [];
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if ((unseenCounts[ch] ?? 0) <= 0) continue;
    const virtualTile: Tile = {
      id: `wait_${ch}`,
      letter: ch,
      points: SCRABBLE_POINTS[ch] ?? 1,
    };
    const res = findWinningPartition([...concealedTiles, virtualTile], exposedMelds, themeId);
    if (res) {
      waits.push({
        letter: ch,
        remainingInUnseen: unseenCounts[ch] ?? 0,
        exampleWords: res.words,
      });
    }
  }

  return waits.sort((a, b) => b.remainingInUnseen - a.remainingInUnseen);
}

export function autoArrangeHand(
  concealedTiles: Tile[],
  themeId: LexiconThemeId
): { orderedTiles: Tile[]; matchedWords: Array<{ word: string; tileIds: string[] }> } {
  const theme = LEXICON_THEMES[themeId];
  let pool = [...concealedTiles];
  const matchedWords: Array<{ word: string; tileIds: string[] }> = [];
  const ordered: Tile[] = [];

  // Greedily extract the longest valid words present in concealedTiles
  // Prefer partitions that leave >= 3 tiles or 0 tiles
  const counts = countLetters(pool);
  const candidates = theme.words
    .filter((w) => w.length >= 3 && w.length <= pool.length && canFormWordFromCounts(counts, w))
    .sort((a, b) => b.length - a.length);

  for (const word of candidates) {
    const currentCounts = countLetters(pool);
    if (!canFormWordFromCounts(currentCounts, word)) continue;
    const remAfter = pool.length - word.length;
    if (remAfter > 0 && remAfter < 2) continue;

    const picked = pickTilesForWord(pool, word);
    if (!picked) continue;
    matchedWords.push({ word, tileIds: picked.map((t) => t.id) });
    ordered.push(...picked);
    const usedIds = new Set(picked.map((t) => t.id));
    pool = pool.filter((t) => !usedIds.has(t.id));
  }

  // Sort remaining loose tiles alphabetically
  pool.sort((a, b) => a.letter.localeCompare(b.letter));
  ordered.push(...pool);

  return { orderedTiles: ordered, matchedWords };
}

function isSentenceComboCompatible(words: string[], exposedMelds: ExposedMeld[]): boolean {
  const g = LEXICON_THEMES.sentences.sentenceGrammar;
  if (!g) return true;
  const all = [...exposedMelds.map((m) => m.word), ...words];
  if (all.length > 3) return false;
  const totalLen = all.reduce((s, w) => s + w.length, 0);
  if (totalLen > LEXICON_THEMES.sentences.targetTiles) return false;

  const checkRoles = (subjects: string[], verbs: string[]): boolean => {
    const backtrack = (idx: number, usedS: boolean, usedV: boolean, usedO: boolean): boolean => {
      if (idx === all.length) return true;
      const w = all[idx];
      if (!usedS && subjects.includes(w) && backtrack(idx + 1, true, usedV, usedO)) return true;
      if (!usedV && verbs.includes(w) && backtrack(idx + 1, usedS, true, usedO)) return true;
      if (!usedO && g.objects.includes(w) && backtrack(idx + 1, usedS, usedV, true)) return true;
      return false;
    };
    return backtrack(0, false, false, false);
  };

  return checkRoles(g.pluralSubjects, g.pluralVerbs) || checkRoles(g.singularSubjects, g.singularVerbs);
}

export function alignTilesToWord(
  pickedTiles: Tile[],
  targetWord: string
): { orderedTiles: Tile[]; slots: TileSlot[] } {
  const remaining = [...pickedTiles];
  const orderedTiles: Tile[] = [];
  const slots: TileSlot[] = [];

  for (const ch of targetWord) {
    const idx = remaining.findIndex((t) => t.letter === ch);
    if (idx !== -1) {
      const [tile] = remaining.splice(idx, 1);
      orderedTiles.push(tile);
      slots.push({ kind: 'tile', tileId: tile.id });
    } else {
      slots.push({ kind: 'missing', letter: ch });
    }
  }

  return { orderedTiles, slots };
}

function pickBestPartialTilesForWord(pool: Tile[], word: string): Tile[] {
  const remaining = [...pool];
  const picked: Tile[] = [];
  for (const ch of word) {
    const idx = remaining.findIndex((t) => t.letter === ch);
    if (idx !== -1) {
      const [tile] = remaining.splice(idx, 1);
      picked.push(tile);
    }
  }
  return picked;
}

function buildAttainableCounts(
  tiles: Tile[],
  unseenCounts?: Record<string, number>
): Record<string, number> | null {
  if (!unseenCounts) return null;
  const merged = { ...unseenCounts };
  for (const t of tiles) {
    merged[t.letter] = (merged[t.letter] || 0) + 1;
  }
  return merged;
}

/**
 * Recursively extracts as many non-overlapping single-word groups (complete or >= 3-letter partials)
 * as possible from `pool`, never grouping 2-letter fragments and skipping words whose missing
 * letters have already been depleted from unseen tiles.
 */
export function extractMaxPartialGroups(
  pool: Tile[],
  themeId: LexiconThemeId,
  unseenCounts?: Record<string, number>
): { groups: WordGroupView[]; leftovers: Tile[] } {
  if (pool.length < 3) {
    return { groups: [], leftovers: [...pool] };
  }

  const theme = LEXICON_THEMES[themeId];
  const attainable = buildAttainableCounts(pool, unseenCounts);
  const validWords = theme.words.filter(
    (w) => w.length >= 3 && (!attainable || canFormWordFromCounts(attainable, w))
  );

  interface SearchResult {
    groups: WordGroupView[];
    leftovers: Tile[];
    matchedCount: number;
    completeCount: number;
    missingCount: number;
  }

  const isBetter = (a: SearchResult, b: SearchResult): boolean => {
    if (a.matchedCount !== b.matchedCount) return a.matchedCount > b.matchedCount;
    if (a.completeCount !== b.completeCount) return a.completeCount > b.completeCount;
    if (a.missingCount !== b.missingCount) return a.missingCount < b.missingCount;
    return a.groups.length < b.groups.length;
  };

  const search = (remPool: Tile[], depth: number): SearchResult => {
    if (remPool.length < 3 || depth >= 4) {
      return {
        groups: [],
        leftovers: remPool,
        matchedCount: 0,
        completeCount: 0,
        missingCount: 0,
      };
    }

    const candidates: Array<{
      word: string;
      picked: Tile[];
      missing: number;
      score: number;
    }> = [];

    for (const word of validWords) {
      const picked = pickBestPartialTilesForWord(remPool, word);
      if (picked.length < 3) continue;
      const missing = word.length - picked.length;
      const isComplete = missing === 0;
      const score = (isComplete ? 1000 : 0) + picked.length * 25 - missing * 8;
      candidates.push({ word, picked, missing, score });
    }

    if (candidates.length === 0) {
      return {
        groups: [],
        leftovers: remPool,
        matchedCount: 0,
        completeCount: 0,
        missingCount: 0,
      };
    }

    candidates.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));
    const topCandidates = candidates.slice(0, 6);

    let best: SearchResult = {
      groups: [],
      leftovers: remPool,
      matchedCount: 0,
      completeCount: 0,
      missingCount: 0,
    };

    for (const cand of topCandidates) {
      const usedSet = new Set(cand.picked.map((t) => t.id));
      const nextPool = remPool.filter((t) => !usedSet.has(t.id));
      const sub = search(nextPool, depth + 1);

      const aligned = alignTilesToWord(cand.picked, cand.word);
      const isPartial = aligned.orderedTiles.length < cand.word.length;
      const group: WordGroupView = {
        word: cand.word,
        tileIds: aligned.orderedTiles.map((t) => t.id),
        isPartial,
        slots: aligned.slots,
      };

      const candidateResult: SearchResult = {
        groups: [group, ...sub.groups],
        leftovers: sub.leftovers,
        matchedCount: aligned.orderedTiles.length + sub.matchedCount,
        completeCount: (isPartial ? 0 : 1) + sub.completeCount,
        missingCount: cand.missing + sub.missingCount,
      };

      if (isBetter(candidateResult, best)) {
        best = candidateResult;
      }
    }

    return best;
  };

  const res = search(pool, 0);
  return { groups: res.groups, leftovers: res.leftovers };
}

function buildComboFromGroups(
  groups: WordGroupView[],
  leftovers: Tile[],
  isCompleteWin: boolean
): HandComboOption {
  const sortedGroups = [...groups].sort(
    (a, b) =>
      Number(a.isPartial) - Number(b.isPartial) ||
      b.tileIds.length - a.tileIds.length ||
      a.word.localeCompare(b.word)
  );
  const sortedLeftovers = [...leftovers].sort((a, b) => a.letter.localeCompare(b.letter));

  const orderedTileIds: string[] = [];
  const breaks: number[] = [];

  for (let i = 0; i < sortedGroups.length; i++) {
    orderedTileIds.push(...sortedGroups[i].tileIds);
    const hasMoreAfter = i < sortedGroups.length - 1 || sortedLeftovers.length > 0;
    if (hasMoreAfter) {
      breaks.push(orderedTileIds.length);
    }
  }

  orderedTileIds.push(...sortedLeftovers.map((t) => t.id));

  return {
    words: sortedGroups.map((g) => g.word),
    groups: sortedGroups,
    leftoverTileIds: sortedLeftovers.map((t) => t.id),
    orderedTileIds,
    breaks: normalizeBreaks(breaks, orderedTileIds.length),
    matchedCount: sortedGroups.reduce((s, g) => s + g.tileIds.length, 0),
    isCompleteWin,
  };
}

export function getRecommendedHandCombos(
  concealedTiles: Tile[],
  exposedMelds: ExposedMeld[],
  themeId: LexiconThemeId,
  unseenCounts?: Record<string, number>
): HandComboOption[] {
  const theme = LEXICON_THEMES[themeId];
  const minWinLen = themeId === 'sentences' ? 2 : 3;
  const counts = countLetters(concealedTiles);
  const attainable = buildAttainableCounts(concealedTiles, unseenCounts);
  const exposedLen = exposedMelds.reduce((s, m) => s + m.tiles.length, 0);
  const targetRemaining = theme.targetTiles - exposedLen;

  const formableWords = theme.words.filter(
    (w) => w.length >= minWinLen && w.length <= concealedTiles.length && canFormWordFromCounts(counts, w)
  );

  // 1. Collect valid non-overlapping complete word seeds
  const seedSets: Array<{ words: string[]; isWin: boolean }> = [];
  const seenSeedKeys = new Set<string>();

  const dfs = (chosen: string[], remCounts: Record<string, number>, remLen: number, startIdx: number) => {
    if (chosen.length > 0) {
      const key = [...chosen].sort().join('|');
      if (!seenSeedKeys.has(key)) {
        const isWin =
          remLen === 0 &&
          concealedTiles.length + exposedLen >= theme.targetTiles &&
          Boolean(findWinningPartition(concealedTiles, exposedMelds, themeId));
        const validSentence = themeId !== 'sentences' || isSentenceComboCompatible(chosen, exposedMelds);
        if (validSentence && (isWin || chosen.every((w) => w.length >= 3))) {
          seenSeedKeys.add(key);
          seedSets.push({ words: [...chosen], isWin });
        }
      }
    }

    if (chosen.length >= 3 || remLen < minWinLen) return;
    for (let i = startIdx; i < formableWords.length; i++) {
      const w = formableWords[i];
      if (w.length > remLen) continue;
      if (!canFormWordFromCounts(remCounts, w)) continue;
      const nextRem = remLen - w.length;
      if (nextRem > 0 && nextRem < minWinLen && exposedLen + (concealedTiles.length - nextRem) > targetRemaining) {
        continue;
      }
      dfs([...chosen, w], subtractWordFromCounts(remCounts, w), nextRem, i);
    }
  };

  dfs([], counts, concealedTiles.length, 0);

  const builtCombos: HandComboOption[] = [];

  // Materialize winning combos cleanly
  const winSeeds = seedSets.filter((s) => s.isWin);
  for (const ws of winSeeds) {
    let pool = [...concealedTiles];
    const groups: WordGroupView[] = [];
    for (const w of ws.words) {
      const picked = pickTilesForWord(pool, w);
      if (!picked) continue;
      const aligned = alignTilesToWord(picked, w);
      groups.push({
        word: w,
        tileIds: aligned.orderedTiles.map((t) => t.id),
        isPartial: false,
        slots: aligned.slots,
      });
      const usedSet = new Set(picked.map((t) => t.id));
      pool = pool.filter((t) => !usedSet.has(t.id));
    }
    if (pool.length === 0) {
      builtCombos.push(buildComboFromGroups(groups, [], true));
    }
  }

  if (builtCombos.length > 0) {
    const unique = new Map<string, HandComboOption>();
    for (const c of builtCombos) {
      const sig = c.groups.map((g) => g.word).sort().join('|');
      if (!unique.has(sig)) unique.set(sig, c);
    }
    return Array.from(unique.values()).slice(0, 6);
  }

  // 2. Materialize non-winning complete-word seeds + pack ALL remaining tiles with 3+ letter partials
  const nonWinSeeds = seedSets.filter((s) => !s.isWin);
  for (const s of nonWinSeeds) {
    let pool = [...concealedTiles];
    const seedGroups: WordGroupView[] = [];
    let ok = true;
    for (const w of s.words) {
      const picked = pickTilesForWord(pool, w);
      if (!picked) {
        ok = false;
        break;
      }
      const aligned = alignTilesToWord(picked, w);
      seedGroups.push({
        word: w,
        tileIds: aligned.orderedTiles.map((t) => t.id),
        isPartial: false,
        slots: aligned.slots,
      });
      const usedSet = new Set(picked.map((t) => t.id));
      pool = pool.filter((t) => !usedSet.has(t.id));
    }
    if (!ok) continue;

    const { groups: extraPartials, leftovers } = extractMaxPartialGroups(
      pool,
      themeId,
      unseenCounts
    );
    builtCombos.push(buildComboFromGroups([...seedGroups, ...extraPartials], leftovers, false));
  }

  // 3. Also evaluate strong 3+ letter partial anchors (skipping words whose missing letters are depleted)
  const partialAnchors: Array<{ word: string; picked: Tile[]; missing: number }> = [];
  for (const w of theme.words) {
    if (w.length < 3 || w.length > concealedTiles.length + 3) continue;
    if (attainable && !canFormWordFromCounts(attainable, w)) continue;
    const picked = pickBestPartialTilesForWord(concealedTiles, w);
    if (picked.length >= 3 && picked.length < w.length) {
      partialAnchors.push({ word: w, picked, missing: w.length - picked.length });
    }
  }
  partialAnchors.sort(
    (a, b) => a.missing - b.missing || b.picked.length - a.picked.length || a.word.localeCompare(b.word)
  );

  for (const anchor of partialAnchors.slice(0, 6)) {
    const usedSet = new Set(anchor.picked.map((t) => t.id));
    const remPool = concealedTiles.filter((t) => !usedSet.has(t.id));
    const aligned = alignTilesToWord(anchor.picked, anchor.word);
    const anchorGroup: WordGroupView = {
      word: anchor.word,
      tileIds: aligned.orderedTiles.map((t) => t.id),
      isPartial: true,
      slots: aligned.slots,
    };
    const { groups: extraPartials, leftovers } = extractMaxPartialGroups(
      remPool,
      themeId,
      unseenCounts
    );
    builtCombos.push(buildComboFromGroups([anchorGroup, ...extraPartials], leftovers, false));
  }

  if (builtCombos.length === 0) return [];

  // Deduplicate by exact group word+length composition
  const uniqueMap = new Map<string, HandComboOption>();
  for (const combo of builtCombos) {
    const sig = combo.groups
      .map((g) => `${g.word}:${g.tileIds.length}`)
      .sort()
      .join('|');
    if (!uniqueMap.has(sig)) {
      uniqueMap.set(sig, combo);
    }
  }

  const deduped = Array.from(uniqueMap.values());
  const maxMatched = Math.max(...deduped.map((c) => c.matchedCount));
  const completeTileCount = (c: HandComboOption) =>
    c.groups.reduce((s, g) => s + (g.isPartial ? 0 : g.tileIds.length), 0);
  const missingTotal = (c: HandComboOption) =>
    c.groups.reduce((s, g) => s + (g.word.length - g.tileIds.length), 0);

  // Filter out bad/dominated combos while retaining complete-word choices and top-coverage combos
  const strong = deduped.filter((c) => {
    const hasComplete = completeTileCount(c) > 0;
    if (c.matchedCount >= maxMatched - 1) return true;
    if (hasComplete && c.matchedCount >= maxMatched - 2) return true;
    return false;
  });

  strong.sort(
    (a, b) =>
      b.matchedCount - a.matchedCount ||
      completeTileCount(b) - completeTileCount(a) ||
      missingTotal(a) - missingTotal(b) ||
      a.groups.length - b.groups.length
  );

  return strong.slice(0, 8);
}

function matchSubsequenceWord(
  tiles: Tile[],
  words: string[],
  maxMissingAllowed: number
): { word: string; slots: TileSlot[] } | null {
  if (tiles.length < 3) return null;
  const subLetters = tiles.map((t) => t.letter).join('');

  let best: { word: string; missing: number } | null = null;
  for (const w of words) {
    if (w.length < 3 || w.length <= tiles.length) continue;
    const missing = w.length - tiles.length;
    if (missing > maxMissingAllowed) continue;

    // Check if `subLetters` is an ordered subsequence of `w`
    let si = 0;
    for (let wi = 0; wi < w.length && si < subLetters.length; wi++) {
      if (w[wi] === subLetters[si]) si++;
    }
    if (si === subLetters.length) {
      if (!best || missing < best.missing || (missing === best.missing && w.localeCompare(best.word) < 0)) {
        best = { word: w, missing };
      }
    }
  }

  if (!best) return null;

  const slots: TileSlot[] = [];
  let ti = 0;
  for (const ch of best.word) {
    if (ti < tiles.length && tiles[ti].letter === ch) {
      slots.push({ kind: 'tile', tileId: tiles[ti].id });
      ti++;
    } else {
      slots.push({ kind: 'missing', letter: ch });
    }
  }
  return { word: best.word, slots };
}

export interface DetectedRackGroup extends WordGroupView {
  indices: number[];
}

export function detectDisplayedWordGroups(
  concealedTiles: Tile[],
  breaks: number[],
  themeId: LexiconThemeId,
  unseenCounts?: Record<string, number>
): DetectedRackGroup[] {
  const theme = LEXICON_THEMES[themeId];
  const validWords = theme.words.filter((w) => w.length >= 3);
  const attainable = buildAttainableCounts(concealedTiles, unseenCounts);
  const attainablePartialWords = attainable
    ? validWords.filter((w) => canFormWordFromCounts(attainable, w))
    : validWords;
  const wordSet = new Set(validWords);
  const breakSet = new Set(normalizeBreaks(breaks, concealedTiles.length));

  // Split concealedTiles into contiguous rack segments by user spaces
  const segments: Array<{ tiles: Tile[]; startIdx: number }> = [];
  let curTiles: Tile[] = [];
  let startIdx = 0;
  for (let i = 0; i < concealedTiles.length; i++) {
    if (breakSet.has(i) && curTiles.length > 0) {
      segments.push({ tiles: curTiles, startIdx });
      curTiles = [];
      startIdx = i;
    }
    curTiles.push(concealedTiles[i]);
  }
  if (curTiles.length > 0) {
    segments.push({ tiles: curTiles, startIdx });
  }

  const displayed: DetectedRackGroup[] = [];

  for (const seg of segments) {
    if (seg.tiles.length < 3) continue;

    const fullLetters = seg.tiles.map((t) => t.letter).join('');
    if (wordSet.has(fullLetters)) {
      displayed.push({
        word: fullLetters,
        tileIds: seg.tiles.map((t) => t.id),
        indices: seg.tiles.map((_, off) => seg.startIdx + off),
        isPartial: false,
        slots: seg.tiles.map((t) => ({ kind: 'tile', tileId: t.id })),
      });
      continue;
    }

    // If the entire separated segment is an ordered subsequence of a single word (e.g. ORNGE -> ORANGE, EEN -> GREEN)
    if (breaks.length > 0 && seg.tiles.length <= 6) {
      const partialWhole = matchSubsequenceWord(seg.tiles, attainablePartialWords, 4);
      if (partialWhole) {
        displayed.push({
          word: partialWhole.word,
          tileIds: seg.tiles.map((t) => t.id),
          indices: seg.tiles.map((_, off) => seg.startIdx + off),
          isPartial: true,
          slots: partialWhole.slots,
        });
        continue;
      }
    }

    // Scan left-to-right for contiguous complete words OR 3+ letter partial windows (e.g. EEN inside DEEN)
    let pos = 0;
    while (pos <= seg.tiles.length - 3) {
      let matchedLen = 0;

      // Priority 1: complete contiguous word inside segment
      for (let len = seg.tiles.length - pos; len >= 3; len--) {
        const slice = seg.tiles.slice(pos, pos + len);
        const sub = slice.map((t) => t.letter).join('');
        if (wordSet.has(sub)) {
          matchedLen = len;
          displayed.push({
            word: sub,
            tileIds: slice.map((t) => t.id),
            indices: slice.map((_, off) => seg.startIdx + pos + off),
            isPartial: false,
            slots: slice.map((t) => ({ kind: 'tile', tileId: t.id })),
          });
          break;
        }
      }

      // Priority 2: contiguous 3+ letter partial window (missing <= 2 letters, e.g. EEN -> GREEN)
      if (matchedLen === 0) {
        const maxWin = Math.min(5, seg.tiles.length - pos);
        for (let len = maxWin; len >= 3; len--) {
          const slice = seg.tiles.slice(pos, pos + len);
          const partial = matchSubsequenceWord(slice, attainablePartialWords, 2);
          if (partial) {
            matchedLen = len;
            displayed.push({
              word: partial.word,
              tileIds: slice.map((t) => t.id),
              indices: slice.map((_, off) => seg.startIdx + pos + off),
              isPartial: true,
              slots: partial.slots,
            });
            break;
          }
        }
      }

      pos += matchedLen > 0 ? matchedLen : 1;
    }
  }

  return displayed;
}

export function pivotHandToWord(
  concealedTiles: Tile[],
  currentGroups: DetectedRackGroup[],
  targetWord: string,
  themeId: LexiconThemeId,
  unseenCounts?: Record<string, number>
): PivotWordResult | null {
  const counts = countLetters(concealedTiles);
  if (!canFormWordFromCounts(counts, targetWord)) return null;

  const byId = new Map(concealedTiles.map((t) => [t.id, t]));
  // Preserve as many already-displayed COMPLETE or PARTIAL groups as possible without disruption
  const groupCount = currentGroups.length;
  let bestPickedIds: string[] | null = null;
  let bestIntactGroups: DetectedRackGroup[] = [];
  let minDisruptedCost = Infinity;

  const maxMask = Math.min((1 << groupCount) - 1, 63);
  for (let mask = maxMask; mask >= 0; mask--) {
    const intact: DetectedRackGroup[] = [];
    const protectedIds = new Set<string>();
    let disruptedCost = 0;
    for (let g = 0; g < groupCount; g++) {
      if ((mask & (1 << g)) !== 0) {
        intact.push(currentGroups[g]);
        currentGroups[g].tileIds.forEach((id) => protectedIds.add(id));
      } else {
        // Disrupting a complete word costs more than disrupting a partial group
        disruptedCost += currentGroups[g].isPartial ? 1 : 4;
      }
    }
    if (disruptedCost >= minDisruptedCost) continue;

    const freeTiles = concealedTiles.filter((t) => !protectedIds.has(t.id));
    const freeCounts = countLetters(freeTiles);
    if (canFormWordFromCounts(freeCounts, targetWord)) {
      const picked = pickTilesForWord(freeTiles, targetWord);
      if (picked) {
        minDisruptedCost = disruptedCost;
        bestPickedIds = picked.map((t) => t.id);
        bestIntactGroups = intact;
      }
    }
  }

  if (!bestPickedIds) return null;

  const usedSet = new Set<string>(bestPickedIds);
  for (const g of bestIntactGroups) {
    g.tileIds.forEach((id) => usedSet.add(id));
  }

  const leftoversPool = concealedTiles.filter((t) => !usedSet.has(t.id));
  const { groups: extraGroups, leftovers } = extractMaxPartialGroups(
    leftoversPool,
    themeId,
    unseenCounts
  );

  const targetTiles = bestPickedIds.map((id) => byId.get(id)!).filter(Boolean);
  const targetGroup: WordGroupView = {
    word: targetWord,
    tileIds: bestPickedIds,
    isPartial: false,
    slots: targetTiles.map((t) => ({ kind: 'tile', tileId: t.id })),
  };

  const intactViews: WordGroupView[] = bestIntactGroups.map((g) => ({
    word: g.word,
    tileIds: g.tileIds,
    isPartial: g.isPartial,
    slots: g.slots,
  }));

  const allGroups = [...intactViews, targetGroup, ...extraGroups];
  const orderedIds: string[] = [];
  const breaks: number[] = [];

  allGroups.forEach((grp, idx) => {
    orderedIds.push(...grp.tileIds);
    if (idx < allGroups.length - 1 || leftovers.length > 0) {
      breaks.push(orderedIds.length);
    }
  });

  leftovers.sort((a, b) => a.letter.localeCompare(b.letter));
  orderedIds.push(...leftovers.map((t) => t.id));

  if (orderedIds.some((id) => !byId.has(id))) return null;

  return {
    orderedTileIds: orderedIds,
    breaks: normalizeBreaks(breaks, orderedIds.length),
    formedWords: allGroups.filter((g) => !g.isPartial).map((g) => g.word),
    groups: allGroups,
  };
}

export interface AlternateWordHint {
  word: string;
  colorIndex: number;
  tileIds: string[];
  pivotResult: PivotWordResult;
}

export function getAlternateWordPivots(
  concealedTiles: Tile[],
  breaks: number[],
  themeId: LexiconThemeId,
  unseenCounts?: Record<string, number>
): {
  displayedGroups: DetectedRackGroup[];
  alternates: AlternateWordHint[];
  tileHintById: Map<string, { word: string; colorIndex: number; pivotResult: PivotWordResult }>;
} {
  const displayedGroups = detectDisplayedWordGroups(concealedTiles, breaks, themeId, unseenCounts);
  const displayedCompleteWordsSet = new Set(
    displayedGroups.filter((g) => !g.isPartial).map((g) => g.word)
  );
  const displayedTileIds = new Set(displayedGroups.flatMap((g) => g.tileIds));

  const theme = LEXICON_THEMES[themeId];
  const counts = countLetters(concealedTiles);

  const candidateAltWords = theme.words.filter(
    (w) =>
      w.length >= 3 &&
      w.length <= concealedTiles.length &&
      !displayedCompleteWordsSet.has(w) &&
      canFormWordFromCounts(counts, w)
  );

  const rankedAlts: Array<{
    word: string;
    pivotResult: PivotWordResult;
    disruptedCompleteCount: number;
    looseUsedCount: number;
    totalGroupedCount: number;
  }> = [];

  const initialCompleteCount = displayedGroups.filter((g) => !g.isPartial).length;

  for (const w of candidateAltWords) {
    const pivot = pivotHandToWord(concealedTiles, displayedGroups, w, themeId, unseenCounts);
    if (!pivot) continue;
    const intactComplete = displayedGroups.filter(
      (g) => !g.isPartial && pivot.formedWords.includes(g.word)
    ).length;
    const disruptedCompleteCount = initialCompleteCount - intactComplete;
    const targetGrp = pivot.groups.find((g) => !g.isPartial && g.word === w);
    const wTileIds = targetGrp ? targetGrp.tileIds : [];
    const looseUsedCount = wTileIds.filter((id) => !displayedTileIds.has(id)).length;
    const totalGroupedCount = pivot.groups.reduce((s, g) => s + g.tileIds.length, 0);

    rankedAlts.push({
      word: w,
      pivotResult: pivot,
      disruptedCompleteCount,
      looseUsedCount,
      totalGroupedCount,
    });
  }

  rankedAlts.sort(
    (a, b) =>
      a.disruptedCompleteCount - b.disruptedCompleteCount ||
      b.totalGroupedCount - a.totalGroupedCount ||
      b.word.length - a.word.length ||
      b.looseUsedCount - a.looseUsedCount
  );

  const topAlts = rankedAlts.slice(0, 3);
  const alternates: AlternateWordHint[] = [];
  const tileHintById = new Map<string, { word: string; colorIndex: number; pivotResult: PivotWordResult }>();

  topAlts.forEach((alt, colorIndex) => {
    const targetGrp = alt.pivotResult.groups.find((g) => !g.isPartial && g.word === alt.word);
    const wTileIds = targetGrp ? targetGrp.tileIds : [];

    alternates.push({
      word: alt.word,
      colorIndex,
      tileIds: wTileIds,
      pivotResult: alt.pivotResult,
    });

    for (const id of wTileIds) {
      if (!tileHintById.has(id)) {
        tileHintById.set(id, {
          word: alt.word,
          colorIndex,
          pivotResult: alt.pivotResult,
        });
      }
    }
  });

  return { displayedGroups, alternates, tileHintById };
}

function evaluateHandPotential(
  concealedTiles: Tile[],
  exposedMelds: ExposedMeld[],
  themeId: LexiconThemeId,
  unseenCounts: Record<string, number>
): number {
  const theme = LEXICON_THEMES[themeId];
  const waits = findWaitsForHand(concealedTiles, exposedMelds, themeId, unseenCounts);
  if (waits.length > 0) {
    const totalLiveWaits = waits.reduce((s, w) => s + w.remainingInUnseen, 0);
    return 1000 + totalLiveWaits * 25 + waits.length * 10;
  }

  const counts = countLetters(concealedTiles);
  let bestScore = 0;

  // Score complete words + near-complete words (1-2 letters missing that still exist in unseen)
  for (const word of theme.words) {
    if (word.length < 3 || word.length > concealedTiles.length + 2) continue;
    let matched = 0;
    let missingPenalty = 0;
    const tempCounts = { ...counts };
    for (const ch of word) {
      if ((tempCounts[ch] || 0) > 0) {
        tempCounts[ch]--;
        matched++;
      } else {
        const avail = unseenCounts[ch] || 0;
        missingPenalty += avail === 0 ? 50 : avail === 1 ? 8 : 3;
      }
    }
    const missing = word.length - matched;
    if (missing === 0) {
      bestScore = Math.max(bestScore, word.length * 22);
    } else if (missing === 1) {
      bestScore = Math.max(bestScore, matched * 14 - missingPenalty);
    } else if (missing === 2) {
      bestScore = Math.max(bestScore, matched * 7 - missingPenalty);
    }
  }

  // Bonus for balanced vowels
  const vowels = concealedTiles.filter((t) => 'AEIOU'.includes(t.letter)).length;
  const vowelBalance = Math.max(0, 12 - Math.abs(vowels - Math.round(concealedTiles.length * 0.38)) * 4);

  return bestScore + vowelBalance;
}

export function chooseBotDiscard(
  bot: PlayerState,
  state: GameRoomState
): Tile {
  const unseen = computeUnseenLetterCounts(state, bot.id);
  const hand = bot.concealedHand;

  // Compute letters that opponents might want based on their exposed melds
  const riskyLetters = new Set<string>();
  for (const opp of state.players) {
    if (opp.id === bot.id) continue;
    if (opp.exposedMelds.length > 0) {
      const targetRem = LEXICON_THEMES[state.themeId].targetTiles -
        opp.exposedMelds.reduce((s, m) => s + m.tiles.length, 0);
      if (targetRem <= 4) {
        for (const w of LEXICON_THEMES[state.themeId].words) {
          if (w.length === targetRem) {
            for (const ch of w) riskyLetters.add(ch);
          }
        }
      }
    }
  }

  let bestTile = hand[0];
  let bestScore = -Infinity;

  for (let i = 0; i < hand.length; i++) {
    const candidateDiscard = hand[i];
    const remaining = hand.filter((_, idx) => idx !== i);
    let score = evaluateHandPotential(remaining, bot.exposedMelds, state.themeId, unseen);

    // Slight preference to shed dead/high-point rare letters when not needed
    if (candidateDiscard.points >= 5) score += 1.5;
    // Slight caution against dealing risky letters to exposed opponents
    if (riskyLetters.has(candidateDiscard.letter)) score -= 3;
    // Tiny jitter so bots don't look robotic on ties
    score += Math.random() * 0.5;

    if (score > bestScore) {
      bestScore = score;
      bestTile = candidateDiscard;
    }
  }

  return bestTile;
}

export function decideBotClaim(
  bot: PlayerState,
  discardTile: Tile,
  state: GameRoomState
): { action: 'win' } | { action: 'meld'; option: MeldOption } | { action: 'pass' } {
  // 1. Always claim Win if possible
  const winCheck = findWinningPartition(
    [...bot.concealedHand, discardTile],
    bot.exposedMelds,
    state.themeId
  );
  if (winCheck) {
    return { action: 'win' };
  }

  // 2. Check Meld options
  const melds = findValidMeldsForDiscard(
    bot.concealedHand,
    bot.exposedMelds,
    discardTile,
    state.themeId
  );
  if (melds.length === 0) return { action: 'pass' };

  const unseen = computeUnseenLetterCounts(state, bot.id);
  const currentScore = evaluateHandPotential(bot.concealedHand, bot.exposedMelds, state.themeId, unseen);

  // Evaluate best meld (consider leaving good remainder length and valid post-discard state)
  for (const option of melds) {
    const usedIds = new Set(option.usedConcealedIds);
    const afterMeldConcealed = bot.concealedHand.filter((t) => !usedIds.has(t.id));
    if (afterMeldConcealed.length === 0) continue;

    // Prefer claiming 4+ letter words, or 3-letter words if remaining hand is strong
    const fakeExposed: ExposedMeld = {
      id: 'sim',
      word: option.word,
      tiles: option.tiles,
      claimedLetter: discardTile.letter,
      fromPlayerId: 'sim',
    };

    // Simulate discarding worst tile from afterMeldConcealed
    let bestPostScore = -Infinity;
    for (let i = 0; i < afterMeldConcealed.length; i++) {
      const rem = afterMeldConcealed.filter((_, idx) => idx !== i);
      const s = evaluateHandPotential(rem, [...bot.exposedMelds, fakeExposed], state.themeId, unseen);
      if (s > bestPostScore) bestPostScore = s;
    }

    if (option.word.length >= 4 || bestPostScore > currentScore + 12) {
      return { action: 'meld', option };
    }
  }

  return { action: 'pass' };
}
