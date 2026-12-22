import { quadsOn, type ConstructorResult, type ConstructorSpec, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';

/**
 * The calculation input. Only what changes a result goes in: the pattern, the deck, the deal and the scoring
 * that shapes points. Names, point values typed on hand types / hand rows and the rules derived from them do not,
 * so renaming or editing one hand type leaves every other hand type's saved result alone.
 */
/** The point values typed on rows / types. A result saved under a different value still has the right counts, odds and examples. */
export function pointsSig(scoring: DeckScoring): string {
  return JSON.stringify((scoring.customSetRules ?? []).map((r) => [r.slot, r.points]));
}

export function calcKey(spec: ConstructorSpec, deck: DeckSpec, allDiff: boolean, dealSize: number, config: DeckConfig, scoring: DeckScoring): string {
  // noSpecials only moves points, never counts or examples, so it stays out of the key.
  const { customHandRules: _h, claimRules: _c, customSetRules, noSpecials: _n, ...rest } = scoring;
  // Typed point values are not part of the key (they only move the points table, see pointsSig).
  const setRules = (customSetRules ?? []).filter((r) => r.makesSet).map((r) => ({ slot: r.slot, makesSet: true }));
  return JSON.stringify({ spec: quadsOn(spec), deck, allDiff, dealSize, config, scoring: { ...rest, customSetRules: setRules } });
}

/**
 * Calculated hand-type results (counts, odds, points, examples), kept in the browser so a hand type
 * never has to be calculated twice. Keyed by the full calculation input (pattern + deck + scoring + deal),
 * independent of the study itself: deleting the hand type keeps its result, and adding the same one again
 * brings it back instantly.
 */
export const RESULTS_KEY = 'mauvejaune.sketcher.results.v4';
const KEY = RESULTS_KEY;
const MAX_ENTRIES = 300;
const MAX_CHARS = 2_000_000;

interface Entry {
  t: number;
  sig?: string;
  r: string; // JSON of the result (bigint as {"$big":"..."})
}

const replacer = (_k: string, v: unknown) => (typeof v === 'bigint' ? { $big: v.toString() } : v);
const reviver = (_k: string, v: unknown) =>
  v && typeof v === 'object' && '$big' in (v as Record<string, unknown>) ? BigInt((v as { $big: string }).$big) : v;

function hash(s: string): string {
  let h1 = 0xdeadbeef ^ s.length;
  let h2 = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}${s.length.toString(36)}`;
}

function load(): Record<string, Entry> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Entry>;
  } catch {
    return {};
  }
}

const memory = new Map<string, { result: ConstructorResult; sig: string }>();

export function getCachedResult(specJson: string): { result: ConstructorResult; sig: string } | null {
  const k = hash(specJson);
  const m = memory.get(k);
  if (m) return m;
  const e = load()[k];
  if (!e) return null;
  try {
    const out = { result: JSON.parse(e.r, reviver) as ConstructorResult, sig: e.sig ?? '' };
    memory.set(k, out);
    return out;
  } catch {
    return null;
  }
}

/**
 * Small pointer entries ("this hand type's last result is that one", stored under hash('last|' + type id)) and
 * generated-examples entries live in the same cache. The pointed-to results are never trimmed away while a
 * pointer names them, so a hand type keeps showing its last result after its deck or rules change.
 */
const LAST_PREFIX = 'last|';
const GEN_PREFIX = 'genex|';
const pointerTarget = (e: Entry | undefined): string | null => {
  try {
    const v = e && (JSON.parse(e.r) as { ptr?: string; results?: string });
    return v && typeof v.ptr === 'string' ? v.ptr : v && typeof v.results === 'string' ? v.results : null;
  } catch {
    return null;
  }
};
const isPointer = (e: Entry | undefined): boolean => pointerTarget(e) !== null;

/** Which entries to keep: every pointer and what it names, then the newest others up to the usual limits. */
function trimEntries(all: Record<string, Entry>, force?: string): Record<string, Entry> {
  const must = new Set<string>();
  for (const [key, e] of Object.entries(all)) {
    const t = pointerTarget(e);
    if (t) {
      must.add(key);
      must.add(t);
    } else if (e && typeof e.r === 'string' && e.r.startsWith('{"examplesOnly":true')) must.add(key); // generated examples (small, one per type) are never trimmed
  }
  if (force) must.add(force);
  const keys = Object.keys(all).filter((k) => typeof all[k]?.r === 'string').sort((a, b) => (all[b].t ?? 0) - (all[a].t ?? 0));
  const keep: Record<string, Entry> = {};
  let total = 0;
  let n = 0;
  for (const key of keys) {
    const protectedKey = must.has(key);
    if (!protectedKey && (n >= MAX_ENTRIES || total + all[key].r.length > MAX_CHARS)) continue;
    keep[key] = all[key];
    total += all[key].r.length;
    if (!protectedKey) n++;
  }
  return keep;
}

/** The last result a hand type had (kept after its deck or rules changed), with the calculation input it was made for. */
export function getLastResult(studyId: string): { result: ConstructorResult; sig: string; key: string } | null {
  const all = load();
  const t = pointerTarget(all[hash(LAST_PREFIX + studyId)]);
  const e = t ? all[t] : undefined;
  if (!t || !e) return null;
  try {
    return { result: JSON.parse(e.r, reviver) as ConstructorResult, sig: e.sig ?? '', key: t };
  } catch {
    return null;
  }
}
/** Remember that `specJson`'s result is this hand type's latest. */
export function setLastResult(studyId: string, specJson: string): void {
  try {
    const all = load();
    const pk = hash(LAST_PREFIX + studyId);
    const target = hash(specJson);
    if (!all[target]) return;
    if (pointerTarget(all[pk]) === target) return;
    all[pk] = { t: Date.now(), r: JSON.stringify({ ptr: target }) };
    localStorage.setItem(KEY, JSON.stringify(trimEntries(all)));
  } catch {
    // storage full: the pointer is optional
  }
}

/**
 * Examples that belong to a hand / set type itself (not to one calculation): made by Generate examples (no odds), and
 * "carried" ones, old examples re-written for a changed deck (each with a few candidate tiles for new properties,
 * resolved against the real scorer when shown). Kept per type id, merged and synced like results.
 */
function readEntry<T>(key: string): T | null {
  try {
    const e = load()[key];
    return e ? (JSON.parse(e.r) as T) : null;
  } catch {
    return null;
  }
}
function writeEntry(key: string, value: unknown): void {
  try {
    const all = load();
    all[key] = { t: Date.now(), r: JSON.stringify(value) };
    localStorage.setItem(KEY, JSON.stringify(trimEntries(all)));
  } catch {
    // storage full: the in-memory copy still lasts for this visit
  }
}
export function getGenExamples(studyId: string): string[][][] {
  return readEntry<{ examples?: string[][][] }>(hash(GEN_PREFIX + studyId))?.examples ?? [];
}
export function putGenExamples(studyId: string, examples: string[][][]): void {
  writeEntry(hash(GEN_PREFIX + studyId), { examplesOnly: true, examples });
}
/**
 * Generated examples were first saved per calculation (hash of "genex|" + the calculation input). Bring them into the type's own
 * store (union, nothing removed; the old entry stays where it is).
 */
export function adoptLegacyGen(studyId: string, specJson: string): void {
  try {
    const legacy = readEntry<{ examples?: string[][][] }>(hash(GEN_PREFIX + specJson))?.examples ?? [];
    if (legacy.length === 0) return;
    const have = getGenExamples(studyId);
    const sig = (ex: string[][]) => ex.map((g) => [...g].sort().join('.')).sort().join('|');
    const seen = new Set(have.map(sig));
    const add = legacy.filter((x) => !seen.has(sig(x)));
    if (add.length) putGenExamples(studyId, [...have, ...add].slice(0, 50));
  } catch {
    // optional
  }
}

/**
 * Old examples carried over to a changed deck. Only a note is stored: the deck they were made for (`from`), which saved result holds
 * them (`results`, kept from trimming) and the generated ones. The tiles are re-written for the current deck when shown.
 */
export interface CarryNote {
  from: unknown;
  results?: string;
  gen?: string[][][];
}
export function getCarried(studyId: string): (CarryNote & { examplesOnly?: boolean }) | null {
  return readEntry<CarryNote>(hash('carry|' + studyId));
}
export function putCarried(studyId: string, note: CarryNote): void {
  writeEntry(hash('carry|' + studyId), { examplesOnly: true, ...note });
}
/** The examples of a saved result by its cache key (as getLastResult names it). */
export function getResultExamples(resultKey: string | undefined): string[][][] {
  if (!resultKey) return [];
  return readEntry<{ examples?: string[][][] }>(resultKey)?.examples ?? [];
}
/** The examples a type holds apart from its results: the last result's, the generated ones (used when the deck changes). */
export function getStudyExamples(studyId: string): string[][][] {
  const last = getLastResult(studyId);
  return [...(((last?.result.examples as string[][][] | undefined) ?? [])), ...getGenExamples(studyId)];
}

export function putCachedResult(specJson: string, result: ConstructorResult, sig: string): void {
  const k = hash(specJson);
  memory.set(k, { result, sig });
  try {
    const all = load();
    all[k] = { t: Date.now(), sig, r: JSON.stringify(result, replacer) };
    localStorage.setItem(KEY, JSON.stringify(trimEntries(all, k)));
  } catch {
    // storage full or unavailable: the in-memory copy still lasts for this visit
  }
  // Lets open lists (Point Range Value) refresh when any odds change.
  try { window.dispatchEvent(new Event('mauvejaune-results-changed')); } catch { /* no window */ }
}

/**
 * Joins two saved result caches (this browser's and another copy's) so neither side's calculations are lost:
 * every entry from both, the newest copy of an entry that is in both, trimmed to the usual limits.
 */
export function mergeResultCaches(a: string | null | undefined, b: string | null | undefined): string {
  const parse = (x: string | null | undefined): Record<string, Entry> => {
    try {
      const v = JSON.parse(x ?? '{}') as Record<string, Entry>;
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  const all = parse(a);
  // Same result on both sides: the newest copy wins, but the saved examples of both are kept (no example is ever lost).
  const joinExamples = (newer: Entry, older: Entry): Entry => {
    try {
      const n = JSON.parse(newer.r) as { examples?: string[][][] };
      const o = JSON.parse(older.r) as { examples?: string[][][] };
      const sig = (ex: string[][]) => ex.map((g) => [...g].sort().join('.')).sort().join('|');
      const seen = new Set((n.examples ?? []).map(sig));
      const merged = [...(n.examples ?? [])];
      for (const x of o.examples ?? []) if (merged.length < 50 && !seen.has(sig(x))) { seen.add(sig(x)); merged.push(x); }
      if (merged.length === (n.examples ?? []).length) return newer;
      return { ...newer, r: JSON.stringify({ ...n, examples: merged }) };
    } catch {
      return newer;
    }
  };
  for (const [k, e] of Object.entries(parse(b))) {
    if (!all[k]) all[k] = e;
    else all[k] = (e?.t ?? 0) > (all[k].t ?? 0) ? joinExamples(e, all[k]) : joinExamples(all[k], e);
  }
  return JSON.stringify(trimEntries(all));
}

/**
 * The saved entries that belong to a deck's types, for a deck file: each type's result for the current calculation, its last
 * result (with the pointer), its generated examples and any carry note with the result it names.
 */
export function exportDeckEntries(types: Array<{ id: string; specJson: string }>): Record<string, Entry> {
  const all = load();
  const out: Record<string, Entry> = {};
  const take = (k: string | null | undefined) => {
    if (k && all[k]) out[k] = all[k];
  };
  for (const t of types) {
    take(hash(t.specJson));
    const pk = hash(LAST_PREFIX + t.id);
    take(pk);
    take(pointerTarget(all[pk]));
    take(hash(GEN_PREFIX + t.id));
    const ck = hash('carry|' + t.id);
    take(ck);
    take(pointerTarget(all[ck]));
  }
  return out;
}
/** Adds a deck file's entries to this browser's saved results: nothing is replaced by an older copy and nothing is pushed out. */
export function importDeckEntries(entries: Record<string, Entry>): number {
  const now = Date.now();
  const fresh: Record<string, Entry> = {};
  const have = load();
  for (const [k, e] of Object.entries(entries)) {
    if (!e || typeof e.r !== 'string') continue;
    fresh[k] = have[k] ? e : { ...e, t: now }; // new here: counts as just made, so it is not the next one trimmed
  }
  localStorage.setItem(KEY, mergeResultCaches(localStorage.getItem(KEY), JSON.stringify(fresh)));
  return Object.keys(fresh).length;
}
