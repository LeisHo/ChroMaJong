/**
 * What reaches each report panel of the Sketchpad. Hands and sets come from what is wired to it directly, from whole groups, and from single rows of
 * other report panels: a row gives the hands or sets listed under it. A row is known by what it stands for (never by its position), so a wire follows it.
 */
import { bestShared, outliers, similarities, type PadDeck } from './padDeck.ts';
import { oneGives, wayItem, wayKey, waysOf } from './padSplit.ts';
import { itemsIn, isData, wiresAt, type CalcItem, type Doc, type TilesItem } from './padModel.ts';

export const rowKey = (kind: 'hand' | 'set', text: string) => `${kind}:${text}`;
/** The row of those that share nothing with the others. */
export const outlierKey = (kind: 'hand' | 'set') => `${kind}*outliers`;
export const itemKey = (id: string) => `item:${id}`;

/** The hands or sets a row of a panel gives out; null when the panel has no such row now. */
function rowGives(d: PadDeck, it: CalcItem, inputs: TilesItem[], key: string): TilesItem[] | null {
  if (it.op === 'score') { const one = inputs.find((i) => itemKey(i.id) === key); return one ? [one] : null; }
  if (it.op === 'show') return null;
  if (it.op === 'split') { for (const i of inputs) if (i.kind === 'hand') for (const w of waysOf(d, i)) if (wayKey(i.id, w) === key) return [wayItem(i, w)]; return null; }
  const kind = key.startsWith('set') ? 'set' : 'hand';
  const list = inputs.filter((i) => i.kind === kind);
  if (it.op === 'best' && list.length === 1) return oneGives(d, list[0], key.slice(kind.length + 1));
  if (list.length < 2) return null;
  const best = it.op === 'best' ? bestShared(d, list) : null;
  const rows = best?.rows ?? similarities(d, list);
  if (key === outlierKey(kind)) { const who = best?.alone ?? outliers(rows, list.length); return who.length ? who.map((i) => list[i]) : null; }
  const row = rows.find((r) => rowKey(kind, r.text) === key);
  return row ? row.who.map((i) => list[i]) : null;
}

/** For every report panel: the hands and sets that reach it, each once, in the order they were connected. */
export function flowOf(doc: Doc, d: PadDeck | null): Map<string, TilesItem[]> {
  const by = new Map(doc.items.map((i) => [i.id, i]));
  const done = new Map<string, TilesItem[]>();
  const of = (id: string): TilesItem[] => {
    const had = done.get(id);
    if (had) return had;
    done.set(id, []); // a loop (which can't be drawn) would end here instead of running on
    const out = new Map<string, TilesItem>();
    for (const w of wiresAt(doc, id)) {
      if (!isData(w.as)) continue; // a visual link
      if (w.a === id && w.ar !== undefined) continue; // leaves from one of its own rows
      const other = w.a === id ? w.b : w.a;
      const src = by.get(other);
      if (src?.type === 'calc') {
        if (d && w.ar !== undefined) for (const t of rowGives(d, src, of(src.id), w.ar) ?? []) out.set(t.id, t);
        continue;
      }
      for (const k of src ? [other] : itemsIn(doc, other)) { const it = by.get(k); if (it?.type === 'tiles') out.set(k, it); }
    }
    const list = [...out.values()];
    done.set(id, list);
    return list;
  };
  for (const i of doc.items) if (i.type === 'calc') of(i.id);
  return done;
}
