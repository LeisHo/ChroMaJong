/**
 * Tile library + compact storage.
 *
 * The browser keeps only about 5 MB per site, and saved hands, studies and results spell out every tile ("yellow_circle_small_outlined")
 * again and again, and studies repeat whole scoring blocks. This file keeps one library of every tile key ever seen and stores
 * the big saves with small numbers instead:
 *  - Tile library (localStorage "chromajong.tilelib.v1"): a list of tile keys; a tile's index is its position. It only ever grows:
 *    a position is never reused or removed, so a saved hand never points at the wrong tile when properties are added, changed or deleted
 *    (a tile of a deleted property stays in the library, and old hands still read it). The look of a tile is NOT stored here or in hands:
 *    it comes from the tile key's property values (tileLook.ts: one look per color / shape / fill), so it is stored once.
 *  - Repeated blocks (the same scoring, constructors, ... inside many studies) are stored once and pointed to.
 *  - A value that was stored this way starts with TAG; any other value is the old plain text and keeps working. If a value would not
 *    come back exactly the same, it is stored plain.
 * Code reads and writes localStorage exactly as before: installTileStorage() decodes on getItem and encodes on setItem.
 * The rest of this file is pure (no browser needed) so it can be tested in node.
 */
export const TILE_LIB_KEY = 'chromajong.tilelib.v1';
const TAG1 = '\u0001T1'; // tile keys replaced by library numbers
const TAG2 = '\u0001T2'; // same, and repeated blocks stored once
const SEP = '\u0002'; // wraps a library number inside the text (JSON.stringify never writes this character raw)
/** Tile key: lowercase words joined by "_", at least three parts, the first one a word of 3+ letters (red_1_clover, yellow_circle_small_outlined). */
const TILE_RE = /(?<=["\\])[a-z]{3,}(?:_[a-z0-9]+){2,}(?=["\\])/g;
const TOKEN_RE = /\u0002([0-9a-z]+)\u0002/g;
const MIN_BLOCK = 300;

export type TileLib = string[];

export function parseLib(raw: string | null | undefined): TileLib {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Index of a tile key in the library, adding it at the end if it is new. */
export function tileIndex(lib: TileLib, index: Map<string, number>, key: string): number {
  let i = index.get(key);
  if (i === undefined) {
    i = lib.length;
    lib.push(key);
    index.set(key, i);
  }
  return i;
}
export const makeIndex = (lib: TileLib): Map<string, number> => new Map(lib.map((k, i) => [k, i] as const));

const tokens = (text: string, lib: TileLib, index: Map<string, number>): string => text.replace(TILE_RE, (k) => SEP + tileIndex(lib, index, k).toString(36) + SEP);
const untokens = (text: string, lib: TileLib): string => text.replace(TOKEN_RE, (m, id: string) => lib[parseInt(id, 36)] ?? m);

type J = unknown;
/** Replaces blocks that appear 2+ times by {"$r":n}; blocks[n] holds the block (itself with refs inside). */
function dedupe(root: J): { root: J; blocks: J[] } {
  const counts = new Map<string, number>();
  const ser = new Map<object, string>();
  const size = (n: J): string => {
    if (n === null || typeof n !== 'object') return JSON.stringify(n) ?? 'null';
    const s = Array.isArray(n) ? '[' + n.map(size).join(',') + ']' : '{' + Object.entries(n as object).map(([k, v]) => JSON.stringify(k) + ':' + size(v)).join(',') + '}';
    ser.set(n as object, s);
    if (s.length >= MIN_BLOCK) counts.set(s, (counts.get(s) ?? 0) + 1);
    return s;
  };
  size(root);
  const blocks: J[] = [];
  const ids = new Map<string, number>();
  const walk = (n: J, top: boolean): J => {
    if (n === null || typeof n !== 'object') return n;
    const s = ser.get(n as object)!;
    if (!top && s.length >= MIN_BLOCK && (counts.get(s) ?? 0) > 1) {
      let id = ids.get(s);
      if (id === undefined) {
        id = -1;
        const body = walk(n, true);
        id = blocks.length;
        blocks.push(body);
        ids.set(s, id);
      }
      return { $r: id };
    }
    return Array.isArray(n) ? n.map((x) => walk(x, false)) : Object.fromEntries(Object.entries(n as object).map(([k, v]) => [k, walk(v, false)]));
  };
  return { root: walk(root, false), blocks };
}
function expand(root: J, blocks: J[]): J {
  const go = (n: J): J => {
    if (n === null || typeof n !== 'object') return n;
    if (Array.isArray(n)) return n.map(go);
    const o = n as Record<string, J>;
    const keys = Object.keys(o);
    if (keys.length === 1 && keys[0] === '$r' && typeof o.$r === 'number') return go(blocks[o.$r]);
    return Object.fromEntries(keys.map((k) => [k, go(o[k])]));
  };
  return go(root);
}

/** Plain stored text -> compact text. Falls back to the plain text whenever the compact form would not decode back to the same text. */
export function encodeValue(plain: string, lib: TileLib, index: Map<string, number>, withBlocks: boolean): string {
  if (plain.startsWith('\u0001') || plain.includes(SEP) || plain.length < 400) return plain;
  const before = lib.length;
  const fail = (): string => {
    lib.length = before; // forget tiles added for a value that stays plain
    for (const k of [...index.keys()]) if (index.get(k)! >= before) index.delete(k);
    return plain;
  };
  try {
    const canon = JSON.stringify(JSON.parse(plain));
    if (canon !== plain) return fail();
    let out: string;
    if (withBlocks && !plain.includes('"$r"')) {
      const d = dedupe(JSON.parse(plain));
      out = d.blocks.length ? TAG2 + tokens(JSON.stringify({ b: d.blocks, r: d.root }), lib, index) : TAG1 + tokens(plain, lib, index);
    } else out = TAG1 + tokens(plain, lib, index);
    if (out.length >= plain.length || decodeValue(out, lib) !== plain) return fail();
    return out;
  } catch {
    return fail();
  }
}

/** Compact text -> plain text (plain text passes through unchanged). */
export function decodeValue(stored: string, lib: TileLib): string {
  if (stored.charCodeAt(0) !== 1) return stored;
  if (stored.startsWith(TAG1)) return untokens(stored.slice(TAG1.length), lib);
  if (stored.startsWith(TAG2)) {
    const w = JSON.parse(untokens(stored.slice(TAG2.length), lib)) as { b: J[]; r: J };
    return JSON.stringify(expand(w.r, w.b));
  }
  return stored;
}

/** The saves that are compacted: only ones the app itself reads (the dev panel pages read their own keys straight from the browser). */
export const COMPACT_KEYS: Record<string, { blocks: boolean }> = {
  'mauvejaune.sketcher.studies.v1': { blocks: true },
  'mauvejaune.sketcher.workspace.v1': { blocks: true },
  'mauvejaune.sketcher.results.v4': { blocks: false },
  'chromajong.handviz.v1': { blocks: false },
  'chromajong.rankhands.v1': { blocks: false },
};

// ---- browser side -------------------------------------------------------------------------------------------------------------------
let rawGet: ((this: Storage, k: string) => string | null) | null = null;
let rawSet: ((this: Storage, k: string, v: string) => void) | null = null;
let lib: TileLib = [];
let index = new Map<string, number>();
let libRaw: string | null = null;
const decoded = new Map<string, { raw: string; plain: string }>();

/** Library as stored right now (re-read when another tab or an import changed it). */
function syncLib(): void {
  const raw = rawGet!.call(localStorage, TILE_LIB_KEY);
  if (raw === libRaw) return;
  libRaw = raw;
  lib = parseLib(raw);
  index = makeIndex(lib);
}
function saveLib(): void {
  const s = JSON.stringify(lib);
  if (s === libRaw) return;
  rawSet!.call(localStorage, TILE_LIB_KEY, s);
  libRaw = s;
}

/** The stored (compact) text of a save, for the sync bundle. */
export const rawSave = (k: string): string | null => (rawGet ? rawGet.call(localStorage, k) : localStorage.getItem(k));
/** The tile library of this browser (index -> tile key). */
export function tileLibrary(): readonly string[] {
  if (rawGet) syncLib();
  return lib;
}
/** Library of a bundle that came from elsewhere (for turning its compact values back into plain text). */
export const bundleLib = (keys: Record<string, string>): TileLib => parseLib(keys[TILE_LIB_KEY]);
export const decodeWith = decodeValue;

/** Call once, before anything reads a save. Old plain saves keep working and are compacted once. */
export function installTileStorage(): void {
  if (rawGet || typeof localStorage === 'undefined') return;
  rawGet = Storage.prototype.getItem;
  rawSet = Storage.prototype.setItem;
  Storage.prototype.getItem = function (this: Storage, k: string): string | null {
    const raw = rawGet!.call(this, k);
    if (raw === null || this !== localStorage || !(k in COMPACT_KEYS) || raw.charCodeAt(0) !== 1) return raw;
    const c = decoded.get(k);
    if (c && c.raw === raw) return c.plain;
    syncLib();
    const plain = decodeValue(raw, lib);
    decoded.set(k, { raw, plain });
    return plain;
  };
  Storage.prototype.setItem = function (this: Storage, k: string, v: string): void {
    const spec = this === localStorage ? COMPACT_KEYS[k] : undefined;
    if (!spec || typeof v !== 'string') return rawSet!.call(this, k, v);
    syncLib();
    const out = encodeValue(v, lib, index, spec.blocks);
    if (lib.length) saveLib();
    rawSet!.call(this, k, out);
    decoded.set(k, { raw: out, plain: v });
  };
  // Saves made before this existed are plain: compact them once.
  try {
    for (const k of Object.keys(COMPACT_KEYS)) {
      const raw = rawGet.call(localStorage, k);
      if (raw && raw.charCodeAt(0) !== 1) localStorage.setItem(k, raw);
    }
  } catch {
    /* no room to rewrite: the plain copy still works */
  }
}
