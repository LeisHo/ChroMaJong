import { quadsOn, type ConstructorResult, type ConstructorSpec, type DeckSpec } from '../../../shared/mauveProbability.ts';
import { specialGroups, type DeckConfig } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';

/**
 * The calculation input. Only what changes a result goes in: the pattern, the deck, the deal and the scoring
 * that shapes points. Names, point values typed on hand types / hand rows and the rules derived from them do not,
 * so renaming or editing one hand type leaves every other hand type's saved result alone.
 */
/**
 * Everything that only moves the points table of a result (point amounts typed on set rows and the scoring numbers). A result saved
 * under other values still has the right counts, odds and examples, only its points table is from earlier values.
 * Format: the typed set-row points, then "#" and a short code of the scoring numbers. Results saved before the numbers were part of it
 * carry only the first part and count as current as long as the typed set-row points still match.
 */
const TABLE_FIELDS = ['maxPoints', 'setBasePoints', 'specialTripleBaseExtra', 'allKind', 'allDiffOverrides', 'twoValues', 'singleValue', 'pureTripleTiers', 'specialTripleTiers', 'pureAndSpecialTiersStack'] as const;
export function pointsSig(scoring: DeckScoring): string {
  const typed = JSON.stringify((scoring.customSetRules ?? []).map((r) => [r.slot, r.points]));
  return `${typed}#${hash(JSON.stringify(TABLE_FIELDS.map((f) => (scoring as unknown as Record<string, unknown>)[f] ?? null)))}`;
}
/** Is a result saved with `stored` still on the current point values? */
export function sigSame(stored: string, now: string): boolean {
  if (stored === now) return true;
  return stored.endsWith(']') && !stored.includes('#') && stored === now.slice(0, now.lastIndexOf('#'));
}

/** Editor-only spec fields (the engine reads only the derived `slots`). */
function engineSpec(spec: ConstructorSpec): ConstructorSpec {
  const { bySize: _b, sharedAll: _a, shared: _s, sizeExtras: _x, ...rest } = spec;
  return rest as ConstructorSpec;
}

/** The part of the deck that decides results: the display-only group fields (groups, group, order) are left out so sorting never makes results out of date. */
function keyConfig(config: DeckConfig): DeckConfig {
  if (!config.groups && !config.specials.some((s) => s.group !== undefined || s.order !== undefined)) return config;
  const { groups: _g, ...rest } = config;
  return { ...rest, specials: config.specials.map(({ group: _a, order: _b, ...s }) => s) } as DeckConfig;
}

type KeyArgs = [ConstructorSpec, DeckSpec, boolean, number, DeckConfig, DeckScoring];
/** The key used before the table-only scoring numbers and the editor-only spec fields were taken out. */
function legacyCalcKey(spec: ConstructorSpec, deck: DeckSpec, allDiff: boolean, dealSize: number, config: DeckConfig, scoring: DeckScoring): string {
  const { customHandRules: _h, claimRules: _c, customSetRules, noSpecials: _n, dealtWin: _d, ...rest } = scoring;
  const setRules = (customSetRules ?? []).filter((r) => r.makesSet).map((r) => ({ slot: r.slot, makesSet: true }));
  return JSON.stringify({ spec: quadsOn(spec), deck, allDiff, dealSize, config: keyConfig(config), scoring: { ...rest, customSetRules: setRules } });
}
const LEGACY_ARGS = new Map<string, KeyArgs>();

function buildKey(spec: ConstructorSpec, deck: DeckSpec, allDiff: boolean, dealSize: number, config: DeckConfig, scoring: DeckScoring): string {
  // Left out: names, typed point values, and everything that can only change points or the game (win minimum, cap, concealed / self-draw /
  // lock bonuses, the points-table numbers, see pointsSig) or only the editor. Counts, odds and examples depend on none of them.
  const {
    customHandRules: _h, claimRules: _c, customSetRules, noSpecials: _n,
    baseWinPoints: _w, minWinPoints: _m, maxPoints: _x, concealed: _co, selfDraw: _sd, lockedWin: _l, earlyLock: _e, earlyLockDraws: _ed, dealtWin: _dw,
    setBasePoints: _1, specialTripleBaseExtra: _2, allKind: _3, allDiffOverrides: _4, twoValues: _5, singleValue: _6, pureTripleTiers: _7, specialTripleTiers: _8, pureAndSpecialTiersStack: _9,
    ...rest
  } = scoring;
  const setRules = (customSetRules ?? []).filter((r) => r.makesSet).map((r) => ({ slot: r.slot, makesSet: true }));
  // A rule that names special groups depends on which specials are in them: moving a special between groups then changes only those types' keys.
  // Nothing is added for a type that names none, so every other key stays as it was.
  const ids = new Set<string>();
  for (const sl of [...spec.slots, ...setRules.map((r) => r.slot)]) for (const g of sl.specialGroups ?? []) ids.add(g);
  const members = ids.size
    ? Object.fromEntries([...ids].sort().map((id) => [id, (specialGroups(config).find((g) => g.id === id)?.specials ?? []).map((x) => `${x.symbol}:${x.color}:${x.fill ?? ''}`).sort()]))
    : undefined;
  // The Specials set is the four Flat specials only (Leis 12-26): in a deck with more specials, a type that waves the Specials set through counts differently than before.
  const syms = config.specials.map((x) => x.symbol);
  const flatFour = syms.length > 4 && ['plus', 'swirl', 'squiggle', 'clover'].every((x) => syms.filter((y) => y === x).length === 1);
  const q = quadsOn(spec);
  return JSON.stringify({ spec: engineSpec(q), deck, allDiff, dealSize, config: keyConfig(config), scoring: { ...rest, customSetRules: setRules }, ...(members ? { specialGroupMembers: members } : {}), ...(q.hand?.pairsCount === false && !q.hand?.specialsFree && q.slots.every((sl) => sl.specials === 'allow') && Object.values(q.hand?.props ?? {}).some((m) => m === 'single' || m === 'two' || m === 'max_two') ? { specialPairMatches: true } : {}), ...(flatFour && q.hand?.specialsSet ? { specialsSetFlatFour: true } : {}), ...(q.hand?.family && syms.includes('dots') ? { dotsCurved: true } : {}) });
}

export function calcKey(spec: ConstructorSpec, deck: DeckSpec, allDiff: boolean, dealSize: number, config: DeckConfig, scoring: DeckScoring): string {
  const key = buildKey(spec, deck, allDiff, dealSize, config, scoring);
  if (LEGACY_ARGS.size > 3000) LEGACY_ARGS.clear();
  LEGACY_ARGS.set(key, [spec, deck, allDiff, dealSize, config, scoring]);
  return key;
}

/**
 * Calculated hand-type results (counts, odds, points, examples), kept in the browser so a hand type
 * never has to be calculated twice. Keyed by the full calculation input (pattern + deck + scoring + deal),
 * independent of the study itself: deleting the hand type keeps its result, and adding the same one again
 * brings it back instantly.
 */
export const RESULTS_KEY = 'mauvejaune.sketcher.results.v4';
const KEY = RESULTS_KEY;
const MAX_ENTRIES = 6000; // was 300 (12-26: Leis wants results never erased; saves are packed, so the cache is ~4% of its stored size)
const MAX_CHARS = 25_000_000; // was 4.5M, which was reached; packed in storage and gzipped for GitHub this is still far below the 4.5 MB request limit (live: 4.3M chars = 180K packed, 315 KB gzipped)

interface Entry {
  t: number;
  sig?: string;
  r: string; // JSON of the result (bigint as {"$big":"..."})
  /** An old-key result that was copied to the new key: the first thing to drop when space runs out (the copy holds the same result). */
  dup?: 1;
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

// The parsed cache is kept while the stored text is unchanged: Deck edit asks for results hundreds of times per edit, and parsing several MB each time was the lag.
let loadedRaw: string | null = null;
let loadedAll: Record<string, Entry> = {};
function load(): Record<string, Entry> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null && raw === loadedRaw) return loadedAll;
    const all = JSON.parse(raw ?? '{}') as Record<string, Entry>;
    loadedRaw = raw;
    loadedAll = all;
    return all;
  } catch {
    return {};
  }
}

const memory = new Map<string, { result: ConstructorResult; sig: string }>();

/**
 * A result saved under the key used before the table-only numbers left it counts as this key's result: copied over once, so it stays
 * even when those numbers change later.
 */
function adoptLegacyKey(specJson: string, all: Record<string, Entry>): Entry | undefined {
  const args = LEGACY_ARGS.get(specJson);
  if (!args) return undefined;
  const old = all[hash(legacyCalcKey(...args))];
  if (!old || old.r === undefined) return undefined;
  const k = hash(specJson);
  all[hash(legacyCalcKey(...args))] = { ...old, dup: 1 };
  // Saved under the old key, so the scoring numbers then were the current ones: say so in its points signature.
  const now = pointsSig(args[5]);
  all[k] = old.sig !== undefined && sigSame(old.sig, now) && !old.sig.includes('#') ? { ...old, sig: now } : old;
  try { localStorage.setItem(KEY, JSON.stringify(trimEntries(all, k))); } catch { /* storage full: the copy still works this visit */ }
  return old;
}

export function getCachedResult(specJson: string): { result: ConstructorResult; sig: string } | null {
  const k = hash(specJson);
  const m = memory.get(k);
  if (m) return m;
  const all = load();
  const e = all[k] ?? adoptLegacyKey(specJson, all);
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

/**
 * Deck scope (Leis, 12-26): types of different decks can share ids (a copied deck keeps its types' ids), so results pointers and generated examples are stored by deck id + type id.
 * The original deck family (ids starting deck_j965e8ahq7d) keeps the plain id, so nothing saved moves. Any other deck stores under "deckId~typeId"; where that has nothing yet,
 * the old plain-id entry is READ (never moved, never deleted) and only the hands whose tiles all exist in the deck are used.
 */
let CACHE_SCOPE = '';
let SCOPE_TILES: Set<string> | null = null;
export function setCacheScope(deckId: string, tileKeys?: Iterable<string>): void {
  CACHE_SCOPE = deckId && !deckId.startsWith('deck_j965e8ahq7d') ? deckId : '';
  SCOPE_TILES = CACHE_SCOPE && tileKeys ? new Set(tileKeys) : null;
}
const sid = (id: string): string => (CACHE_SCOPE ? `${CACHE_SCOPE}~${id}` : id);
const fitsScope = (ex: string[][]): boolean => !SCOPE_TILES || ex.every((g) => g.every((k) => SCOPE_TILES!.has(k)));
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
function trimEntries(all: Record<string, Entry>, force?: string, maxChars = MAX_CHARS): Record<string, Entry> {
  const must = new Set<string>();
  for (const [key, e] of Object.entries(all)) {
    const t = pointerTarget(e);
    if (t) {
      must.add(key);
      must.add(t);
    } else if (e && typeof e.r === 'string' && e.r.startsWith('{"examplesOnly":true')) must.add(key); // generated examples (small, one per type) are never trimmed
  }
  if (force) must.add(force);
  // Old copies of adopted results go last, so making room never costs a result that has no other copy.
  const keys = Object.keys(all).filter((k) => typeof all[k]?.r === 'string').sort((a, b) => (all[a].dup ? 1 : 0) - (all[b].dup ? 1 : 0) || (all[b].t ?? 0) - (all[a].t ?? 0));
  const keep: Record<string, Entry> = {};
  let total = 0;
  let n = 0;
  for (const key of keys) {
    const protectedKey = must.has(key);
    if (!protectedKey && (n >= MAX_ENTRIES || total + all[key].r.length > maxChars)) {
      // Made room for: the odds can be recalculated, but the example hands of a dropped result are never lost, they go to the example archive.
      try {
        const ex = (JSON.parse(all[key].r) as { examples?: string[][][] }).examples;
        if (Array.isArray(ex)) for (const g of ex) {
          const ak = hash(ARCH_PREFIX + exampleSig(g));
          if (!all[ak] && !keep[ak]) keep[ak] = { t: all[key].t ?? Date.now(), r: JSON.stringify({ examplesOnly: true, arch: 1, g }) };
        }
      } catch { /* an unreadable entry is dropped as before */ }
      continue;
    }
    keep[key] = all[key];
    total += all[key].r.length;
    if (!protectedKey) n++;
  }
  return keep;
}

/**
 * Used when an upload would pass the request limit: drops the oldest results that can be recalculated (never a pointer or what it names, never
 * generated examples, never the archive) until the cache is at most `targetChars` of plain text. The examples of a dropped result go to the
 * archive first. Returns how many results were dropped.
 */
export function trimRebuildable(targetChars: number): number {
  try {
    const all = load();
    const before = Object.keys(all).length;
    const out = trimEntries(all, undefined, targetChars);
    const dropped = Object.keys(all).filter((k) => !(k in out)).length;
    if (dropped > 0) localStorage.setItem(KEY, JSON.stringify(out));
    return dropped + (before - Object.keys(all).length);
  } catch {
    return 0;
  }
}
export function resultCacheChars(): number {
  return Object.values(load()).reduce((n, e) => n + (typeof e?.r === 'string' ? e.r.length : 0), 0);
}

/** The last result a hand type had (kept after its deck or rules changed), with the calculation input it was made for. */
export function getLastResult(studyId: string): { result: ConstructorResult; sig: string; key: string } | null {
  const all = load();
  let t = pointerTarget(all[hash(LAST_PREFIX + sid(studyId))]);
  let legacy = false;
  if (!t && CACHE_SCOPE) { t = pointerTarget(all[hash(LAST_PREFIX + studyId)]); legacy = true; }
  const e = t ? all[t] : undefined;
  if (!t || !e) return null;
  try {
    const result = JSON.parse(e.r, reviver) as ConstructorResult;
    if (legacy && Array.isArray(result.examples)) result.examples = (result.examples as string[][][]).filter(fitsScope) as typeof result.examples;
    return { result, sig: e.sig ?? '', key: t };
  } catch {
    return null;
  }
}
/** Remember that `specJson`'s result is this hand type's latest. */
export function setLastResult(studyId: string, specJson: string): void {
  try {
    const all = load();
    const pk = hash(LAST_PREFIX + sid(studyId));
    const target = hash(specJson);
    if (!all[target]) adoptLegacyKey(specJson, all);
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
  const own = readEntry<{ examples?: string[][][] }>(hash(GEN_PREFIX + sid(studyId)))?.examples ?? [];
  if (own.length > 0 || !CACHE_SCOPE) return own;
  return (readEntry<{ examples?: string[][][] }>(hash(GEN_PREFIX + studyId))?.examples ?? []).filter(fitsScope);
}
export function putGenExamples(studyId: string, examples: string[][][]): void {
  writeEntry(hash(GEN_PREFIX + sid(studyId)), { examplesOnly: true, examples });
}
/** Same as putGenExamples, for seeding many types at once: nothing in the cache is trimmed or dropped by the write (the next ordinary write still trims as it always did). */
export function putGenExamplesKeepAll(lists: Record<string, string[][][]>): void {
  try {
    const all = load();
    const now = Date.now();
    for (const [id, examples] of Object.entries(lists)) all[hash(GEN_PREFIX + id)] = { t: now, r: JSON.stringify({ examplesOnly: true, examples }) };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // storage full: the in-memory copy still lasts for this visit
  }
}
/**
 * "Example size" rules (12-26): a set type's example is exactly one group of the type's size. A rule is a small protected entry (hash of 'rej|' + type id) that syncs like every cache entry; whenever caches are
 * merged (GitHub pull, another tab) it is applied again, so examples of another size that a stale copy brings back are taken out again. What is taken out goes to the example archive (never lost).
 */
const REJ_PREFIX = 'rej|';
const REJ_HEAD = '{"examplesOnly":true,"rej":1';
const sizeKeep = (size: number) => (ex: string[][]): boolean => Array.isArray(ex) && ex.length === 1 && Array.isArray(ex[0]) && ex[0].length === size;
/** A seven-pairs hand (Nico) is only an example of a Nico type: 7 or more groups, every one a pair. */
const isSevenPairs = (ex: string[][]): boolean => Array.isArray(ex) && ex.length >= 7 && ex.every((g) => Array.isArray(g) && g.length === 2);
export interface ExampleRule { size?: number; noSevenPairs?: boolean }
const ruleKeep = (r: ExampleRule) => (ex: string[][]): boolean => (r.size === undefined || sizeKeep(r.size)(ex)) && !(r.noSevenPairs && isSevenPairs(ex));
/** Takes the examples that fail `keep` out of one type's generated list and last saved result (into the archive). Returns the kept generated list and whether anything changed. */
function filterTypeExamples(all: Record<string, Entry>, studyId: string, keep: (ex: string[][]) => boolean, now: number): { gen: string[][][]; changed: boolean } {
  const bad: string[][][] = [];
  let changed = false;
  const part = (list: string[][][]): string[][][] => {
    const good: string[][][] = [];
    for (const ex of list) (keep(ex) ? good : bad).push(ex);
    return good;
  };
  let gen: string[][][] = [];
  const genKey = hash(GEN_PREFIX + sid(studyId));
  try {
    if (all[genKey]) {
      const v = JSON.parse(all[genKey].r) as { examples?: string[][][] };
      gen = v.examples ?? [];
      const good = part(gen);
      if (good.length !== gen.length) { all[genKey] = { ...all[genKey], t: now, r: JSON.stringify({ ...v, examples: good }) }; changed = true; }
      gen = good;
    }
    const lastKey = pointerTarget(all[hash(LAST_PREFIX + sid(studyId))]);
    if (lastKey && all[lastKey]) {
      const v = JSON.parse(all[lastKey].r) as { examples?: string[][][] };
      if (Array.isArray(v.examples)) {
        const good = part(v.examples);
        if (good.length !== v.examples.length) { all[lastKey] = { ...all[lastKey], r: JSON.stringify({ ...v, examples: good }) }; memory.delete(lastKey); changed = true; }
      }
    }
  } catch {
    // an entry that cannot be read is left as it is
  }
  for (const g of bad) {
    const k = hash(ARCH_PREFIX + exampleSig(g));
    if (!all[k]) all[k] = { t: now, r: JSON.stringify({ examplesOnly: true, arch: 1, g }) };
  }
  return { gen, changed };
}
function applySizeRules(all: Record<string, Entry>, now: number): void {
  for (const e of Object.values(all)) {
    if (typeof e?.r !== 'string' || !e.r.startsWith(REJ_HEAD)) continue;
    try {
      const rule = JSON.parse(e.r) as { id?: string } & ExampleRule;
      if (typeof rule.id === 'string' && (typeof rule.size === 'number' || rule.noSevenPairs)) filterTypeExamples(all, rule.id, ruleKeep(rule), now);
    } catch {
      // skip
    }
  }
}
/**
 * Makes "a set type's example is one group of `size` tiles" a rule for this type (see above), applies it now, and adds `add` to the generated list (new, passing, up to `max` in the list: the results cache has little room). Written without trimming, so no
 * saved result is dropped by this. Returns what changed.
 */
export function rewriteTypeExamples(studyId: string, rule: ExampleRule, add: string[][][] = [], max = 20): { added: number } {
  try {
    const all = load();
    const now = Date.now();
    const ruleKey = hash(REJ_PREFIX + sid(studyId));
    const ruleText = JSON.stringify({ examplesOnly: true, rej: 1, id: sid(studyId), ...(rule.size !== undefined ? { size: rule.size } : {}), ...(rule.noSevenPairs ? { noSevenPairs: 1 } : {}) });
    let changed = false;
    if (all[ruleKey]?.r !== ruleText) { all[ruleKey] = { t: now, r: ruleText }; changed = true; }
    const keep = ruleKeep(rule);
    const f = filterTypeExamples(all, studyId, keep, now);
    changed = changed || f.changed;
    const seen = new Set(f.gen.map(exampleSig));
    const next = [...f.gen];
    let added = 0;
    for (const ex of add) if (next.length < max && keep(ex) && !seen.has(exampleSig(ex))) { seen.add(exampleSig(ex)); next.push(ex); added++; }
    if (added) { all[hash(GEN_PREFIX + sid(studyId))] = { t: now, r: JSON.stringify({ examplesOnly: true, examples: next }) }; changed = true; }
    if (changed) localStorage.setItem(KEY, JSON.stringify(all));
    return { added };
  } catch {
    return { added: 0 };
  }
}
/**
 * The example archive: every example hand is stored once (under its own hash, whatever hand type it came from) with its own facts, so any
 * hand type whose rules it fits can use it later. Archive entries live in this same results cache, as small "examplesOnly" entries that
 * are never trimmed: every version of the app already keeps, merges and syncs such entries, so a tab on an older version cannot lose them.
 */
const ARCH_PREFIX = 'exarch|';
const ARCH_HEAD = '{"examplesOnly":true,"arch":1';
export const exampleSig = (ex: string[][]): string => ex.map((g) => [...g].sort().join('.')).sort().join('|');
export interface ArchivedHand {
  g: string[][];
  f?: unknown;
}
/** Adds hands that are not in the archive yet (nothing is ever replaced or removed). Returns how many were new. */
export function putArchive(items: ArchivedHand[]): number {
  try {
    const all = load();
    const now = Date.now();
    let n = 0;
    for (const it of items) {
      if (!it.g?.length) continue;
      const k = hash(ARCH_PREFIX + exampleSig(it.g));
      if (all[k]) continue;
      all[k] = { t: now, r: JSON.stringify({ examplesOnly: true, arch: 1, g: it.g, ...(it.f !== undefined ? { f: it.f } : {}) }) };
      n++;
    }
    if (n) localStorage.setItem(KEY, JSON.stringify(trimEntries(all)));
    return n;
  } catch {
    return 0;
  }
}
export function getArchive(): ArchivedHand[] {
  const out: ArchivedHand[] = [];
  const all = load();
  for (const e of Object.values(all)) {
    if (typeof e?.r !== 'string' || !e.r.startsWith(ARCH_HEAD)) continue;
    try {
      const v = JSON.parse(e.r) as ArchivedHand;
      if (Array.isArray(v.g)) out.push(v);
    } catch {
      // skip
    }
  }
  return out;
}
/** One-time move of every example found in the saved results / generated lists into the archive (they stay where they are too). */
export function seedArchiveFromResults(facts: (g: string[][]) => unknown): number {
  try {
    const all = load();
    const items: ArchivedHand[] = [];
    for (const e of Object.values(all)) {
      if (typeof e?.r !== 'string' || e.r.startsWith(ARCH_HEAD) || !e.r.includes('"examples"') && !e.r.includes('"gen"') && !e.r.includes('"manual"')) continue;
      try {
        const v = JSON.parse(e.r) as { examples?: unknown; gen?: unknown };
        for (const list of [v.examples, v.gen]) {
          if (!Array.isArray(list)) continue;
          for (const ex of list) if (Array.isArray(ex) && ex.length && ex.every((g) => Array.isArray(g) && g.every((k) => typeof k === 'string'))) items.push({ g: ex as string[][] });
        }
      } catch {
        // skip
      }
    }
    for (const it of items) { try { it.f = facts(it.g); } catch { /* facts are optional */ } }
    return putArchive(items);
  } catch {
    return 0;
  }
}
/** Per hand type: which rules/deck its examples were made for, and whether they are out of date (some were dropped to the archive). */
export interface ExampleState {
  basis?: string;
  stale?: boolean;
  /** Generate examples ran for this basis: what was archived since is no longer a reason to show "out of date". */
  done?: boolean;
}
export function getExampleState(studyId: string): ExampleState | null {
  return readEntry<ExampleState>(hash('exstate|' + sid(studyId)));
}
export function putExampleState(studyId: string, st: ExampleState): void {
  writeEntry(hash('exstate|' + sid(studyId)), { examplesOnly: true, ...st });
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
  return readEntry<CarryNote>(hash('carry|' + sid(studyId)));
}
export function putCarried(studyId: string, note: CarryNote): void {
  writeEntry(hash('carry|' + sid(studyId)), { examplesOnly: true, ...note });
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
  applySizeRules(all, Date.now());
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
    if (!all[hash(t.specJson)]) adoptLegacyKey(t.specJson, all);
    take(hash(t.specJson));
    const pk = hash(LAST_PREFIX + sid(t.id));
    take(pk);
    take(pointerTarget(all[pk]));
    take(hash(GEN_PREFIX + sid(t.id)));
    const ck = hash('carry|' + sid(t.id));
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
