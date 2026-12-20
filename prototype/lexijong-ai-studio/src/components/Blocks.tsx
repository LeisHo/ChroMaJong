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
const blocks = new Map<string, { home: string; seq: number }>();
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

function register(id: string, home: string) {
  const b = blocks.get(id);
  if (!b) {
    blocks.set(id, { home, seq: seqN++ });
    dirty = true;
  } else if (b.home !== home) {
    b.home = home;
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
  for (const [id, b] of defaults) {
    if (placed.has(id) || !valid(id)) continue;
    (out[b.home] ??= []).push(id);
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
function useEditing(): boolean {
  const dev = useDevValues();
  return isDev() && dev.chkUiPanelEdit === true;
}

function materialize(): { layout: BlockLayout; all: Record<string, string[]> } {
  const cur = getBlockLayout();
  const all = effectiveAll(cur);
  return { layout: { panels: all, hidden: [...(cur?.hidden ?? [])], clones: { ...(cur?.clones ?? {}) } }, all };
}
function moveTo(inst: string, panel: string, index: number) {
  const { layout, all } = materialize();
  const panels: Record<string, string[]> = {};
  for (const [p, l] of Object.entries(all)) panels[p] = l.filter((x) => x !== inst);
  const target = (panels[panel] ??= []);
  target.splice(Math.max(0, Math.min(index, target.length)), 0, inst);
  setBlockLayout({ ...layout, panels });
}
export function deleteBlock(inst: string) {
  const { layout, all } = materialize();
  const panels: Record<string, string[]> = {};
  for (const [p, l] of Object.entries(all)) panels[p] = l.filter((x) => x !== inst);
  const clones = { ...layout.clones };
  const hidden = [...layout.hidden];
  if (inst.includes('#')) delete clones[inst];
  else if (!hidden.includes(inst)) hidden.push(inst);
  setBlockLayout({ panels, hidden, clones });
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
  setBlockLayout({ ...layout, panels: { ...all, [panel]: list }, clones: { ...layout.clones, [id]: clip } });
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
  const [mark, setMark] = useState<number | null>(null);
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
  const indexAt = (y: number): number => {
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>(':scope > [data-block-id]') ?? []).sort((a, b) => Number(a.style.order) - Number(b.style.order));
    let i = 0;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (y > r.top + r.height / 2) i++;
    }
    return i;
  };
  const markTop = (i: number): number => {
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>(':scope > [data-block-id]') ?? []).sort((a, b) => Number(a.style.order) - Number(b.style.order));
    const host = ref.current!.getBoundingClientRect();
    if (!els.length) return 0;
    if (i >= els.length) return els[els.length - 1].getBoundingClientRect().bottom - host.top + 2;
    return els[i].getBoundingClientRect().top - host.top - 2;
  };
  return (
    <div
      ref={ref}
      data-block-host={panel}
      className={`relative flex flex-col gap-4 ${editing ? 'min-h-[2.5rem] outline outline-1 outline-dashed outline-[#C48A3F]/60 rounded-md' : ''} ${className}`}
      onDragOver={(e) => {
        if (!editing) return;
        e.preventDefault();
        setMark(indexAt(e.clientY));
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMark(null);
      }}
      onDrop={(e) => {
        if (!editing) return;
        e.preventDefault();
        e.stopPropagation();
        const inst = e.dataTransfer.getData('text/plain');
        const idx = indexAt(e.clientY);
        setMark(null);
        if (inst && inst.length < 200) moveTo(inst, panel, idx);
      }}
      onClick={(e) => {
        if (editing && e.target === e.currentTarget) setSelected(null);
      }}
    >
      {editing && mark !== null && ref.current && <div className="absolute left-0 right-0 h-1 rounded bg-[#C82828] pointer-events-none z-30" style={{ top: markTop(mark) }} />}
    </div>
  );
}

function Wrap({ inst, order, children }: { inst: string; order: number; children: ReactNode }) {
  const editing = useEditing();
  const sel = useSelected() === inst;
  const ref = useRef<HTMLDivElement>(null);
  if (!editing) return <div data-block-id={inst} style={{ order }}>{children}</div>;
  return (
    <div ref={ref} data-block-id={inst} style={{ order }} className={`relative rounded-md ${sel ? 'outline outline-2 outline-[#C82828]' : 'outline outline-1 outline-dashed outline-[#F5F0E1]/30 hover:outline-[#C48A3F]'}`}>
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
        title="Drag to move or reorder. Click to select: Ctrl+C / Ctrl+V copies, Delete removes."
        className="absolute inset-0 z-20 cursor-grab bg-transparent"
      />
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
export function Blk({ id, home, off, children }: { id: string; home: string; off?: boolean; children: ReactNode }) {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const layout = useBlockLayout();
  if (!off) register(id, home);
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
    out.push(createPortal(<Wrap inst={inst} order={all[panel].indexOf(inst)}>{children}</Wrap>, target, inst));
  }
  return <>{out}</>;
}
