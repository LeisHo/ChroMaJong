import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseHandsText } from '../sketcher/handShare.ts';
import { copyText } from '../sketcher/CopyHandButton.tsx';
import { PadLeft, type Kind, type NewStock } from './PadLeft.tsx';
import { CalcPanel, Tiles, TilesPanel } from './PadTiles.tsx';
import { usePadDeck, type PadDeck } from './padDeck.ts';
import {
  boundsOf, buildClip, chainOf, cloneDoc, connect, dashOf, groupRects, groupSelection, inputsOf, inside, isShape, itemsIn, loadPad, normalize, PAD_KEY, PAD_VIEW_KEY, padUid, parseClip, pathOf,
  r1, removeFromGroup, savePad, simplify, touches, ungroup, ungroupTargets, union, unitOf, unitsOf, wirePath, wiresAt, WIRE_STYLE,
  type CalcItem, type Dash, type Doc, type Item, type LineStyle, type PadStyle, type Rect, type ShapeItem, type Side, type Sizes, type Stock, type TextItem, type TilesItem, type Wire,
} from './padModel.ts';

type Tool = 'select' | 'text' | 'draw' | 'arrow' | 'rect' | 'ellipse' | 'poly' | 'score' | 'compare' | 'best';
type P = { x: number; y: number };
type View = { x: number; y: number; z: number };
type Nub = { id: string; s: Side };
const TOOLS: Array<[Tool, string, string, string]> = [
  ['select', 'Select', 'v', 'Click to select, drag to move. Drag a box left to right to select what is fully inside, right to left to select everything it touches'],
  ['text', 'Text', 't', 'Click the pad to place a text box'],
  ['draw', 'Pen', 'p', 'Draw freehand'],
  ['arrow', 'Arrow', 'a', 'Drag from tail to head (Shift: 45° steps)'],
  ['rect', 'Box', 'r', 'Drag a box (Shift: square)'],
  ['ellipse', 'Circle', 'o', 'Drag an ellipse (Shift: circle)'],
  ['poly', 'Polygon', 'g', 'Click each corner; click the first corner, double-click or press Enter to close it'],
  ['score', 'Score panel', 's', 'Click the pad to place a panel that lists the points of the hands and sets wired to it'],
  ['compare', 'Similarities panel', 'c', 'Click the pad to place a panel that lists what the hands or sets wired to it have in common'],
  ['best', 'Shared type panel', 'b', 'Click the pad to place a panel that shows the highest hand type (or set type) the wired ones share'],
];
const SWATCHES = ['#F5F0E1', '#F4B942', '#C82828', '#E07B39', '#4CAF6E', '#3B82F6', '#A06CD5', '#1C1C1C'];
const btn = 'px-2 py-1 rounded-lg text-xs border border-white/15 hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent';
const btnOn = 'px-2 py-1 rounded-lg text-xs border border-[#F4B942] bg-[#F4B942] text-[#1C1C1C] font-semibold';

/** Typing goes to the field, not to the pad's shortcuts. Sliders, checkboxes and color pickers are not typing. */
function typing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'radio', 'button'].includes((el as HTMLInputElement).type);
}
const readView = (): { v: View; open: string[] } => {
  try {
    const o = JSON.parse(localStorage.getItem(PAD_VIEW_KEY) ?? '');
    if (Number.isFinite(o.v.x) && Number.isFinite(o.v.y) && o.v.z > 0) return { v: o.v, open: Array.isArray(o.open) ? o.open : ['hands', 'sets'] };
  } catch {
    /* first visit */
  }
  return { v: { x: 40, y: 40, z: 1 }, open: ['hands', 'sets'] };
};

// ---------------------------------------------------------------- style controls (toolbar and right-click menus)
function Colors({ value, onPick, label, disabled }: { value: string; onPick: (c: string) => void; label: string; disabled?: boolean }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {SWATCHES.map((c) => <button key={c} type="button" disabled={disabled} aria-label={`${label} ${c}`} onClick={() => onPick(c)} style={{ background: c }} className={`w-4 h-4 rounded-full border ${value.toLowerCase() === c.toLowerCase() ? 'border-white ring-1 ring-white' : 'border-white/30'}`} />)}
      <input type="color" disabled={disabled} aria-label={`${label}, any color`} value={value} onChange={(e) => onPick(e.target.value)} className="w-6 h-5 bg-transparent" />
    </span>
  );
}
function LineFields({ s, set, disabled }: { s: LineStyle; set: (p: Partial<LineStyle>) => void; disabled?: boolean }) {
  return (
    <>
      <Colors label="Line color" value={s.color} disabled={disabled} onPick={(color) => set({ color })} />
      <label className="inline-flex items-center gap-1">Thickness<input type="range" disabled={disabled} min={1} max={30} step={0.5} value={s.width} onChange={(e) => set({ width: Number(e.target.value) })} className="w-20" /><span className="w-5 tabular-nums">{s.width}</span></label>
      <span className="inline-flex gap-0.5">
        {(['solid', 'dashed', 'dotted'] as Dash[]).map((d) => (
          <button key={d} type="button" disabled={disabled} aria-label={`${d} line`} aria-pressed={s.dash === d} title={d} onClick={() => set({ dash: d })} className={`px-1 py-0.5 rounded border ${s.dash === d ? 'border-[#F4B942]' : 'border-white/15'}`}>
            <svg width="26" height="10"><line x1="3" x2="23" y1="5" y2="5" stroke="currentColor" strokeWidth="2.5" strokeLinecap={d === 'dotted' ? 'round' : 'butt'} strokeDasharray={d === 'dashed' ? '6 4' : d === 'dotted' ? '0.01 5' : undefined} /></svg>
          </button>
        ))}
      </span>
      <label className="inline-flex items-center gap-1">Opacity<input type="range" disabled={disabled} min={5} max={100} step={5} value={Math.round(s.opacity * 100)} onChange={(e) => set({ opacity: Number(e.target.value) / 100 })} className="w-20" /><span className="w-8 tabular-nums">{Math.round(s.opacity * 100)}%</span></label>
    </>
  );
}

// ---------------------------------------------------------------- items
function Shape({ it, live }: { it: ShapeItem; live: boolean }) {
  const line = { stroke: it.color, strokeWidth: it.width, strokeDasharray: dashOf(it.dash, it.width), strokeLinecap: (it.dash === 'dashed' ? 'butt' : 'round') as 'butt' | 'round', strokeLinejoin: 'round' as const };
  const fill = 'fill' in it && it.fill ? it.fill : 'none';
  // A wide invisible line on top makes thin strokes easy to grab.
  const hit = { stroke: 'transparent', strokeWidth: Math.max(14, it.width + 8), fill: fill === 'none' ? 'none' : 'transparent', style: { pointerEvents: (live ? (fill === 'none' ? 'stroke' : 'all') : 'none') as 'stroke' | 'all' | 'none', cursor: 'move' } };
  let body: React.ReactNode;
  if (it.type === 'rect') body = <><rect width={it.w} height={it.h} rx={3} fill={fill} {...line} /><rect width={it.w} height={it.h} {...hit} /></>;
  else if (it.type === 'ellipse') { const e = { cx: it.w / 2, cy: it.h / 2, rx: it.w / 2, ry: it.h / 2 }; body = <><ellipse {...e} fill={fill} {...line} /><ellipse {...e} {...hit} /></>; }
  else if (it.type === 'arrow') {
    const len = Math.hypot(it.dx, it.dy) || 1;
    const h = Math.min(len, 8 + it.width * 2.6);
    const ux = it.dx / len, uy = it.dy / len, bx = it.dx - ux * h, by = it.dy - uy * h, k = h * 0.5;
    body = <><line x2={it.dx - ux * h * 0.8} y2={it.dy - uy * h * 0.8} {...line} /><polygon points={`${it.dx},${it.dy} ${bx - uy * k},${by + ux * k} ${bx + uy * k},${by - ux * k}`} fill={it.color} /><line x2={it.dx} y2={it.dy} {...hit} /></>;
  } else if (it.type === 'draw' || it.type === 'poly') { const d = pathOf(it.type, it.pts); body = <><path d={d} fill={fill} {...line} /><path d={d} {...hit} /></>; }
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

type ViewProps = { it: Item; d: PadDeck | null; editing: boolean; live: boolean; inputs: TilesItem[] | null; measure: ResizeObserver | null; onToggle: (id: string) => void; onText: (id: string, t: string) => void; onName: (id: string, n: string | null) => void; onCalc: (id: string, p: Partial<CalcItem>) => void; onDone: () => void };
/** One item. Memoized: moving, selecting or drawing something else never re-renders it. */
const ItemView = memo(function ItemView({ it, d, editing, live, inputs, measure, onToggle, onText, onName, onCalc, onDone }: ViewProps) {
  const ref = useRef<HTMLDivElement>(null);
  const shape = isShape(it);
  useLayoutEffect(() => {
    const el = ref.current;
    if (shape || !el || !measure) return;
    measure.observe(el);
    return () => measure.unobserve(el);
  }, [shape, measure]);
  return (
    <div ref={ref} data-pad-id={it.id} style={{ position: 'absolute', left: it.x, top: it.y, pointerEvents: shape || !live ? 'none' : 'auto', cursor: 'move' }}>
      {isShape(it) ? <Shape it={it} live={live} /> : it.type === 'text' ? <TextBox it={it} editing={editing} onText={onText} onDone={onDone} /> : it.type === 'calc' ? <CalcPanel it={it} inputs={inputs ?? []} d={d} onCalc={onCalc} /> : <TilesPanel it={it} d={d} naming={editing} onToggle={onToggle} onName={onName} />}
    </div>
  );
}, (a, b) => a.it === b.it && a.d === b.d && a.editing === b.editing && a.live === b.live && a.measure === b.measure && (a.inputs === b.inputs || (!!a.inputs && !!b.inputs && a.inputs.length === b.inputs.length && a.inputs.every((x, i) => x === b.inputs![i]))));

type Menu = { x: number; y: number; at: P } & ({ on: 'items'; id: string } | { on: 'pad' } | { on: 'wire'; id: string });
type Pull = { from: Nub; cut: boolean; to: P; over: Nub | null };

export function Sketchpad() {
  const d = usePadDeck();
  const init = useRef(loadPad());
  const [doc, setDoc] = useState<Doc>(() => ({ items: init.current.items, groups: init.current.groups, wires: init.current.wires }));
  const [stock, setStock] = useState<{ hands: Stock[]; sets: Stock[]; leftW: number }>(() => ({ hands: init.current.hands, sets: init.current.sets, leftW: init.current.leftW }));
  const [style, setStyle] = useState<PadStyle>(init.current.style);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [wireSel, setWireSel] = useState<string | null>(null);
  const [tool, setToolState] = useState<Tool>('select');
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [box, setBox] = useState<{ a: P; b: P } | null>(null);
  const [ghost, setGhost] = useState<Item | null>(null);
  const [poly, setPoly] = useState<{ pts: number[]; cur: P } | null>(null);
  const [pull, setPull] = useState<Pull | null>(null);
  const [carry, setCarry] = useState<{ s: NewStock; x: number; y: number } | null>(null);
  const [notice, setNotice] = useState('');
  /** The hand or set on the pad whose tiles are open in the builder on the left. */
  const [edit, setEdit] = useState<TilesItem | null>(null);
  const first = useRef(readView());
  const [view, setView] = useState<View>(first.current.v);
  const [openIds, setOpenIds] = useState<string[]>(first.current.open);
  const [, bump] = useState(0);
  const host = useRef<HTMLDivElement>(null);

  // Handlers read the latest values from here, so they never work on an old copy.
  const now = useRef({ doc, sel, view, tool, style, poly, editing, wireSel, stock });
  now.current = { doc: now.current.doc, sel, view, tool, style, poly, editing, wireSel, stock };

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
  const put = useCallback((next: Doc) => { now.current.doc = next; setDoc(next); }, []);
  const record = useCallback((before: Doc) => { past.current = [...past.current.slice(-199), before]; future.current = []; lastTag.current = null; }, []);
  /** One undo step. Changes with the same tag right after each other (a slider being dragged, typing) are one step together. */
  const commit = useCallback((next: Doc, tag?: string) => {
    const before = now.current.doc;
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
  const flush = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    const n = now.current;
    const ok = savePad({ version: 1, ...n.doc, ...n.stock, style: n.style });
    setNotice(ok ? '' : 'Not saved: this browser has no room left. Delete something and try again.');
  }, []);
  useEffect(() => {
    if (saved.current.doc === doc && saved.current.stock === stock && saved.current.style === style) return;
    saved.current = { doc, stock, style };
    dirty.current = true;
    const t = setTimeout(flush, 500);
    return () => clearTimeout(t);
  }, [doc, stock, style, flush]);
  useEffect(() => {
    // Another tab saved the pad: show that copy, unless this one has changes of its own waiting.
    const onStore = (e: StorageEvent) => {
      if (e.key !== PAD_KEY || dirty.current) return;
      const p = loadPad();
      const nd = { items: p.items, groups: p.groups, wires: p.wires };
      const ns = { hands: p.hands, sets: p.sets, leftW: p.leftW };
      saved.current = { doc: nd, stock: ns, style: p.style };
      past.current = [];
      future.current = [];
      put(nd);
      setStock(ns);
      setStyle(p.style);
    };
    window.addEventListener('storage', onStore);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('storage', onStore);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush, put]);
  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(PAD_VIEW_KEY, JSON.stringify({ v: view, open: openIds })); } catch { /* not important */ } }, 400);
    return () => clearTimeout(t);
  }, [view, openIds]);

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
  const add = (it: Item) => { commit({ ...now.current.doc, items: [...now.current.doc.items, it] }); setSel(new Set([it.id])); setWireSel(null); };
  const addTiles = (kind: Kind, s: NewStock, p: P) => add({ id: padUid(), type: 'tiles', kind, title: s.title, ...(s.name ? { name: s.name } : {}), groups: s.groups, ...(s.left?.length ? { left: s.left } : {}), x: r1(p.x), y: r1(p.y) });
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
      const mk = (h: (typeof hands)[number], i: number): Stock => ({ id: padUid('s'), title: h.title || `Pasted ${i + 1}`, groups: h.groups, ...(h.left?.length ? { left: h.left } : {}) });
      const isSet = (h: (typeof hands)[number]) => h.groups.length === 1 && !h.left?.length;
      setStock((s) => ({ ...s, hands: [...s.hands, ...hands.filter((h) => !isSet(h)).map(mk)], sets: [...s.sets, ...hands.filter(isSet).map(mk)] }));
      if (hands.length === 1) addTiles(isSet(hands[0]) ? 'set' : 'hand', mk(hands[0], 0), at);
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
  const nodeRect = (id: string): Rect | null => {
    const it = now.current.doc.items.find((i) => i.id === id);
    return it ? (isShape(it) ? null : boundsOf(it, sizes.current)) : groupRects(now.current.doc, sizes.current).get(id) ?? null;
  };
  const nubAt = (r: Rect, s: Side): P => ({ x: s === 'l' ? r.x : r.x + r.w, y: r.y + r.h / 2 });
  /** Where a pulled wire would land: a nub near the pointer, else the panel, text box or (smallest) group under it. */
  const dropNub = (p: P, from: Nub): Nub | null => {
    const c = now.current.doc;
    const near = 14 / now.current.view.z;
    const nodes: Array<{ id: string; r: Rect }> = [
      ...c.items.filter((i) => !isShape(i)).map((i) => ({ id: i.id, r: boundsOf(i, sizes.current) })).reverse(),
      ...[...groupRects(c, sizes.current)].map(([id, r]) => ({ id, r })).sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h),
    ].filter((n) => n.id !== from.id);
    for (const n of nodes) for (const s of ['l', 'r'] as Side[]) { const q = nubAt(n.r, s); if (Math.hypot(q.x - p.x, q.y - p.y) <= near) return { id: n.id, s }; }
    const hit = nodes.find((n) => p.x >= n.r.x && p.x <= n.r.x + n.r.w && p.y >= n.r.y && p.y <= n.r.y + n.r.h);
    return hit ? { id: hit.id, s: from.s === 'r' ? 'l' : 'r' } : null;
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

  const startMove = (e0: React.PointerEvent, ids: Set<string>, onClick?: () => void) => {
    const before = now.current.doc;
    const p0 = world(e0);
    let moved = false;
    follow((e) => {
      const p = world(e);
      const dx = p.x - p0.x, dy = p.y - p0.y;
      if (!moved && Math.hypot(dx, dy) * now.current.view.z < 3) return;
      moved = true;
      put({ ...before, items: before.items.map((i) => (ids.has(i.id) ? { ...i, x: r1(i.x + dx), y: r1(i.y + dy) } : i)) });
    }, () => { if (moved) record(before); else onClick?.(); });
  };

  const startHandle = (key: string) => {
    const before = now.current.doc;
    const it = before.items.find((i) => now.current.sel.has(i.id));
    if (!it) return;
    const b = boundsOf(it, sizes.current);
    follow((e) => {
      const p = world(e);
      let n: Item = it;
      if (it.type === 'arrow') {
        const tip = { x: it.x + it.dx, y: it.y + it.dy };
        const q = snap45(key === 'tail' ? tip : it, p, e.shiftKey);
        n = key === 'tail' ? { ...it, x: r1(q.x), y: r1(q.y), dx: r1(tip.x - q.x), dy: r1(tip.y - q.y) } : { ...it, dx: r1(q.x - it.x), dy: r1(q.y - it.y) };
      } else if (it.type === 'calc') n = { ...it, w: Math.max(144, Math.round(p.x - it.x)) };
      else if (it.type === 'text') n = { ...it, w: Math.max(40, Math.round(p.x - it.x)) };
      else if (it.type === 'poly') {
        const k = Number(key);
        n = { ...it, pts: it.pts.map((v, i) => (i === 2 * k ? r1(p.x - it.x) : i === 2 * k + 1 ? r1(p.y - it.y) : v)) };
      } else if (it.type === 'rect' || it.type === 'ellipse' || it.type === 'draw') {
        const ax = key.includes('w') ? b.x + b.w : b.x, ay = key.includes('n') ? b.y + b.h : b.y;
        let w = Math.max(4, key.includes('w') ? ax - p.x : p.x - ax), h = Math.max(4, key.includes('n') ? ay - p.y : p.y - ay);
        if (e.shiftKey && b.w > 0 && b.h > 0) { const k = Math.max(w / b.w, h / b.h); w = b.w * k; h = b.h * k; }
        const x = r1(key.includes('w') ? ax - w : ax), y = r1(key.includes('n') ? ay - h : ay);
        if (it.type === 'draw') { const ox = b.x - it.x, oy = b.y - it.y, kx = b.w ? w / b.w : 1, ky = b.h ? h / b.h : 1; n = { ...it, x, y, pts: it.pts.map((v, i) => r1(i % 2 ? (v - oy) * ky : (v - ox) * kx)) }; }
        else n = { ...it, x, y, w: r1(w), h: r1(h) } as Item;
      }
      put({ ...before, items: before.items.map((i) => (i === it ? n : i)) });
    }, () => { if (now.current.doc !== before) record(before); });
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
        const gone = wiresAt(c, from.id, from.s);
        if (gone.length) commit({ ...c, wires: c.wires.filter((w) => !gone.includes(w)) });
        return;
      }
      const to = dropNub(world(e), from);
      if (to) commit(connect(c, from, to, e.shiftKey, WIRE_STYLE));
    });
  };

  const startCreate = (e0: React.PointerEvent, t: Exclude<Tool, 'select' | 'text' | 'poly' | 'score' | 'compare' | 'best'>) => {
    const p0 = world(e0);
    const o = { x: r1(p0.x), y: r1(p0.y) };
    const id = padUid();
    let cur: Item | null = null;
    const raw = [0, 0];
    follow((e) => {
      const p = world(e);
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
      const hit = new Set(c.items.filter((i) => (crossing ? touches(i, sizes.current, r) : inside(boundsOf(i, sizes.current), r))).map((i) => i.id));
      const out = new Set(keep);
      // A group is picked as a whole: touched by any of its items, or enclosed when all of them are.
      for (const id of hit) { const u = unitOf(c, id); if (crossing || u.every((x) => hit.has(x))) u.forEach((x) => out.add(x)); }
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
    const gid = t.closest<SVGElement>('[data-group]')?.dataset.group;
    if (e.button === 1 || e.button === 2 || space.current) {
      const v = now.current.view, x0 = e.clientX, y0 = e.clientY, right = e.button === 2;
      let moved = false;
      follow((m) => { if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return; moved = true; setView({ ...v, x: v.x + m.clientX - x0, y: v.y + m.clientY - y0 }); }, (u) => { if (u && right && !moved) openMenu(u, id, wire, gid); });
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
    if (tool === 'score' || tool === 'compare' || tool === 'best') { add({ id: padUid(), type: 'calc', op: tool, x: r1(p.x), y: r1(p.y) }); setToolState('select'); return; }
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
    if (nub) return startWire(e, { id: nub.dataset.nub!, s: nub.dataset.side as Side });
    const handle = t.closest<HTMLElement>('[data-h]')?.dataset.h;
    if (handle) return startHandle(handle);
    if (wire) { setWireSel(wire); setSel(new Set()); return; }
    const unit = id ? unitOf(c, id) : gid ? itemsIn(c, gid) : null;
    if (!unit) return startBox(e);
    setWireSel(null);
    const cur = now.current.sel;
    const has = unit.every((x) => cur.has(x)) || (!!id && cur.has(id));
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const n = new Set(cur);
      unit.forEach((x) => (has ? n.delete(x) : n.add(x)));
      setSel(n);
      return;
    }
    // Pressing on something already selected moves the whole selection; a plain click then narrows it to what was clicked.
    const ids = has ? cur : new Set(unit);
    if (!has) setSel(ids);
    startMove(e, ids, has && cur.size > unit.length ? () => setSel(new Set(unit)) : undefined);
  };

  const onDouble = (e: React.MouseEvent) => {
    const t = e.target as Element;
    if (tool !== 'select' || t.closest('[data-pad-btn], [data-pad-editing], [data-nub], [data-pad-menu]')) return;
    const id = t.closest<HTMLElement>('[data-pad-id]')?.dataset.padId;
    const it = now.current.doc.items.find((i) => i.id === id);
    if (!it) return;
    setSel(new Set([it.id])); // inside a group: picks only this one
    if (it.type === 'text' || it.type === 'tiles') setEditing(it.id);
  };

  const openMenu = (e: PointerEvent, id?: string, wire?: string, gid?: string) => {
    if (now.current.tool === 'poly' && now.current.poly) return closePoly(now.current.poly.pts);
    const c = now.current.doc;
    const r = host.current!.getBoundingClientRect();
    const base = { x: e.clientX - r.left, y: e.clientY - r.top, at: world(e) };
    if (wire && !id) { setWireSel(wire); setSel(new Set()); return setMenu({ ...base, on: 'wire', id: wire }); }
    const target = id ?? (gid ? itemsIn(c, gid)[0] : undefined);
    if (!target) return setMenu({ ...base, on: 'pad' });
    setWireSel(null);
    if (!now.current.sel.has(target)) setSel(new Set(id ? unitOf(c, id) : itemsIn(c, gid!)));
    setMenu({ ...base, on: 'items', id: target });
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

  // ---- keyboard and clipboard: one set of listeners that always calls the latest handlers ----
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
        else if (k === 'a') act(() => { setWireSel(null); setSel(new Set(now.current.doc.items.map((i) => i.id))); });
        return;
      }
      if (e.altKey) return;
      if (k === 'escape') { if (menu) setMenu(null); else if (poly) setPoly(null); else { setTool('select'); setSel(new Set()); setWireSel(null); } }
      else if (k === 'enter' && poly) act(() => closePoly(poly.pts));
      else if (k === 'delete' || k === 'backspace') act(remove);
      else if (k === ' ' && !document.activeElement?.matches('button:focus-visible, input:focus-visible')) act(() => { space.current = true; });
      else if (k.startsWith('arrow') && sel.size && (document.activeElement as HTMLInputElement | null)?.type !== 'range') act(() => {
        const n = e.shiftKey ? 10 : 1;
        const dx = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, dy = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0;
        commit({ ...now.current.doc, items: now.current.doc.items.map((i) => (sel.has(i.id) ? { ...i, x: r1(i.x + dx), y: r1(i.y + dy) } : i)) }, 'nudge');
      });
      else { const t = TOOLS.find((x) => x[2] === k); if (t && !e.shiftKey) act(() => setTool(t[0])); }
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
    const v = name.trim() || undefined;
    const c = now.current.doc;
    if (c.items.some((i) => i.id === id && i.type === 'tiles' && i.name !== v)) commit({ ...c, items: c.items.map((i) => (i.id === id ? { ...i, name: v } as Item : i)) });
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
  const lineOff = chosen.length ? !shape : tool === 'text' || tool === 'score' || tool === 'compare' || tool === 'best';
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
    // Below the corner rather than on the edge, where the nub is.
    else if (only.type === 'text' || only.type === 'calc') handles.push({ k: 'e', x: b.x + b.w, y: b.y + b.h, c: 'ew-resize' });
    else if (isShape(only)) handles.push({ k: 'nw', x: b.x, y: b.y, c: 'nwse-resize' }, { k: 'ne', x: b.x + b.w, y: b.y, c: 'nesw-resize' }, { k: 'sw', x: b.x, y: b.y + b.h, c: 'nesw-resize' }, { k: 'se', x: b.x + b.w, y: b.y + b.h, c: 'nwse-resize' });
  }
  const nodes: Array<{ id: string; r: Rect }> = [...doc.items.filter((i) => !isShape(i)).map((i) => ({ id: i.id, r: boundsOf(i, sizes.current) })), ...[...gRects].map(([id, r]) => ({ id, r }))];
  const rectOf = new Map(nodes.map((n) => [n.id, n.r]));
  const cutting = pull?.cut ? new Set(wiresAt(doc, pull.from.id, pull.from.s).map((w) => w.id)) : null;
  const wireD = (w: Wire) => { const a = rectOf.get(w.a), b = rectOf.get(w.b); return a && b ? wirePath({ ...nubAt(a, w.as), s: w.as }, { ...nubAt(b, w.bs), s: w.bs }) : ''; };
  const calcs = useMemo(() => new Map(doc.items.filter((i) => i.type === 'calc').map((i) => [i.id, inputsOf(doc, i.id)])), [doc]);
  const live = tool === 'select';
  const crossing = box && box.b.x < box.a.x;
  const pullFrom = pull && nodeRect(pull.from.id);
  const pullTo = pull && (pull.over && nodeRect(pull.over.id) ? { ...nubAt(nodeRect(pull.over.id)!, pull.over.s), s: pull.over.s } : { ...pull.to, s: (pull.from.s === 'r' ? 'l' : 'r') as Side });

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
    return (
      <>
        {it.type === 'tiles' && item(it.name ? 'Rename' : 'Name it', () => startName(it.id), 'Double-click')}
        {it.type === 'tiles' && item('Edit tiles', () => setEdit({ ...it }))}
        {it.type === 'text' && item('Edit text', () => startName(it.id), 'Double-click')}
        {item('Copy', () => void copyText(copy()), 'Ctrl+C')}
        {item('Duplicate', duplicate, 'Ctrl+D')}
        {item('Delete', remove, 'Del')}
        <hr className="my-1 border-white/15" />
        {item('Group', doGroup, 'Ctrl+G', units.length < 2)}
        {item('Ungroup', doUngroup, 'Ctrl+Shift+G', !ungroupTargets(doc, sel).length)}
        {it.parent && item('Remove this one from group', () => { commit(removeFromGroup(now.current.doc, it.id)); setSel(new Set([it.id])); })}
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
        <div className="flex flex-wrap gap-1" role="toolbar" aria-label="Tools">
          {TOOLS.map(([t, label, k, tip]) => <button key={t} type="button" aria-pressed={tool === t} title={`${tip} (${k.toUpperCase()})`} onClick={() => setTool(t)} className={tool === t ? btnOn : btn}>{label}</button>)}
        </div>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={btn} disabled={!past.current.length} onClick={undo} title="Ctrl+Z">Undo</button>
          <button type="button" className={btn} disabled={!future.current.length} onClick={redo} title="Ctrl+Y">Redo</button>
          <button type="button" className={btn} onClick={fit} title="Show everything on the pad">Fit view</button>
          <button type="button" className={btn} title="Back to 100%" onClick={() => { const r = host.current!.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1 / z); }}>{Math.round(z * 100)}%</button>
        </div>
        {notice && <span role="status" className="text-xs text-amber-300">{notice}</span>}
        <span className="ml-auto text-[11px] text-[#8DB8A2]">Scroll to zoom · right-drag to pan · right-click for options</span>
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
          <button type="button" disabled={textOff} aria-label="Bold" aria-pressed={text.bold} onClick={() => restyle({ bold: !text.bold })} className={`w-6 h-6 rounded border font-bold ${text.bold ? 'border-[#F4B942] text-[#F4B942]' : 'border-white/15'}`}>B</button>
          <button type="button" disabled={textOff} aria-label="Italic" aria-pressed={text.italic} onClick={() => restyle({ italic: !text.italic })} className={`w-6 h-6 rounded border italic ${text.italic ? 'border-[#F4B942] text-[#F4B942]' : 'border-white/15'}`}>I</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 flex">
        <PadLeft d={d} hands={stock.hands} sets={stock.sets} width={stock.leftW} onWidth={(leftW) => setStock((s) => ({ ...s, leftW }))} openIds={openIds} toggle={(id) => setOpenIds((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))} onGrab={onGrab} edit={edit}
          onEdited={(id, s) => { const c = now.current.doc; commit({ ...c, items: c.items.map((i) => (i.id === id && i.type === 'tiles' ? { ...i, name: s.name, groups: s.groups, left: s.left } : i)) }); }}
          onAdd={(kind, l) => { setStock((s) => (kind === 'hand' ? { ...s, hands: [...s.hands, ...l] } : { ...s, sets: [...s.sets, ...l] })); setOpenIds((o) => [...new Set([...o, kind === 'hand' ? 'hands' : 'sets', kind === 'hand' ? 'h:mine' : 's:mine'])]); }}
          onDelete={(kind, id) => setStock((s) => (kind === 'hand' ? { ...s, hands: s.hands.filter((h) => h.id !== id) } : { ...s, sets: s.sets.filter((h) => h.id !== id) }))} />
        <div
          ref={host}
          data-pad
          className="relative flex-1 min-w-0 overflow-clip select-none touch-none"
          style={{ background: '#0d241b', backgroundImage: 'radial-gradient(rgba(255,255,255,0.13) 1px, transparent 1.2px)', backgroundSize: `${24 * z * (z < 0.4 ? 4 : 1)}px ${24 * z * (z < 0.4 ? 4 : 1)}px`, backgroundPosition: `${view.x}px ${view.y}px`, cursor: tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair' }}
          onPointerDown={onDown}
          onPointerMove={(e) => { mouse.current = { x: e.clientX, y: e.clientY }; if (poly) setPoly({ ...poly, cur: world(e) }); }}
          onPointerLeave={() => { mouse.current = null; }}
          onDoubleClick={onDouble}
          onContextMenu={(e) => { if (!(e.target as Element).closest('[data-pad-editing]')) e.preventDefault(); }}
        >
          <div style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transformOrigin: '0 0', transform: `translate(${view.x}px, ${view.y}px) scale(${z})` }}>
            {/* group outlines, behind everything; only the line itself can be grabbed */}
            <svg width={1} height={1} style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none' }}>
              {[...gRects].map(([id, r]) => {
                const on = itemsIn(doc, id).every((x) => sel.has(x));
                return <g key={id} data-group={id}><rect x={r.x} y={r.y} width={r.w} height={r.h} rx={8} fill={on ? 'rgba(244,185,66,0.05)' : 'none'} stroke={on ? '#F4B942' : '#8DB8A2'} strokeOpacity={on ? 1 : 0.55} strokeWidth={1.5 / z} strokeDasharray={`${7 / z} ${5 / z}`} /><rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="transparent" strokeWidth={10 / z} style={{ pointerEvents: live ? 'stroke' : 'none', cursor: 'move' }} /></g>;
              })}
            </svg>
            {doc.items.map((it) => <ItemView key={it.id} it={it} d={d} editing={editing === it.id} live={live} inputs={calcs.get(it.id) ?? null} measure={measure} onToggle={onToggle} onText={onText} onName={onName} onCalc={onCalc} onDone={onDone} />)}
            {ghost && <div style={{ position: 'absolute', left: ghost.x, top: ghost.y, pointerEvents: 'none' }}>{isShape(ghost) && <Shape it={ghost} live={false} />}</div>}
            <svg width={1} height={1} style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none' }}>
              {doc.wires.map((w) => {
                const p = wireD(w);
                const cut = cutting?.has(w.id);
                return (
                  <g key={w.id} data-wire={w.id}>
                    {wireSel === w.id && <path d={p} fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={w.width + 6 / z} />}
                    <path d={p} fill="none" stroke={cut ? '#ff5252' : w.color} strokeWidth={w.width} opacity={cut ? 1 : w.opacity} strokeDasharray={cut ? '6 5' : dashOf(w.dash, w.width)} strokeLinecap={w.dash === 'dashed' ? 'butt' : 'round'} />
                    <path d={p} fill="none" stroke="transparent" strokeWidth={Math.max(w.width + 4, 12 / z)} style={{ pointerEvents: live ? 'stroke' : 'none', cursor: 'pointer' }} />
                  </g>
                );
              })}
              {pull && pullFrom && pullTo && <path d={wirePath({ ...nubAt(pullFrom, pull.from.s), s: pull.from.s }, pullTo)} fill="none" stroke={pull.cut ? '#ff5252' : '#F4B942'} strokeWidth={2.5} strokeDasharray={pull.cut ? '6 5' : undefined} />}
              {poly && <><path d={pathOf('poly', [...poly.pts, poly.cur.x, poly.cur.y], false)} fill="none" stroke={style.color} strokeWidth={style.width} strokeDasharray={dashOf(style.dash, style.width)} opacity={style.opacity} /><circle cx={poly.pts[0]} cy={poly.pts[1]} r={6 / z} fill="#F5F0E1" stroke="#1C1C1C" strokeWidth={1.5 / z} /></>}
              {chosen.map((i) => { const r = boundsOf(i, sizes.current); const m = (isShape(i) ? 4 + i.width / 2 : 2); return <rect key={i.id} data-sel x={r.x - m} y={r.y - m} width={r.w + 2 * m} height={r.h + 2 * m} fill="none" stroke="#F4B942" strokeWidth={1.2 / z} />; })}
              {box && <rect data-box={crossing ? 'touch' : 'inside'} x={Math.min(box.a.x, box.b.x)} y={Math.min(box.a.y, box.b.y)} width={Math.abs(box.b.x - box.a.x)} height={Math.abs(box.b.y - box.a.y)} fill={crossing ? 'rgba(76,175,110,0.15)' : 'rgba(59,130,246,0.15)'} stroke={crossing ? '#4CAF6E' : '#3B82F6'} strokeWidth={1.2 / z} strokeDasharray={crossing ? `${6 / z} ${4 / z}` : undefined} />}
            </svg>
            {nodes.flatMap((n) => (['l', 'r'] as Side[]).map((s) => {
              const p = nubAt(n.r, s);
              const hot = (pull?.over?.id === n.id && pull.over.s === s) || (pull?.from.id === n.id && pull.from.s === s);
              return (
                <div key={n.id + s} data-nub={n.id} data-side={s} title="Drag to connect. Shift adds a wire, Ctrl disconnects" style={{ position: 'absolute', left: p.x - 9, top: p.y - 9, width: 18, height: 18, display: 'grid', placeItems: 'center', cursor: 'crosshair', pointerEvents: live ? 'auto' : 'none' }}>
                  <span style={{ width: hot ? 13 : 9, height: hot ? 13 : 9, borderRadius: '50%', background: hot ? '#F4B942' : '#F5F0E1', border: '1.5px solid #1C1C1C' }} />
                </div>
              );
            }))}
            {handles.map((h) => <div key={h.k} data-h={h.k} style={{ position: 'absolute', left: h.x - 6 / z, top: h.y - 6 / z, width: 12 / z, height: 12 / z, borderRadius: 3 / z, background: '#F5F0E1', border: `${2 / z}px solid #C48A3F`, cursor: h.c }} />)}
          </div>
          {menu && <MenuBox key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y}>{menuBody()}</MenuBox>}
        </div>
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

/** Right-click menu, kept inside the pad. */
function MenuBox({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [p, setP] = useState({ x, y });
  useLayoutEffect(() => {
    const el = ref.current!;
    const h = el.parentElement!;
    setP({ x: Math.max(4, Math.min(x, h.clientWidth - el.offsetWidth - 4)), y: Math.max(4, Math.min(y, h.clientHeight - el.offsetHeight - 4)) });
  }, [x, y]);
  return <div ref={ref} data-pad-menu className="absolute z-20 min-w-52 rounded-lg border border-white/20 bg-[#12392A] p-1 text-xs shadow-2xl" style={{ left: p.x, top: p.y }}>{children}</div>;
}
