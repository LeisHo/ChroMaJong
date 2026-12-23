/**
 * Data and geometry of the Sketchpad page (dev mode): a free canvas with hand / set displays, text boxes, drawings, nested groups and wires.
 * Everything lives in one save key, so it syncs to GitHub like every other save. Tiles are stored by key and strokes as rounded numbers.
 */
export const PAD_KEY = 'chromajong.sketches.v1';
/** The single pad from before there were several sketches. Only read, never written or removed. */
export const OLD_PAD_KEY = 'chromajong.sketchpad.v1';
/** Camera and open list groups: kept per browser and deliberately outside the synced keys, so looking around never causes an upload. */
export const PAD_VIEW_KEY = 'sketchpad.view';

/** Line types (drawn in PadLine.tsx). */
export type Dash = 'solid' | 'dashed' | 'dotted' | 'longdash' | 'dashdot' | 'double' | 'wavy' | 'zigzag';
export interface LineStyle {
  color: string;
  width: number;
  dash: Dash;
  opacity: number;
}
interface Base {
  id: string;
  x: number;
  y: number;
  /** The group this item sits in directly (a group can sit in another group; nothing sits in two). */
  parent?: string;
}
export interface TilesItem extends Base {
  type: 'tiles';
  kind: 'hand' | 'set';
  /** Where it came from (shown in the details only). */
  title: string;
  /** The name the user gave it: shown above the display, collapsed or not, instead of its automatic one. */
  name?: string;
  /** Its number for the automatic name ("Hand 3"). Given once by numberItems and never used again for another one. */
  no?: number;
  groups: string[][];
  left?: string[];
  open?: boolean;
}
/** A panel that reports on what is wired to it. */
export interface CalcItem extends Base {
  type: 'calc';
  op: 'score' | 'compare' | 'best' | 'show';
  /** The user's own title, shown instead of the default one. */
  name?: string;
  /** Score and tile display panels: order of the list (as wired when missing). Score only:  the winning extras to add to every hand. */
  sort?: 'up' | 'down';
  selfDraw?: boolean;
  concealed?: boolean;
  locked?: boolean;
  /** Width it was dragged to (its own size when missing). */
  w?: number;
}
export interface TextItem extends Base {
  type: 'text';
  w: number;
  text: string;
  color: string;
  size: number;
  bold?: boolean;
  italic?: boolean;
}
export interface BoxItem extends Base, LineStyle {
  type: 'rect' | 'ellipse';
  w: number;
  h: number;
  fill?: string;
}
export interface ArrowItem extends Base, LineStyle {
  type: 'arrow';
  /** Vector from the tail (x, y) to the head. */
  dx: number;
  dy: number;
}
export interface PathItem extends Base, LineStyle {
  type: 'draw' | 'poly';
  /** x0, y0, x1, y1, ... relative to (x, y). */
  pts: number[];
  fill?: string;
}
export type Item = TilesItem | CalcItem | TextItem | BoxItem | ArrowItem | PathItem;
export type ShapeItem = BoxItem | ArrowItem | PathItem;
export interface Group {
  id: string;
  /** Shown above the outline when the user gave one. */
  name?: string;
  parent?: string;
}
/** Left and right nubs carry hands and sets into a report panel; top and bottom nubs are visual links that no panel reads. */
export type Side = 'l' | 'r' | 't' | 'b';
/** Where a wire starts or ends. `row`: the output of one row of a report panel (always on its right edge). */
export interface Nub { id: string; s: Side; row?: string }
export const isData = (s: Side) => s === 'l' || s === 'r';
export const OPPOSITE: Record<Side, Side> = { l: 'r', r: 'l', t: 'b', b: 't' };
/** A wire between two nodes (a hand / set display, a report panel, a text box or a group). It stores ids, never positions, so it follows them. */
export interface Wire extends LineStyle {
  id: string;
  a: string;
  as: Side;
  /** Set when it leaves from one row of a report panel: which row (see padFlow.ts). Such a wire always starts at that row. */
  ar?: string;
  b: string;
  bs: Side;
}
/** How many hands and sets were ever numbered. Kept outside undo, so that a number is never given twice. */
export interface Count { hand: number; set: number }
/** What undo and redo cover. Array order of `items` is the stacking order. */
export interface Doc {
  items: Item[];
  groups: Group[];
  wires: Wire[];
}
/** A hand or set kept in the left list. */
export interface Stock {
  id: string;
  title: string;
  /** Typed by the user. A copy dragged onto the pad starts with it; after that the two are named apart from each other. */
  name?: string;
  /** Its number for the automatic name, from the same count as the ones on the pad, so that two different hands never have the same. */
  no?: number;
  groups: string[][];
  left?: string[];
}
export interface PadStyle extends LineStyle {
  fill: string | null;
  textColor: string;
  size: number;
  bold: boolean;
  italic: boolean;
}
/** What the page works with: one sketch and the library. */
export interface PadSave extends Doc {
  hands: Stock[];
  sets: Stock[];
  count: Count;
  /** Width of the left panel. */
  leftW: number;
  /** Id of the sketcher deck whose hand types, sets and points are used. */
  deck: string;
  style: PadStyle;
}
export const LEFT_W = 300;
/** The deck to start with: "Cantonese - STUDY". By id, since decks get renamed. */
export const START_DECK = 'deck_j965e8ahq7d';

export const DEFAULT_STYLE: PadStyle = { color: '#F4B942', width: 3, dash: 'solid', opacity: 1, fill: null, textColor: '#F5F0E1', size: 16, bold: false, italic: false };
export const WIRE_STYLE: LineStyle = { color: '#8DB8A2', width: 2.5, dash: 'solid', opacity: 0.9 };
/** Visual links look different from data wires from the start. */
export const LINK_STYLE: LineStyle = { color: '#C9B8E8', width: 2, dash: 'dashed', opacity: 0.9 };

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
/** A sketch as it is kept, or a hand or set of the library all sketches share. One list with ids, so that the GitHub sync merges them one by one. */
type Entry = { id: string; t: 'sketch' | 'hand' | 'set' } & Record<string, unknown>;
interface Store { version: 2; leftW?: number; deck?: string; style?: Partial<PadStyle>; count: Count; list: Entry[] }
/** The id of the sketch made from the one pad there was before (always the same, so two devices make the same sketch of it). */
export const FIRST_SKETCH = 'sketch1';
const newSketch = (id: string, name: string, doc?: Doc): Entry => ({ id, t: 'sketch', name, items: doc?.items ?? [], groups: doc?.groups ?? [], wires: doc?.wires ?? [] });

/** What is saved, untouched. Without a save of this kind: the pad from before there were sketches, as "Sketch 1" (its own save stays where it is). */
function readStore(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(PAD_KEY) ?? 'null') as Store | null;
    if (v?.version === 2 && Array.isArray(v.list)) return { ...v, count: { hand: Number(v.count?.hand) || 0, set: Number(v.count?.set) || 0 } };
  } catch {
    /* unreadable: as if there were none */
  }
  try {
    const v = JSON.parse(localStorage.getItem(OLD_PAD_KEY) ?? 'null') as (Partial<PadSave> & { version?: number }) | null;
    if (v?.version === 1) {
      const count: Count = { hand: Number(v.count?.hand) || 0, set: Number(v.count?.set) || 0 };
      // Numbers in use first. A hand or set listed before there were names keeps the title it was shown with.
      const stock = (l: unknown, kind: 'hand' | 'set') => arr<Stock>(l).map((s) => { count[kind] = Math.max(count[kind], s.no ?? 0); return s.no || s.name ? s : { ...s, name: s.title }; });
      const hands = stock(v.hands, 'hand'), sets = stock(v.sets, 'set');
      const doc = numberItems(sortWires(normalize({ items: arr(v.items), groups: arr(v.groups), wires: arr(v.wires) })), count);
      return { version: 2, leftW: v.leftW, style: v.style, count, list: [newSketch(FIRST_SKETCH, 'Sketch 1', doc), ...numberStock(hands, 'hand', count).map((s) => ({ ...s, t: 'hand' as const })), ...numberStock(sets, 'set', count).map((s) => ({ ...s, t: 'set' as const }))] };
    }
  } catch {
    /* unreadable: start empty */
  }
  return { version: 2, count: { hand: 0, set: 0 }, list: [newSketch(FIRST_SKETCH, 'Sketch 1')] };
}
/** False when the browser had no room for it. */
function writeStore(s: Store): boolean {
  try {
    localStorage.setItem(PAD_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

export interface SketchName { id: string; name: string }
const names = (s: Store): SketchName[] => s.list.filter((e) => e.t === 'sketch').map((e) => ({ id: e.id, name: String(e.name ?? 'Sketch') }));
/** The sketch with this id (else the first one), the shared library, and the names of all sketches. */
export function loadPad(id?: string): PadSave & { id: string; sketches: SketchName[] } {
  const s = readStore();
  if (!s.list.some((e) => e.t === 'sketch')) s.list.unshift(newSketch(FIRST_SKETCH, 'Sketch 1'));
  // Numbers used anywhere count, also those that came from another device.
  for (const e of s.list) for (const i of (e.t === 'sketch' ? arr<Item>(e.items) : [e as unknown as TilesItem])) { const kind = e.t === 'sketch' ? (i.type === 'tiles' ? i.kind : null) : (e.t as 'hand' | 'set'); const no = (i as TilesItem).no; if (kind && no) s.count[kind] = Math.max(s.count[kind], no); }
  const own = s.list.find((e) => e.t === 'sketch' && e.id === id) ?? s.list.find((e) => e.t === 'sketch')!;
  const doc = numberItems(sortWires(normalize({ items: arr(own.items), groups: arr(own.groups), wires: arr(own.wires) })), s.count);
  const lib = (t: 'hand' | 'set') => numberStock(s.list.filter((e) => e.t === t).map(({ t: _t, ...x }) => x as unknown as Stock), t, s.count);
  return { ...doc, id: own.id, sketches: names(s), hands: lib('hand'), sets: lib('set'), count: s.count, leftW: Number(s.leftW) || LEFT_W, deck: typeof s.deck === 'string' && s.deck ? s.deck : START_DECK, style: { ...DEFAULT_STYLE, ...s.style } };
}
type Library = Pick<PadSave, 'hands' | 'sets'>;
/**
 * Saves one sketch, and what changed in the library since `was`. Everything else is left exactly as it is saved now, so another tab's or device's changes
 * to other sketches and other hands stay.
 */
export function savePad(id: string, name: string, p: PadSave, was: Library): boolean {
  const s = readStore();
  const at = s.list.findIndex((e) => e.t === 'sketch' && e.id === id);
  const sketch = newSketch(id, at < 0 ? name : String(s.list[at].name ?? name), p); // renamed elsewhere: that name stays
  let list = at < 0 ? [...s.list, sketch] : s.list.map((e, k) => (k === at ? sketch : e));
  for (const [t, now, old] of [['hand', p.hands, was.hands], ['set', p.sets, was.sets]] as const) {
    const gone = new Set(old.filter((o) => !now.some((n) => n.id === o.id)).map((o) => o.id));
    if (gone.size) list = list.filter((e) => e.t !== t || !gone.has(e.id));
    for (const n of now) {
      if (old.includes(n)) continue; // not changed here (or deleted elsewhere meanwhile)
      const e: Entry = { ...n, t };
      list = list.some((x) => x.id === n.id) ? list.map((x) => (x.id === n.id ? e : x)) : [...list, e];
    }
  }
  return writeStore({ version: 2, leftW: p.leftW, deck: p.deck, style: p.style, count: { hand: Math.max(s.count.hand, p.count.hand), set: Math.max(s.count.set, p.count.set) }, list });
}
const freeName = (l: SketchName[]): string => { let n = 1; while (l.some((x) => x.name === `Sketch ${n}`)) n++; return `Sketch ${n}`; };

/** Changes the list of sketches. `add` with `from` copies that sketch. Gives the id of the sketch to show, or null when there was no room to save it. */
export function editSketches(e: { add: true; from?: string } | { rename: string; name: string } | { remove: string }): string | null {
  const s = readStore();
  let id: string;
  if ('add' in e) {
    id = padUid('k');
    const src = e.from ? s.list.find((x) => x.t === 'sketch' && x.id === e.from) : undefined;
    s.list.push(src ? { ...src, id, name: `${String(src.name)} copy` } : newSketch(id, freeName(names(s))));
  } else if ('rename' in e) {
    id = e.rename;
    s.list = s.list.map((x) => (x.t === 'sketch' && x.id === id ? { ...x, name: e.name.trim() || x.name } : x));
  } else {
    const all = names(s), k = all.findIndex((x) => x.id === e.remove);
    s.list = s.list.filter((x) => x.t !== 'sketch' || x.id !== e.remove);
    const next = all[k + 1] ?? all[k - 1];
    id = next?.id ?? padUid('k');
    if (!next) s.list.unshift(newSketch(id, 'Sketch 1'));
  }
  return writeStore(s) ? id : null;
}

let uidN = 0;
export const padUid = (p = 'p') => `${p}${Date.now().toString(36)}${(uidN++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
export const r1 = (n: number) => Math.round(n * 10) / 10;
/** What a hand or set on the pad is called: the user's name for it, else its automatic one. */
export const autoName = (i: { kind: 'hand' | 'set'; no?: number }) => `${i.kind === 'set' ? 'Set' : 'Hand'} ${i.no ?? '?'}`;
export const nameOf = (i: TilesItem) => i.name ?? autoName(i);
/** Gives every hand and set without a number the next free one, and counts it in `count`. The same document when all have one. */
export function numberItems(doc: Doc, count: Count): Doc {
  for (const i of doc.items) if (i.type === 'tiles' && i.no) count[i.kind] = Math.max(count[i.kind], i.no);
  if (!doc.items.some((i) => i.type === 'tiles' && !i.no)) return doc;
  return { ...doc, items: doc.items.map((i) => (i.type === 'tiles' && !i.no ? { ...i, no: ++count[i.kind] } : i)) };
}
/** The same for the hands or sets of the left list. */
export const numberStock = (list: Stock[], kind: 'hand' | 'set', count: Count): Stock[] => list.map((s) => (s.no ? s : { ...s, no: ++count[kind] }));
export const isShape = (it: Item): it is ShapeItem => it.type !== 'tiles' && it.type !== 'calc' && it.type !== 'text';

// ---------------------------------------------------------------- groups
type Tree = Pick<Doc, 'items' | 'groups'>;
/** The groups an item or group sits in, outermost first. */
export function chainOf(doc: Tree, parent: string | undefined): string[] {
  const by = new Map(doc.groups.map((g) => [g.id, g]));
  const out: string[] = [];
  for (let p = parent; p && by.has(p) && !out.includes(p); p = by.get(p)!.parent) out.unshift(p);
  return out;
}
/** Every item inside a group, at any depth. */
export function itemsIn(doc: Tree, gid: string): string[] {
  return doc.items.filter((i) => i.parent && chainOf(doc, i.parent).includes(gid)).map((i) => i.id);
}
/**
 * What a click on an item or a group outline picks: the outermost group around it, as a whole. While a group is open for editing (`open`), it is the group one
 * level inside that one, or the item itself. `group` is the picked group, undefined for a single item.
 */
export function unitOf(doc: Tree, id: string, open?: string | null): { ids: string[]; group?: string } {
  const g = doc.groups.find((x) => x.id === id);
  const chain = g ? [...chainOf(doc, g.parent), g.id] : chainOf(doc, doc.items.find((i) => i.id === id)?.parent);
  const at = open ? chain.indexOf(open) + 1 : 0;
  const group = chain[at] ?? (g ? g.id : undefined);
  return group ? { ids: itemsIn(doc, group), group } : { ids: [id] };
}
/** Is the item or group inside this group, or the group itself? */
export const isIn = (doc: Tree, id: string, gid: string): boolean => id === gid || chainOf(doc, (doc.items.find((i) => i.id === id) ?? doc.groups.find((g) => g.id === id))?.parent).includes(gid);
/** Groups left with fewer than two members dissolve, dangling parents are dropped, and wires whose end is gone are removed. */
export function normalize(doc: Doc): Doc {
  let { items, groups } = doc;
  for (;;) {
    const ids = new Set(groups.map((g) => g.id));
    items = items.map((i) => (i.parent && !ids.has(i.parent) ? { ...i, parent: undefined } : i));
    groups = groups.map((g) => (g.parent && !ids.has(g.parent) ? { ...g, parent: undefined } : g));
    const n = new Map<string, number>();
    for (const x of [...items, ...groups]) if (x.parent) n.set(x.parent, (n.get(x.parent) ?? 0) + 1);
    const bad = groups.find((g) => (n.get(g.id) ?? 0) < 2);
    if (!bad) break;
    items = items.map((i) => (i.parent === bad.id ? { ...i, parent: bad.parent } : i));
    groups = groups.filter((g) => g !== bad).map((g) => (g.parent === bad.id ? { ...g, parent: bad.parent } : g));
  }
  const nodes = new Set([...items.filter((i) => !isShape(i)).map((i) => i.id), ...groups.map((g) => g.id)]);
  return { items, groups, wires: doc.wires.filter((w) => w.a !== w.b && nodes.has(w.a) && nodes.has(w.b)) };
}
/** What the selection is made of: whole groups and single items, plus the group they all sit in (if they share one). A group open for editing never counts as a whole. */
export function unitsOf(doc: Tree, sel: Set<string>, open?: string | null): { units: string[]; parent: string | undefined } {
  const chosen = doc.items.filter((i) => sel.has(i.id));
  if (!chosen.length) return { units: [], parent: undefined };
  const chains = chosen.map((i) => chainOf(doc, i.parent));
  let n = 0;
  while (chains.every((c) => c.length > n && c[n] === chains[0][n])) n++;
  // A shared group that is selected as a whole is itself the unit.
  while (n > 0 && chains[0][n - 1] !== open && itemsIn(doc, chains[0][n - 1]).every((id) => sel.has(id))) n--;
  return { units: [...new Set(chosen.map((i, k) => chains[k][n] ?? i.id))], parent: n > 0 ? chains[0][n - 1] : undefined };
}
export function groupSelection(doc: Doc, sel: Set<string>): Doc {
  const { units, parent } = unitsOf(doc, sel);
  if (units.length < 2) return doc;
  const id = padUid('g');
  const put = <T extends { id: string; parent?: string }>(x: T): T => (units.includes(x.id) ? { ...x, parent: id } : x);
  return normalize({ items: doc.items.map(put), groups: [...doc.groups.map(put), { id, ...(parent ? { parent } : {}) }], wires: doc.wires });
}
/** The groups "Ungroup" takes apart: the selected ones, or (for a single item picked inside a group) the group it sits in. */
export function ungroupTargets(doc: Tree, sel: Set<string>): string[] {
  const gs = new Set(doc.groups.map((g) => g.id));
  const { units, parent } = unitsOf(doc, sel);
  const own = units.filter((u) => gs.has(u));
  return own.length ? own : parent ? [parent] : [];
}
/** Takes groups apart by one level: groups inside them stay whole. */
export function ungroup(doc: Doc, gids: string[]): Doc {
  const up = new Map(doc.groups.map((g) => [g.id, g.parent]));
  const put = <T extends { parent?: string }>(x: T): T => (x.parent && gids.includes(x.parent) ? { ...x, parent: up.get(x.parent) } : x);
  return normalize({ items: doc.items.map(put), groups: doc.groups.filter((g) => !gids.includes(g.id)).map(put), wires: doc.wires });
}
/** Takes one item out of the group it sits in; in a nested group it moves to the group around it. */
export function removeFromGroup(doc: Doc, id: string): Doc {
  const up = new Map(doc.groups.map((g) => [g.id, g.parent]));
  return normalize({ ...doc, items: doc.items.map((i) => (i.id === id && i.parent ? { ...i, parent: up.get(i.parent) } : i)) });
}

/** Names a hand, set, report panel or group; an empty name takes it off again. The same document when nothing changes. */
export function rename(doc: Doc, id: string, name: string): Doc {
  const v = name.trim() || undefined;
  const put = <T extends { id: string }>(x: T): T => (x.id === id ? { ...x, name: v } : x);
  if (doc.groups.some((g) => g.id === id && g.name !== v)) return { ...doc, groups: doc.groups.map(put) };
  if (doc.items.some((i) => i.id === id && (i.type === 'tiles' || i.type === 'calc') && i.name !== v)) return { ...doc, items: doc.items.map(put) };
  return doc;
}

// ---------------------------------------------------------------- copy and paste
export const PAD_CLIP = 'chromajong-sketchpad';
export function buildClip(doc: Doc, sel: Set<string>): string {
  const items = doc.items.filter((i) => sel.has(i.id));
  // Only groups that are copied whole stay groups.
  const groups = doc.groups.filter((g) => { const m = itemsIn(doc, g.id); return m.length > 0 && m.every((id) => sel.has(id)); });
  return JSON.stringify({ app: PAD_CLIP, version: 1, ...normalize({ items, groups, wires: doc.wires }) });
}
export function parseClip(text: string): Doc | null {
  if (!text.includes(PAD_CLIP)) return null;
  try {
    const o = JSON.parse(text) as Partial<Doc> & { app?: string };
    if (o.app !== PAD_CLIP || !arr(o.items).length) return null;
    return sortWires(normalize({ items: arr(o.items), groups: arr(o.groups), wires: arr(o.wires) }));
  } catch {
    return null;
  }
}
/** The same content with new ids, moved by (dx, dy). Hands and sets get a number of their own when they are added. */
export function cloneDoc(d: Doc, dx: number, dy: number): Doc {
  const m = new Map<string, string>();
  for (const i of d.items) m.set(i.id, padUid());
  for (const g of d.groups) m.set(g.id, padUid('g'));
  const up = (p?: string) => (p ? m.get(p) : undefined);
  return {
    items: d.items.map((i) => ({ ...i, id: m.get(i.id)!, parent: up(i.parent), x: r1(i.x + dx), y: r1(i.y + dy), ...(i.type === 'tiles' ? { no: undefined } : {}) }) as Item),
    groups: d.groups.map((g) => ({ ...g, id: m.get(g.id)!, parent: up(g.parent) })),
    // A row that stands for one hand or set follows its copy.
    wires: d.wires.map((w) => ({ ...w, id: padUid('w'), a: m.get(w.a)!, b: m.get(w.b)!, ...(w.ar?.startsWith('item:') ? { ar: `item:${m.get(w.ar.slice(5)) ?? w.ar.slice(5)}` } : {}) })),
  };
}

// ---------------------------------------------------------------- geometry
export interface Rect { x: number; y: number; w: number; h: number }
export type Sizes = Map<string, { w: number; h: number }>;
export function boundsOf(it: Item, sizes: Sizes): Rect {
  if (it.type === 'rect' || it.type === 'ellipse') return { x: it.x, y: it.y, w: it.w, h: it.h };
  if (it.type === 'arrow') return { x: Math.min(it.x, it.x + it.dx), y: Math.min(it.y, it.y + it.dy), w: Math.abs(it.dx), h: Math.abs(it.dy) };
  if (it.type === 'draw' || it.type === 'poly') {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < it.pts.length; i += 2) {
      x0 = Math.min(x0, it.pts[i]); x1 = Math.max(x1, it.pts[i]);
      y0 = Math.min(y0, it.pts[i + 1]); y1 = Math.max(y1, it.pts[i + 1]);
    }
    return { x: it.x + x0, y: it.y + y0, w: x1 - x0, h: y1 - y0 };
  }
  const s = sizes.get(it.id) ?? { w: it.type === 'text' ? it.w : 120, h: 34 };
  return { x: it.x, y: it.y, w: s.w, h: s.h };
}
export function union(rs: Rect[]): Rect | null {
  if (!rs.length) return null;
  const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
}
export const inside = (r: Rect, box: Rect) => r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h;

/** Does the segment cross or sit in the box? (Liang-Barsky) */
function segHits(x0: number, y0: number, x1: number, y1: number, b: Rect): boolean {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - b.x], [dx, b.x + b.w - x0], [-dy, y0 - b.y], [dy, b.y + b.h - y0]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}
/** Does the selection box touch the item as drawn? An unfilled shape is only its line, so a box drawn inside it does not touch it. */
export function touches(it: Item, sizes: Sizes, b: Rect): boolean {
  const r = boundsOf(it, sizes);
  if (r.x > b.x + b.w || r.y > b.y + b.h || r.x + r.w < b.x || r.y + r.h < b.y) return false;
  if (!isShape(it)) return true;
  let p: number[] = [];
  let closed = true;
  if (it.type === 'arrow') { p = [it.x, it.y, it.x + it.dx, it.y + it.dy]; closed = false; }
  else if (it.type === 'rect') p = [it.x, it.y, it.x + it.w, it.y, it.x + it.w, it.y + it.h, it.x, it.y + it.h];
  else if (it.type === 'ellipse') for (let k = 0; k < 40; k++) p.push(it.x + it.w / 2 + (it.w / 2) * Math.cos((k * Math.PI) / 20), it.y + it.h / 2 + (it.h / 2) * Math.sin((k * Math.PI) / 20));
  else if (it.type === 'draw' || it.type === 'poly') { p = it.pts.map((v, i) => v + (i % 2 ? it.y : it.x)); closed = it.type === 'poly'; }
  const n = p.length / 2;
  for (let i = 0; i < (closed ? n : Math.max(1, n - 1)); i++) {
    const j = (i + 1) % n;
    if (segHits(p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1], b)) return true;
  }
  if (!closed || !('fill' in it) || !it.fill) return false;
  // Filled: a selection box that lies wholly inside touches it too.
  let ins = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    if (p[2 * i + 1] > b.y !== p[2 * j + 1] > b.y && b.x < ((p[2 * j] - p[2 * i]) * (b.y - p[2 * i + 1])) / (p[2 * j + 1] - p[2 * i + 1]) + p[2 * i]) ins = !ins;
  }
  return ins;
}

/** Room a name takes above a display or group outline (a long one wraps to the width below it). */
export const nameRoom = (name: string | undefined, w: number) => (name ? 4 + 17 * Math.ceil((name.length * 7.5) / Math.max(60, w)) : 0);
/** Outline boxes of every group. An outer group is drawn a little wider than the ones inside it, and clear of the names in it. */
export function groupRects(doc: Tree, sizes: Sizes): Map<string, Rect> {
  const out = new Map<string, Rect>();
  if (!doc.groups.length) return out;
  const up = new Map(doc.groups.map((g) => [g.id, g.parent]));
  // How many levels of groups each group holds.
  const deep = new Map<string, number>();
  for (const g of doc.groups) for (let p: string | undefined = g.id, n = 0; p && n < 50; p = up.get(p), n++) deep.set(p, Math.max(deep.get(p) ?? 0, n));
  const box = new Map<string, [number, number, number, number]>();
  for (const it of doc.items) {
    if (!it.parent) continue;
    const r = boundsOf(it, sizes);
    if (it.type === 'tiles') { const n = nameRoom(nameOf(it), r.w); r.y -= n; r.h += n; }
    for (let p: string | undefined = it.parent, n = 0; p && n < 50; p = up.get(p), n++) {
      const b = box.get(p);
      if (!b) box.set(p, [r.x, r.y, r.x + r.w, r.y + r.h]);
      else { b[0] = Math.min(b[0], r.x); b[1] = Math.min(b[1], r.y); b[2] = Math.max(b[2], r.x + r.w); b[3] = Math.max(b[3], r.y + r.h); }
    }
  }
  for (const [id, b] of box) {
    const pad = 9 + 9 * (deep.get(id) ?? 0);
    out.set(id, { x: b[0] - pad, y: b[1] - pad, w: b[2] - b[0] + 2 * pad, h: b[3] - b[1] + 2 * pad });
  }
  // Inner groups first, so that a name in a deep group pushes every outline around it up.
  for (const g of [...doc.groups].sort((a, b) => (deep.get(a.id) ?? 0) - (deep.get(b.id) ?? 0))) {
    const r = out.get(g.id);
    if (!r || !g.name) continue;
    let top = r.y - nameRoom(g.name, r.w);
    for (let p = g.parent, n = 0; p && n < 50; p = up.get(p), n++) {
      const o = out.get(p);
      if (!o) continue;
      top -= 5;
      if (o.y > top) { o.h += o.y - top; o.y = top; }
    }
  }
  return out;
}

export type Align = 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY';
/** Lines the selected items up with the edge or center of the whole selection. A group moves as one block; nothing moves inside it. */
export function align(doc: Doc, sel: Set<string>, open: string | null, to: Align, sizes: Sizes): Doc {
  const gr = groupRects(doc, sizes);
  const units = unitsOf(doc, sel, open).units.map((u) => { const it = doc.items.find((i) => i.id === u); return it ? { ids: [u], r: boundsOf(it, sizes) } : { ids: itemsIn(doc, u), r: gr.get(u)! }; });
  const all = union(units.map((u) => u.r));
  if (!all || units.length < 2) return doc;
  const by = new Map<string, [number, number]>();
  for (const { ids, r } of units) {
    const dx = to === 'left' ? all.x - r.x : to === 'right' ? all.x + all.w - r.x - r.w : to === 'centerX' ? all.x + all.w / 2 - r.x - r.w / 2 : 0;
    const dy = to === 'top' ? all.y - r.y : to === 'bottom' ? all.y + all.h - r.y - r.h : to === 'centerY' ? all.y + all.h / 2 - r.y - r.h / 2 : 0;
    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) for (const id of ids) by.set(id, [dx, dy]);
  }
  return by.size ? { ...doc, items: doc.items.map((i) => { const d = by.get(i.id); return d ? { ...i, x: r1(i.x + d[0]), y: r1(i.y + d[1]) } : i; }) } : doc;
}
/** The selected drawings or texts that can take over the look of this one: those of the same type. */
export const styleTwins = (doc: Tree, sel: Set<string>, id: string): string[] => { const it = doc.items.find((i) => i.id === id); return !it || it.type === 'tiles' || it.type === 'calc' ? [] : doc.items.filter((i) => i.id !== id && i.type === it.type && sel.has(i.id)).map((i) => i.id); };
/** Gives them its whole look. What they say, where they are and how big they are stays. */
export function matchStyle(doc: Doc, sel: Set<string>, id: string): Doc {
  const from = doc.items.find((i) => i.id === id);
  const to = new Set(styleTwins(doc, sel, id));
  if (!from || !to.size || from.type === 'tiles' || from.type === 'calc') return doc;
  const look = from.type === 'text' ? { color: from.color, size: from.size, bold: from.bold, italic: from.italic }
    : { color: from.color, width: from.width, dash: from.dash, opacity: from.opacity, ...('fill' in from || from.type === 'rect' || from.type === 'ellipse' || from.type === 'poly' ? { fill: 'fill' in from ? from.fill : undefined } : {}) };
  return { ...doc, items: doc.items.map((i) => (to.has(i.id) ? { ...i, ...look } as Item : i)) };
}

// ---------------------------------------------------------------- wires
/** Holds hands or sets, so it can feed a report panel. */
const feeds = (doc: Tree, id: string) => { const it = doc.items.find((i) => i.id === id); return it ? it.type === 'tiles' : itemsIn(doc, id).some((k) => doc.items.some((i) => i.id === k && i.type === 'tiles')); };
const isCalc = (doc: Tree, id: string) => doc.items.some((i) => i.id === id && i.type === 'calc');
/** Does what this panel gives out already reach the other one? Then wiring the other one into it would make it feed itself. */
export function reaches(doc: Doc, from: string, to: string): boolean {
  const seen = new Set<string>();
  const todo = [from];
  while (todo.length) {
    const id = todo.pop()!;
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const w of doc.wires) if (w.a === id && w.ar !== undefined) todo.push(w.b);
  }
  return false;
}
/** Links join any two things. A data wire runs from hands, sets, a group holding some, or a row of a report panel into the left nub of a report panel. */
export function canJoin(doc: Doc, a: Nub, b: Nub): boolean {
  if (isData(a.s) !== isData(b.s)) return false;
  if (!isData(a.s)) return a.id !== b.id;
  const takes = (n: Nub) => n.row === undefined && n.s === 'l' && isCalc(doc, n.id);
  const gives = (n: Nub) => n.row !== undefined || feeds(doc, n.id);
  const [to, from] = takes(b) ? [b, a] : [a, b];
  if (!takes(to) || !gives(from) || to.id === from.id) return false;
  return from.row === undefined || !reaches(doc, to.id, from.id);
}
/** The nubs a node has, without those of single rows. A text box or a group without hands or sets has nothing to compute, so it only has the ones for visual links. */
export const sidesOf = (doc: Tree, id: string): Side[] => (isCalc(doc, id) ? ['l', 't', 'b'] : feeds(doc, id) ? ['l', 'r', 't', 'b'] : ['t', 'b']);
/** Wires from before there were two kinds: those that carry nothing become visual links on the facing top and bottom nubs, and keep their look. */
export function sortWires(doc0: Doc): Doc {
  // Report panels used to take hands and sets on both sides; the right side is now for what their rows give out.
  const left = (id: string, s: Side, row?: string): Side => (s === 'r' && row === undefined && isCalc(doc0, id) ? 'l' : s);
  const doc: Doc = { ...doc0, wires: doc0.wires.map((w) => { const as = left(w.a, w.as, w.ar), bs = left(w.b, w.bs); return as === w.as && bs === w.bs ? w : { ...w, as, bs }; }) };
  const carries = (w: Wire) => canJoin(doc, { id: w.a, s: w.as, row: w.ar }, { id: w.b, s: w.bs });
  if (doc.wires.every((w) => !isData(w.as) || carries(w))) return doc;
  const gr = groupRects(doc, new Map());
  const y = (id: string) => doc.items.find((i) => i.id === id)?.y ?? gr.get(id)?.y ?? 0;
  const wires: Wire[] = [];
  for (const w of doc.wires) {
    if (!isData(w.as) || carries(w)) { wires.push(w); continue; }
    let as: Side = y(w.a) <= y(w.b) ? 'b' : 't';
    // A second wire between the same two takes the other nubs, so that both stay visible.
    if (wires.some((o) => !isData(o.as) && ((o.a === w.a && o.b === w.b && o.as === as) || (o.a === w.b && o.b === w.a && o.bs === as)))) as = OPPOSITE[as];
    wires.push({ ...w, as, bs: OPPOSITE[as], ar: undefined });
  }
  return { ...doc, wires };
}
/**
 * Connects two nubs. Without `add` the new wire replaces every wire on both nubs; with it (Shift) the existing wires stay.
 * The same two nubs are never connected twice.
 */
export function connect(doc: Doc, from: Nub, to: Nub, add: boolean, style: LineStyle): Doc {
  if (!canJoin(doc, from, to)) return doc;
  const wires = doc.wires.filter((w) => (add ? !(onNub(w, from) && onNub(w, to)) : !onNub(w, from) && !onNub(w, to)));
  const [a, b] = to.row !== undefined ? [to, from] : [from, to]; // a wire of a row starts there
  return { ...doc, wires: [...wires, { id: padUid('w'), a: a.id, as: a.s, ...(a.row !== undefined ? { ar: a.row } : {}), b: b.id, bs: b.s, ...style }] };
}
const onNub = (w: Wire, n: Nub) => (w.a === n.id && w.as === n.s && w.ar === n.row) || (w.b === n.id && w.bs === n.s && n.row === undefined);
export const wiresOn = (doc: Doc, n: Nub): Wire[] => doc.wires.filter((w) => onNub(w, n));
export const wiresAt = (doc: Doc, id: string): Wire[] => doc.wires.filter((w) => w.a === id || w.b === id);

/** Fewer points for a freehand stroke, without visibly changing it (Ramer-Douglas-Peucker). */
export function simplify(p: number[], tol: number): number[] {
  const n = p.length / 2;
  if (n < 3) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[2 * a], ay = p[2 * a + 1], dx = p[2 * b] - ax, dy = p[2 * b + 1] - ay;
    const len = dx * dx + dy * dy;
    let best = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = len ? Math.max(0, Math.min(1, ((p[2 * i] - ax) * dx + (p[2 * i + 1] - ay) * dy) / len)) : 0;
      const d = Math.hypot(p[2 * i] - ax - t * dx, p[2 * i + 1] - ay - t * dy);
      if (d > best) { best = d; at = i; }
    }
    if (at > 0 && best > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[2 * i], p[2 * i + 1]);
  return out;
}
export function pathOf(type: 'draw' | 'poly', p: number[], closed = true): string {
  const n = p.length / 2;
  if (n === 0) return '';
  if (type === 'poly') return `M${p[0]},${p[1]}` + Array.from({ length: n - 1 }, (_, i) => `L${p[2 * i + 2]},${p[2 * i + 3]}`).join('') + (closed ? 'Z' : '');
  if (n === 1) return `M${p[0]},${p[1]}l0.01,0`;
  let d = `M${p[0]},${p[1]}`;
  for (let i = 1; i < n - 1; i++) d += `Q${p[2 * i]},${p[2 * i + 1]} ${r1((p[2 * i] + p[2 * i + 2]) / 2)},${r1((p[2 * i + 1] + p[2 * i + 3]) / 2)}`;
  return d + `L${p[2 * n - 2]},${p[2 * n - 1]}`;
}
/** Wire from one nub to another: leaves and arrives straight out of the side the nub is on, like in Grasshopper. */
export function wirePath(a: { x: number; y: number; s: Side }, b: { x: number; y: number; s: Side }): string {
  const out = (p: { x: number; y: number; s: Side }): string => {
    const [near, far] = isData(p.s) ? [Math.abs(b.x - a.x), Math.abs(b.y - a.y)] : [Math.abs(b.y - a.y), Math.abs(b.x - a.x)];
    const k = Math.max(30, Math.min(220, near * 0.5 + far * 0.15));
    return `${r1(p.x + (p.s === 'r' ? k : p.s === 'l' ? -k : 0))},${r1(p.y + (p.s === 'b' ? k : p.s === 't' ? -k : 0))}`;
  };
  return `M${r1(a.x)},${r1(a.y)}C${out(a)} ${out(b)} ${r1(b.x)},${r1(b.y)}`;
}
