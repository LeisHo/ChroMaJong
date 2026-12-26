import { withOneTimeFixes, notRemovedDeck, REMOVED_DECK_IDS, NOT_DELETED_DECK_IDS, STUDY_DECK_ID } from './oneTimeFixes.ts';
import { useSyncExternalStore } from 'react';
import { mergeResultCaches, RESULTS_KEY, trimRebuildable, resultCacheChars } from './resultCache.ts';
import { TILE_LIB_KEY, onStorageFull } from './tileLibrary.ts';
import { applySaves, bundlePlain, collectSaves, isSaveKey, SYNC_KEY, type SavesBundle } from './savesBundle.ts';

/**
 * Keeps this browser's saves in step with the copy in GitHub (through /api/saves, see shared/githubSaves.ts).
 *  - First connect: a browser that has saves while GitHub has none uploads them; an empty browser downloads GitHub's.
 *  - Afterwards every save is uploaded a few seconds after it changes.
 *  - Both sides never differ for long: this browser's changes always go to GitHub; nothing asks which copy to keep.
 */
export type SyncState =
  | { kind: 'off' }
  | { kind: 'checking' }
  | { kind: 'needs-passcode' }
  | { kind: 'ok'; savedAt: string | null; busy?: boolean; error?: string; /** A notice that is not a failure (old results were trimmed to stay under the upload limit). */ note?: string; /** The save did not reach GitHub: shown to the player until a save works. */ fail?: boolean }
  | { kind: 'conflict'; remote: SavesBundle };

interface Meta {
  /** exportedAt of the bundle both sides last agreed on. */
  synced?: string;
  /** Local saves changed since then. */
  dirty?: boolean;
  passcode?: string;
  /** Hash of every save as plain text, as it was when both sides last agreed: tells which side changed a save since. */
  base?: Record<string, string>;
  /** For saves that are lists of items with an id (decks, studies): the same fingerprint per item. */
  items?: Record<string, Record<string, string>>;
  /** When (this browser's clock, ms) each save was last edited here since the last upload: tells which side changed a save later. */
  edits?: Record<string, number>;
}
const readMeta = (): Meta => {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) ?? '{}') as Meta;
  } catch {
    return {};
  }
};
const writeMeta = (m: Meta) => localStorage.setItem(SYNC_KEY, JSON.stringify(m));

/** Something was written to the saves outside the usual write hook (a seed file): mark the browser's copy as not yet uploaded, so GitHub gets it. */
export function markSavesDirty(): void {
  try { writeMeta({ ...readMeta(), dirty: true }); } catch { /* no storage */ }
}

let state: SyncState = { kind: 'off' };
const listeners = new Set<() => void>();
/** Set while a save sits only in memory because the browser had no room; it stays in the panel until the save is written. */
let storageFullNote = '';
let trimNote = '';
const set = (s: SyncState) => {
  state = storageFullNote && s.kind === 'ok' && !s.error ? { ...s, error: storageFullNote, fail: true } : s;
  if (trimNote && state.kind === 'ok' && !state.note) state = { ...state, note: trimNote };
  listeners.forEach((l) => l());
};
export const useSyncState = (): SyncState =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state
  );

// The same owner-approved value as the dev panel's save secret (DEV_PANEL_SAVE_SECRET); it is the saves passcode too, so nothing is asked.
const DEV_PANEL_SAVE_SECRET = 'PkrbMti03M6xm3FEThYXa8gGW_08BOGj';
const REMOTE = 'https://chromajong.vercel.app/api/saves';
const isLocalHost = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
/** Which endpoint is in use: this server's, or (on localhost with no token here) the deployed site's. */
let base: string | null = null;

type Reply = { status: number; serverMs?: number; json: { configured?: boolean; bundle?: SavesBundle | null; error?: string } | null };
/** Gzip bytes of a text (null where this browser cannot compress). Saves go to the server compressed: the request limit there is about 4.5 MB. */
async function gzipText(text: string): Promise<Blob | null> {
  try {
    if (typeof CompressionStream === 'undefined') return null;
    return await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  } catch {
    return null;
  }
}
/** Only the live site syncs. A copy of the app on localhost, a preview or any other host (tests, other threads' browsers) never reads or writes the shared saves. */
export const LIVE_HOST = 'chromajong.vercel.app';
export const syncAllowed = (): boolean => typeof window !== 'undefined' && window.location.hostname === LIVE_HOST;
/** Server clock minus this browser's clock, in ms (0 until the server has answered). */
let serverSkew = 0;
async function rawCallWith(url: string, method: 'GET' | 'PUT', pass: string, body?: SavesBundle, plain = false): Promise<Reply> {
  if (!syncAllowed()) return { status: 0, json: null };
  // A request that never answers must not hang sync forever (it used to leave the state on "uploading"): give up after a while.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), method === 'PUT' ? 40000 : 20000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-saves-passcode': pass };
    let payload: BodyInit | undefined;
    if (body) {
      const text = JSON.stringify(body);
      const z = plain ? null : await gzipText(text);
      if (z) {
        headers['Content-Type'] = 'application/octet-stream';
        headers['x-saves-encoding'] = 'gzip';
        payload = z;
      } else payload = text;
    }
    if (method === 'GET' && typeof DecompressionStream !== 'undefined') headers['x-saves-accept'] = 'gzip';
    const r = await fetch(url, { method, headers, body: payload, signal: ctl.signal });
    const dh = Date.parse(r.headers.get('date') ?? '');
    if (Number.isFinite(dh)) serverSkew = dh - Date.now(); // this browser's clock is off from the server's by this much (to the second): edit times are compared on the server's clock
    const ct = r.headers.get('content-type') ?? '';
    if (r.headers.get('x-saves-encoding') === 'gzip' && r.body) {
      return { status: r.status, json: await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json() };
    }
    return { status: r.status, json: ct.includes('json') ? await r.json() : null };
  } catch {
    return { status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
}
async function rawCall(url: string, method: 'GET' | 'PUT', body?: SavesBundle): Promise<Reply> {
  const stored = readMeta().passcode;
  let first = await rawCallWith(url, method, stored || DEV_PANEL_SAVE_SECRET, body);
  // A server that does not know compressed saves yet (an older deployment) answers 400: send it plain once.
  if (method === 'PUT' && first.status === 400) first = await rawCallWith(url, method, stored || DEV_PANEL_SAVE_SECRET, body, true);
  // An old typed passcode must not lock sync out: fall back to the built-in secret and forget the stale one.
  if (first.status === 401 && stored && stored !== DEV_PANEL_SAVE_SECRET) {
    const again = await rawCallWith(url, method, DEV_PANEL_SAVE_SECRET, body);
    if (again.status !== 401) {
      const m = readMeta();
      delete m.passcode;
      writeMeta(m);
    }
    return again;
  }
  return first;
}

async function call(method: 'GET' | 'PUT', body?: SavesBundle): Promise<{ status: number; json: { configured?: boolean; bundle?: SavesBundle | null; error?: string } | null }> {
  if (base) return rawCall(base, method, body);
  const local = await rawCall('/api/saves', method, body);
  if (local.status === 401 || (local.status === 200 && local.json?.configured)) {
    base = '/api/saves';
    return local;
  }
  if (isLocalHost) {
    // No token on this machine: go through the deployed site, which has it.
    const remote = await rawCall(REMOTE, method, body);
    if (remote.status === 401 || (remote.status === 200 && remote.json?.configured)) {
      base = REMOTE;
      return remote;
    }
  }
  return local;
}

export function setPasscode(p: string): void {
  writeMeta({ ...readMeta(), passcode: p });
  void initSync();
}

const hasLocalSaves = () => Object.keys(collectSaves().keys).length > 0;

/** Counts every change of a save key, so an upload can tell whether more changed while it was on its way. */
let changeSeq = 0;
let inflight: Promise<boolean> | null = null;
let again = false;

/** Uploads the saves. Only one upload runs at a time; a request made meanwhile makes it run once more afterwards. */
export function pushNow(): Promise<boolean> {
  if (!syncAllowed()) return Promise.resolve(false);
  if (inflight) {
    again = true;
    return inflight;
  }
  inflight = (async () => {
    let ok = false;
    try {
      do {
        again = false;
        ok = await pushOnce();
      } while (again && ok);
    } catch {
      set({ kind: 'ok', savedAt: readMeta().synced ?? null, error: 'could not save to GitHub (unexpected error)', fail: true });
      ok = false;
    } finally {
      inflight = null;
    }
    return ok;
  })();
  return inflight;
}

/** Short fingerprint of a save's plain text. */
function fp(s: string): string {
  let h1 = 0xdeadbeef ^ s.length;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}${s.length.toString(36)}`;
}
type Item = { id: string; name?: string };
/** Items someone really deleted (pressed delete): `${list key}|${item id}`. Only these count as deleted when a side lacks an item; a side that merely does not have an item (an older tab wrote its old list over the shared storage) never removes it. */
export const TOMB_KEY = 'mauvejaune.sketcher.deleted.v2'; // v2: the v1 records (made by test browsers on 12-23) are not used any more
/** Saves that are lists of items with an id, merged item by item (never as a whole), so a browser that is behind cannot roll back an item it did not change. */
const DECKS_KEY = 'mauvejaune.sketcher.variants.v1';
/** Decks the person deleted on purpose in this tab (the delete button). A deck missing from a write is only ever a delete when it is here (or removed by id in oneTimeFixes). */
const explicitDeckDeletes = new Set<string>();
export const declareDeckDeleted = (id: string): void => void explicitDeckDeletes.add(id);
const LISTS: Record<string, { get: (v: any) => Item[] | null; set: (v: any, items: Item[]) => any }> = {
  // The six removed "(other copy)" decks never come back from GitHub, another tab or a phone: they are left out of every side before merging.
  'mauvejaune.sketcher.variants.v1': { get: (v) => (Array.isArray(v?.variants) ? v.variants.filter(notRemovedDeck) : null), set: (v, items) => ({ ...v, variants: items, activeId: items.some((i) => i.id === v.activeId) ? v.activeId : (items.find((i) => i.id === STUDY_DECK_ID)?.id ?? items[0]?.id) }) },
  'mauvejaune.sketcher.studies.v1': { get: (v) => (Array.isArray(v) ? v : null), set: (_v, items) => items },
  // Sketchpad: its sketches, and the hands and sets they share, one by one
  'chromajong.sketches.v1': { get: (v) => (Array.isArray(v?.list) ? v.list : null), set: (v, items) => ({ ...v, list: items }) },
  [TOMB_KEY]: { get: (v) => (Array.isArray(v?.list) ? v.list : null), set: (v, items) => ({ ...v, list: items }) },
};
const itemsOf = (k: string, text: string | null): Item[] | null => {
  if (text === null) return null;
  try {
    const l = LISTS[k].get(JSON.parse(text));
    return l && l.every((i) => i && typeof i.id === 'string') ? l : null;
  } catch {
    return null;
  }
};
/** An item's text with the one-time fixes applied (what every up-to-date browser would hold), so a fix that one browser has run and another has not is not taken for an edit. */
const fixedText = (i: Item, ignoreName = false): string => {
  let fixed: Item = i;
  try {
    fixed = withOneTimeFixes([{ ...i, id: i.id.replace(/_other_[a-z0-9]+$/, '') } as never])[0] as Item;
  } catch {
    /* an item that cannot be fixed is compared as it is */
  }
  return JSON.stringify(ignoreName ? { ...fixed, id: '_', name: '_' } : { ...fixed, id: i.id });
};
/** Both fingerprints of an item (as saved, and with the fixes applied): either one may be what the last agreement recorded. */
const hashesOf = (i: Item): string[] => [fp(JSON.stringify(i)), fp(fixedText(i))];
export const itemHashes = (items: Item[]): Record<string, string> => Object.fromEntries(items.map((i) => [i.id, fp(fixedText(i))]));
/** What both sides hold right now (a bundle that was just uploaded or downloaded), for telling later which side changed what. */
const baseOf = (b: SavesBundle): { base: Record<string, string>; items: Record<string, Record<string, string>> } => {
  const base: Record<string, string> = {};
  const items: Record<string, Record<string, string>> = {};
  for (const k of Object.keys(b.keys)) {
    if (!isSaveKey(k) || k === TILE_LIB_KEY) continue;
    const plain = bundlePlain(b, k) ?? '';
    base[k] = fp(plain);
    const l = k in LISTS ? itemsOf(k, plain) : null;
    if (l) items[k] = itemHashes(l);
  }
  return { base, items };
};

/**
 * Merges a list save item by item against what both sides held at the last agreement. An item changed on one side only goes to the result
 * from that side; an item changed on both sides keeps this browser's version and GitHub's version is added next to it as "(other copy)", so
 * nothing is lost. Added items are kept, an item deleted on one side stays deleted unless the other side changed it. Returns null if not mergeable.
 */
/** Two items are the same once the one-time fixes are applied to both; with `ignoreName` their id and name do not count. */
function same(a: Item, b: Item, ignoreName = false): boolean {
  return fixedText(a, ignoreName) === fixedText(b, ignoreName);
}

/** Stable text of a value (key order does not matter). */
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isIdList = (v: unknown): v is Array<{ id: string }> => Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === 'string');
type M3 = { ok: true; v: unknown } | { ok: false };
/**
 * Three-way merge of one item (a deck) against what both sides held at the last agreement: a part changed on one side only is taken from that side, parts changed on
 * both sides are merged part by part (objects by key, lists of parts with an id by id: added parts stay, a part deleted on one side and untouched on the other is gone).
 * Only a leaf that both sides changed differently is a conflict (ok: false); the caller then keeps this browser's version and GitHub's as a copy.
 */
export function merge3(b: unknown, l: unknown, r: unknown, prefIn?: 'l' | 'r' | ((path: string[]) => 'l' | 'r'), path: string[] = []): M3 {
  const pref = typeof prefIn === 'function' ? prefIn(path) : prefIn; // a clash: with a preference, the later change wins (the preference may depend on where in the item the clash is)
  const lose = (): M3 => (pref === undefined ? { ok: false } : { ok: true, v: pref === 'l' ? l : r });
  if (stable(l) === stable(r)) return { ok: true, v: l };
  if (stable(l) === stable(b)) return { ok: true, v: r };
  if (stable(r) === stable(b)) return { ok: true, v: l };
  if (isObj(l) && isObj(r) && (isObj(b) || b === undefined)) {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const m = merge3(b?.[k], l[k], r[k], prefIn, [...path, k]);
      if (!m.ok) return m;
      if (m.v !== undefined) out[k] = m.v;
    }
    return { ok: true, v: out };
  }
  if (isIdList(l) && isIdList(r) && (isIdList(b) || b === undefined)) {
    const bm = new Map((b ?? []).map((x) => [x.id, x]));
    const lm = new Map(l.map((x) => [x.id, x]));
    const rm = new Map(r.map((x) => [x.id, x]));
    const out: unknown[] = [];
    for (const id of new Set([...l.map((x) => x.id), ...r.map((x) => x.id)])) {
      const bi = bm.get(id), li = lm.get(id), ri = rm.get(id);
      if (li && ri) {
        const m = merge3(bi, li, ri, prefIn, path);
        if (!m.ok) return m;
        out.push(m.v);
      } else if (li) {
        if (bi === undefined) out.push(li); // added here
        else if (stable(li) === stable(bi)) continue; // deleted on GitHub's side, untouched here
        else if (pref === 'l') out.push(li); // deleted there, changed here: the later one wins
        else if (pref === undefined) return { ok: false };
      } else if (ri) {
        if (bi === undefined) out.push(ri); // added there
        else if (stable(ri) === stable(bi)) continue; // deleted here, untouched there
        else if (pref === 'r') out.push(ri);
        else if (pref === undefined) return { ok: false };
      }
    }
    return { ok: true, v: out };
  }
  return lose();
}

/** The decks as both sides held them at the last agreement (outside the synced keys), so a deck changed in two places can be merged part by part. */
const BASE_DECKS_KEY = 'chromajong.syncbase.variants';
function rememberBaseDecks(b: SavesBundle): void {
  rememberBaseKeys(b);
  try {
    const items = itemsOf(DECKS_KEY, bundlePlain(b, DECKS_KEY) ?? null);
    if (items) localStorage.setItem(BASE_DECKS_KEY, JSON.stringify(Object.fromEntries(items.map((i) => [i.id, i]))));
  } catch {
    /* no room: decks changed in two places are copied as before */
  }
}
/** Plain text of every other JSON save (tile styles, dev panel values ...) as both sides held it at the last agreement, so two devices that changed different parts of one save both keep their part. */
const BASE_KEYS_KEY = 'chromajong.syncbase.keys';
const BASE_KEY_MAX = 200_000;
function rememberBaseKeys(b: SavesBundle): void {
  try {
    const out: Record<string, string> = {};
    for (const k of Object.keys(b.keys)) {
      if (!isSaveKey(k) || k === TILE_LIB_KEY || k === RESULTS_KEY || k in LISTS) continue;
      const t = bundlePlain(b, k);
      if (t !== undefined && t.length <= BASE_KEY_MAX && (t.startsWith('{') || t.startsWith('['))) out[k] = t;
    }
    localStorage.setItem(BASE_KEYS_KEY, JSON.stringify(out));
  } catch {
    /* no room: a save changed on both sides goes to the later change as a whole */
  }
}
const baseKeys = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(BASE_KEYS_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
};
function baseDecks(): Map<string, Item> {
  try {
    return new Map(Object.entries(JSON.parse(localStorage.getItem(BASE_DECKS_KEY) ?? '{}') as Record<string, Item>));
  } catch {
    return new Map();
  }
}

export function mergeList(k: string, localText: string | null, remoteText: string, baseItems: Record<string, string> | undefined, dead: Set<string> = new Set(), baseContent?: Map<string, Item>, prefLocal?: (id: string, path: string[]) => boolean): { text: string; both: number } | null {
  const local = itemsOf(k, localText);
  const remote = itemsOf(k, remoteText);
  if (!local || !remote || !baseItems) return null;
  const rMap = new Map(remote.map((i) => [i.id, i]));
  const lMap = new Map(local.map((i) => [i.id, i]));
  const out: Item[] = [];
  let both = 0;
  for (const l of local) {
    const r = rMap.get(l.id);
    const b = baseItems[l.id];
    const bc = baseContent?.get(l.id);
    const lUn = (b !== undefined && hashesOf(l).includes(b)) || (bc !== undefined && same(l, bc));
    if (!r) {
      // Missing there: only a real delete (recorded as one) removes it, and only while it is untouched here. Never because the other side simply lacks it.
      if (k === TOMB_KEY || !dead.has(`${k}|${l.id}`) || !lUn) out.push(l);
      continue;
    }
    const rUn = (b !== undefined && hashesOf(r).includes(b)) || (bc !== undefined && same(r, bc));
    if (JSON.stringify(r) === JSON.stringify(l)) out.push(l);
    else if (same(l, r)) out.push(withOneTimeFixes([l as never])[0] as Item); // the two differ only by a one-time fix one side has not run yet: not a conflict
    else if (lUn) out.push(r); // only GitHub changed it
    else if (rUn) out.push(l); // only this browser changed it
    else if (bc && (() => { const m = merge3(bc, l, r, prefLocal === undefined ? undefined : (pt) => (prefLocal(l.id, pt) ? 'l' : 'r')); if (m.ok) out.push(withOneTimeFixes([m.v as never])[0] as Item); return m.ok; })()) {
      // changed on both sides, but in different parts: merged part by part, no copy
    } else {
      both++;
      out.push(l);
      // A copy of GitHub's version, once: not again when the same version (apart from its id and name) is already here as a copy or as the item itself.
      if (!local.some((x) => x !== l && same(x, r, true)) && !out.some((x) => x !== l && same(x, r, true))) {
        out.push({ ...r, id: `${r.id}_other_${fp(JSON.stringify(r)).slice(0, 5)}`, name: `${r.name ?? 'Item'} (other copy)` });
      }
    }
  }
  for (const r of remote) {
    if (lMap.has(r.id)) continue;
    const b = baseItems[r.id];
    // Missing here: it stays in unless it was really deleted here (and GitHub's copy is untouched since).
    if (k === TOMB_KEY || !dead.has(`${k}|${r.id}`) || b === undefined || !hashesOf(r).includes(b)) out.push(r);
  }
  const base = JSON.parse(localText!);
  return { text: JSON.stringify(LISTS[k].set(base, out)), both };
}

/** The deleted-item records of this browser (and of GitHub's copy, when given). */
function deadOf(remoteText?: string): Set<string> {
  const out = new Set<string>();
  for (const t of [localStorage.getItem(TOMB_KEY), remoteText ?? null]) for (const i of itemsOf(TOMB_KEY, t) ?? []) if (!(i.id.startsWith(`${DECKS_KEY}|`) && NOT_DELETED_DECK_IDS.has(i.id.slice(DECKS_KEY.length + 1)))) out.add(i.id);
  return out;
}

/**
 * GitHub's copy changed since this browser last agreed with it (another device, or this one in another tab). A save changed only there is
 * taken over; a save changed only here stays; a save changed on both sides keeps this browser's version (GitHub keeps the older one in the
 * branch history). Returns how many saves were taken over, or null when there is no record of the last agreement (then GitHub's copy wins as a
 * whole, with this browser's copy kept as the backup) .
 */
function takeOverRemoteChanges(remote: SavesBundle, base: Record<string, string> | undefined, baseItems: Record<string, Record<string, string>> | undefined, listsOnly = false): { taken: number; both: number } | null {
  syncWriting = true;
  try {
    return takeOverInner(remote, base, baseItems, listsOnly);
  } finally {
    syncWriting = false;
  }
}
function takeOverInner(remote: SavesBundle, base: Record<string, string> | undefined, baseItems: Record<string, Record<string, string>> | undefined, listsOnly: boolean): { taken: number; both: number } | null {
  if (!base) return null;
  let taken = 0;
  let both = 0;
  // The delete records are merged first (they only ever accumulate): they decide which missing items are really deleted.
  const keys = Object.keys(remote.keys).sort((a, b) => Number(b === TOMB_KEY) - Number(a === TOMB_KEY));
  let dead = deadOf();
  const meta = readMeta();
  /** Is this browser's change to save k the later one? (Edit times on the server's clock; no edit time here = nothing was edited here, so GitHub's wins.) */
  const localLater = (k: string, id?: string, path: string[] = []): boolean => {
    // The most exact edit time known on each side: the part of the item (first two levels), then the item, then the whole save.
    const chain: string[] = [];
    if (id !== undefined) {
      const p2 = path.slice(0, 2).join('.');
      const p1 = path.slice(0, 1).join('.');
      if (p2) chain.push(`${k}|${id}|${p2}`);
      if (p1 && p1 !== p2) chain.push(`${k}|${id}|${p1}`);
      chain.push(`${k}|${id}`);
    }
    chain.push(k);
    const lk = chain.find((c) => meta.edits?.[c] !== undefined);
    if (lk === undefined) return false;
    const rk = chain.find((c) => remote.editedAt?.[c] !== undefined);
    const rt = rk !== undefined ? remote.editedAt![rk] : Date.parse(remote.exportedAt);
    return meta.edits![lk] + serverSkew > (Number.isFinite(rt) ? rt : 0);
  };
  const bases = baseKeys();
  for (const k of keys) {
    if (listsOnly && !(k in LISTS)) continue;
    if (!isSaveKey(k) || k === TILE_LIB_KEY || k === RESULTS_KEY) continue;
    const rp = bundlePlain(remote, k);
    if (rp === undefined) continue;
    const lp = localStorage.getItem(k);
    if (k === TOMB_KEY) dead = deadOf(rp);
    if (lp === rp) continue;
    if (k in LISTS) {
      // A list that did not exist at the last agreement (a brand-new save on both devices) has nothing deleted yet: merge it item by item
      // from an empty base. A list that did exist but has no item record (an older record) is not merged this way, so nothing deleted comes back.
      const m = mergeList(k, lp, rp, baseItems?.[k] ?? (base[k] === undefined ? {} : undefined), dead, k === DECKS_KEY ? baseDecks() : undefined, k === DECKS_KEY ? (id, pt) => localLater(k, id, pt) : undefined);
      if (m) {
        if (m.text !== lp) {
          localStorage.setItem(k, m.text);
          taken++;
        }
        both += m.both;
        if (k === TOMB_KEY) dead = deadOf();
        continue;
      }
    }
    const remoteChanged = fp(rp) !== base[k];
    const localChanged = lp !== null && fp(lp) !== base[k];
    if (remoteChanged && !localChanged) {
      localStorage.setItem(k, rp);
      taken++;
    } else if (remoteChanged && localChanged) {
      // Changed on both sides: parts changed on one side only are all kept; where both changed the same part, the later change wins (by when it was made, not when it was uploaded).
      const later = localLater(k);
      let text = later ? lp : rp;
      const bt = bases[k];
      if (bt !== undefined && lp !== null) {
        try {
          const m = merge3(JSON.parse(bt), JSON.parse(lp), JSON.parse(rp), later ? 'l' : 'r');
          if (m.ok) text = JSON.stringify(m.v);
        } catch {
          /* not JSON: the later change wins as a whole */
        }
      }
      if (text !== lp) {
        localStorage.setItem(k, text as string);
        taken++;
      }
    }
  }
  return { taken, both };
}

/**
 * The empty starter "Deck 1" that a page makes when it opens before it has any decks (a new browser, or a tab that started before the first
 * download from GitHub) is never worth keeping next to real decks: it is taken out before uploading, so it can never be saved beside them.
 * Only an untouched one counts (named "Deck 1", still nearly empty), and only while at least one other deck exists.
 */
const isStarterDeck = (v: { name?: string }): boolean => v?.name === 'Deck 1' && JSON.stringify(v).length < 2500;
function dropStarterDeck(): void {
  try {
    const raw = localStorage.getItem(DECKS_KEY);
    if (!raw) return;
    const st = JSON.parse(raw) as { variants?: Array<{ id: string; name?: string }>; activeId?: string };
    if (!Array.isArray(st.variants)) return;
    const gone = st.variants.filter(isStarterDeck);
    const keep = st.variants.filter((v) => !isStarterDeck(v));
    if (!gone.length || !keep.length) return;
    const activeId = keep.some((v) => v.id === st.activeId) ? st.activeId : (keep.find((v) => v.id === STUDY_DECK_ID)?.id ?? keep[0].id);
    replaceListOnPurpose(DECKS_KEY, JSON.stringify({ ...st, variants: keep, activeId }), gone.map((v) => v.id));
  } catch {
    /* a list that cannot be read is left as it is */
  }
}

async function pushOnce(): Promise<boolean> {
  const cur = state;
  set({ kind: 'ok', savedAt: cur.kind === 'ok' ? cur.savedAt : null, busy: true });
  let tookOver = 0;
  let both = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    // Look at GitHub's copy first: this upload must never replace a newer one, and calculations only accumulate (fold GitHub's results in).
    let remote: SavesBundle | null = null;
    try {
      const g = await call('GET');
      if (g.status === 401) {
        set({ kind: 'needs-passcode' });
        return false;
      }
      if (g.status !== 200 || !g.json?.configured) throw new Error('read failed');
      remote = g.json.bundle ?? null;
    } catch {
      // Without GitHub's copy an upload could replace a newer one: wait and retry.
      set({ kind: 'ok', savedAt: cur.kind === 'ok' ? cur.savedAt : null, error: 'GitHub did not answer (will retry)', fail: true });
      return false;
    }
    if (remote) {
      const rr = bundlePlain(remote, RESULTS_KEY);
      if (rr) {
        const merged = mergeResultCaches(localStorage.getItem(RESULTS_KEY), rr);
        if (merged !== localStorage.getItem(RESULTS_KEY)) localStorage.setItem(RESULTS_KEY, merged);
      }
      const meta = readMeta();
      if (remote.exportedAt !== meta.synced) {
        const r = takeOverRemoteChanges(remote, meta.base, meta.items);
        if (!r) {
          pullRemote(remote); // no record of the last agreement: GitHub's copy wins, this browser's copy is kept as the backup (reloads)
          return true;
        }
        tookOver += r.taken;
        both += r.both;
      } else {
        // Same copy as at the last agreement: lists are still checked, so an item that an older tab wrote out of the shared storage is put back instead of being uploaded as deleted.
        const r = takeOverRemoteChanges(remote, meta.base, meta.items, true);
        if (r) tookOver += r.taken;
      }
    }
    dropStarterDeck();
    const seq = changeSeq;
    const b = collectSaves();
    b.baseSynced = remote?.exportedAt ?? null;
    // When each save was last edited (server clock): GitHub's own times stay for what this browser did not edit.
    const sentEdits = { ...(readMeta().edits ?? {}) };
    b.editedAt = { ...(remote?.editedAt ?? {}) };
    for (const [ek, et] of Object.entries(sentEdits)) b.editedAt[ek] = Math.max(b.editedAt[ek] ?? 0, et + serverSkew);
    // Times of items (and parts) that are gone are dropped, so the list stays small.
    {
      const ids: Record<string, Set<string>> = {};
      for (const ek of Object.keys(b.editedAt)) {
        const [lk, id] = ek.split('|');
        if (id === undefined || !(lk in LISTS)) continue;
        ids[lk] ??= new Set((itemsOf(lk, bundlePlain(b, lk) ?? null) ?? []).map((i) => i.id));
        if (!ids[lk].has(id)) delete b.editedAt[ek];
      }
    }
    // Nothing differs from GitHub's copy (the merge only took over what it already held): nothing is uploaded, so two open devices can never keep uploading to each other.
    if (remote && Object.keys(b.keys).length === Object.keys(remote.keys).length && Object.keys(b.keys).every((bk) => remote!.keys[bk] === b.keys[bk])) {
      writeMeta({ ...readMeta(), synced: remote.exportedAt, ...baseOf(remote), dirty: false, edits: {} });
      rememberBaseDecks(remote);
      set({ kind: 'ok', savedAt: remote.exportedAt });
      if (tookOver) reloadWhenIdle();
      return true;
    }
    // The deck ids this save holds and the ones really deleted: the server refuses a save that would drop a deck nobody deleted.
    {
      const VK = 'mauvejaune.sketcher.variants.v1';
      b.deckIds = (itemsOf(VK, localStorage.getItem(VK)) ?? []).map((i) => i.id);
      b.deckGone = [...new Set([...[...deadOf()].filter((x) => x.startsWith(`${VK}|`)).map((x) => x.slice(VK.length + 1)), ...REMOVED_DECK_IDS])]; // decks removed on purpose by id (oneTimeFixes) count as deleted
    }
    // The upload must stay under the 4.5 MB request limit: check the real compressed size, and only if it is past ~4 MB trim old results that can be recalculated.
    {
      const LIMIT = 4_000_000;
      let z = await gzipText(JSON.stringify(b));
      for (let i = 0; z && z.size > LIMIT && i < 3; i++) {
        const plain = resultCacheChars();
        const n = trimRebuildable(Math.floor(plain * Math.min(0.8, (LIMIT * 0.8) / z.size)));
        if (!n) break;
        trimNote = `The saves were close to the 4.5 MB upload limit, so ${n} old calculated results that can be recalculated were left out (their example hands are kept in the archive). No deck, points or examples were touched.`;
        const nb = collectSaves();
        b.keys = nb.keys;
        z = await gzipText(JSON.stringify(b));
      }
    }
    const r = await call('PUT', b);
    if (r.status === 401) {
      set({ kind: 'needs-passcode' });
      return false;
    }
    if (r.status === 409) continue; // GitHub changed while this was on its way: look again
    if (r.status === 200 && r.json?.configured) {
      // Anything saved while this upload was running is still waiting: keep it marked, and upload again.
      const changedMeanwhile = changeSeq !== seq;
      delete b.baseSynced;
      const mt = readMeta();
      const left: Record<string, number> = {};
      for (const [ek, et] of Object.entries(mt.edits ?? {})) if (sentEdits[ek] !== et) left[ek] = et; // edited again while uploading: still to send
      writeMeta({ ...mt, synced: b.exportedAt, ...baseOf(b), dirty: changedMeanwhile, edits: left });
      rememberBaseDecks(b);
      set({ kind: 'ok', savedAt: b.exportedAt, ...(both ? { error: `${both} saves were changed here and elsewhere: kept this browser's version (the older one is in GitHub's history)` } : {}) });
      if (changedMeanwhile) again = true;
      // Saves taken over from GitHub were not on screen yet: reload so nothing shown (or saved next) is the old copy.
      if (tookOver) reloadWhenIdle();
      return true;
    }
    set({ kind: 'ok', savedAt: cur.kind === 'ok' ? cur.savedAt : null, error: r.json?.error ?? (r.status === 413 ? 'save is too big for the server (even compressed)' : r.status === 0 ? 'GitHub did not answer (will retry)' : `could not save to GitHub (status ${r.status})`) , fail: true });
    return false;
  }
  set({ kind: 'ok', savedAt: cur.kind === 'ok' ? cur.savedAt : null, error: 'GitHub kept changing while saving (will retry)', fail: true });
  return false;
}

/** The browser's own copy, kept just before GitHub's copy replaces it (one backup, outside the synced keys). */
const BACKUP_KEY = 'chromajong.syncbackup';
export const hasLocalBackup = (): boolean => {
  try {
    return localStorage.getItem(BACKUP_KEY) !== null;
  } catch {
    return false;
  }
};
/** Puts back the browser copy that was replaced by GitHub's, and uploads it (GitHub keeps its own older copy in the branch history). */
export function restoreLocalBackup(): boolean {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (!raw) return false;
    const b = JSON.parse(raw) as SavesBundle;
    applySaves(b);
    writeMeta({ ...readMeta(), dirty: true });
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/** Replaces a deck list on purpose (a restore): the guard against whole-list replacements does not apply, and the ids that are left out are recorded as really deleted. */
export function replaceListOnPurpose(k: string, text: string, deleted: string[]): void {
  syncWriting = true;
  try {
    if (deleted.length) {
      const t = localStorage.getItem(TOMB_KEY);
      const rec = (t ? JSON.parse(t) : {}) as { list?: Array<{ id: string; at: string }> };
      const have = new Set((rec.list ?? []).map((x) => x.id));
      const add = deleted.filter((id) => !have.has(`${k}|${id}`)).map((id) => ({ id: `${k}|${id}`, at: new Date().toISOString() }));
      if (add.length) localStorage.setItem(TOMB_KEY, JSON.stringify({ ...rec, list: [...(rec.list ?? []), ...add] }));
    }
    localStorage.setItem(k, text);
  } finally {
    syncWriting = false;
  }
}
/** Reloads only when nobody is working in the page (no key or click for 20 s), or when the tab is put in the background: never under someone's hands. */
let lastInput = Date.now();
let idleWait = false;
export function reloadWhenIdle(): void {
  if (idleWait || typeof window === 'undefined') return;
  idleWait = true;
  const check = () => {
    if (document.hidden || Date.now() - lastInput > 20000) window.location.reload();
    else setTimeout(check, 3000);
  };
  document.addEventListener('visibilitychange', () => document.hidden && window.location.reload());
  setTimeout(check, 3000);
}
export function pullRemote(b: SavesBundle): void {
  try {
    // The backup leaves out the calculated results (they only ever accumulate), so it stays small enough for a phone's storage.
    const snap = collectSaves();
    delete snap.keys[RESULTS_KEY];
    localStorage.setItem(BACKUP_KEY, JSON.stringify(snap));
  } catch {
    /* no room for a backup: the pull goes on */
  }
  applySaves(b);
  writeMeta({ ...readMeta(), synced: b.exportedAt, ...baseOf(b), dirty: false });
  rememberBaseDecks(b);
  window.location.reload();
}

/** Reads GitHub's latest copy and puts it in this browser (the browser's own copy is kept as the one backup first). Returns an error text, or null when the page is reloading. */
export async function loadLatestFromGitHub(): Promise<string | null> {
  const r = await call('GET');
  if (r.status !== 200 || !r.json?.configured) return r.json?.error ?? `GitHub did not answer (status ${r.status})`;
  if (!r.json.bundle) return 'GitHub has no saves yet';
  pullRemote(r.json.bundle);
  return null;
}

/** Resolves true once the first check with GitHub has finished without an error (the saves in this browser are then GitHub's), false if it could not be done in time. */
export function whenSyncSettled(timeoutMs = 20000): Promise<boolean> {
  const good = () => state.kind === 'ok' && !state.error;
  if (state.kind !== 'checking') return Promise.resolve(good());
  return new Promise((resolve) => {
    const done = () => {
      if (state.kind === 'checking') return;
      listeners.delete(done);
      clearTimeout(t);
      resolve(good());
    };
    const t = setTimeout(() => {
      listeners.delete(done);
      resolve(false);
    }, timeoutMs);
    listeners.add(done);
  });
}

export async function initSync(): Promise<void> {
  if (!syncAllowed()) return set({ kind: 'off' });
  set({ kind: 'checking' });
  const r = await call('GET');
  if (r.status === 401) return set({ kind: 'needs-passcode' });
  if (r.status !== 200 || !r.json?.configured) return set(r.status >= 500 || r.status === 413 ? { kind: 'ok', savedAt: readMeta().synced ?? null, error: r.json?.error ?? `GitHub read failed (status ${r.status})`, fail: true } : { kind: 'off' });
  const remote = r.json.bundle ?? null;
  const meta = readMeta();
  // Calculated results only ever accumulate: whichever copy wins below, the other copy's calculations are folded in first.
  const remoteResults = remote ? bundlePlain(remote, RESULTS_KEY) : undefined;
  if (remoteResults && hasLocalSaves()) {
    const merged = mergeResultCaches(localStorage.getItem(RESULTS_KEY), remoteResults);
    if (merged !== localStorage.getItem(RESULTS_KEY)) localStorage.setItem(RESULTS_KEY, merged);
    // Calculated results that this browser holds and GitHub does not (written before sync was running, e.g. by a seed file) are uploaded too.
    try {
      const loc = JSON.parse(localStorage.getItem(RESULTS_KEY) ?? '{}') as Record<string, { t?: number }>;
      const rem = JSON.parse(remoteResults) as Record<string, { t?: number }>;
      if (Object.keys(loc).some((k) => !(k in rem) || (loc[k]?.t ?? 0) > (rem[k]?.t ?? 0))) markSavesDirty();
    } catch { /* unreadable: leave as is */ }
  }
  if (!remote) {
    if (hasLocalSaves()) return void (await pushNow());
    return set({ kind: 'ok', savedAt: null });
  }
  if (!hasLocalSaves()) return pullRemote(remote);
  // There is never a choice to make: GitHub and this browser are kept the same.
  // First meeting of two copies: GitHub's is loaded (this browser's is kept as a backup first).
  if (!meta.synced) return pullRemote(remote);
  if (remote.exportedAt !== meta.synced) { // any other copy than the agreed one is newer (GitHub only moves forward); comparing times would go wrong when a device clock is ahead
    // Changed here and elsewhere: what is in this browser is saved to GitHub (GitHub keeps the older copy in its branch history).
    if (meta.dirty) return void (await pushNow());
    return pullRemote(remote);
  }
  if (meta.dirty) return void (await pushNow());
  set({ kind: 'ok', savedAt: meta.synced });
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** True while the sync itself writes (its writes are not edits by hand). */
let syncWriting = false;
/** Items (and parts of decks) the write now going through changed: their edit times are recorded with it. */
let pendingEdits: string[] = [];
/** The top-level parts of a deck that differ (for a deck's workspace, one level further down), as dotted names. */
function changedParts(a: Item, b: Item): string[] {
  const out: string[] = [];
  const A = a as unknown as Record<string, unknown>;
  const B = b as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
    if (stable(A[k]) === stable(B[k])) continue;
    if (k === 'workspace' && isObj(A[k]) && isObj(B[k])) {
      const wa = A[k] as Record<string, unknown>;
      const wb = B[k] as Record<string, unknown>;
      for (const sk of new Set([...Object.keys(wa), ...Object.keys(wb)])) if (stable(wa[sk]) !== stable(wb[sk])) out.push(`workspace.${sk}`);
    } else out.push(k);
  }
  return out;
}
/** Call once at startup: watches for saves and uploads them shortly after they change. */
export function startSync(): void {
  const orig = Storage.prototype.setItem;
  // The browser had no room for a save even after freeing everything that can be rebuilt: it stays in memory, and the panel says so.
  onStorageFull((k) => {
    const cur = state;
    if (!k) { storageFullNote = ''; if (cur.kind === 'ok' && cur.fail && cur.error?.startsWith('This browser has no room')) set({ kind: 'ok', savedAt: cur.savedAt }); return; }
    storageFullNote = `This browser has no room left: the latest change to ${k.replace(/^.*\./, '')} is only kept while this page is open. Tell Claude so room can be made.`;
    set({ kind: 'ok', savedAt: cur.kind === 'ok' ? cur.savedAt : null });
  });
  // What this tab's screen holds of each list (item id -> the item as this tab has it). A write from this tab only counts for what this tab changed:
  //  - an item it did not change keeps the version now in storage (another tab or a take-over from GitHub may have changed it: nothing is rolled back);
  //  - an item it never saw stays (an older tab cannot delete a newer item); an item it saw and removed is a real delete (recorded).
  const seen: Record<string, Map<string, string>> = {};
  const load = (key: string) => new Map((itemsOf(key, localStorage.getItem(key)) ?? []).map((i) => [i.id, JSON.stringify(i)] as [string, string]));
  for (const k of Object.keys(LISTS)) seen[k] = load(k);
  for (const ev of ['keydown', 'pointerdown', 'wheel'] as const) window.addEventListener(ev, () => (lastInput = Date.now()), true);
  Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
    const own = this === localStorage && k in LISTS && k !== TOMB_KEY && !syncWriting;
    if (own) {
      const cur = itemsOf(k, this.getItem(k));
      const mine = itemsOf(k, v);
      // Nothing stored yet (or not readable): this write is the first, so what it holds is what this tab has seen (else a later delete of such an item is taken for an item this tab never saw, and it comes back).
      if (!cur && mine) for (const it of mine) seen[k].set(it.id, JSON.stringify(it));
      if (cur && mine) {
        const sn = seen[k];
        const curMap = new Map(cur.map((i) => [i.id, i]));
        const mineIds = new Set(mine.map((i) => i.id));
        const out: Item[] = [];
        let kept = false;
        for (const it of mine) {
          const c = curMap.get(it.id);
          if (c && sn.get(it.id) === JSON.stringify(it) && JSON.stringify(c) !== sn.get(it.id)) {
            out.push(c);
            kept = true;
          } else out.push(it);
        }
        let gone: string[] = [];
        for (const c of cur) {
          if (mineIds.has(c.id)) continue;
          // A deck missing from a write is NOT a delete (a tab that loaded before another tab or the seed added it writes its old list): only the delete button or a removal by id is.
          if (sn.has(c.id) && (k !== DECKS_KEY || explicitDeckDeletes.has(c.id) || REMOVED_DECK_IDS.has(c.id))) gone.push(c.id);
          else {
            out.push(c);
            kept = true;
          }
        }
        // A write that would remove EVERY item that is stored (a starter list written because the stored one could not be read at that moment) is never a delete: the stored items stay.
        if (gone.length > 0 && gone.length >= cur.length) {
          for (const c of cur) if (!mineIds.has(c.id)) out.push(c);
          kept = true;
          gone = [];
        }
        if (kept) {
          try {
            v = JSON.stringify(LISTS[k].set(JSON.parse(v), out));
          } catch {
            /* written as it is */
          }
        }
        // When each changed item (and, for decks, each changed part) was edited: the later of two clashing changes wins at merge time.
        for (const it of mine) {
          const c = curMap.get(it.id);
          if (c && JSON.stringify(c) === JSON.stringify(it)) continue;
          pendingEdits.push(`${k}|${it.id}`);
          if (k === DECKS_KEY && c) for (const pp of changedParts(c, it)) pendingEdits.push(`${k}|${it.id}|${pp}`);
        }
        for (const id of gone) pendingEdits.push(`${k}|${id}`);
        for (const it of mine) sn.set(it.id, JSON.stringify(it));
        for (const id of gone) sn.delete(id);
        if (gone.length) {
          syncWriting = true;
          try {
            const t = this.getItem(TOMB_KEY);
            const rec = (t ? JSON.parse(t) : {}) as { list?: Array<{ id: string; at: string }> };
            const have = new Set((rec.list ?? []).map((x) => x.id));
            const add = gone.filter((id) => !have.has(`${k}|${id}`)).map((id) => ({ id: `${k}|${id}`, at: new Date().toISOString() }));
            if (add.length) orig.call(this, TOMB_KEY, JSON.stringify({ ...rec, list: [...(rec.list ?? []), ...add] }));
          } catch {
            /* a damaged record is left as it is */
          } finally {
            syncWriting = false;
          }
        }
      }
    }
    const changed = this === localStorage && isSaveKey(k) && this.getItem(k) !== v;
    orig.call(this, k, v);
    const edited = pendingEdits;
    pendingEdits = [];
    if (changed) {
      changeSeq++;
      const m = readMeta();
      const now = Date.now();
      const more: Record<string, number> = {};
      if (!syncWriting && k !== RESULTS_KEY) {
        more[k] = now;
        for (const e of edited) more[e] = now;
      }
      writeMeta({ ...m, dirty: true, ...(Object.keys(more).length ? { edits: { ...(m.edits ?? {}), ...more } } : {}) });
      scheduleSync();
    }
  };
  void initSync();
  // Safety net: if an edit landed while sync was busy, offline or locked out, try again until it is through.
  setInterval(() => {
    if (!readMeta().dirty || state.kind === 'conflict' || inflight) return;
    if (state.kind === 'ok') void pushNow();
    else if (state.kind !== 'checking') void initSync();
  }, 30000);
  window.addEventListener('online', () => void initSync());
  window.addEventListener('pagehide', () => {
    if (readMeta().dirty && state.kind === 'ok') void pushNow();
  });
}

/** Upload a few seconds after the latest change (whatever state sync is in, except a conflict that waits for a choice). */
let firstPending = 0;
function scheduleSync(): void {
  if (state.kind === 'conflict') return;
  clearTimeout(timer);
  // Quick changes are combined, but never held for more than 6 s: a long Recalculate all uploads each finished result within seconds
  // (one upload at a time), so a crash loses at most the type being worked on.
  const now = Date.now();
  if (!firstPending) firstPending = now;
  const wait = Math.max(0, Math.min(4000, firstPending + 6000 - now));
  timer = setTimeout(() => {
    firstPending = 0;
    if (state.kind === 'ok') void pushNow();
    else if (state.kind !== 'checking') void initSync();
    // while still checking, initSync itself uploads whatever is dirty when it finishes
  }, wait);
}
