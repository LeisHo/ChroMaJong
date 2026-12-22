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
let clip: string | null = null;
const selSubs = new Set<() => void>();
const setSelected = (s: string | null) => {
  selected = s;
  selSubs.forEach((f) => f());
};
const useSelected = () =>
  useSyncExternalStore(
    (f) => {
      selSubs.add(f);
      return () => selSubs.delete(f);
    },
    () => selected,
    () => selected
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
  return { layout: { panels: all, hidden: [...(cur?.hidden ?? [])], clones: { ...(cur?.clones ?? {}) }, sizes: { ...(cur?.sizes ?? {}) } }, all };
}
function moveTo(inst: string, panel: string, index: number) {
  const { layout, all } = materialize();
  const panels: Record<string, string[]> = {};
  for (const [p, l] of Object.entries(all)) panels[p] = l.filter((x) => x !== inst);
  const target = (panels[panel] ??= []);
  target.splice(Math.max(0, Math.min(index, target.length)), 0, inst);
  setBlockLayout({ ...layout, panels });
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
  if (cur.c === undefined && cur.h === undefined) delete sizes[inst];
  else sizes[inst] = cur;
  setBlockLayout({ ...layout, sizes });
}
/** Sets the width (in columns) of several boxes at once, and optionally the order of some of them within a panel (they keep the places they hold). One undo step. */
export function setBlockSizes(cols: Record<string, number>, order?: { panel: string; ids: string[] }) {
  const { layout, all } = materialize();
  const sizes = { ...layout.sizes };
  for (const [inst, c] of Object.entries(cols)) {
    const cur = { ...(sizes[inst] ?? {}) };
    if (c >= COLS) delete cur.c;
    else cur.c = c;
    if (cur.c === undefined && cur.h === undefined) delete sizes[inst];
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
  delete sizes[inst];
  setBlockLayout({ panels, hidden, clones, sizes });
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
    } else if (e.key === 'Escape' && selected) setSelected(null);
  });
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
  // Where a drop lands in the flow: after every box that is above the pointer, or on the pointer's row and to its left.
  const indexAt = (x: number, y: number): number => {
    let i = 0;
    for (const el of sortedEls()) {
      const r = el.getBoundingClientRect();
      if (y > r.bottom || (y >= r.top && x > r.left + r.width / 2)) i++;
    }
    return i;
  };
  // The drop marker: a bar at the edge the box would land against (a vertical bar beside boxes that share a row).
  const markBox = (i: number): { left: number; top: number; width: number; height: number } => {
    const els = sortedEls();
    const host = ref.current!.getBoundingClientRect();
    if (!els.length) return { left: 0, top: 0, width: host.width, height: 4 };
    if (i >= els.length) {
      const r = els[els.length - 1].getBoundingClientRect();
      return r.width < host.width * 0.9 && host.right - r.right > 40 ? { left: r.right - host.left + 2, top: r.top - host.top, width: 4, height: r.height } : { left: 0, top: r.bottom - host.top + 2, width: host.width, height: 4 };
    }
    const r = els[i].getBoundingClientRect();
    return r.width < host.width * 0.9 ? { left: r.left - host.left - 4, top: r.top - host.top, width: 4, height: r.height } : { left: 0, top: r.top - host.top - 4, width: host.width, height: 4 };
  };
  return (
    <div
      ref={ref}
      data-block-host={panel}
      style={{ gap: GAPX }}
      className={`relative flex flex-row flex-wrap items-start content-start ${editing ? 'min-h-[2.5rem] outline outline-1 outline-dashed outline-[#C48A3F]/60 rounded-md' : ''} ${className}`}
      onDragOver={(e) => {
        if (!editing) return;
        e.preventDefault();
        setMark(markBox(indexAt(e.clientX, e.clientY)));
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMark(null);
      }}
      onDrop={(e) => {
        if (!editing) return;
        e.preventDefault();
        e.stopPropagation();
        const inst = e.dataTransfer.getData('text/plain');
        const idx = indexAt(e.clientX, e.clientY);
        setMark(null);
        if (inst && inst.length < 200) moveTo(inst, panel, idx);
      }}
      onClick={(e) => {
        if (editing && e.target === e.currentTarget) setSelected(null);
      }}
    >
      {editing && mark !== null && ref.current && <div className="absolute rounded bg-[#C82828] pointer-events-none z-30" style={mark} />}
    </div>
  );
}

function Wrap({ inst, order, autoC, children }: { inst: string; order: number; autoC?: number; children: ReactNode }) {
  const editing = useEditing();
  const sel = useSelected() === inst;
  const layout = useBlockLayout();
  const ref = useRef<HTMLDivElement>(null);
  const size = layout?.sizes?.[inst];
  const cols = autoC ?? size?.c ?? COLS;
  // Unsized boxes take the whole row; sized ones are a number of the row's 12 columns wide, so they always line up.
  const style: React.CSSProperties = { order, width: cols >= COLS ? '100%' : colWidth(cols), maxWidth: '100%', minWidth: 0, ...(size?.h ? { minHeight: size.h } : {}) };
  if (!editing) return <div ref={ref} data-block-id={inst} style={style}>{children}</div>;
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
        setSize(inst, { c: Math.max(1, Math.min(COLS, Math.round((ev.clientX - r.left + g) / u))) });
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
    <div ref={ref} data-block-id={inst} style={style} className={`relative rounded-md ${sel ? 'outline outline-2 outline-[#C82828]' : 'outline outline-1 outline-dashed outline-[#F5F0E1]/30 hover:outline-[#C48A3F]'}`}>
      {children}
      <div
        data-no-apptext
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', inst);
          e.dataTransfer.effectAllowed = 'move';
          if (ref.current) e.dataTransfer.setDragImage(ref.current, 10, 10);
          setSelected(inst);
        }}
        onClick={(e) => {
          e.stopPropagation();
          setSelected(inst);
        }}
        title="Drag to move or reorder (boxes line up in rows of 12 columns). Click to select: Ctrl+C / Ctrl+V copies, Delete removes. Drag the right edge for width, the bottom edge for height."
        className="absolute inset-0 z-20 cursor-grab bg-transparent"
      />
      <div data-no-apptext onPointerDown={drag('w')} onDoubleClick={() => setSize(inst, { c: COLS })} title={`Width: ${cols} of ${COLS} columns (double-click: full row)`} className="absolute top-0 -right-1 bottom-0 w-2 z-30 cursor-ew-resize bg-[#C48A3F]/50 hover:bg-[#C82828]" style={{ touchAction: 'none' }} />
      <div data-no-apptext onPointerDown={drag('h')} onDoubleClick={() => setSize(inst, { h: null })} title="Height (double-click: automatic)" className="absolute left-0 right-0 -bottom-1 h-2 z-30 cursor-ns-resize bg-[#C48A3F]/50 hover:bg-[#C82828]" style={{ touchAction: 'none' }} />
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
  );
}

/** One movable object. `home` = the panel it starts in. `off` draws it inline (for places outside the startup panels). */
export function Blk({ id, home, off, auto, before, children }: { id: string; home: string; off?: boolean; before?: string; auto?: { group: string[]; c: number; rank: number } | null; children: ReactNode }) {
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
    out.push(createPortal(<Wrap inst={inst} order={ord} autoC={auto_?.c}>{children}</Wrap>, target, inst));
  }
  return <>{out}</>;
}
