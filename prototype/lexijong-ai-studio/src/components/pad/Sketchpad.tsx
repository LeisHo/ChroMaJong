import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, Bold, Calculator, ChevronRight, Circle, Crown, GitCompareArrows, Italic, LayoutGrid, Split, LineSquiggle, Maximize, MousePointer2, MoveUpRight, Pentagon, Redo2, Square, Type, Undo2, type LucideIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseHandsText } from '../sketcher/handShare.ts';
import { copyText } from '../sketcher/CopyHandButton.tsx';
import { boxPath, ellipsePath, Line, LineType } from './PadLine.tsx';
import { PadButton } from './PadButton.tsx';
import { PadSketches } from './PadSketches.tsx';
import { PadScoring } from './PadScoring.tsx';
import { PadLeft, type Kind, type NewStock } from './PadLeft.tsx';
import { CalcPanel, NameField, SHOW_W, Tiles, type RowSpots, TilesPanel } from './PadTiles.tsx';
import { usePadDeck, type PadDeck } from './padDeck.ts';
import { flowOf } from './padFlow.ts';
import {
  align, autoName, boundsOf, buildClip, canJoin, chainOf, cloneDoc, connect, editSketches, FIRST_SKETCH, groupRects, groupSelection, inside, isData, isIn, isShape, itemsIn, LINK_STYLE, loadPad, matchStyle, nameOf, nameRoom, normalize, numberItems, numberStock, OPPOSITE, PAD_KEY, PAD_VIEW_KEY, padUid, parseClip, pathOf,
  r1, reaches, removeFromGroup, rename, savePad, sidesOf, simplify, styleTwins, touches, ungroup, ungroupTargets, union, unitOf, unitsOf, wirePath, wiresAt, wiresOn, WIRE_STYLE,
  type Align, type CalcItem, type Doc, type Item, type LineStyle, type Nub, type PadStyle, type Rect, type ShapeItem, type Side, type Sizes, type Stock, type TextItem, type TilesItem, type Wire,
} from './padModel.ts';
import { snap, snapTargets, type Block, type Guide, type Part } from './padSnap.ts';

type Tool = 'select' | 'text' | 'draw' | 'arrow' | 'rect' | 'ellipse' | 'poly' | 'score' | 'compare' | 'best' | 'show' | 'split';
type P = { x: number; y: number };
type View = { x: number; y: number; z: number };
/** Name, shortcut and tip of every tool. Annotation tools use their first letter; panels S and then a letter, or Shift with that letter. */
const TOOLS: Array<[Tool, string, string, string]> = [
  ['select', 'Select', 'v', 'Click to select, drag to move. Drag a box left to right to select what is fully inside, right to left to select everything it touches'],
  ['text', 'Text', 't', 'Click the pad to place a text box'],
  ['draw', 'Scribble', 's', 'Draw freehand'],
  ['arrow', 'Arrow', 'a', 'Drag from tail to head (Shift: 45° steps)'],
  ['rect', 'Box', 'b', 'Drag a box (Shift: square)'],
  ['ellipse', 'Circle', 'c', 'Drag an ellipse (Shift: circle)'],
  ['poly', 'Polygon', 'p', 'Click each corner; click the first corner, double-click or press Enter to close it'],
  ['score', 'Score panel', 'sa', 'Click the pad to place a panel that lists the points of the hands and sets wired to it'],
  ['compare', 'Similarities panel', 'sb', 'Click the pad to place a panel that lists what the hands or sets wired to it have in common'],
  ['show', 'Tile display', 'sd', 'Click the pad to place a panel that shows the hands and sets wired to it as tiles. A row of another panel can be wired into it too'],
  ['best', 'Shared type panel', 'sc', 'Click the pad to place a panel that shows the highest hand type (or set type) the wired ones share. With one hand wired to it: the sets and hand types that hand can win'],
  ['split', 'Best splits panel', 'se', 'Click the pad to place a panel that shows the 5 best ways to cut one hand into sets, with the loose tiles apart. The hand does not have to be finished'],
];
/** How the toolbar is divided. */
const TOOL_GROUPS: Array<[string, Tool[]]> = [
  ['Select', ['select']],
  ['Annotations', ['text', 'draw', 'arrow', 'rect', 'ellipse', 'poly']],
  ['Computation panels', ['score', 'compare', 'best', 'show', 'split']],
];
const ICONS: Record<Tool, LucideIcon> = { select: MousePointer2, text: Type, draw: LineSquiggle, arrow: MoveUpRight, rect: Square, ellipse: Circle, poly: Pentagon, score: Calculator, compare: GitCompareArrows, best: Crown, show: LayoutGrid, split: Split };
const btnGroup = 'flex flex-wrap gap-1 rounded-xl border border-white/15 bg-black/25 p-1';
const SWATCHES: Array<[string, string]> = [['#F5F0E1', 'Cream'], ['#F4B942', 'Gold'], ['#C82828', 'Red'], ['#E07B39', 'Orange'], ['#4CAF6E', 'Green'], ['#3B82F6', 'Blue'], ['#A06CD5', 'Purple'], ['#1C1C1C', 'Black']];

/** Typing goes to the field, not to the pad's shortcuts. Sliders, checkboxes and color pickers are not typing. */
function typing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'radio', 'button'].includes((el as HTMLInputElement).type);
}
/** The camera of each sketch, the sketch that is open, and the open list groups. */
interface ViewSave { views: Record<string, View>; at?: string; open: string[] }
const START: View = { x: 40, y: 40, z: 1 };
const isView = (v: unknown): v is View => { const o = v as View | null; return !!o && Number.isFinite(o.x) && Number.isFinite(o.y) && o.z > 0; };
const readView = (): ViewSave => {
  try {
    const o = JSON.parse(localStorage.getItem(PAD_VIEW_KEY) ?? '');
    const views: Record<string, View> = {};
    if (isView(o.v)) views[FIRST_SKETCH] = o.v; // from before there were several sketches
    for (const [id, v] of Object.entries(o.views ?? {})) if (isView(v)) views[id] = v;
    return { views, at: typeof o.at === 'string' ? o.at : undefined, open: Array.isArray(o.open) ? o.open : ['hands', 'sets'] };
  } catch {
    /* first visit */
  }
  return { views: {}, open: ['hands', 'sets'] };
};

// ---------------------------------------------------------------- style controls (toolbar and right-click menus)
function Colors({ value, onPick, label, disabled }: { value: string; onPick: (c: string) => void; label: string; disabled?: boolean }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {SWATCHES.map(([c, name]) => <button key={c} type="button" title={`${label}: ${name}`} disabled={disabled} aria-label={`${label} ${c}`} onClick={() => onPick(c)} style={{ background: c }} className={`w-4 h-4 rounded-[3px] border ${value.toLowerCase() === c.toLowerCase() ? 'border-white ring-1 ring-white' : 'border-white/30'}`} />)}
      <input type="color" disabled={disabled} aria-label={`${label}, any color`} value={value} onChange={(e) => onPick(e.target.value)} className="w-6 h-5 bg-transparent" />
    </span>
  );
}
function LineFields({ s, set, disabled }: { s: LineStyle; set: (p: Partial<LineStyle>) => void; disabled?: boolean }) {
  return (
    <>
      <Colors label="Line color" value={s.color} disabled={disabled} onPick={(color) => set({ color })} />
      <label className="inline-flex items-center gap-1">Thickness<input type="range" disabled={disabled} min={1} max={30} step={0.5} value={s.width} onChange={(e) => set({ width: Number(e.target.value) })} className="w-20" /><span className="w-5 tabular-nums">{s.width}</span></label>
      <LineType value={s.dash} disabled={disabled} onPick={(dash) => set({ dash })} />
      <label className="inline-flex items-center gap-1">Opacity<input type="range" disabled={disabled} min={5} max={100} step={5} value={Math.round(s.opacity * 100)} onChange={(e) => set({ opacity: Number(e.target.value) / 100 })} className="w-20" /><span className="w-8 tabular-nums">{Math.round(s.opacity * 100)}%</span></label>
    </>
  );
}

// ---------------------------------------------------------------- items
function Shape({ it, live }: { it: ShapeItem; live: boolean }) {
  const line = { color: it.color, width: it.width, dash: it.dash };
  const fill = 'fill' in it && it.fill ? it.fill : 'none';
  // A wide invisible line on top makes thin strokes easy to grab.
  const hit = { stroke: 'transparent', strokeWidth: Math.max(14, it.width + 8), fill: fill === 'none' ? 'none' : 'transparent', style: { pointerEvents: (live ? (fill === 'none' ? 'stroke' : 'all') : 'none') as 'stroke' | 'all' | 'none', cursor: 'move' } };
  let body: React.ReactNode;
  if (it.type === 'rect') body = <><Line d={boxPath(it.w, it.h)} fill={fill} {...line} /><rect width={it.w} height={it.h} {...hit} /></>;
  else if (it.type === 'ellipse') { const e = { cx: it.w / 2, cy: it.h / 2, rx: it.w / 2, ry: it.h / 2 }; body = <><Line d={ellipsePath(it.w, it.h)} fill={fill} {...line} /><ellipse {...e} {...hit} /></>; }
  else if (it.type === 'arrow') {
    const len = Math.hypot(it.dx, it.dy) || 1;
    const h = Math.min(len, 8 + it.width * 2.6);
    const ux = it.dx / len, uy = it.dy / len, bx = it.dx - ux * h, by = it.dy - uy * h, k = h * 0.5;
    body = <><Line d={`M0,0L${it.dx - ux * h * 0.8},${it.dy - uy * h * 0.8}`} {...line} /><polygon points={`${it.dx},${it.dy} ${bx - uy * k},${by + ux * k} ${bx + uy * k},${by - ux * k}`} fill={it.color} /><line x2={it.dx} y2={it.dy} {...hit} /></>;
  } else if (it.type === 'draw' || it.type === 'poly') { const d = pathOf(it.type, it.pts); body = <><Line d={d} fill={fill} {...line} /><path d={d} {...hit} /></>; }
  return <svg width={1} height={1} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}><g opacity={it.opacity}>{body}</g></svg>;
}

function TextBox({ it, editing, onText, onDone }: { it: TextItem; editing: boolean; onText: (id: string, t: string) => void; onDone: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) { el.style.height = '0'; el.style.height = `${el.scrollHeight}px`; }
  }, [it.text, it.w, it.size, it.bold, it.italic, editing]);
  useEffect(() => {
    if (!editing) return;
    const el = ref.current!;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);
  const css: React.CSSProperties = { width: it.w, color: it.color, fontSize: it.size, fontWeight: it.bold ? 700 : 400, fontStyle: it.italic ? 'italic' : 'normal', lineHeight: 1.3, padding: '4px 6px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minHeight: it.size * 1.3 + 8 };
  if (editing) return <textarea ref={ref} data-pad-editing value={it.text} aria-label="Text box" placeholder="Type here" onChange={(e) => onText(it.id, e.target.value)} onBlur={onDone} onKeyDown={(e) => { if (e.key === 'Escape') onDone(); e.stopPropagation(); }} style={{ ...css, display: 'block', resize: 'none', overflow: 'hidden', background: 'rgba(0,0,0,0.25)', outline: '1px solid #F4B942', borderRadius: 4 }} />;
  return <div style={{ ...css, cursor: 'move' }}>{it.text}</div>;
}

/** How far everything outside the open group fades. */
const FADED = 0.3;
const isAnnotation = (it: Item) => it.type !== 'tiles' && it.type !== 'calc';
type ViewProps = { faded: boolean; /** Not inside a closed group, so it can be resized by its edges. */ free: boolean; it: Item; d: PadDeck | null; editing: boolean; live: boolean; inputs: TilesItem[] | null; measure: ResizeObserver | null; onToggle: (id: string) => void; onText: (id: string, t: string) => void; onName: (id: string, n: string | null) => void; onCalc: (id: string, p: Partial<CalcItem>) => void; onRows: (id: string, part: string, r: RowSpots | null) => void; onDone: () => void };
/** One item. Memoized: moving, selecting or drawing something else never re-renders it. */
const ItemView = memo(function ItemView({ faded, free, it, d, editing, live, inputs, measure, onToggle, onText, onName, onCalc, onRows, onDone }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const shape = isShape(it);
  useLayoutEffect(() => {
    const el = ref.current;
    if (shape || !el || !measure) return;
    measure.observe(el);
    return () => measure.unobserve(el);
  }, [shape, measure]);
  return (
    <div ref={ref} data-pad-id={it.id} style={{ position: 'absolute', left: it.x, top: it.y, opacity: faded ? FADED : undefined, pointerEvents: shape || !live ? 'none' : 'auto', cursor: 'move' }}>
      {isShape(it) ? <Shape it={it} live={live} /> : it.type === 'text' ? <TextBox it={it} editing={editing} onText={onText} onDone={onDone} /> : it.type === 'calc' ? <CalcPanel it={it} inputs={inputs ?? []} d={d} onCalc={onCalc} onRows={onRows} naming={editing} onName={onName} /> : <TilesPanel it={it} d={d} naming={editing} onToggle={onToggle} onName={onName} />}
      {free && (it.type === 'calc' || it.type === 'text') && (['w', 'e'] as const).map((s) => <div key={s} data-edge={s} style={{ position: 'absolute', top: 0, bottom: 0, [s === 'w' ? 'left' : 'right']: 'calc(-6px / var(--pad-z))', width: 'calc(10px / var(--pad-z))', cursor: 'ew-resize' }} />)}
    </div>
  );
}, (a, b) => a.it === b.it && a.faded === b.faded && a.free === b.free && a.d === b.d && a.editing === b.editing && a.live === b.live && a.measure === b.measure && (a.inputs === b.inputs || (!!a.inputs && !!b.inputs && a.inputs.length === b.inputs.length && a.inputs.every((x, i) => x === b.inputs![i]))));

type Menu = { x: number; y: number; at: P } & ({ on: 'items'; id: string; gid?: string } | { on: 'pad' } | { on: 'wire'; id: string });
type Pull = { from: Nub; cut: boolean; to: P; over: Nub | null };

const NO_ROOM = 'Not saved: this browser has no room left. Delete something and try again.';
export function Sketchpad() {
  const first = useRef<ViewSave | null>(null);
  first.current ??= readView();
  const [start] = useState(() => loadPad(first.current!.at));
  /** The sketch on the pad, and all sketches there are. */
  const [sketch, setSketch] = useState(start.id);
  const [sketches, setSketches] = useState(start.sketches);
  const [doc, setDoc] = useState<Doc>(() => ({ items: start.items, groups: start.groups, wires: start.wires }));
  const [stock, setStock] = useState<{ hands: Stock[]; sets: Stock[]; leftW: number }>(() => ({ hands: start.hands, sets: start.sets, leftW: start.leftW }));
  /** The deck picked here, until the page is reloaded. Empty: the main deck, as on every page. */
  const [deckId, setDeckId] = useState('');
  const { d, decks } = usePadDeck(deckId);
  const deckShown = deckId || d?.deck.id || '';
  const [style, setStyle] = useState<PadStyle>(start.style);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [wireSel, setWireSel] = useState<string | null>(null);
  const [tool, setToolState] = useState<Tool>('select');
  const [editing, setEditing] = useState<string | null>(null);
  /** The group open for editing: its items can be picked one by one. */
  const [opened, setOpened] = useState<string | null>(null);
  const open = opened && doc.groups.some((g) => g.id === opened) ? opened : null;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [box, setBox] = useState<{ a: P; b: P } | null>(null);
  /** Lines that show what the thing being dragged is lined up with. */
  const [guides, setGuidesState] = useState<Guide[]>([]);
  const setGuides = (g: Guide[]) => setGuidesState((o) => (g.length || o.length ? g : o));
  const [ghost, setGhost] = useState<Item | null>(null);
  const [poly, setPoly] = useState<{ pts: number[]; cur: P } | null>(null);
  const [pull, setPull] = useState<Pull | null>(null);
  const [carry, setCarry] = useState<{ s: NewStock; x: number; y: number } | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice || notice === NO_ROOM) return;
    const t = setTimeout(() => setNotice(''), 8000);
    return () => clearTimeout(t);
  }, [notice]);
  /** The hand or set on the pad whose tiles are open in the builder on the left. */
  const [edit, setEdit] = useState<TilesItem | null>(null);
  const [view, setView] = useState<View>(first.current.views[start.id] ?? START);
  const [openIds, setOpenIds] = useState<string[]>(first.current.open);
  const [, bump] = useState(0);
  const host = useRef<HTMLDivElement>(null);

  // Handlers read the latest values from here, so they never work on an old copy.
  const now = useRef({ sketch, sketches, openIds, open, doc, sel, view, tool, style, poly, editing, wireSel, stock });
  now.current = { sketch, sketches, openIds, open, doc: now.current.doc, sel, view, tool, style, poly, editing, wireSel, stock };

  // ---- sizes of the panels and text boxes, for selection boxes, group outlines and wires ----
  const sizes = useRef<Sizes>(new Map());
  const [measure] = useState(() => (typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((es) => {
    for (const e of es) {
      const el = e.target as HTMLElement;
      if (el.offsetWidth) sizes.current.set(el.dataset.padId!, { w: el.offsetWidth, h: el.offsetHeight });
    }
    bump((n) => n + 1);
  })));
  useEffect(() => () => measure?.disconnect(), [measure]);

  // ---- changes, undo and redo ----
  const past = useRef<Doc[]>([]);
  const future = useRef<Doc[]>([]);
  const lastTag = useRef<{ tag: string; t: number } | null>(null);
  const count = useRef({ ...start.count });
  const put = useCallback((next: Doc) => { now.current.doc = next; setDoc(next); }, []);
  const record = useCallback((before: Doc) => { past.current = [...past.current.slice(-199), before]; future.current = []; lastTag.current = null; }, []);
  /** One undo step. Changes with the same tag right after each other (a slider being dragged, typing) are one step together. */
  const commit = useCallback((to: Doc, tag?: string) => {
    const before = now.current.doc;
    const next = numberItems(to, count.current); // new hands and sets get their number here
    if (next === before) return;
    const t = Date.now();
    const same = !!tag && lastTag.current?.tag === tag && t - lastTag.current.t < 1500;
    if (!same) record(before);
    lastTag.current = tag ? { tag, t } : null;
    put(next);
  }, [put, record]);
  const step = useCallback((from: { current: Doc[] }, to: { current: Doc[] }) => {
    const next = from.current[from.current.length - 1];
    if (!next) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, now.current.doc];
    lastTag.current = null;
    put(next);
    const ids = new Set(next.items.map((i) => i.id));
    setSel((s) => new Set([...s].filter((id) => ids.has(id))));
    setWireSel(null);
    setEditing(null);
  }, [put]);
  const undo = useCallback(() => step(past, future), [step]);
  const redo = useCallback(() => step(future, past), [step]);

  // ---- saving: in the browser shortly after each change; the saves sync takes it to GitHub from there ----
  const dirty = useRef(false);
  const saved = useRef({ doc, stock, style });
  /** The library as it was last read or saved: what is different from it is what this tab changed. */
  const library = useRef(stock);
  /** Another tab saved while this one had changes of its own waiting. */
  const missed = useRef(false);
  /** Shows a sketch as it is saved, and the library. Undo starts anew when the sketch is another one or was changed elsewhere. */
  const show = useCallback((id: string) => {
    const p = loadPad(id);
    const n = now.current;
    const other = p.id !== n.sketch;
    const read = { items: p.items, groups: p.groups, wires: p.wires };
    const nd = !other && JSON.stringify(read) === JSON.stringify(n.doc) ? n.doc : read;
    const ns = { hands: p.hands, sets: p.sets, leftW: p.leftW };
    saved.current = { doc: nd, stock: ns, style: p.style };
    library.current = ns;
    count.current = { hand: Math.max(count.current.hand, p.count.hand), set: Math.max(count.current.set, p.count.set) };
    setStock(ns);
    setStyle(p.style);
    setSketches(p.sketches);
    if (nd === n.doc) return;
    past.current = [];
    future.current = [];
    lastTag.current = null;
    put(nd);
    if (!other) return;
    n.sketch = p.id;
    n.editing = null;
    setSketch(p.id);
    setSel(new Set());
    setWireSel(null);
    setEditing(null);
    setOpened(null);
    setMenu(null);
    setPoly(null);
    setEdit(null);
    const v = first.current!.views[p.id];
    fitNext.current = !v && nd.items.length > 0;
    setView(v ?? START);
  }, [put]);
  /** Saves what is waiting. False when there was no room: it stays waiting. */
  const flush = useCallback(() => {
    if (!dirty.current) return true;
    const n = now.current;
    const ok = savePad(n.sketch, n.sketches.find((x) => x.id === n.sketch)?.name ?? 'Sketch', { count: count.current, ...n.doc, ...n.stock, style: n.style }, library.current);
    setNotice((n) => (!ok ? NO_ROOM : n === NO_ROOM ? '' : n));
    if (!ok) return false;
    dirty.current = false;
    library.current = n.stock;
    if (missed.current) { missed.current = false; show(n.sketch); }
    return true;
  }, [show]);
  useEffect(() => {
    if (saved.current.doc === doc && saved.current.stock === stock && saved.current.style === style) return;
    saved.current = { doc, stock, style };
    dirty.current = true;
    const t = setTimeout(flush, 500);
    return () => clearTimeout(t);
  }, [doc, stock, style, flush]);
  useEffect(() => {
    // Another tab saved: show that copy, or once this one's own changes are saved.
    const onStore = (e: StorageEvent) => {
      if (e.key !== PAD_KEY) return;
      if (dirty.current) missed.current = true;
      else show(now.current.sketch);
    };
    const onHide = () => { flush(); };
    window.addEventListener('storage', onStore);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('storage', onStore);
      window.removeEventListener('pagehide', onHide);
      flush();
    };
  }, [flush, show]);

  // ---- where each sketch is looked at from, and which one is open ----
  /** A sketch that was never looked at in this browser is shown whole. */
  const fitNext = useRef(false);
  const saveView = useCallback(() => {
    const n = now.current, f = first.current!;
    f.views[n.sketch] = n.view;
    f.at = n.sketch;
    f.open = n.openIds;
    const views = Object.fromEntries(n.sketches.filter((x) => f.views[x.id]).map((x) => [x.id, f.views[x.id]]));
    try { localStorage.setItem(PAD_VIEW_KEY, JSON.stringify({ views, at: f.at, open: f.open })); } catch { /* not important */ }
  }, []);
  useEffect(() => {
    const t = setTimeout(saveView, 400);
    return () => clearTimeout(t);
  }, [view, openIds, sketch, saveView]);
  /** Opens a sketch, or changes the list of sketches and opens the one that comes out of it. What is on the pad is saved first. */
  const toSketch = useCallback((to: string | Parameters<typeof editSketches>[0]) => {
    if (!flush()) return;
    saveView();
    const id = typeof to === 'string' ? to : editSketches(to);
    if (id === null) { setNotice(NO_ROOM); return; }
    if (typeof to !== 'string' && 'add' in to && to.from) first.current!.views[id] = now.current.view;
    show(id);
  }, [flush, saveView, show]);

  // ---- helpers ----
  const world = useCallback((e: { clientX: number; clientY: number }): P => {
    const r = host.current!.getBoundingClientRect();
    const v = now.current.view;
    return { x: (e.clientX - r.left - v.x) / v.z, y: (e.clientY - r.top - v.y) / v.z };
  }, []);
  const mouse = useRef<P | null>(null);
  const pasteAt = (): P => {
    if (mouse.current) return world({ clientX: mouse.current.x, clientY: mouse.current.y });
    const r = host.current!.getBoundingClientRect();
    return world({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
  };
  const setTool = (t: Tool) => { setToolState(t); setPoly(null); if (t !== 'select') { setSel(new Set()); setWireSel(null); } };
  const add = (it: Item) => { setOpened(null); commit({ ...now.current.doc, items: [...now.current.doc.items, it] }); setSel(new Set([it.id])); setWireSel(null); };
  const addTiles = (kind: Kind, s: NewStock, p: P) => add({ id: padUid(), type: 'tiles', kind, title: s.title, ...(s.name ? { name: s.name } : {}), ...(s.no ? { no: s.no } : {}), groups: s.groups, ...(s.left?.length ? { left: s.left } : {}), x: r1(p.x), y: r1(p.y) });
  const lineStyle = (): LineStyle => { const s = now.current.style; return { color: s.color, width: s.width, dash: s.dash, opacity: s.opacity }; };
  const withFill = () => (now.current.style.fill ? { fill: now.current.style.fill } : {});

  const remove = () => {
    const { doc: c, sel: s, wireSel: w } = now.current;
    if (w) commit({ ...c, wires: c.wires.filter((x) => x.id !== w) });
    else if (s.size) commit(normalize({ ...c, items: c.items.filter((i) => !s.has(i.id)) }));
    setSel(new Set());
    setWireSel(null);
  };
  const insert = (clip: Doc, at: P | null) => {
    setOpened(null);
    const b = union(clip.items.map((i) => boundsOf(i, sizes.current)));
    const n = cloneDoc(clip, at && b ? at.x - b.x - b.w / 2 : 20, at && b ? at.y - b.y - b.h / 2 : 20);
    const c = now.current.doc;
    commit({ items: [...c.items, ...n.items], groups: [...c.groups, ...n.groups], wires: [...c.wires, ...n.wires] });
    setSel(new Set(n.items.map((i) => i.id)));
    setWireSel(null);
  };
  const lastClip = useRef('');
  const pasteText = (text: string, at: P) => {
    const clip = parseClip(text);
    if (clip) return insert(clip, at);
    const { hands } = parseHandsText(text, () => true);
    if (hands.length) {
      const mk = (h: (typeof hands)[number]): Stock => ({ id: padUid('s'), title: h.title || 'Your hand', ...(h.title ? { name: h.title } : {}), groups: h.groups, ...(h.left?.length ? { left: h.left } : {}) });
      const isSet = (h: (typeof hands)[number]) => h.groups.length === 1 && !h.left?.length;
      const newHands = numberStock(hands.filter((h) => !isSet(h)).map(mk), 'hand', count.current), newSets = numberStock(hands.filter(isSet).map(mk), 'set', count.current);
      setStock((s) => ({ ...s, hands: [...s.hands, ...newHands], sets: [...s.sets, ...newSets] }));
      if (hands.length === 1) addTiles(newSets.length ? 'set' : 'hand', newSets[0] ?? newHands[0], at);
      else setNotice(`${hands.length} hands added to the list on the left.`);
      return;
    }
    if (text.trim()) {
      const s = now.current.style;
      add({ id: padUid(), type: 'text', x: r1(at.x), y: r1(at.y), w: 260, text, color: s.textColor, size: s.size, bold: s.bold, italic: s.italic });
    }
  };
  const copy = () => { const { doc: c, sel: s } = now.current; if (!s.size) return ''; lastClip.current = buildClip(c, s); return lastClip.current; };
  const duplicate = () => { const { doc: c, sel: s } = now.current; const clip = s.size ? parseClip(buildClip(c, s)) : null; if (clip) insert(clip, null); };
  const doGroup = () => commit(groupSelection(now.current.doc, now.current.sel));
  const doUngroup = () => { const { doc: c, sel: s } = now.current; const g = ungroupTargets(c, s); if (g.length) commit(ungroup(c, g)); };
  const order = (front: boolean) => { const { doc: c, sel: s } = now.current; const a = c.items.filter((i) => s.has(i.id)), b = c.items.filter((i) => !s.has(i.id)); commit({ ...c, items: front ? [...b, ...a] : [...a, ...b] }); };
  const startName = (id: string) => { setSel(new Set([id])); setEditing(id); };

  const closePoly = (pts: number[]) => {
    setPoly(null);
    if (pts.length < 6) return;
    add({ id: padUid(), type: 'poly', x: pts[0], y: pts[1], pts: pts.map((v, i) => r1(v - pts[i % 2])), ...lineStyle(), ...withFill() });
    setToolState('select');
  };

  /** Style changes go to what is selected, and are what the next new item gets. */
  const restyle = (p: Partial<PadStyle>) => {
    setStyle((s) => ({ ...s, ...p }));
    const { doc: c, sel: s } = now.current;
    if (!s.size) return;
    const line: Partial<LineStyle> = {};
    for (const k of ['color', 'width', 'dash', 'opacity'] as const) if (k in p) Object.assign(line, { [k]: p[k] });
    commit({
      ...c,
      items: c.items.map((i) => {
        if (!s.has(i.id)) return i;
        if (i.type === 'text') return { ...i, ...('textColor' in p ? { color: p.textColor! } : {}), ...('size' in p ? { size: p.size! } : {}), ...('bold' in p ? { bold: p.bold } : {}), ...('italic' in p ? { italic: p.italic } : {}) };
        if (!isShape(i)) return i;
        return { ...i, ...line, ...('fill' in p && i.type !== 'arrow' && i.type !== 'draw' ? { fill: p.fill ?? undefined } : {}) } as Item;
      }),
    }, `style:${Object.keys(p).join()}:${[...s].join()}`);
  };
  const styleWires = (ids: string[], p: Partial<LineStyle>) => commit({ ...now.current.doc, wires: now.current.doc.wires.map((w) => (ids.includes(w.id) ? { ...w, ...p } : w)) }, `wire:${Object.keys(p).join()}:${ids.join()}`);

  // ---- nodes (what wires connect to) ----
  const gRects = groupRects(doc, sizes.current);
  /** With the room of the name above it: the top nub sits above the name. */
  const itemBlock = (it: Item): Block => { const r = boundsOf(it, sizes.current); return { ...r, top: it.type === 'tiles' ? nameRoom(nameOf(it), r.w) : 0 }; };
  const groupBlock = (c: Doc, id: string, r: Rect): Block => ({ ...r, top: nameRoom(c.groups.find((g) => g.id === id)?.name, r.w) });
  const nodesOf = (c: Doc): Array<{ id: string; r: Block; it?: Item }> => [...c.items.filter((i) => !isShape(i)).map((it) => ({ id: it.id, r: itemBlock(it), it })), ...[...groupRects(c, sizes.current)].map(([id, r]) => ({ id, r: groupBlock(c, id, r) }))];
  const nubAt = (r: Block, s: Side): P => (isData(s) ? { x: s === 'l' ? r.x : r.x + r.w, y: r.y + r.h / 2 } : { x: r.x + r.w / 2, y: s === 't' ? r.y - (r.top ?? 0) : r.y + r.h });
  /** Where each row output is, reported by the panels: panel -> part of it -> row -> height below its top. */
  const rowSpots = useRef(new Map<string, Map<string, RowSpots>>());
  const onRows = useCallback((id: string, part: string, r: RowSpots | null) => {
    const m = rowSpots.current.get(id) ?? new Map<string, RowSpots>();
    const old = m.get(part);
    if (old === (r ?? undefined) || (old && r && old.size === r.size && [...r].every(([k, y]) => Math.abs((old.get(k) ?? -99) - y) < 0.5))) return;
    if (r) m.set(part, r); else m.delete(part);
    rowSpots.current.set(id, m);
    bump((n) => n + 1);
  }, []);
  /** Null when the panel has no such row now. */
  const rowY = (id: string, row: string): number | null => { for (const m of rowSpots.current.get(id)?.values() ?? []) { const y = m.get(row); if (y !== undefined) return y; } return null; };
  const spotAt = (r: Block, n: Nub): P => (n.row === undefined ? nubAt(r, n.s) : { x: r.x + r.w, y: r.y + (rowY(n.id, n.row) ?? r.h - 6) });
  /** Where a pulled wire would land: a nub near the pointer, else the panel, text box or (smallest) group under it. */
  const dropNub = (p: P, from: Nub): Nub | null => {
    const c = now.current.doc;
    const near = 14 / now.current.view.z;
    // Items first, the topmost before the ones under it, then groups from small to large; only what this nub can connect to.
    const all = nodesOf(c).filter((n) => sidesOf(c, n.id).some((s) => canJoin(c, from, { id: n.id, s })));
    const nodes = [...all.filter((n) => n.it).reverse(), ...all.filter((n) => !n.it).sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h)];
    for (const n of nodes) for (const s of sidesOf(c, n.id)) { if (!canJoin(c, from, { id: n.id, s })) continue; const q = nubAt(n.r, s); if (Math.hypot(q.x - p.x, q.y - p.y) <= near) return { id: n.id, s }; }
    for (const [id, parts] of rowSpots.current) {
      const r = c.items.some((i) => i.id === id) ? boundsOf(c.items.find((i) => i.id === id)!, sizes.current) : null;
      if (r) for (const m of parts.values()) for (const [row, y] of m) { const n: Nub = { id, s: 'r', row }; if (Math.hypot(r.x + r.w - p.x, r.y + y - p.y) <= near && canJoin(c, from, n)) return n; }
    }
    const hit = nodes.find((n) => p.x >= n.r.x && p.x <= n.r.x + n.r.w && p.y >= n.r.y && p.y <= n.r.y + n.r.h);
    if (!hit) return null;
    const sides = sidesOf(c, hit.id).filter((s) => canJoin(c, from, { id: hit.id, s }));
    return { id: hit.id, s: sides.includes(OPPOSITE[from.s]) ? OPPOSITE[from.s] : sides[0] };
  };

  // ---- mouse ----
  const endGesture = useRef<(() => void) | null>(null);
  useEffect(() => () => endGesture.current?.(), []);
  /** Follows the pointer until the button is let go. */
  const follow = (move: (e: PointerEvent) => void, up: (e: PointerEvent | null) => void) => {
    endGesture.current?.();
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', done); window.removeEventListener('pointercancel', cancel); endGesture.current = null; };
    const done = (e: PointerEvent) => { stop(); up(e); };
    const cancel = () => { stop(); up(null); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', cancel);
    endGesture.current = stop;
  };
  const space = useRef(false);

  // ---- snapping: to what was in view when the drag began; Alt switches it off while held ----
  const snapper = (moving: Set<string>) => {
    const r = host.current!.getBoundingClientRect();
    const a = world({ clientX: r.left, clientY: r.top }), b = world({ clientX: r.right, clientY: r.bottom });
    const targets = snapTargets(now.current.doc, moving, sizes.current, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
    return (m: Block, parts: { x: Part[]; y: Part[] }, off: boolean) => {
      const s = off ? { dx: 0, dy: 0, guides: [] } : snap(m, parts, targets, 6 / now.current.view.z);
      setGuides(s.guides);
      return s;
    };
  };
  const at = (p: P): Rect => ({ x: p.x, y: p.y, w: 0, h: 0 });
  const POINT: { x: Part[]; y: Part[] } = { x: ['pt'], y: ['pt'] };

  /** Moves these items, or with `copy` leaves them and moves copies of them. */
  const startMove = (e0: React.PointerEvent, ids: Set<string>, onClick?: () => void, copy = false) => {
    const before = now.current.doc;
    const p0 = world(e0);
    // The selection snaps as one block: whole groups by their outline, single items by their own edges. Scribbles alone don't snap.
    const gr = groupRects(before, sizes.current);
    const parts = unitsOf(before, ids).units.map((u): Block => {
      const g = before.groups.find((x) => x.id === u), it = before.items.find((x) => x.id === u);
      const r = gr.get(u) ?? boundsOf(it!, sizes.current);
      return g ? groupBlock(before, g.id, r) : itemBlock(it!);
    });
    const free = before.items.every((i) => !ids.has(i.id) || i.type === 'draw');
    const all = union(parts)!;
    const block: Block = { ...all, top: Math.max(0, ...parts.map((r) => (r.top ?? 0) - (r.y - all.y))) };
    let line: ReturnType<typeof snapper> | null = null;
    let moved = false;
    let base = before, moving = ids;
    follow((e) => {
      const p = world(e);
      let dx = p.x - p0.x, dy = p.y - p0.y;
      if (!moved && Math.hypot(dx, dy) * now.current.view.z < 3) return;
      if (!moved && copy) {
        const clip = parseClip(buildClip(before, ids));
        if (clip) {
          // In a group open for editing the copies stay in that group.
          const n = cloneDoc(clip, 0, 0), home = now.current.open ?? undefined;
          const into = <T extends { parent?: string }>(x: T): T => (x.parent || !home ? x : { ...x, parent: home });
          base = numberItems({ items: [...before.items, ...n.items.map(into)], groups: [...before.groups, ...n.groups.map(into)], wires: [...before.wires, ...n.wires] }, count.current);
          moving = new Set(n.items.map((i) => i.id));
          put(base);
          setSel(moving);
        }
      }
      moved = true;
      line ??= snapper(moving);
      const s = line({ ...block, x: block.x + dx, y: block.y + dy }, { x: ['lo', 'mid', 'hi'], y: ['lo', 'mid', 'hi'] }, free || e.altKey);
      dx += s.dx;
      dy += s.dy;
      put({ ...base, items: base.items.map((i) => (moving.has(i.id) ? { ...i, x: r1(i.x + dx), y: r1(i.y + dy) } : i)) });
    }, () => { setGuides([]); if (moved) record(before); else onClick?.(); });
  };

  /** Resizes one item by an edge or corner (n, s, e, w or two of them), or moves an arrow end or polygon corner. The opposite side always stays where it was. */
  const startHandle = (e0: React.PointerEvent, key: string, id: string, onClick?: () => void) => {
    const before = now.current.doc;
    const it = before.items.find((i) => i.id === id);
    if (!it) return;
    const b = boundsOf(it, sizes.current);
    if (it.type === 'calc' || it.type === 'text') {
      // Its exact width, not the rounded one: otherwise the far edge would shift a little at the first move.
      const el = host.current!.querySelector(`[data-pad-id="${it.id}"]`);
      if (el) b.w = el.getBoundingClientRect().width / now.current.view.z;
    }
    const p0 = world(e0);
    const line = snapper(new Set([it.id]));
    const west = key.includes('w'), east = key.includes('e'), north = key.includes('n'), south = key.includes('s');
    let moved = false;
    follow((e) => {
      const p = world(e);
      if (!moved && Math.hypot(p.x - p0.x, p.y - p0.y) * now.current.view.z < 3) return;
      moved = true;
      const point = (q: P, off = false): P => { const s = line(at(q), POINT, off || e.altKey); return { x: q.x + s.dx, y: q.y + s.dy }; };
      let n: Item = it;
      if (it.type === 'arrow') {
        const tip = { x: it.x + it.dx, y: it.y + it.dy };
        const q = snap45(key === 'tail' ? tip : it, point(p, e.shiftKey), e.shiftKey);
        n = key === 'tail' ? { ...it, x: r1(q.x), y: r1(q.y), dx: r1(tip.x - q.x), dy: r1(tip.y - q.y) } : { ...it, dx: r1(q.x - it.x), dy: r1(q.y - it.y) };
      } else if (it.type === 'poly') {
        const k = Number(key);
        const q = point(p);
        n = { ...it, pts: it.pts.map((v, i) => (i === 2 * k ? r1(q.x - it.x) : i === 2 * k + 1 ? r1(q.y - it.y) : v)) };
      } else if (it.type !== 'tiles') {
        // Panels and text boxes only have a width of their own: their height follows what is in them.
        const wide = it.type === 'calc' || it.type === 'text';
        const min = it.type === 'calc' ? 144 : it.type === 'text' ? 40 : 4;
        const ax = west ? b.x + b.w : b.x, ay = north ? b.y + b.h : b.y;
        const dx = p.x - p0.x, dy = p.y - p0.y;
        let w = Math.max(min, b.w + (west ? -dx : east ? dx : 0)), h = wide ? b.h : Math.max(min, b.h + (north ? -dy : south ? dy : 0));
        const ratio = e.shiftKey && !wide && b.w > 0 && b.h > 0;
        const s = line({ x: west ? ax - w : ax, y: north ? ay - h : ay, w, h }, { x: west ? ['lo'] : east ? ['hi'] : [], y: wide ? [] : north ? ['lo'] : south ? ['hi'] : [] }, ratio || e.altKey);
        // The size changes, never the far side; a snap that would go under the smallest size is not taken.
        const sw = w + (west ? -s.dx : s.dx), sh = h + (north ? -s.dy : s.dy);
        if (sw >= min && sh >= min) { w = sw; h = sh; } else setGuides([]);
        if (ratio) { const kx = west || east ? w / b.w : 0, ky = north || south ? h / b.h : 0, k = Math.max(kx, ky); w = b.w * k; h = b.h * k; }
        w = r1(w);
        h = r1(h);
        const x = r1(west ? ax - w : ax), y = r1(north ? ay - h : ay);
        if (it.type === 'draw') { const ox = b.x - it.x, oy = b.y - it.y, kx = b.w ? w / b.w : 1, ky = b.h ? h / b.h : 1; n = { ...it, x, y, pts: it.pts.map((v, i) => r1(i % 2 ? (v - oy) * ky : (v - ox) * kx)) }; }
        else n = (wide ? { ...it, x, w } : { ...it, x, y, w, h }) as Item;
      }
      put({ ...before, items: before.items.map((i) => (i === it ? n : i)) });
    }, () => { setGuides([]); if (now.current.doc !== before) record(before); else if (!moved) onClick?.(); });
  };

  const startWire = (e0: React.PointerEvent, from: Nub) => {
    const cut = e0.ctrlKey || e0.metaKey;
    const p0 = { x: e0.clientX, y: e0.clientY };
    const moved = (e: { clientX: number; clientY: number }) => Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 5;
    follow((e) => { const p = world(e); setPull(moved(e) ? { from, cut, to: p, over: cut ? null : dropNub(p, from) } : null); }, (e) => {
      setPull(null);
      if (!e || !moved(e)) return;
      const c = now.current.doc;
      if (cut) {
        const gone = wiresOn(c, from);
        if (gone.length) commit({ ...c, wires: c.wires.filter((w) => !gone.includes(w)) });
        return;
      }
      const to = dropNub(world(e), from);
      if (to) commit(connect(c, from, to, e.shiftKey, isData(from.s) ? WIRE_STYLE : LINK_STYLE));
      else if (isData(from.s)) {
        const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-nub], [data-pad-id]');
        const id = el?.dataset.nub ?? el?.dataset.padId;
        if (!id || (id === from.id && from.row === undefined)) return;
        const [src, dst] = from.row !== undefined ? [from.id, id] : [id, from.id];
        const panels = [src, dst].every((k) => c.items.some((i) => i.id === k && i.type === 'calc'));
        setNotice(panels && reaches(c, dst, src) ? 'Not connected: that panel would end up feeding itself.' : panels ? 'From one panel to another, drag from the nub of a single row.' : 'Left and right nubs only carry hands and sets into a panel. For any other link, use the top or bottom nubs.');
      }
    });
  };

  const startCreate = (e0: React.PointerEvent, t: Exclude<Tool, 'select' | 'text' | 'poly' | 'score' | 'compare' | 'best' | 'show' | 'split'>) => {
    const p0 = world(e0);
    const o = { x: r1(p0.x), y: r1(p0.y) };
    const id = padUid();
    let cur: Item | null = null;
    const line = t === 'draw' ? null : snapper(new Set());
    const raw = [0, 0];
    follow((e) => {
      const p = world(e);
      if (line) { const s = line(at(p), POINT, e.shiftKey || e.altKey); p.x += s.dx; p.y += s.dy; }
      if (t === 'draw') {
        // Every position the mouse reported since the last frame, so quick strokes stay round.
        for (const c of e.getCoalescedEvents?.() ?? [e]) { const q = world(c.clientX || c.clientY ? c : e); raw.push(q.x - o.x, q.y - o.y); }
        cur = { id, type: 'draw', ...o, pts: [...raw], ...lineStyle() };
      } else if (t === 'arrow') { const q = snap45(o, p, e.shiftKey); cur = { id, type: 'arrow', ...o, dx: r1(q.x - o.x), dy: r1(q.y - o.y), ...lineStyle() }; }
      else {
        let w = p.x - o.x, h = p.y - o.y;
        if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
        cur = { id, type: t as 'rect', x: r1(Math.min(o.x, o.x + w)), y: r1(Math.min(o.y, o.y + h)), w: r1(Math.abs(w)), h: r1(Math.abs(h)), ...lineStyle(), ...withFill() };
      }
      setGhost(cur);
    }, (e) => {
      setGhost(null);
      setGuides([]);
      if (!e) return;
      const z = now.current.view.z;
      if (t === 'draw') {
        add({ id, type: 'draw', ...o, pts: simplify(raw, 0.6 / z).map(r1), ...lineStyle() });
        setSel(new Set()); // the pen stays on for the next stroke
        return;
      }
      const b = cur && boundsOf(cur, sizes.current);
      if (!cur || !b || Math.max(b.w, b.h) * z < 5) cur = t === 'arrow' ? { id, type: 'arrow', ...o, dx: 110, dy: 0, ...lineStyle() } : ({ id, type: t, ...o, w: 140, h: t === 'ellipse' ? 140 : 80, ...lineStyle(), ...withFill() } as Item);
      add(cur);
      setToolState('select');
    });
  };

  const startBox = (e0: React.PointerEvent) => {
    const a = world(e0);
    const keep = e0.shiftKey || e0.ctrlKey || e0.metaKey ? now.current.sel : new Set<string>();
    setSel(keep);
    setWireSel(null);
    follow((e) => setBox({ a, b: world(e) }), (e) => {
      setBox(null);
      if (!e) return;
      const b = world(e);
      if (Math.hypot(b.x - a.x, b.y - a.y) * now.current.view.z < 4) return;
      const r = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      const c = now.current.doc;
      const crossing = b.x < a.x;
      const og = now.current.open;
      const hit = new Set(c.items.filter((i) => (!og || isIn(c, i.id, og)) && (crossing ? touches(i, sizes.current, r) : inside(boundsOf(i, sizes.current), r))).map((i) => i.id));
      const out = new Set(keep);
      // A group is picked as a whole: touched by any of its items, or enclosed when all of them are.
      for (const id of hit) { const u = unitOf(c, id, og).ids; if (crossing || u.every((x) => hit.has(x))) u.forEach((x) => out.add(x)); }
      setSel(out);
    });
  };

  const onDown = (e: React.PointerEvent) => {
    const t = e.target as Element;
    if (t.closest('[data-pad-btn], [data-pad-editing], [data-pad-menu]')) return;
    setMenu(null);
    (document.activeElement as HTMLElement | null)?.blur?.();
    e.preventDefault();
    const id = t.closest<HTMLElement>('[data-pad-id]')?.dataset.padId;
    const wire = t.closest<SVGElement>('[data-wire]')?.dataset.wire;
    const gid = t.closest<HTMLElement | SVGElement>('[data-group]')?.dataset.group;
    if (e.button === 1 || e.button === 2 || space.current) {
      const c0 = now.current.doc, v = now.current.view, x0 = e.clientX, y0 = e.clientY, right = e.button === 2;
      let moved = false;
      follow((m) => { if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return; moved = true; setView({ ...v, x: v.x + m.clientX - x0, y: v.y + m.clientY - y0 }); }, (u) => { if (!u || !right || moved) return; const on = t.closest<HTMLElement>('[data-nub]')?.dataset.nub; const own = on && c0.items.some((i) => i.id === on); openMenu(u, own ? on : id, wire, own ? undefined : on ?? gid); });
      return;
    }
    if (e.button !== 0) return;
    const p = world(e);
    const c = now.current.doc;
    if (tool === 'text') {
      const n: TextItem = { id: padUid(), type: 'text', x: r1(p.x), y: r1(p.y - style.size), w: 220, text: '', color: style.textColor, size: style.size, bold: style.bold, italic: style.italic };
      add(n);
      setEditing(n.id);
      setToolState('select');
      return;
    }
    if (tool === 'score' || tool === 'compare' || tool === 'best' || tool === 'show' || tool === 'split') { add({ id: padUid(), type: 'calc', op: tool, x: r1(p.x), y: r1(p.y), ...(tool === 'show' || tool === 'split' ? { w: SHOW_W } : {}) }); setToolState('select'); return; }
    if (tool === 'poly') {
      const pts = now.current.poly?.pts ?? [];
      const near = (i: number, px: number) => Math.hypot(p.x - pts[i], p.y - pts[i + 1]) * now.current.view.z < px;
      if (pts.length >= 6 && (near(0, 11) || near(pts.length - 2, 4))) return closePoly(pts);
      if (pts.length && near(pts.length - 2, 4)) return;
      const next = { pts: [...pts, r1(p.x), r1(p.y)], cur: p };
      now.current.poly = next;
      setPoly(next);
      return;
    }
    if (tool !== 'select') return startCreate(e, tool);
    const nub = t.closest<HTMLElement>('[data-nub]');
    if (nub) return startWire(e, { id: nub.dataset.nub!, s: nub.dataset.side as Side, ...(nub.dataset.row !== undefined ? { row: nub.dataset.row } : {}) });
    const handle = t.closest<HTMLElement>('[data-h]')?.dataset.h;
    if (handle) return startHandle(e, handle, c.items.find((i) => now.current.sel.has(i.id))?.id ?? '');
    const edge = t.closest<HTMLElement>('[data-edge]')?.dataset.edge;
    if (edge && id && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      setWireSel(null);
      return startHandle(e, edge, id, () => setSel(new Set([id])));
    }
    if (wire) { setWireSel(wire); setSel(new Set()); return; }
    const hit = id ?? gid;
    const og = leaveUnless(hit, p);
    const unit = hit ? unitOf(c, hit, og).ids : null;
    if (!unit) return startBox(e);
    setWireSel(null);
    const cur = now.current.sel;
    const has = unit.every((x) => cur.has(x)) || (!!id && cur.has(id));
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const toggle = () => { const n = new Set(cur); unit.forEach((x) => (has ? n.delete(x) : n.add(x))); setSel(n); };
      // Ctrl+drag takes a copy along; Ctrl+click adds to the selection or takes out of it.
      if (e.shiftKey) toggle();
      else startMove(e, has ? cur : new Set(unit), toggle, true);
      return;
    }
    // Pressing on something already selected moves the whole selection; a plain click then narrows it to what was clicked.
    const ids = has ? cur : new Set(unit);
    if (!has) setSel(ids);
    startMove(e, ids, has && cur.size > unit.length ? () => setSel(new Set(unit)) : undefined);
  };

  /** Closes the open group when the pointer is on something outside it (or on the empty pad around it). Gives the group that is open after that. */
  const leaveUnless = (hit: string | undefined, p: P): string | null => {
    const { open: g, doc: c } = now.current;
    if (!g) return null;
    const r = groupRects(c, sizes.current).get(g);
    if (hit ? isIn(c, hit, g) : r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return g;
    now.current.open = null;
    setOpened(null);
    return null;
  };

  const onDouble = (e: React.MouseEvent) => {
    const t = e.target as Element;
    if (tool !== 'select' || t.closest('[data-pad-btn], [data-pad-editing], [data-nub], [data-pad-menu]')) return;
    const id = t.closest<HTMLElement>('[data-pad-id]')?.dataset.padId;
    const gid = t.closest<HTMLElement>('[data-group-name]')?.dataset.group;
    if (gid) return setEditing(gid);
    const c = now.current.doc;
    const hit = id ?? t.closest<HTMLElement | SVGElement>('[data-group]')?.dataset.group;
    if (!hit) return;
    // In a closed group: opens it, one level at a time.
    const { group } = unitOf(c, hit, now.current.open);
    if (group && group !== now.current.open) {
      setOpened(group);
      setSel(new Set(hit === group ? [] : unitOf(c, hit, group).ids));
      return;
    }
    const it = c.items.find((i) => i.id === id);
    if (!it) return;
    setSel(new Set([it.id]));
    if (it.type === 'text' || it.type === 'tiles' || (it.type === 'calc' && t.closest('[data-pad-title]'))) setEditing(it.id);
  };

  const openMenu = (e: PointerEvent, id?: string, wire?: string, gid?: string) => {
    // With a tool on, a right-click only goes back to Select. A polygon being drawn is closed (dropped when it has fewer than three corners).
    if (now.current.tool !== 'select') { if (now.current.poly) closePoly(now.current.poly.pts); return setTool('select'); }
    const c = now.current.doc;
    const r = host.current!.getBoundingClientRect();
    const base = { x: e.clientX - r.left, y: e.clientY - r.top, at: world(e) };
    if (wire && !id) { setWireSel(wire); setSel(new Set()); return setMenu({ ...base, on: 'wire', id: wire }); }
    const og = leaveUnless(id ?? gid, base.at);
    const u = id ?? gid ? unitOf(c, (id ?? gid)!, og) : null;
    if (gid && !id) gid = u!.group; // an outline inside a closed group stands for the whole group
    const target = id ?? u?.ids[0];
    if (!target) return setMenu({ ...base, on: 'pad' });
    setWireSel(null);
    if (!now.current.sel.has(target)) setSel(new Set(u!.ids));
    setMenu({ ...base, on: 'items', id: target, ...(id ? {} : { gid }) });
  };

  const zoomAt = useCallback((cx: number, cy: number, k: number) => setView((v) => { const z = Math.min(6, Math.max(0.08, v.z * k)); return { z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z }; }), []);
  useEffect(() => {
    const el = host.current!;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('[data-pad-menu]')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-Math.max(-200, Math.min(200, dy)) * (e.ctrlKey ? 0.008 : 0.0015)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);
  const fit = () => {
    const c = now.current.doc;
    const b = union([...c.items.map((i) => boundsOf(i, sizes.current)), ...groupRects(c, sizes.current).values()]);
    const r = host.current!.getBoundingClientRect();
    if (!b) return setView({ x: 40, y: 40, z: 1 });
    const z = Math.min(2, Math.max(0.08, Math.min((r.width - 80) / Math.max(1, b.w), (r.height - 80) / Math.max(1, b.h))));
    setView({ z, x: r.width / 2 - (b.x + b.w / 2) * z, y: r.height / 2 - (b.y + b.h / 2) * z });
  };
  // Once the sketch is on the pad and its panels have been measured.
  useEffect(() => {
    if (!fitNext.current) return;
    fitNext.current = false;
    const t = setTimeout(fit, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketch]);

  // ---- keyboard and clipboard: one set of listeners that always calls the latest handlers ----
  const lastS = useRef(-1e9);
  const keys = useRef({ down: (_e: KeyboardEvent) => {}, copy: (_e: ClipboardEvent, _cut: boolean) => {}, paste: (_e: ClipboardEvent) => {} });
  keys.current = {
    down: (e) => {
      if (typing() || document.activeElement?.closest('#dev-panel-host')) return;
      const k = e.key.toLowerCase();
      // Keys used here do not also reach the dev panel (its Ctrl+Z and single-key shortcuts would undo or reset its settings).
      const act = (f: () => void) => { e.preventDefault(); e.stopImmediatePropagation(); f(); };
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') act(e.shiftKey ? redo : undo);
        else if (k === 'y') act(redo);
        else if (k === 'g') act(e.shiftKey ? doUngroup : doGroup);
        else if (k === 'd') act(duplicate);
        else if (k === 'a') act(() => { setWireSel(null); const { doc: c, open: g } = now.current; setSel(new Set(g ? itemsIn(c, g) : c.items.map((i) => i.id))); });
        return;
      }
      if (e.key === 'Alt' && endGesture.current) e.preventDefault(); // Alt switches snapping off here; it should not open the browser's menu
      if (e.altKey) return;
      if (k === 'escape') { if (menu) setMenu(null); else if (poly) setPoly(null); else if (now.current.open) { const c = now.current.doc, g = now.current.open; setOpened(c.groups.find((x) => x.id === g)?.parent ?? null); setSel(new Set(itemsIn(c, g))); } else { setTool('select'); setSel(new Set()); setWireSel(null); } }
      else if (k === 'enter' && poly) act(() => closePoly(poly.pts));
      else if (k === 'delete' || k === 'backspace') act(remove);
      else if (k === ' ' && !document.activeElement?.matches('button:focus-visible, input:focus-visible')) act(() => { space.current = true; });
      else if (k.startsWith('arrow') && sel.size && (document.activeElement as HTMLInputElement | null)?.type !== 'range') act(() => {
        const n = e.shiftKey ? 10 : 1;
        const dx = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, dy = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0;
        commit({ ...now.current.doc, items: now.current.doc.items.map((i) => (sel.has(i.id) ? { ...i, x: r1(i.x + dx), y: r1(i.y + dy) } : i)) }, 'nudge');
      });
      else {
        // S picks Scribble at once; a letter right after it (or Shift with that letter) picks a panel instead.
        const second = e.shiftKey || performance.now() - lastS.current < 700;
        const t = (second && TOOLS.find((x) => x[2] === `s${k}`)) || (!e.shiftKey && TOOLS.find((x) => x[2] === k));
        lastS.current = k === 's' && !e.shiftKey ? performance.now() : -1e9;
        if (t) act(() => setTool(t[0]));
      }
    },
    copy: (e, cut) => {
      if (typing() || !now.current.sel.size || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', copy());
      e.preventDefault();
      if (cut) remove();
    },
    paste: (e) => {
      if (typing()) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (text) { e.preventDefault(); pasteText(text, pasteAt()); }
    },
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current.down(e);
    const up = (e: KeyboardEvent) => { if (e.key === ' ') space.current = false; };
    const blur = () => { space.current = false; };
    const cp = (e: ClipboardEvent) => keys.current.copy(e, false);
    const ct = (e: ClipboardEvent) => keys.current.copy(e, true);
    const ps = (e: ClipboardEvent) => keys.current.paste(e);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    document.addEventListener('copy', cp);
    document.addEventListener('cut', ct);
    document.addEventListener('paste', ps);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      document.removeEventListener('copy', cp);
      document.removeEventListener('cut', ct);
      document.removeEventListener('paste', ps);
    };
  }, []);

  // ---- callbacks of the items ----
  const onToggle = useCallback((id: string) => commit({ ...now.current.doc, items: now.current.doc.items.map((i) => (i.id === id && i.type === 'tiles' ? { ...i, open: !i.open } : i)) }), [commit]);
  const onText = useCallback((id: string, text: string) => commit({ ...now.current.doc, items: now.current.doc.items.map((i) => (i.id === id && i.type === 'text' ? { ...i, text } : i)) }, `text:${id}`), [commit]);
  const onCalc = useCallback((id: string, p: Partial<CalcItem>) => commit({ ...now.current.doc, items: now.current.doc.items.map((i) => (i.id === id && i.type === 'calc' ? { ...i, ...p } : i)) }), [commit]);
  const onDone = useCallback(() => {
    const id = now.current.editing;
    setEditing(null);
    // A text box left empty is not kept.
    const c = now.current.doc;
    if (c.items.some((i) => i.id === id && i.type === 'text' && !i.text.trim())) { commit(normalize({ ...c, items: c.items.filter((i) => i.id !== id) })); setSel(new Set()); }
  }, [commit]);
  const onName = useCallback((id: string, name: string | null) => {
    if (now.current.editing !== id) return; // already closed (Enter, then the field loses focus)
    now.current.editing = null;
    setEditing(null);
    if (name === null) return;
    commit(rename(now.current.doc, id, name));
  }, [commit]);

  // ---- dragging a hand or set in from the left ----
  const onGrab = (e0: React.PointerEvent, kind: Kind, s: NewStock) => {
    if (e0.button !== 0 || e0.pointerType === 'touch') return;
    e0.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    let moved = false;
    follow((e) => { if (!moved && Math.hypot(e.clientX - e0.clientX, e.clientY - e0.clientY) < 4) return; moved = true; setCarry({ s, x: e.clientX, y: e.clientY }); }, (e) => {
      setCarry(null);
      const r = host.current?.getBoundingClientRect();
      if (!e || !moved || !r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      setTool('select');
      addTiles(kind, s, world(e));
    });
  };

  // ---- what the toolbar shows ----
  const chosen = doc.items.filter((i) => sel.has(i.id));
  const shape = chosen.find(isShape);
  const txt = chosen.find((i): i is TextItem => i.type === 'text');
  const lineOff = chosen.length ? !shape : tool === 'text' || tool === 'score' || tool === 'compare' || tool === 'best' || tool === 'show' || tool === 'split';
  const textOff = chosen.length ? !txt : tool !== 'text' && tool !== 'select';
  const line: LineStyle = shape ?? style;
  const fillOf = shape ? ('fill' in shape ? shape.fill ?? null : null) : style.fill;
  const text = txt ? { textColor: txt.color, size: txt.size, bold: !!txt.bold, italic: !!txt.italic } : style;
  const fillOff = lineOff || (chosen.length ? !chosen.some((i) => i.type === 'rect' || i.type === 'ellipse' || i.type === 'poly') : tool === 'draw' || tool === 'arrow');

  // ---- drawing ----
  const z = view.z;
  const only = chosen.length === 1 ? chosen[0] : null;
  const handles: Array<{ k: string; x: number; y: number; c: string }> = [];
  if (only && tool === 'select' && !editing) {
    const b = boundsOf(only, sizes.current);
    if (only.type === 'arrow') handles.push({ k: 'tail', x: only.x, y: only.y, c: 'crosshair' }, { k: 'head', x: only.x + only.dx, y: only.y + only.dy, c: 'crosshair' });
    else if (only.type === 'poly') for (let i = 0; i < only.pts.length; i += 2) handles.push({ k: String(i / 2), x: only.x + only.pts[i], y: only.y + only.pts[i + 1], c: 'crosshair' });
    else if (only.type !== 'tiles') {
      // Panels and text boxes change width only; their plain edges can be dragged too (the nub in the middle of an edge pulls a wire).
      const wide = !isShape(only);
      handles.push({ k: 'nw', x: b.x, y: b.y, c: wide ? 'ew-resize' : 'nwse-resize' }, { k: 'ne', x: b.x + b.w, y: b.y, c: wide ? 'ew-resize' : 'nesw-resize' }, { k: 'sw', x: b.x, y: b.y + b.h, c: wide ? 'ew-resize' : 'nesw-resize' }, { k: 'se', x: b.x + b.w, y: b.y + b.h, c: wide ? 'ew-resize' : 'nwse-resize' });
      if (!wide) handles.push({ k: 'n', x: b.x + b.w / 2, y: b.y, c: 'ns-resize' }, { k: 's', x: b.x + b.w / 2, y: b.y + b.h, c: 'ns-resize' }, { k: 'w', x: b.x, y: b.y + b.h / 2, c: 'ew-resize' }, { k: 'e', x: b.x + b.w, y: b.y + b.h / 2, c: 'ew-resize' });
    }
  }
  const nodes = nodesOf(doc);
  const rectOf = new Map(nodes.map((n) => [n.id, n.r]));
  const cutting = pull?.cut ? new Set(wiresOn(doc, pull.from).map((w) => w.id)) : null;
  const wireD = (w: Wire) => { const a = rectOf.get(w.a), b = rectOf.get(w.b); return a && b ? wirePath({ ...spotAt(a, { id: w.a, s: w.as, row: w.ar }), s: w.as }, { ...nubAt(b, w.bs), s: w.bs }) : ''; };
  const calcs = useMemo(() => flowOf(doc, d), [doc, d]);
  const live = tool === 'select';
  const crossing = box && box.b.x < box.a.x;
  const pullFrom = pull && rectOf.get(pull.from.id);
  const pullTo = pull && (pull.over && rectOf.get(pull.over.id) ? { ...spotAt(rectOf.get(pull.over.id)!, pull.over), s: pull.over.s } : { ...pull.to, s: OPPOSITE[pull.from.s] });

  const menuBody = () => {
    if (!menu) return null;
    const item = (label: string, f: () => void, key = '', off = false) => (
      <button key={label} type="button" disabled={off} onClick={() => { setMenu(null); f(); }} className="w-full flex gap-4 px-2 py-1 rounded text-left hover:bg-white/10 disabled:opacity-35"><span className="flex-1">{label}</span><span className="text-[#8DB8A2]">{key}</span></button>
    );
    const paste = item('Paste', async () => { let t = ''; try { t = await navigator.clipboard.readText(); } catch { t = lastClip.current; } if (t) pasteText(t, menu.at); }, 'Ctrl+V');
    if (menu.on === 'pad') return <>{paste}{item('Select all', () => setSel(new Set(doc.items.map((i) => i.id))), 'Ctrl+A', !doc.items.length)}</>;
    if (menu.on === 'wire') {
      const w = doc.wires.find((x) => x.id === menu.id);
      if (!w) return null;
      return <><div className="flex flex-col items-start gap-1.5 px-2 py-1"><LineFields s={w} set={(p) => styleWires([w.id], p)} /></div>{item('Delete wire', remove, 'Del')}</>;
    }
    const it = doc.items.find((i) => i.id === menu.id);
    if (!it) return null;
    const chain = chainOf(doc, it.parent);
    // The wires of what was clicked, and of the groups around it that are selected as a whole.
    const owners = [it.id, ...chain.filter((g) => itemsIn(doc, g).every((x) => sel.has(x)))];
    const ws = [...new Set([...owners, ...sel].flatMap((id) => wiresAt(doc, id)))];
    const { units } = unitsOf(doc, sel);
    // Right-clicking an outline or its title is about that group; right-clicking something in a group is about it and the whole group selected with it.
    const one = !menu.gid;
    const group = doc.groups.find((g) => g.id === (menu.gid ?? owners[1]));
    const nameable = one && (it.type === 'tiles' || it.type === 'calc') ? it : null;
    const nameRow = (label: string, x: { id: string; name?: string }, auto = 'Type a name') => <MenuName key={x.id} label={label} auto={auto} name={x.name} onName={(v) => commit(rename(now.current.doc, x.id, v))} onClose={() => setMenu(null)} />;
    return (
      <>
        {nameable && nameRow(it.type === 'calc' ? 'Title' : 'Name', nameable, it.type === 'tiles' ? autoName(it) : undefined)}
        {group && nameRow('Group title', group)}
        {(nameable || group) && <hr className="my-1 border-white/15" />}
        {one && it.type === 'tiles' && item('Edit tiles', () => setEdit({ ...it }))}
        {one && it.type === 'text' && item('Edit text', () => startName(it.id), 'Double-click')}
        {item('Copy', () => void copyText(copy()), 'Ctrl+C')}
        {item('Duplicate', duplicate, 'Ctrl+D')}
        {item('Delete', remove, 'Del')}
        <hr className="my-1 border-white/15" />
        {one && isAnnotation(it) && item('Match style', () => commit(matchStyle(now.current.doc, now.current.sel, it.id)), '', !styleTwins(doc, sel, it.id).length)}
        {unitsOf(doc, sel, open).units.length > 1 && <AlignMenu onPick={(to) => { setMenu(null); commit(align(now.current.doc, now.current.sel, now.current.open, to, sizes.current)); }} />}
        {item('Group', doGroup, 'Ctrl+G', units.length < 2)}
        {item('Ungroup', doUngroup, 'Ctrl+Shift+G', !ungroupTargets(doc, sel).length)}
        {one && it.parent && item('Remove this one from group', () => { commit(removeFromGroup(now.current.doc, it.id)); setSel(new Set([it.id])); })}
        <hr className="my-1 border-white/15" />
        {item('Bring to front', () => order(true))}
        {item('Send to back', () => order(false))}
        {ws.length > 0 && <><hr className="my-1 border-white/15" /><div className="px-2 py-1 space-y-1"><div>Wire colors ({ws.length})</div><Colors label="Wire color" value={ws[0].color} onPick={(color) => styleWires(ws.map((w) => w.id), { color })} /></div></>}
      </>
    );
  };

  return (
    <div data-no-apptext className="fixed inset-0 z-30 flex flex-col bg-[#0A1F16] text-[#DCEBE2]">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 border-b border-white/10 bg-[#0C2A1D]">
        <h1 className="font-semibold text-sm">Sketchpad</h1>
        <PadSketches at={sketch} all={sketches} to={toSketch} />
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Tools">
          {TOOL_GROUPS.map(([name, ids]) => (
            <div key={name} role="group" aria-label={name} className={btnGroup}>
              {ids.map((id) => TOOLS.find((x) => x[0] === id)!).map(([t, label, k, tip]) => <PadButton key={t} icon={ICONS[t]} on={tool === t} name={label} keys={`${k.toUpperCase()}${k.length > 1 ? ` or Shift+${k[1].toUpperCase()}` : ''}`} tip={tip} onClick={() => setTool(t)} />)}
            </div>
          ))}
        </div>
        <div role="group" aria-label="Undo and redo" className={btnGroup}>
          <PadButton icon={Undo2} disabled={!past.current.length} name="Undo" keys="Ctrl+Z" tip="Take back the last change on this sketch" onClick={undo} />
          <PadButton icon={Redo2} disabled={!future.current.length} name="Redo" keys="Ctrl+Y" tip="Bring back what was undone" onClick={redo} />
        </div>
        <div role="group" aria-label="View" className={btnGroup}>
          <PadButton icon={Maximize} name="Fit view" tip="Show everything on the pad" onClick={fit} />
          <PadButton icon="1:1" name="Zoom to 100%" tip="Show everything at its real size again" onClick={() => { const r = host.current!.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1 / z); }} />
          <span aria-label="Zoom" className="w-10 self-center text-center text-xs tabular-nums">{Math.round(z * 100)}%</span>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-3 py-1.5 border-b border-white/10 bg-[#0C2A1D]/70 text-xs">
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${lineOff ? 'opacity-35' : ''}`}>
          <strong>Lines</strong>
          <LineFields s={line} set={restyle} disabled={lineOff} />
          <span className={`inline-flex items-center gap-1 ${fillOff && !lineOff ? 'opacity-35' : ''}`}>
            <label className="inline-flex items-center gap-1"><input type="checkbox" disabled={fillOff} checked={!!fillOf} onChange={(e) => restyle({ fill: e.target.checked ? line.color : null })} />Fill</label>
            <input type="color" aria-label="Fill color" disabled={fillOff} value={fillOf ?? line.color} onChange={(e) => restyle({ fill: e.target.value })} className="w-6 h-5 bg-transparent" />
          </span>
        </div>
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${textOff ? 'opacity-35' : ''}`}>
          <strong>Text</strong>
          <Colors label="Text color" value={text.textColor} disabled={textOff} onPick={(textColor) => restyle({ textColor })} />
          <label className="inline-flex items-center gap-1">Size<input type="range" disabled={textOff} min={8} max={120} step={1} value={text.size} onChange={(e) => restyle({ size: Number(e.target.value) })} className="w-20" /><span className="w-6 tabular-nums">{text.size}</span></label>
          <PadButton small icon={Bold} disabled={textOff} on={text.bold} name="Bold" tip="Make the text bold" onClick={() => restyle({ bold: !text.bold })} />
          <PadButton small icon={Italic} disabled={textOff} on={text.italic} name="Italic" tip="Make the text italic" onClick={() => restyle({ italic: !text.italic })} />
        </div>
        <label className="ml-auto inline-flex items-center gap-1.5" title="The deck whose hand types, sets and points are used. Opens on the main deck; another one stays until you reload the page. Changes made to it in Deck edit show up here by themselves">
          <strong>Deck</strong>
          <select aria-label="Deck" value={decks.some((x) => x.id === deckShown) ? deckShown : ''} onChange={(e) => { const deck = e.target.value; e.target.blur(); setDeckId(deck); }} className="w-52 h-7 px-2 rounded-lg text-xs font-semibold bg-[#0A1F16] border border-white/15">
            {!decks.some((x) => x.id === deckShown) && <option value="" disabled>{d ? `${d.deck.name}${deckId ? ' (chosen deck not found)' : ''}` : 'Waiting for the decks…'}</option>}
            {decks.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
      </div>
      <div className="relative flex-1 min-h-0 flex">
        <PadLeft d={d} hands={stock.hands} sets={stock.sets} width={stock.leftW} onWidth={(leftW) => setStock((s) => ({ ...s, leftW }))} openIds={openIds} toggle={(id) => setOpenIds((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))} onGrab={onGrab} edit={edit}
          onEdited={(id, s) => { const c = now.current.doc; commit({ ...c, items: c.items.map((i) => (i.id === id && i.type === 'tiles' ? { ...i, name: s.name, groups: s.groups, left: s.left } : i)) }); }}
          onAdd={(kind, l0) => { const l = numberStock(l0, kind, count.current); setStock((s) => (kind === 'hand' ? { ...s, hands: [...s.hands, ...l] } : { ...s, sets: [...s.sets, ...l] })); setOpenIds((o) => [...new Set([...o, kind === 'hand' ? 'hands' : 'sets', kind === 'hand' ? 'h:mine' : 's:mine'])]); }}
          onDelete={(kind, id) => setStock((s) => (kind === 'hand' ? { ...s, hands: s.hands.filter((h) => h.id !== id) } : { ...s, sets: s.sets.filter((h) => h.id !== id) }))}
          onRename={(kind, id, name) => { const put = (h: Stock): Stock => (h.id === id ? { ...h, name: name.trim() || undefined } : h); setStock((s) => (kind === 'hand' ? { ...s, hands: s.hands.map(put) } : { ...s, sets: s.sets.map(put) })); }} />
        <div
          ref={host}
          data-pad
          data-pull={!pull || pull.cut ? undefined : isData(pull.from.s) && pull.from.row === undefined && pull.from.s === 'l' && doc.items.some((i) => i.id === pull.from.id && i.type === 'calc') ? 'rows' : 'other'}
          className="relative flex-1 min-w-0 overflow-clip select-none touch-none"
          style={{ background: '#0d241b', backgroundImage: 'radial-gradient(rgba(255,255,255,0.13) 1px, transparent 1.2px)', backgroundSize: `${24 * z * (z < 0.4 ? 4 : 1)}px ${24 * z * (z < 0.4 ? 4 : 1)}px`, backgroundPosition: `${view.x}px ${view.y}px`, cursor: tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair' }}
          onPointerDown={onDown}
          onPointerMove={(e) => { mouse.current = { x: e.clientX, y: e.clientY }; if (poly) setPoly({ ...poly, cur: world(e) }); }}
          onPointerLeave={() => { mouse.current = null; }}
          onDoubleClick={onDouble}
          onContextMenu={(e) => { if (!(e.target as Element).closest('[data-pad-editing]')) e.preventDefault(); }}
        >
          <div style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transformOrigin: '0 0', transform: `translate(${view.x}px, ${view.y}px) scale(${z})`, ['--pad-z' as string]: z }}>
            <style>{'[data-pull=other] [data-row] { opacity: .2 } [data-pull=rows] [data-row] > span { background: #F4B942; width: 12px; height: 12px }'}</style>
            {/* group outlines, behind everything; only the line itself can be grabbed */}
            <svg width={1} height={1} style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none' }}>
              {[...gRects].map(([id, r]) => {
                const on = id !== open && itemsIn(doc, id).every((x) => sel.has(x));
                if (id === open) return <g key={id} data-group={id} data-open><rect x={r.x} y={r.y} width={r.w} height={r.h} rx={8} fill="rgba(244,185,66,0.07)" stroke="#F4B942" strokeWidth={2.5 / z} /><rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="transparent" strokeWidth={10 / z} style={{ pointerEvents: live ? 'stroke' : 'none', cursor: 'move' }} /></g>;
                return <g key={id} data-group={id} opacity={open && !isIn(doc, id, open) ? FADED : undefined}><rect x={r.x} y={r.y} width={r.w} height={r.h} rx={8} fill={on ? 'rgba(244,185,66,0.05)' : 'none'} stroke={on ? '#F4B942' : '#8DB8A2'} strokeOpacity={on ? 1 : 0.55} strokeWidth={1.5 / z} strokeDasharray={`${7 / z} ${5 / z}`} /><rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="transparent" strokeWidth={10 / z} style={{ pointerEvents: live ? 'stroke' : 'none', cursor: 'move' }} /></g>;
              })}
            </svg>
            {doc.groups.map((g) => {
              const r = gRects.get(g.id);
              if (!r || (!g.name && editing !== g.id)) return null;
              return (
                <div key={g.id} data-group={g.id} data-group-name title="Double-click to rename" style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: 0, cursor: 'move', pointerEvents: live ? 'auto' : 'none' }}>
                  {editing === g.id ? <NameField it={g} onName={onName} /> : <div className="absolute bottom-full left-0 max-w-full pb-0.5 text-[13px] leading-tight font-semibold text-[#F4B942] break-words">{g.name}</div>}
                </div>
              );
            })}
            {doc.items.map((it) => <ItemView key={it.id} it={it} d={d} faded={!!open && !isIn(doc, it.id, open)} free={!it.parent || !unitOf(doc, it.id, open).group} editing={editing === it.id} live={live} inputs={calcs.get(it.id) ?? null} measure={measure} onToggle={onToggle} onText={onText} onName={onName} onCalc={onCalc} onRows={onRows} onDone={onDone} />)}
            {ghost && <div style={{ position: 'absolute', left: ghost.x, top: ghost.y, pointerEvents: 'none' }}>{isShape(ghost) && <Shape it={ghost} live={false} />}</div>}
            <svg width={1} height={1} style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none' }}>
              {doc.wires.map((w) => {
                const p = wireD(w);
                const cut = cutting?.has(w.id);
                // Its row is gone for now: the wire stays, faint, and works again when the row is back.
                const idle = w.ar !== undefined && rowY(w.a, w.ar) === null;
                return (
                  <g key={w.id} data-wire={w.id} data-idle={idle || undefined} opacity={open && !isIn(doc, w.a, open) && !isIn(doc, w.b, open) ? FADED : undefined}>
                    {idle && <title>Nothing in this row right now</title>}
                    {wireSel === w.id && <path d={p} fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={w.width + 6 / z} />}
                    {cut || idle ? <path d={p} fill="none" stroke={cut ? '#ff5252' : w.color} strokeWidth={w.width} opacity={cut ? 1 : 0.25} strokeDasharray={cut ? '6 5' : '2 6'} /> : <g opacity={w.opacity}><Line d={p} color={w.color} width={w.width} dash={w.dash} /></g>}
                    <path d={p} fill="none" stroke="transparent" strokeWidth={Math.max(w.width + 4, 12 / z)} style={{ pointerEvents: live ? 'stroke' : 'none', cursor: 'pointer' }} />
                  </g>
                );
              })}
              {pull && pullFrom && pullTo && <path d={wirePath({ ...spotAt(pullFrom, pull.from), s: pull.from.s }, pullTo)} fill="none" stroke={pull.cut ? '#ff5252' : '#F4B942'} strokeWidth={2.5} strokeDasharray={pull.cut ? '6 5' : undefined} />}
              {poly && <><g opacity={style.opacity}><Line d={pathOf('poly', [...poly.pts, poly.cur.x, poly.cur.y], false)} color={style.color} width={style.width} dash={style.dash} /></g><circle cx={poly.pts[0]} cy={poly.pts[1]} r={6 / z} fill="#F5F0E1" stroke="#1C1C1C" strokeWidth={1.5 / z} /></>}
              {chosen.map((i) => { const r = boundsOf(i, sizes.current); const m = (isShape(i) ? 4 + i.width / 2 : 2); return <rect key={i.id} data-sel x={r.x - m} y={r.y - m} width={r.w + 2 * m} height={r.h + 2 * m} fill="none" stroke="#F4B942" strokeWidth={1.2 / z} />; })}
              {guides.map((g, i) => <line key={i} data-guide {...g} stroke="#FF6FB5" strokeOpacity={0.75} strokeWidth={1 / z} />)}
              {box && <rect data-box={crossing ? 'touch' : 'inside'} x={Math.min(box.a.x, box.b.x)} y={Math.min(box.a.y, box.b.y)} width={Math.abs(box.b.x - box.a.x)} height={Math.abs(box.b.y - box.a.y)} fill={crossing ? 'rgba(76,175,110,0.15)' : 'rgba(59,130,246,0.15)'} stroke={crossing ? '#4CAF6E' : '#3B82F6'} strokeWidth={1.2 / z} strokeDasharray={crossing ? `${6 / z} ${4 / z}` : undefined} />}
            </svg>
            {nodes.flatMap((n) => sidesOf(doc, n.id).map((s) => {
              const p = nubAt(n.r, s);
              const hot = (pull?.over?.id === n.id && pull.over.s === s && pull.over.row === undefined) || (pull?.from.id === n.id && pull.from.s === s && pull.from.row === undefined);
              // The top and bottom ones sit mostly outside the box, so they don't get in the way of dragging a flat one.
              // While a wire is pulled, only the nubs it can go to light up.
              const fits = !!pull && !pull.cut && canJoin(doc, pull.from, { id: n.id, s });
              const dim = !!pull && !hot && !fits;
              const big = hot || fits;
              return (
                <div key={n.id + s} data-nub={n.id} data-side={s} title={isData(s) ? 'Data: drag into or out of a panel. Shift adds a wire, Ctrl disconnects' : 'Visual link: drag to anything. Shift adds a link, Ctrl disconnects'} style={{ position: 'absolute', left: p.x - 9, top: s === 't' ? p.y - 12 : s === 'b' ? p.y - 3 : p.y - 9, width: 18, height: isData(s) ? 18 : 15, display: 'grid', placeItems: 'center', cursor: 'crosshair', pointerEvents: live ? 'auto' : 'none' }}>
                  <span style={{ width: big ? 13 : isData(s) ? 9 : 8, height: big ? 13 : isData(s) ? 9 : 8, borderRadius: isData(s) ? '50%' : 1, rotate: isData(s) ? undefined : '45deg', background: hot || fits ? '#F4B942' : isData(s) ? '#F5F0E1' : '#C9B8E8', border: '1.5px solid #1C1C1C', opacity: dim ? 0.2 : 1 }} />
                </div>
              );
            }))}
            {handles.map((h) => <div key={h.k} data-h={h.k} style={{ position: 'absolute', left: h.x - 6 / z, top: h.y - 6 / z, width: 12 / z, height: 12 / z, borderRadius: 3 / z, background: '#F5F0E1', border: `${2 / z}px solid #C48A3F`, cursor: h.c }} />)}
          </div>
          {menu && <MenuBox key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y}>{menuBody()}</MenuBox>}
        </div>
        {/* Over the pad, so that a message never moves it. */}
        {notice && <span role="status" className="pointer-events-none absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded-lg border border-amber-300/50 bg-[#12392A] px-3 py-1.5 text-xs text-amber-300 shadow-lg">{notice}</span>}
        <PadScoring d={d} onGrab={onGrab} />
      </div>
      {carry && <div style={{ position: 'fixed', left: carry.x, top: carry.y, zIndex: 80, pointerEvents: 'none', opacity: 0.85 }} className="rounded-lg bg-[#0C2A1D] border border-[#F4B942] p-1"><Tiles groups={carry.s.groups} left={carry.s.left} /></div>}
    </div>
  );
}

/** The end point, turned to the nearest 45° around the start while Shift is held. */
function snap45(from: P, p: P, on: boolean): P {
  if (!on) return p;
  const a = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
  const l = Math.hypot(p.x - from.x, p.y - from.y);
  return { x: from.x + Math.cos(a) * l, y: from.y + Math.sin(a) * l };
}

const ALIGNS: Array<[Align, string, typeof AlignStartVertical]> = [['left', 'Left', AlignStartVertical], ['right', 'Right', AlignEndVertical], ['top', 'Top', AlignStartHorizontal], ['bottom', 'Bottom', AlignEndHorizontal], ['centerX', 'Center horizontally', AlignCenterVertical], ['centerY', 'Center vertically', AlignCenterHorizontal]];
/** "Align" with its list beside it. The list stays a moment after the mouse leaves, so that cutting the corner on the way to it does not close it. */
function AlignMenu({ onPick }: { onPick: (to: Align) => void }) {
  const [open, setOpen] = useState(false);
  const wait = useRef<number | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: false, up: 0 });
  useEffect(() => () => window.clearTimeout(wait.current), []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!open || !el) return;
    const own = el.parentElement!.getBoundingClientRect(), h = el.offsetHeight;
    setAt({ left: own.right + el.offsetWidth > window.innerWidth - 4, up: Math.max(0, own.top + h - (window.innerHeight - 50)) });
  }, [open]);
  const show = (v: boolean) => { window.clearTimeout(wait.current); if (v) setOpen(true); else wait.current = window.setTimeout(() => setOpen(false), 350); };
  return (
    <div className="relative" onPointerEnter={() => show(true)} onPointerLeave={() => show(false)}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => show(true)} className={`flex w-full items-center gap-4 rounded px-2 py-1 text-left hover:bg-white/10 ${open ? 'bg-white/10' : ''}`}><span className="flex-1">Align</span><ChevronRight className="h-3 w-3 text-[#8DB8A2]" /></button>
      {open && (
        <div ref={list} role="menu" aria-label="Align" className={`absolute z-10 w-max rounded-lg border border-white/20 bg-[#12392A] p-1 shadow-2xl ${at.left ? 'right-full' : 'left-full'}`} style={{ top: -at.up }}>
          {ALIGNS.map(([to, label, Icon]) => <button key={to} type="button" role="menuitem" onClick={() => onPick(to)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-white/10"><Icon className="h-3.5 w-3.5 text-[#8DB8A2]" />{label}</button>)}
        </div>
      )}
    </div>
  );
}

/** Name field of the right-click menu. Enter or leaving the field keeps the name (one undo step), Escape drops it. */
function MenuName({ label, auto, name, onName, onClose }: { label: string; auto: string; name?: string; onName: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(name ?? '');
  const drop = useRef(false);
  return (
    <label className="flex items-center gap-2 px-2 py-1">
      <span className="shrink-0">{label}</span>
      <input value={v} placeholder={auto} onChange={(e) => setV(e.target.value)} onBlur={() => { if (!drop.current) onName(v); }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { onName(v); onClose(); } else if (e.key === 'Escape') { drop.current = true; onClose(); } }}
        className="flex-1 min-w-0 w-36 rounded border border-white/20 bg-black/25 px-1.5 py-0.5 text-[#F5F0E1] outline-none focus:border-[#F4B942]" />
    </label>
  );
}

/** Right-click menu, kept inside the pad and above the page buttons at its bottom. */
function MenuBox({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [p, setP] = useState({ x, y });
  useLayoutEffect(() => {
    const el = ref.current!;
    const h = el.parentElement!;
    setP({ x: Math.max(4, Math.min(x, h.clientWidth - el.offsetWidth - 4)), y: Math.max(4, Math.min(y, h.clientHeight - el.offsetHeight - 46)) });
  }, [x, y]);
  return <div ref={ref} data-pad-menu className="absolute z-20 min-w-52 rounded-lg border border-white/20 bg-[#12392A] p-1 text-xs shadow-2xl" style={{ left: p.x, top: p.y }}>{children}</div>;
}
