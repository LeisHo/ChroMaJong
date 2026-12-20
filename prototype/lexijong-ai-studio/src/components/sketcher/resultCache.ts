import type { ConstructorResult, ConstructorSpec, DeckSpec } from '../../../shared/mauveProbability.ts';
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
  return JSON.stringify({ spec, deck, allDiff, dealSize, config, scoring: { ...rest, customSetRules: setRules } });
}

/**
 * Calculated hand-type results (counts, odds, points, examples), kept in the browser so a hand type
 * never has to be calculated twice. Keyed by the full calculation input (pattern + deck + scoring + deal),
 * independent of the study itself: deleting the hand type keeps its result, and adding the same one again
 * brings it back instantly.
 */
export const RESULTS_KEY = 'mauvejaune.sketcher.results.v4';
const KEY = RESULTS_KEY;
const MAX_ENTRIES = 150;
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

export function putCachedResult(specJson: string, result: ConstructorResult, sig: string): void {
  const k = hash(specJson);
  memory.set(k, { result, sig });
  try {
    const all = load();
    all[k] = { t: Date.now(), sig, r: JSON.stringify(result, replacer) };
    let keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t);
    let total = 0;
    const keep: Record<string, Entry> = {};
    for (const key of keys.slice(0, MAX_ENTRIES)) {
      total += all[key].r.length;
      if (total > MAX_CHARS && key !== k) continue;
      keep[key] = all[key];
    }
    localStorage.setItem(KEY, JSON.stringify(keep));
  } catch {
    // storage full or unavailable: the in-memory copy still lasts for this visit
  }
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
  const keys = Object.keys(all).filter((k) => typeof all[k]?.r === 'string').sort((x, y) => (all[y].t ?? 0) - (all[x].t ?? 0));
  const keep: Record<string, Entry> = {};
  let total = 0;
  for (const key of keys.slice(0, MAX_ENTRIES)) {
    total += all[key].r.length;
    if (total > MAX_CHARS) continue;
    keep[key] = all[key];
  }
  return JSON.stringify(keep);
}
