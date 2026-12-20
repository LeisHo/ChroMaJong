/**
 * The text a "Copy example" button puts on the clipboard, and what the hand visualizer reads back.
 * One hand = a small JSON object; several can be pasted one after another (or as a JSON array).
 */
export const HAND_APP = 'chromajong-hand';

export interface SharedHand {
  app: typeof HAND_APP;
  version: 1;
  title?: string;
  /** Sets and the pair, as lists of tile keys. */
  groups: string[][];
  /** Tiles that fit no set (usually none). */
  left?: string[];
}

export function buildHandExport(groups: string[][], title?: string, left: string[] = []): string {
  const h: SharedHand = { app: HAND_APP, version: 1, ...(title ? { title } : {}), groups: groups.filter((g) => g.length > 0), ...(left.length ? { left } : {}) };
  return JSON.stringify(h);
}

/** Several hands as one JSON array (the visualizer reads it like several pasted hands). */
export function buildHandsExport(hands: Array<{ groups: string[][]; title?: string; left?: string[] }>): string {
  return JSON.stringify(hands.map((h) => ({ app: HAND_APP, version: 1, ...(h.title ? { title: h.title } : {}), groups: h.groups.filter((g) => g.length > 0), ...(h.left?.length ? { left: h.left } : {}) })));
}

/** Every top-level {...} or [...] block in the text that parses as JSON (words around them are ignored). */
function jsonBlocks(text: string): unknown[] {
  const out: unknown[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c !== '{' && c !== '[') {
      i++;
      continue;
    }
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let j = i; j < text.length; j++) {
      const d = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (d === '\\') esc = true;
        else if (d === '"') inStr = false;
        continue;
      }
      if (d === '"') inStr = true;
      else if (d === '{' || d === '[') depth++;
      else if (d === '}' || d === ']') {
        if (--depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end < 0) break;
    try {
      out.push(JSON.parse(text.slice(i, end + 1)));
      i = end + 1;
    } catch {
      i++;
    }
  }
  return out;
}

/** Reads every copied hand found in the text. `bad` counts tiles whose key is not in `known`. */
export function parseHandsText(text: string, known: (key: string) => boolean): { hands: SharedHand[]; unknownTiles: number } {
  const hands: SharedHand[] = [];
  let unknownTiles = 0;
  const take = (o: unknown) => {
    if (Array.isArray(o)) return o.forEach(take);
    const h = o as Partial<SharedHand> | null;
    if (!h || h.app !== HAND_APP || !Array.isArray(h.groups)) return;
    const groups = h.groups.map((g) => (Array.isArray(g) ? g.filter((k): k is string => typeof k === 'string') : [])).filter((g) => g.length > 0);
    const left = Array.isArray(h.left) ? h.left.filter((k): k is string => typeof k === 'string') : [];
    for (const k of [...groups.flat(), ...left]) if (!known(k)) unknownTiles++;
    if (groups.length || left.length) hands.push({ app: HAND_APP, version: 1, title: typeof h.title === 'string' ? h.title : undefined, groups, left });
  };
  for (const b of jsonBlocks(text)) take(b);
  return { hands, unknownTiles };
}
