import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getBlockLayout, setBlockLayout, useBlockLayout, type BlockLayout } from '../devpanel/blockLayout.ts';
import { getDevValues, useDevValues } from '../devpanel/devSettings.ts';

/**
 * Movable objects of the startup page. Each object is written where it always was, wrapped in <Blk id home>; it is drawn
 * (through a portal) inside the panel it belongs to, in its saved order. <BlockHost panel> marks where a panel's objects go.
 * In panel sizing mode (dev mode) objects can be dragged between panels and reordered, copied (Ctrl+C / Ctrl+V) and deleted
 * (Delete). Placement is memory only until the dev panel Save uploads it (see blockLayout.ts).
 */

// ---- registry of hosts (panel bodies) and blocks (in page order) ----
const hosts = new Map<string, HTMLElement>();
const blocks = new Map<string, { home: string; seq: number; before?: string }>();
let seqN = 0;
let dirty = false;
let version = 0;
const subs = new Set<() => void>();
const bump = () => {
  version++;
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
const getVersion = () => version;

function register(id: string, home: string, before?: string) {
  const b = blocks.get(id);
  if (!b) {
    blocks.set(id, { home, seq: seqN++, before });
    dirty = true;
  } else if (b.home !== home || b.before !== before) {
    b.home = home;
    b.before = before;
    dirty = true;
  }
}

const baseOf = (inst: string) => inst.split('#')[0];

/** Every panel's instance ids in order, from the saved layout plus the default (home panel, page order) for the rest. */
function effectiveAll(layout: BlockLayout | null): Record<string, string[]> {
  const hidden = new Set(layout?.hidden ?? []);
  const clones = layout?.clones ?? {};
  const valid = (inst: string) => {
    const b = baseOf(inst);
    if (!blocks.has(b)) return false;
    return inst.includes('#') ? clones[inst] === b : !hidden.has(inst);
  };
  const out: Record<string, string[]> = {};
  const placed = new Set<string>();
  for (const [p, list] of Object.entries(layout?.panels ?? {})) {
    out[p] = list.filter((x) => valid(x) && !placed.has(x));
    out[p].forEach((x) => placed.add(x));
  }
  const defaults = [...blocks.entries()].sort((a, b) => a[1].seq - b[1].seq);
  // An object the saved layout does not know yet (a new one) goes right after the object that comes before it in page order, if that sits in the same panel; else at the end.
  let before: string | null = null;
  for (const [id, b] of defaults) {
    if (!valid(id)) continue;
    if (!placed.has(id)) {
      const list = (out[b.home] ??= []);
      const target = b.before ? list.indexOf(b.before) : -1;
      const at = before ? list.indexOf(before) : -1;
      if (target >= 0) list.splice(target, 0, id);
      else if (at >= 0) list.splice(at + 1, 0, id);
      else list.push(id);
    }
    before = id;
  }
  for (const p of hosts.keys()) out[p] ??= [];
  return out;
}
const panelOf = (all: Record<string, string[]>, inst: string): string | null => {
  for (const [p, l] of Object.entries(all)) if (l.includes(inst)) return p;
  return null;
};

// ---- editing state: selection and clipboard ----
let selected: string | null = null;
/** Boxes picked together (Ctrl/Shift+click, or a click on a grouped box picks its whole group). */
let picked: string[] = [];
let dragIds: string[] = [];
let menuAt: { x: number; y: number } | null = null;
const layoutNow = () => getBlockLayout();
let clip: string | null = null;
const selSubs = new Set<() => void>();
const setSelected = (s: string | null) => {
  selected = s;
  picked = s ? [s] : [];
  menuAt = null;
  selSubs.forEach((f) => f());
};
const emitSel = () => selSubs.forEach((f) => f());
const useSelected = () =>
  useSyncExternalStore(
    (f) => {
      selSubs.add(f);
      return () => selSubs.delete(f);
    },
    () => `${selected}|${picked.join(',')}|${menuAt ? 1 : 0}`,
    () => `${selected}|${picked.join(',')}|${menuAt ? 1 : 0}`
  );

const isDev = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
const isEditingNow = () => isDev() && getDevValues().chkUiPanelEdit === true;
export const useBlockEditing = (): boolean => useEditing();
function useEditing(): boolean {
  const dev = useDevValues();
  return isDev() && dev.chkUiPanelEdit === true;
}

function materialize(): { layout: BlockLayout; all: Record<string, string[]> } {
  const cur = getBlockLayout();
  const all = effectiveAll(cur);
  return { layout: { panels: all, hidden: [...(cur?.hidden ?? [])], clones: { ...(cur?.clones ?? {}) }, sizes: { ...(cur?.sizes ?? {}) }, rows: 1 }, all };
}
/** Moves one box, or a picked / grouped set of boxes together (kept in their order and rows). join = the first one sits beside the box before it (in that box's row, taking at most `c` columns); else it starts a row of its own. */
function moveTo(idsIn: string[], panel: string, index: number, join = false, c?: number) {
  const { layout, all } = materialize();
  const sizes = { ...layout.sizes };
  const order = (x: string) => {
    const p = panelOf(all, x);
    return p ? `${p}|${String(all[p].indexOf(x)).padStart(6, '0')}` : '';
  };
  const ids = [...idsIn].filter((x) => panelOf(all, x)).sort((x, y) => order(x).localeCompare(order(y)));
  if (!ids.length) return;
  const mem = new Set(ids);
  const setJ = (x: string, on: boolean) => {
    const e = { ...(sizes[x] ?? {}) };
    if (on) e.j = true;
    else delete e.j;
    if (e.c === undefined && e.h === undefined && !e.j && !e.g) delete sizes[x];
    else sizes[x] = e;
  };
  // A box that stays behind and was joined to a leaving row start takes over as the start of its row.
  for (const l of Object.values(all)) {
    for (let i = 0; i + 1 < l.length; i++) {
      if (mem.has(l[i]) && !sizes[l[i]]?.j && !mem.has(l[i + 1]) && sizes[l[i + 1]]?.j) setJ(l[i + 1], false);
    }
  }
  // The members keep the rows they had with each other; the first takes its place from the drop.
  const oldList = all[panelOf(all, ids[0]) as string];
  const wasJoined = ids.map((x, k) => k > 0 && oldList.indexOf(x) === oldList.indexOf(ids[k - 1]) + 1 && !!sizes[x]?.j);
  const panels: Record<string, string[]> = {};
  for (const [p, l] of Object.entries(all)) panels[p] = l.filter((x) => !mem.has(x));
  const target = (panels[panel] ??= []);
  target.splice(Math.max(0, Math.min(index, target.length)), 0, ...ids);
  ids.forEach((x, k) => setJ(x, k === 0 ? join : wasJoined[k]));
  if (c !== undefined) {
    const e = { ...(sizes[ids[0]] ?? {}) };
    if (c >= COLS) delete e.c;
    else e.c = c;
    if (e.c === undefined && e.h === undefined && !e.j && !e.g) delete sizes[ids[0]];
    else sizes[ids[0]] = e;
  }
  setBlockLayout({ ...layout, panels, sizes });
}
/** Picked boxes (same panel) become a group: dragging one moves them all. */
function groupPicked() {
  const { layout, all } = materialize();
  const first = picked[0];
  const panel = first ? panelOf(all, first) : null;
  const ids = picked.filter((x) => panel && all[panel].includes(x));
  if (!panel || ids.length < 2) return;
  const g = `g_${Date.now().toString(36)}`;
  const sizes = { ...layout.sizes };
  const old = new Set(ids.map((x) => sizes[x]?.g).filter(Boolean));
  for (const x of all[panel]) if (ids.includes(x) || (sizes[x]?.g && old.has(sizes[x]!.g))) sizes[x] = { ...(sizes[x] ?? {}), g };
  setBlockLayout({ ...layout, sizes });
  picked = all[panel].filter((x) => sizes[x]?.g === g);
  emitSel();
}
function ungroupPicked() {
  const { layout } = materialize();
  const gs = new Set(picked.map((x) => layout.sizes?.[x]?.g).filter(Boolean));
  if (!gs.size) return;
  const sizes = { ...layout.sizes };
  for (const [x, e] of Object.entries(sizes)) {
    if (e.g && gs.has(e.g)) {
      const n = { ...e };
      delete n.g;
      if (n.c === undefined && n.h === undefined && !n.j) delete sizes[x];
      else sizes[x] = n;
    }
  }
  setBlockLayout({ ...layout, sizes });
  emitSel();
}
/** The boxes that move together with this one: its group, else the picked boxes it belongs to, else itself. */
function movers(inst: string): string[] {
  if (picked.length > 1 && picked.includes(inst)) return picked;
  const lay = getBlockLayout();
  const g = lay?.sizes?.[inst]?.g;
  if (!g) return [inst];
  const all = effectiveAll(lay);
  const p = panelOf(all, inst);
  return p ? all[p].filter((x) => lay?.sizes?.[x]?.g === g) : [inst];
}
/** Picking: Ctrl/Shift+click adds or removes a box; a plain click on a grouped box picks its whole group. */
function pick(inst: string, add: boolean) {
  const lay = getBlockLayout();
  const g = lay?.sizes?.[inst]?.g;
  const group = g ? movers(inst).filter((x) => lay?.sizes?.[x]?.g === g) : [inst];
  if (add) {
    const has = picked.includes(inst);
    picked = has ? picked.filter((x) => !group.includes(x)) : [...new Set([...picked, ...group])];
    selected = has ? picked[picked.length - 1] ?? null : inst;
  } else {
    picked = group;
    selected = inst;
  }
  menuAt = null;
  emitSel();
}
const COLS = 12;
const GAPX = 'calc(var(--spacing) * 4)';
/** Width of n columns of a 12-column row: n columns plus the gaps between them, so any split of 12 fills the row exactly. */
const colWidth = (n: number) => `calc((100% - 11 * ${GAPX}) * ${n} / ${COLS} + ${n - 1} * ${GAPX})`;
function setSize(inst: string, patch: { c?: number; h?: number | null }) {
  const { layout } = materialize();
  const cur = { ...(layout.sizes?.[inst] ?? {}) };
  if (patch.c !== undefined) {
    if (patch.c >= COLS) delete cur.c;
    else cur.c = patch.c;
  }
  if (patch.h !== undefined) {
    if (patch.h === null) delete cur.h;
    else cur.h = patch.h;
  }
  const sizes = { ...layout.sizes };
  if (cur.c === undefined && cur.h === undefined && !cur.j && !cur.g) delete sizes[inst];
  else sizes[inst] = cur;
  setBlockLayout({ ...layout, sizes });
}
/** Sets the width (in columns) of several boxes at once, and optionally the order of some of them within a panel (they keep the places they hold). One undo step. */
export function setBlockSizes(cols: Record<string, number>, order?: { panel: string; ids: string[] }, joined: string[] = []) {
  const { layout, all } = materialize();
  const sizes = { ...layout.sizes };
  for (const [inst, c] of Object.entries(cols)) {
    const cur = { ...(sizes[inst] ?? {}) };
    if (c >= COLS) delete cur.c;
    else cur.c = c;
    if (joined.includes(inst)) cur.j = true;
    else delete cur.j;
    if (cur.c === undefined && cur.h === undefined && !cur.j && !cur.g) delete sizes[inst];
    else sizes[inst] = cur;
  }
  let panels = all;
  if (order) {
    const list = [...(all[order.panel] ?? [])];
    const spots = order.ids.map((x) => list.indexOf(x)).filter((i) => i >= 0).sort((a, b) => a - b);
    const ids = order.ids.filter((x) => list.includes(x));
    spots.forEach((at, i) => (list[at] = ids[i]));
    panels = { ...all, [order.panel]: list };
  }
  setBlockLayout({ ...layout, panels, sizes });
}
/** A panel's boxes in their current order. */
export function useBlockList(panel: string): string[] {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const layout = useBlockLayout();
  return effectiveAll(layout)[panel] ?? [];
}
/** The element a panel's boxes are drawn into (null until the panel is on the page). */
export const blockHost = (panel: string): HTMLElement | null => hosts.get(panel) ?? null;
export function deleteBlock(inst: string) {
  const { layout, all } = materialize();
  const panels: Record<string, string[]> = {};
  for (const [p, l] of Object.entries(all)) panels[p] = l.filter((x) => x !== inst);
  const clones = { ...layout.clones };
  const hidden = [...layout.hidden];
  if (inst.includes('#')) delete clones[inst];
  else if (!hidden.includes(inst)) hidden.push(inst);
  const sizes = { ...layout.sizes };
  const pl = panelOf(all, inst);
  const nx = pl ? all[pl][all[pl].indexOf(inst) + 1] : undefined;
  if (nx && !sizes[inst]?.j && sizes[nx]?.j) {
    const e = { ...sizes[nx] };
    delete e.j;
    if (e.c === undefined && e.h === undefined && !e.g) delete sizes[nx];
    else sizes[nx] = e;
  }
  delete sizes[inst];
  setBlockLayout({ panels, hidden, clones, sizes, rows: 1 });
  if (selected === inst) setSelected(null);
}
export function copyBlock(inst: string | null) {
  if (inst) clip = baseOf(inst);
}
export function pasteBlock() {
  if (!clip || !blocks.has(clip)) return;
  const { layout, all } = materialize();
  const id = `${clip}#${Date.now().toString(36)}`;
  const at = selected ? panelOf(all, selected) : null;
  const panel = at ?? blocks.get(clip)!.home;
  const list = [...(all[panel] ?? [])];
  const pos = selected && at ? list.indexOf(selected) + 1 : list.length;
  list.splice(pos, 0, id);
  setBlockLayout({ ...layout, panels: { ...all, [panel]: list }, clones: { ...layout.clones, [id]: clip }, sizes: { ...layout.sizes, ...(layout.sizes?.[clip] ? { [id]: layout.sizes[clip] } : {}) } });
  setSelected(id);
}

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (!isEditingNow()) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'c' || e.key === 'C') && selected) {
      copyBlock(selected);
      e.preventDefault();
    } else if (mod && (e.key === 'v' || e.key === 'V') && clip) {
      pasteBlock();
      e.preventDefault();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
      deleteBlock(selected);
      e.preventDefault();
    } else if (mod && (e.key === 'g' || e.key === 'G')) {
      e.preventDefault();
      if (e.shiftKey) ungroupPicked();
      else groupPicked();
    } else if (e.key === 'Escape' && selected) setSelected(null);
  });
  window.addEventListener('pointerdown', (e) => {
    if (menuAt && !(e.target as HTMLElement | null)?.closest?.('[data-boxmenu]')) {
      menuAt = null;
      emitSel();
    }
  }, true);
}

/** Where a panel's objects go. */
export function BlockHost({ panel, className = '' }: { panel: string; className?: string }) {
  const editing = useEditing();
  const ref = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    hosts.set(panel, el);
    bump();
    return () => {
      if (hosts.get(panel) === el) hosts.delete(panel);
      bump();
    };
  }, [panel]);
  const sortedEls = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(':scope > [data-block-id]') ?? []).sort((a, b) => Number(a.style.order) - Number(b.style.order));
  // Where a drop lands: beside the box it is dropped on the right half of (if its row has room), else on a row of its own right under that row, or
  // above the row it is dropped on the left half of. Never into the middle of a row, so a box can always be put under another.
  const dropAt = (x: number, y: number, inst: string): { index: number; join: boolean; c?: number } => {
    const skip = dragIds.length ? dragIds : [inst];
    const els = sortedEls().filter((el) => !skip.includes(el.dataset.blockId ?? ''));
    let i = 0;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (y > r.bottom || (y >= r.top && x > r.left + r.width / 2)) i++;
    }
    const prev = els[i - 1];
    if (prev) {
      const r = prev.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom && x > r.left + r.width / 2) {
        const [rs, re] = rowRange(els, i - 1);
        let used = 0;
        for (let k = rs; k <= re; k++) used += Number(els[k].dataset.cols) || COLS;
        const mine = layoutNow()?.sizes?.[inst]?.c ?? COLS;
        const room = COLS - used;
        if (room >= 2) return { index: re + 1, join: true, c: Math.min(mine, room) };
        return { index: re + 1, join: false };
      }
    }
    // Left half of a box that sits inside a row: the new row goes above that row.
    const next = els[i];
    if (next) {
      const [rs] = rowRange(els, i);
      return { index: rs, join: false };
    }
    return { index: els.length, join: false };
  };
  return (
    <div
      ref={ref}
      data-block-host={panel}
      style={{ columnGap: GAPX, marginBottom: `calc(-1 * ${GAPX})` }}
      className={`relative flex flex-row flex-wrap items-start content-start ${editing ? 'min-h-[2.5rem] outline outline-1 outline-dashed outline-[#C48A3F]/60 rounded-md' : ''} ${className}`}
      onDragOver={(e) => {
        if (!editing) return;
        e.preventDefault();
        const d = dropAt(e.clientX, e.clientY, dragIds[0] ?? '');
        const host = ref.current!.getBoundingClientRect();
        const a = sortedEls().filter((el) => !dragIds.includes(el.dataset.blockId ?? ''));
        if (d.join && a[d.index - 1]) {
          const r = a[d.index - 1].getBoundingClientRect();
          setMark({ left: r.right - host.left + 2, top: r.top - host.top, width: 4, height: r.height });
        } else if (d.index >= a.length) {
          const bottom = a.length ? Math.max(...a.map((el) => el.getBoundingClientRect().bottom)) : host.top;
          setMark({ left: 0, top: bottom - host.top + 2, width: host.width, height: 4 });
        } else {
          const r = a[d.index].getBoundingClientRect();
          setMark({ left: 0, top: r.top - host.top - 4, width: host.width, height: 4 });
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMark(null);
      }}
      onDrop={(e) => {
        if (!editing) return;
        e.preventDefault();
        e.stopPropagation();
        const inst = e.dataTransfer.getData('text/plain');
        const d = dropAt(e.clientX, e.clientY, inst);
        setMark(null);
        const ids = dragIds.length && dragIds.includes(inst) ? dragIds : [inst];
        dragIds = [];
        if (inst && inst.length < 200) moveTo(ids, panel, d.index, d.join, d.c);
      }}
      onClick={(e) => {
        if (editing && e.target === e.currentTarget) setSelected(null);
      }}
      onDragEnd={() => {
        dragIds = [];
        setMark(null);
      }}
    >
      {editing && mark !== null && ref.current && <div className="absolute rounded bg-[#C82828] pointer-events-none z-30" style={mark} />}
    </div>
  );
}

/** The first and last index (in order) of the row that holds box i: a row starts at a box that is not joined and takes the joined boxes after it. */
function rowRange(els: HTMLElement[], i: number): [number, number] {
  let a = Math.max(0, i);
  while (a > 0 && els[a]?.dataset.join) a--;
  let b = Math.max(0, i);
  while (b + 1 < els.length && els[b + 1].dataset.join) b++;
  return [a, b];
}

function Wrap({ inst, order, autoC, autoJoin, children }: { inst: string; order: number; autoC?: number; autoJoin?: boolean; children: ReactNode }) {
  const editing = useEditing();
  useSelected();
  const sel = picked.includes(inst);
  const multi = picked.length > 1;
  const layout = useBlockLayout();
  const grouped = !!layout?.sizes?.[inst]?.g;
  const ref = useRef<HTMLDivElement>(null);
  const size = layout?.sizes?.[inst];
  const cols = autoC ?? size?.c ?? COLS;
  const joined = autoJoin ?? !!size?.j;
  // Unsized boxes take the whole row; sized ones are a number of the row's 12 columns wide, so they always line up.
  const style: React.CSSProperties = { order: order * 2, width: cols >= COLS ? '100%' : colWidth(cols), maxWidth: '100%', minWidth: 0, marginBottom: GAPX, ...(size?.h ? { minHeight: size.h } : {}) };
  // A box that is not joined to the one before it starts a new row: a full-width zero-height spacer before it forces the break (rows are spaced by each box's bottom margin, so the spacer adds no gap).
  const spacer = joined ? null : <div aria-hidden style={{ order: order * 2 - 1, flexBasis: '100%', height: 0 }} />;
  if (!editing) return <>{spacer}<div ref={ref} data-block-id={inst} data-cols={cols} data-join={joined ? '1' : undefined} style={style}>{children}</div></>;
  const drag = (kind: 'w' | 'h') => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setSelected(inst);
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      if (kind === 'w') {
        const hr = host.getBoundingClientRect();
        const g = parseFloat(getComputedStyle(host).columnGap) || 0;
        const u = (hr.width + g) / COLS;
        // Never wider than the room left in its row.
        const els = Array.from(host.querySelectorAll<HTMLElement>(':scope > [data-block-id]')).sort((a, b) => Number(a.style.order) - Number(b.style.order));
        const me = els.indexOf(el);
        const [rs, re] = rowRange(els, me);
        let others = 0;
        for (let i = rs; i <= re; i++) if (i !== me) others += Number(els[i].dataset.cols) || COLS;
        setSize(inst, { c: Math.max(1, Math.min(COLS - others, Math.round((ev.clientX - r.left + g) / u))) });
      } else setSize(inst, { h: Math.max(24, Math.round((ev.clientY - r.top) / 8) * 8) });
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  return (
    <>
    {spacer}
    <div ref={ref} data-block-id={inst} data-cols={cols} data-join={joined ? '1' : undefined} style={style} className={`relative rounded-md ${sel ? 'outline outline-2 outline-[#C82828]' : 'outline outline-1 outline-dashed outline-[#F5F0E1]/30 hover:outline-[#C48A3F]'}`}>
      {children}
      <div
        data-no-apptext
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', inst);
          if (!picked.includes(inst)) pick(inst, false);
          dragIds = movers(inst);
          e.dataTransfer.effectAllowed = 'move';
          if (ref.current) e.dataTransfer.setDragImage(ref.current, 10, 10);
        }}
        onClick={(e) => {
          e.stopPropagation();
          pick(inst, e.ctrlKey || e.metaKey || e.shiftKey);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!picked.includes(inst)) pick(inst, false);
          menuAt = { x: e.clientX, y: e.clientY };
          emitSel();
        }}
        title="Drag to move or reorder (boxes line up in rows of 12 columns). Click to select, Ctrl/Shift+click picks several, Ctrl+G groups them (right-click for the menu). Ctrl+C / Ctrl+V copies, Delete removes. Drag the right edge for width, the bottom edge for height."
        className="absolute inset-0 z-20 cursor-grab bg-transparent"
      />
      <div data-no-apptext onPointerDown={drag('w')} onDoubleClick={() => setSize(inst, { c: COLS })} title={`Width: ${cols} of ${COLS} columns (double-click: full row)`} className="absolute top-0 -right-1 bottom-0 w-2 z-30 cursor-ew-resize bg-[#C48A3F]/50 hover:bg-[#C82828]" style={{ touchAction: 'none' }} />
      <div data-no-apptext onPointerDown={drag('h')} onDoubleClick={() => setSize(inst, { h: null })} title="Height (double-click: automatic)" className="absolute left-0 right-0 -bottom-1 h-2 z-30 cursor-ns-resize bg-[#C48A3F]/50 hover:bg-[#C82828]" style={{ touchAction: 'none' }} />
      {grouped && <div data-no-apptext className="absolute -top-3 left-1 z-30 px-1 rounded bg-[#C48A3F] text-[#1C1C1C] text-[9px] font-bold pointer-events-none">group</div>}
      {sel && menuAt && picked[picked.length - 1] === inst && createPortal(
        <div data-boxmenu data-no-apptext style={{ position: 'fixed', left: menuAt.x, top: menuAt.y, zIndex: 100000 }} className="rounded-md bg-[#1C1C1C] border border-[#F5F0E1]/40 text-[#F5F0E1] text-xs shadow-lg py-1 min-w-[10rem]">
          {multi && <button type="button" className="block w-full text-left px-3 py-1 hover:bg-[#C82828]" onClick={() => { groupPicked(); menuAt = null; emitSel(); }}>Group (Ctrl+G)</button>}
          {picked.some((x) => layout?.sizes?.[x]?.g) && <button type="button" className="block w-full text-left px-3 py-1 hover:bg-[#C82828]" onClick={() => { ungroupPicked(); menuAt = null; emitSel(); }}>Ungroup (Ctrl+Shift+G)</button>}
          <button type="button" className="block w-full text-left px-3 py-1 hover:bg-[#C82828]" onClick={() => { copyBlock(inst); pasteBlock(); }}>Duplicate</button>
          <button type="button" className="block w-full text-left px-3 py-1 hover:bg-[#C82828]" onClick={() => { menuAt = null; deleteBlock(inst); }}>Delete</button>
        </div>,
        document.body
      )}
      {sel && (
        <div className="absolute -top-3 right-1 z-30 flex gap-1" data-no-apptext>
          <button type="button" className="px-1.5 py-0.5 rounded bg-[#F5F0E1] text-[#1C1C1C] text-[10px] font-bold" onClick={() => { copyBlock(inst); pasteBlock(); }} title="Duplicate">
            Copy
          </button>
          <button type="button" className="px-1.5 py-0.5 rounded bg-[#C82828] text-[#F5F0E1] text-[10px] font-bold" onClick={() => deleteBlock(inst)} title="Delete this object">
            Delete
          </button>
        </div>
      )}
    </div>
    </>
  );
}

/** One movable object. `home` = the panel it starts in. `off` draws it inline (for places outside the startup panels). */
export function Blk({ id, home, off, auto, before, children }: { id: string; home: string; off?: boolean; before?: string; auto?: { group: string[]; c: number; rank: number; join?: boolean } | null; children: ReactNode }) {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const layout = useBlockLayout();
  if (!off) register(id, home, before);
  useLayoutEffect(() => {
    if (dirty) {
      dirty = false;
      bump();
    }
  });
  if (off) return <>{children}</>;
  if (children === false || children === null || children === undefined) return null;
  const all = effectiveAll(layout);
  const insts = [id, ...Object.entries(layout?.clones ?? {}).filter(([, b]) => b === id).map(([c]) => c)];
  const out: ReactNode[] = [];
  for (const inst of insts) {
    const panel = panelOf(all, inst);
    if (!panel) continue; // deleted
    const target = hosts.get(panel);
    if (!target) {
      if (inst === id) out.push(<div key={inst}>{children}</div>); // its panel is not on this page: draw in place
      continue;
    }
    // An automatic arrangement (width, and which of the group's places the box takes) set by the box's owner.
    const auto_ = auto && !inst.includes('#') ? auto : null;
    let ord = all[panel].indexOf(inst);
    if (auto_) {
      const slots = auto_.group.map((g) => all[panel].indexOf(g)).filter((i) => i >= 0).sort((x, y) => x - y);
      ord = slots[auto_.rank] ?? ord;
    }
    out.push(createPortal(<Wrap inst={inst} order={ord} autoC={auto_?.c} autoJoin={auto_ ? !!auto_.join : undefined}>{children}</Wrap>, target, inst));
  }
  return <>{out}</>;
}
