import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

/**
 * Dev-only annotation mode: Leis marks up the page with boxes, dots and arrows that each carry a comment, then asks Claude to read and apply them.
 *  - Stored per page (startup / game / sketcher) in localStorage key "chromajong.annotations", which the saves sync uploads to GitHub with everything else.
 *  - Positions are page coordinates, so annotations scroll with the page.
 *  - Claude may set `reply` on an annotation (shown under the comment) when it could not fully resolve it, and removes annotations it has applied.
 *  - Nothing renders outside dev mode.
 */
export type AnnoType = 'box' | 'dot' | 'arrow';
export interface Anno {
  id: string;
  type: AnnoType;
  x: number;
  y: number;
  /** box: size. arrow: vector from (x,y) to the tip. dot: unused. */
  w: number;
  h: number;
  /** label position (page coordinates) */
  lx: number;
  ly: number;
  color: string;
  textColor: string;
  text: string;
  /** Written by Claude when the annotation was not fully resolved (a compromise or a decision is needed). */
  reply?: string;
  /** What it points at and the page state, captured once when the annotation is made or moved (older annotations have none). */
  ctx?: AnnoCtx;
}
export interface AnnoCtx {
  at: string;
  target?: {
    label: string;
    tag: string;
    role?: string;
    type?: string;
    value?: string;
    /** Readable chain of the panels and sections around it, outermost first. */
    path: string[];
    selector: string;
    rect: { x: number; y: number; w: number; h: number };
    /** What else lies under the same point (front to back). */
    under: string[];
  };
  state: {
    page: string;
    hash: string;
    scroll: { x: number; y: number };
    howtoScroll?: number;
    window: { w: number; h: number; dpr: number };
    /** Headings visible in the window: which panels and sections are open. */
    visibleHeadings: string[];
    dialogs: string[];
    /** Selected tabs, pressed toggles and the like. */
    active: string[];
    /** Selections kept in the page's saved state (deck, hand type, tile...). */
    selections: Record<string, string | number | boolean>;
  };
  /** Panels that publish their own selection (data-anno-name / data-anno-sel): which tile, shape, fill... is picked in them. */
  panels?: Array<Record<string, unknown>>;
  /** In a game: a compact snapshot of that moment ("Copy game state" has the full one). */
  game?: unknown;
}
type Store = { v: 1; pages: Record<string, Anno[]> };

export const ANNO_KEY = 'chromajong.annotations';
const DEFAULT_COLOR = '#C82828';
const DEFAULT_TEXT = '#1C1C1C';

const isDevMode = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
export const currentPage = (): string => {
  if (window.location.hash === '#sketcher') return 'sketcher';
  if (window.location.hash === '#sketchpad') return 'sketchpad';
  if (window.location.hash === '#visualizer') return 'visualizer';
  // The How to play panel has its own annotations: they show while it is open and hide when it closes.
  if (document.querySelector('[data-howto-modal]')) return 'howto';
  return document.querySelector('[data-copy-state-btn]') ? 'game' : 'startup';
};

/** Hand visualizer annotations that were saved under "startup" before that page had its own list: moved over when read. */
const VIZ_IDS = new Set(['aosjpawj', 'ask9z1qp', 'ak9pabmo', 'ayn3dxua', 'avu4qkmc', 'a10996kh', 'abi72ydm']);
function readStore(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(ANNO_KEY) ?? '') as Store;
    if (s && typeof s === 'object' && s.pages) {
      const st = s.pages.startup;
      if (st && st.some((a) => VIZ_IDS.has(a.id))) {
        s.pages.visualizer = [...(s.pages.visualizer ?? []), ...st.filter((a) => VIZ_IDS.has(a.id) && !(s.pages.visualizer ?? []).some((b) => b.id === a.id))];
        const rest = st.filter((a) => !VIZ_IDS.has(a.id));
        if (rest.length) s.pages.startup = rest;
        else delete s.pages.startup;
      }
      return s;
    }
  } catch {
    /* none yet */
  }
  return { v: 1, pages: {} };
}

// ---- tiny shared store (mode, tool, colors, selection) ----
interface UI {
  on: boolean;
  tool: AnnoType | null;
  color: string;
  textColor: string;
  selected: string | null;
  page: string;
  list: Anno[];
}
let ui: UI = { on: false, tool: null, color: DEFAULT_COLOR, textColor: DEFAULT_TEXT, selected: null, page: 'startup', list: [] };
/** Annotation mode is on (used by the edit-mode click guard). */
export const annotationModeOn = (): boolean => ui.on;
const listeners = new Set<() => void>();
const setUI = (p: Partial<UI>) => {
  ui = { ...ui, ...p };
  listeners.forEach((l) => l());
};
const useUI = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ui,
    () => ui
  );

let saveTimer: ReturnType<typeof setTimeout> | undefined;
const writePage = (page: string, list: Anno[]) => {
  const s = readStore();
  if (list.length) s.pages[page] = list;
  else delete s.pages[page];
  localStorage.setItem(ANNO_KEY, JSON.stringify(s));
};
function persist() {
  clearTimeout(saveTimer);
  const page = ui.page;
  const list = ui.list;
  saveTimer = setTimeout(() => writePage(page, list), 250);
}
const setList = (list: Anno[]) => {
  setUI({ list });
  persist();
};
const patch = (id: string, p: Partial<Anno>) => setList(ui.list.map((a) => (a.id === id ? { ...a, ...p } : a)));
const remove = (id: string) => {
  setList(ui.list.filter((a) => a.id !== id));
  if (ui.selected === id) setUI({ selected: null });
};
const newId = () => 'a' + Math.random().toString(36).slice(2, 9);


// ---- context capture: what the arrow points at and what the page looked like, taken once when an annotation is made or moved ----
const clip = (t: string | null | undefined, n = 60): string => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const labelOf = (el: Element): string => {
  const h = el as HTMLElement;
  const aria = el.getAttribute('aria-label') || el.getAttribute('title');
  if (aria) return clip(aria);
  const lab = (el as HTMLInputElement).labels?.[0]?.textContent || el.closest('label')?.textContent;
  if (lab) return clip(lab);
  const own = clip(h.innerText ?? el.textContent);
  if (own) return own;
  const ph = el.getAttribute('placeholder') || el.getAttribute('name') || el.id;
  if (ph) return clip(ph);
  // Nothing readable on the element itself: the text just before it, or the tile / glyph it draws.
  const prev = el.previousElementSibling as HTMLElement | null;
  if (prev && clip(prev.innerText)) return `(after "${clip(prev.innerText, 40)}")`;
  if (el.tagName === 'svg' || el.closest('svg')) {
    const host = el.closest('[aria-label], [title]');
    const t = host ? host.getAttribute('aria-label') || host.getAttribute('title') : '';
    return t ? `(drawing in "${clip(t, 40)}")` : '(drawing)';
  }
  return '';
};
const sectionName = (el: Element): string => {
  const h = el.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > [data-section-title], :scope > .uppercase, :scope > summary, :scope > legend') as HTMLElement | null;
  if (h) return clip(h.innerText, 40);
  // A collapsible group often starts with a short title row (no inputs in it).
  const first = el.firstElementChild as HTMLElement | null;
  if (first && !first.querySelector('input, select, textarea') && first.tagName !== 'INPUT') {
    const t = clip(first.innerText, 60);
    if (t && t.length <= 40 && !first.querySelector('div, p')) return t;
  }
  return '';
};
const pathOf = (el: Element): string[] => {
  const out: string[] = [];
  let cur: Element | null = el.parentElement;
  for (let i = 0; cur && cur !== document.body && i < 40; i++, cur = cur.parentElement) {
    const d = cur as HTMLElement;
    const parts: string[] = [];
    const pid = d.dataset.panelId || d.dataset.tileplace || d.dataset.pageId;
    if (pid) parts.push(`panel:${pid}`);
    if (d.dataset.howtoModal !== undefined) parts.push('How to play');
    if (d.dataset.annoName) parts.push(d.dataset.annoName);
    const al = cur.getAttribute('aria-label') || (cur.getAttribute('role') === 'dialog' ? 'dialog' : '');
    if (al) parts.push(clip(al, 40));
    const sec = sectionName(cur);
    if (sec) parts.push(sec);
    // A heading just before this block ("Hand types", "Tile look"...) names the section it sits in.
    const prev = cur.previousElementSibling as HTMLElement | null;
    if (prev && /^H[1-4]$/.test(prev.tagName)) parts.push(clip(prev.innerText, 40));
    for (const p of parts) if (out[out.length - 1] !== p) out.push(p);
  }
  return out.reverse();
};
const selectorOf = (el: Element): string => {
  const parts: string[] = [];
  let cur: Element | null = el;
  for (let i = 0; cur && cur !== document.body && i < 6; i++, cur = cur.parentElement) {
    const d = cur as HTMLElement;
    let seg = cur.tagName.toLowerCase();
    if (d.id) {
      parts.unshift(`${seg}#${d.id}`);
      break;
    }
    const dk = Object.keys(d.dataset ?? {}).find((k) => /^(panelId|tileplace|testid|tx|tsize|tgroup)/.test(k));
    if (dk) seg += `[data-${dk.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}${d.dataset[dk] ? `="${d.dataset[dk]}"` : ''}]`;
    else if (cur.parentElement) seg += `:nth-child(${Array.prototype.indexOf.call(cur.parentElement.children, cur) + 1})`;
    parts.unshift(seg);
  }
  return parts.join(' > ');
};
const scalars = (key: string): Record<string, string | number | boolean> => {
  try {
    const j = JSON.parse(localStorage.getItem(key) ?? 'null') as Record<string, unknown> | null;
    const out: Record<string, string | number | boolean> = {};
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      for (const [k, v] of Object.entries(j)) {
        if (Object.keys(out).length >= 14) break;
        if (typeof v === 'string' && v.length <= 60) out[k] = v;
        else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
};
const inView = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
};
function captureCtx(a: Anno, howtoEl: HTMLElement | null): AnnoCtx {
  const tip = a.type === 'arrow' ? { x: a.x + a.w, y: a.y + a.h } : a.type === 'box' ? { x: a.x + a.w / 2, y: a.y + a.h / 2 } : { x: a.x, y: a.y };
  let cx = tip.x - window.scrollX;
  let cy = tip.y - window.scrollY;
  if (howtoEl) {
    const r = howtoEl.getBoundingClientRect();
    cx = tip.x + r.left - howtoEl.scrollLeft;
    cy = tip.y + r.top - howtoEl.scrollTop;
  }
  const ctx: AnnoCtx = { at: new Date().toISOString(), state: { page: ui.page, hash: window.location.hash, scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) }, window: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio }, visibleHeadings: [], dialogs: [], active: [], selections: {} } };
  try {
    const stack = document.elementsFromPoint(cx, cy).filter((e) => !e.closest('[data-anno-layer]') && e !== document.documentElement && e !== document.body);
    const el = stack[0];
    if (el) {
      const h = el as HTMLElement;
      const r = el.getBoundingClientRect();
      const input = el as HTMLInputElement;
      ctx.target = {
        label: labelOf(el),
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role') || undefined,
        type: el.tagName === 'INPUT' ? `${input.type}${input.type === 'range' ? ` ${input.min}-${input.max}` : ''}` : undefined,
        value: el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' ? clip(input.type === 'checkbox' ? String(input.checked) : input.value, 40) : undefined,
        path: pathOf(el),
        selector: selectorOf(el),
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
        under: stack.slice(1, 4).map((e) => `${e.tagName.toLowerCase()}${labelOf(e) ? ` "${labelOf(e)}"` : ''}`),
      };
      void h;
    }
  } catch {
    /* capture is best effort */
  }
  try {
    const st = ctx.state;
    if (howtoEl) st.howtoScroll = Math.round(howtoEl.scrollTop);
    st.visibleHeadings = Array.from(document.querySelectorAll('h1, h2, h3, h4, [data-section-title]'))
      .filter((e) => !e.closest('[data-anno-layer]') && inView(e))
      .map((e) => clip((e as HTMLElement).innerText, 40))
      .filter(Boolean)
      .slice(0, 14);
    st.dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], [data-howto-modal]')).filter(inView).map((e) => clip(e.getAttribute('aria-label') || (e as HTMLElement).dataset.tileplace || (e as HTMLElement).innerText, 40));
    st.active = Array.from(document.querySelectorAll('[role="tab"][aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), button[data-active="true"]'))
      .filter((e) => !e.closest('[data-anno-layer]') && inView(e))
      .map((e) => clip((e as HTMLElement).innerText || e.getAttribute('aria-label') || e.getAttribute('title'), 40))
      .filter(Boolean)
      .slice(0, 14);
    const sel: Record<string, string | number | boolean> = {};
    const main = localStorage.getItem('chromajong.mainDeckId');
    if (main) sel.mainDeckId = main;
    // Only the saved state of the page the annotation is on.
    const mine = st.page === 'sketcher' ? (['mauvejaune.sketcher.workspace.v1', 'sketcher.'] as const) : st.page === 'visualizer' ? (['chromajong.handviz.v1', 'viz.'] as const) : st.page === 'sketchpad' ? (['chromajong.sketchpad.v1', 'pad.'] as const) : null;
    if (mine) for (const [kk, vv] of Object.entries(scalars(mine[0]))) if (kk !== 'version') sel[mine[1] + kk] = vv;
    st.selections = sel;
    const panels = Array.from(document.querySelectorAll<HTMLElement>('[data-anno-sel]')).filter(inView).map((e) => ({ name: e.dataset.annoName ?? '', ...(JSON.parse(e.dataset.annoSel ?? '{}') as Record<string, unknown>) }));
    if (panels.length) ctx.panels = panels;
    const snap = (window as unknown as { __annoGameSnap?: () => unknown }).__annoGameSnap;
    if (st.page === 'game' && snap) ctx.game = snap();
  } catch {
    /* capture is best effort */
  }
  return ctx;
}

let loaded = false;
/**
 * Claude's side of the pickup, shipped with the app (public/devpanel/annotations-archive.json): ids of annotations that were applied
 * (hidden from now on) and notes for ones that were not fully resolved (shown under the comment as "Claude: ...").
 */
let archive: { archived: Set<string>; replies: Record<string, string> } = { archived: new Set(), replies: {} };
let archiveAsked = false;
const applyArchive = (list: Anno[]): Anno[] =>
  list.filter((a) => !archive.archived.has(a.id)).map((a) => (archive.replies[a.id] && a.reply !== archive.replies[a.id] ? { ...a, reply: archive.replies[a.id] } : a));
/** Loads the annotations of the page being shown (startup / game / sketcher) and follows page changes. */
function usePageSync() {
  useEffect(() => {
    const load = () => {
      const page = currentPage();
      if (loaded && page === ui.page) return;
      if (loaded) {
        clearTimeout(saveTimer);
        writePage(ui.page, ui.list);
      }
      loaded = true;
      setUI({ page, list: applyArchive(readStore().pages[page] ?? []), selected: null, tool: null });
    };
    load();
    if (!archiveAsked) {
      archiveAsked = true;
      fetch('/devpanel/annotations-archive.json', { cache: 'no-store' })
        .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : null))
        .then((j: { archived?: string[]; replies?: Record<string, string> } | null) => {
          if (!j) return;
          archive = { archived: new Set(j.archived ?? []), replies: j.replies ?? {} };
          window.dispatchEvent(new Event('chroma:annotations-loaded'));
        })
        .catch(() => undefined);
    }
    const t = window.setInterval(load, 400);
    window.addEventListener('hashchange', load);
    const reload = () => {
      loaded = false;
      load();
    };
    window.addEventListener('chroma:annotations-loaded', reload);
    return () => {
      window.removeEventListener('chroma:annotations-loaded', reload);
      window.clearInterval(t);
      window.removeEventListener('hashchange', load);
    };
  }, []);
}

// ---------------------------------------------------------------- toolbar button (rendered in the dev quick buttons row)
export function AnnotationButton({ btn }: { btn: (on: boolean) => string }) {
  const s = useUI();
  usePageSync();
  const [msg, setMsg] = useState('');
  // The tool panel can be dragged by its grip; the spot is remembered.
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const p = JSON.parse(localStorage.getItem('chromajong.annotoolbar') || 'null');
      return p && typeof p.x === 'number' && typeof p.y === 'number' ? p : null;
    } catch {
      return null;
    }
  });
  if (!isDevMode()) return null;
  const startMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    const dx = e.clientX - box.left;
    const dy = e.clientY - box.top;
    let last = { x: box.left, y: box.top };
    const mv = (ev: PointerEvent) => {
      last = { x: Math.max(0, Math.min(window.innerWidth - 80, ev.clientX - dx)), y: Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy)) };
      setPos(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      try { localStorage.setItem('chromajong.annotoolbar', JSON.stringify(last)); } catch { /* ignore */ }
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  };
  const toolBtn = (t: AnnoType, label: string) => (
    <button key={t} type="button" className={btn(s.tool === t)} onClick={() => setUI({ tool: s.tool === t ? null : t, selected: null })} title={t === 'dot' ? 'Click the page to place a dot' : `Drag on the page to draw a ${t}`}>
      {label}
    </button>
  );
  const copy = async () => {
    const all = readStore().pages;
    all[s.page] = s.list;
    try {
      await navigator.clipboard.writeText(JSON.stringify(all, null, 1));
      setMsg('Copied');
    } catch {
      setMsg('Copy failed');
    }
    window.setTimeout(() => setMsg(''), 2000);
  };
  return (
    <>
      <button type="button" className={btn(s.on)} onClick={() => setUI({ on: !s.on, tool: null, selected: null })} title="Annotate the page: boxes, dots and arrows with comments for Claude">
        Annotation mode: {s.on ? 'ON' : 'OFF'}
      </button>
      {s.on && (
        <div data-no-apptext className="fixed z-[70] flex flex-wrap items-center gap-2 rounded-xl border border-[#F5F0E1] bg-[#1C1C1C]/95 px-3 py-2 shadow-xl" style={pos ? { left: pos.x, top: pos.y, maxWidth: 'calc(100vw - 2rem)' } : { left: '1rem', bottom: '4.2rem', maxWidth: 'calc(100vw - 2rem)' }}>
          <div onPointerDown={startMove} title="Drag to move this panel" className="cursor-move select-none touch-none px-1 text-[#C48A3F] text-base leading-none">⠿</div>
          {toolBtn('box', 'Box')}
          {toolBtn('dot', 'Dot')}
          {toolBtn('arrow', 'Arrow')}
          <label className="flex items-center gap-1 text-[11px] text-[#F5F0E1]">
            Shape
            <input type="color" value={s.color} onChange={(e) => { setUI({ color: e.target.value }); if (s.selected) patch(s.selected, { color: e.target.value }); }} />
          </label>
          <label className="flex items-center gap-1 text-[11px] text-[#F5F0E1]">
            Text
            <input type="color" value={s.textColor} onChange={(e) => { setUI({ textColor: e.target.value }); if (s.selected) patch(s.selected, { textColor: e.target.value }); }} />
          </label>
          <span className="text-[11px] text-[#F5F0E1]">
            {s.list.length} on this page ({s.page})
          </span>
          <button type="button" className={btn(false)} onClick={copy} title="Copy every annotation as JSON (to paste to Claude)">
            {msg || 'Copy notes'}
          </button>
          {s.list.length > 0 && (
            <button type="button" className={btn(false)} onClick={() => { if (window.confirm('Delete all annotations on this page?')) setList([]); }}>
              Clear page
            </button>
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the page layer (portal into body)
type Drag =
  | { kind: 'draw'; type: AnnoType; sx: number; sy: number; cx: number; cy: number }
  | { kind: 'move'; id: string; px: number; py: number }
  | { kind: 'label'; id: string; px: number; py: number }
  | { kind: 'resize'; id: string; px: number; py: number };

export function AnnotationLayer() {
  const s = useUI();
  usePageSync();
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setD = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const [focusId, setFocusId] = useState<string | null>(null);

  // Keyboard: Esc leaves the tool, Delete removes the selected annotation (not while typing).
  useEffect(() => {
    if (!s.on) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT');
      if (e.key === 'Escape') setUI({ tool: null, selected: null });
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && ui.selected) remove(ui.selected);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s.on]);

  if (!isDevMode()) return null;
  // How to play: its annotations live inside the panel's scrolling content (coordinates measured from the top left of that content), so they scroll with it.
  const fixedPage = s.page === 'howto';
  const howtoEl = fixedPage ? (document.querySelector('[data-howto-scroll]') as HTMLElement | null) : null;
  const pg = (e: { clientX: number; clientY: number }) => {
    if (howtoEl) {
      const r = howtoEl.getBoundingClientRect();
      return { x: e.clientX - r.left + howtoEl.scrollLeft, y: e.clientY - r.top + howtoEl.scrollTop };
    }
    return { x: e.clientX + window.scrollX, y: e.clientY + window.scrollY };
  };

  const finishDraw = (d: Extract<Drag, { kind: 'draw' }>) => {
    let w = d.cx - d.sx;
    let h = d.cy - d.sy;
    const tiny = Math.abs(w) < 6 && Math.abs(h) < 6;
    let x = d.sx;
    let y = d.sy;
    if (d.type === 'box') {
      if (tiny) { w = 140; h = 80; } else { x = Math.min(d.sx, d.cx); y = Math.min(d.sy, d.cy); w = Math.abs(w); h = Math.abs(h); }
    } else if (d.type === 'arrow') {
      if (tiny) { w = 110; h = 0; }
    } else { w = 0; h = 0; }
    const lx = d.type === 'dot' ? x + 18 : d.type === 'box' ? x : x + w;
    const ly = d.type === 'dot' ? y - 10 : d.type === 'box' ? y + h + 6 : y + h + 6;
    const a: Anno = { id: newId(), type: d.type, x, y, w, h, lx, ly, color: ui.color, textColor: ui.textColor, text: '' };
    a.ctx = captureCtx(a, howtoEl);
    setList([...ui.list, a]);
    setUI({ tool: null, selected: a.id });
    setFocusId(a.id);
  };

  const onCaptureDown = (e: React.PointerEvent) => {
    if (!ui.tool) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = pg(e);
    setD({ kind: 'draw', type: ui.tool, sx: p.x, sy: p.y, cx: p.x, cy: p.y });
  };
  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const p = pg(e);
    if (d.kind === 'draw') return setD({ ...d, cx: p.x, cy: p.y });
    const dx = p.x - d.px;
    const dy = p.y - d.py;
    const a = ui.list.find((q) => q.id === d.id);
    if (!a) return;
    if (d.kind === 'move') patch(a.id, { x: a.x + dx, y: a.y + dy, lx: a.lx + dx, ly: a.ly + dy });
    else if (d.kind === 'label') patch(a.id, { lx: a.lx + dx, ly: a.ly + dy });
    else patch(a.id, a.type === 'box' ? { w: Math.max(20, a.w + dx), h: Math.max(20, a.h + dy) } : { w: a.w + dx, h: a.h + dy });
    setD({ ...d, px: p.x, py: p.y });
  };
  const onUp = () => {
    const d = dragRef.current;
    if (d?.kind === 'draw') finishDraw(d);
    else if (d && (d.kind === 'move' || d.kind === 'resize')) {
      const a = ui.list.find((q) => q.id === d.id);
      if (a) patch(a.id, { ctx: captureCtx(a, howtoEl) });
    }
    setD(null);
  };
  const start = (kind: 'move' | 'label' | 'resize', id: string) => (e: React.PointerEvent) => {
    if (!ui.on) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = pg(e);
    setUI({ selected: id });
    setD({ kind, id, px: p.x, py: p.y });
  };

  const live = s.on && !s.tool;
  const ghost = drag?.kind === 'draw' ? drag : null;

  const node = (
    <div data-no-apptext data-anno-layer style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, overflow: 'visible', zIndex: fixedPage ? 60 : 38 }} onPointerMove={onMove} onPointerUp={onUp}>
      {s.list.map((a, i) => (
        <AnnoView key={a.id} a={a} n={i + 1} live={live} selected={s.selected === a.id} autoFocus={focusId === a.id} onFocused={() => setFocusId(null)} start={start} />
      ))}
      {ghost && <AnnoShape a={{ id: 'g', type: ghost.type, x: ghost.type === 'box' ? Math.min(ghost.sx, ghost.cx) : ghost.sx, y: ghost.type === 'box' ? Math.min(ghost.sy, ghost.cy) : ghost.sy, w: ghost.type === 'box' ? Math.abs(ghost.cx - ghost.sx) : ghost.cx - ghost.sx, h: ghost.type === 'box' ? Math.abs(ghost.cy - ghost.sy) : ghost.cy - ghost.sy, lx: 0, ly: 0, color: s.color, textColor: s.textColor, text: '' }} live={false} selected={false} n={0} start={start} />}
      {s.on && s.tool && (
        <div
          style={{ position: 'fixed', inset: 0, cursor: 'crosshair', zIndex: fixedPage ? 61 : 39, background: 'rgba(245,240,225,0.04)' }}
          onPointerDown={onCaptureDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
        />
      )}
    </div>
  );
  return createPortal(node, howtoEl ?? document.body);
}

function AnnoShape({ a, n, live, selected, start }: { a: Anno; n: number; live: boolean; selected: boolean; start: (k: 'move' | 'label' | 'resize', id: string) => (e: React.PointerEvent) => void }) {
  const ev = live ? 'auto' : 'none';
  const sel = selected ? { outline: '2px dashed #F5F0E1', outlineOffset: 3 } : {};
  const handle = (left: number, top: number, kind: 'resize') => (
    <div onPointerDown={start(kind, a.id)} style={{ position: 'absolute', left: left - 7, top: top - 7, width: 14, height: 14, borderRadius: 3, background: '#F5F0E1', border: `2px solid ${a.color}`, cursor: 'nwse-resize', pointerEvents: 'auto' }} />
  );
  if (a.type === 'box')
    return (
      <>
        <div onPointerDown={start('move', a.id)} style={{ position: 'absolute', left: a.x, top: a.y, width: a.w, height: a.h, border: `3px solid ${a.color}`, background: a.color + '1F', borderRadius: 4, pointerEvents: ev, cursor: live ? 'move' : 'default', ...sel }} />
        {selected && live && handle(a.x + a.w, a.y + a.h, 'resize')}
      </>
    );
  if (a.type === 'dot')
    return (
      <div onPointerDown={start('move', a.id)} style={{ position: 'absolute', left: a.x - 11, top: a.y - 11, width: 22, height: 22, borderRadius: '50%', background: a.color, border: '2px solid #F5F0E1', color: '#F5F0E1', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: ev, cursor: live ? 'move' : 'default', ...sel }}>
        {n || ''}
      </div>
    );
  // arrow
  const len = Math.hypot(a.w, a.h) || 1;
  const ux = a.w / len;
  const uy = a.h / len;
  const hx = a.w - ux * 14;
  const hy = a.h - uy * 14;
  const head = `${a.w},${a.h} ${hx - uy * 7},${hy + ux * 7} ${hx + uy * 7},${hy - ux * 7}`;
  return (
    <>
      <svg width={1} height={1} style={{ position: 'absolute', left: a.x, top: a.y, overflow: 'visible', pointerEvents: 'none' }}>
        <line x1={0} y1={0} x2={hx} y2={hy} stroke={a.color} strokeWidth={4} strokeLinecap="round" />
        <polygon points={head} fill={a.color} />
        {/* wide invisible hit line */}
        <line x1={0} y1={0} x2={a.w} y2={a.h} stroke="transparent" strokeWidth={16} style={{ pointerEvents: ev, cursor: live ? 'move' : 'default' }} onPointerDown={start('move', a.id)} />
        {selected && live && <circle cx={0} cy={0} r={6} fill="#F5F0E1" stroke={a.color} strokeWidth={2} />}
      </svg>
      {selected && live && handle(a.x + a.w, a.y + a.h, 'resize')}
      {n > 0 && (
        <div style={{ position: 'absolute', left: a.x - 9, top: a.y - 9, width: 18, height: 18, borderRadius: '50%', background: a.color, color: '#F5F0E1', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>{n}</div>
      )}
    </>
  );
}

function AnnoView({ a, n, live, selected, autoFocus, onFocused, start }: { a: Anno; n: number; live: boolean; selected: boolean; autoFocus: boolean; onFocused: () => void; start: (k: 'move' | 'label' | 'resize', id: string) => (e: React.PointerEvent) => void }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus && ta.current) {
      ta.current.focus();
      onFocused();
    }
  }, [autoFocus, onFocused]);
  // Grow the comment box with its text.
  useEffect(() => {
    const el = ta.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
    }
  }, [a.text]);
  return (
    <>
      <AnnoShape a={a} n={n} live={live} selected={selected} start={start} />
      <div style={{ position: 'absolute', left: a.lx, top: a.ly, width: 210, pointerEvents: live ? 'auto' : 'none' }} onPointerDown={() => live && setUI({ selected: a.id })}>
        {selected && live && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#1C1C1C', color: '#F5F0E1', borderRadius: '6px 6px 0 0', padding: '2px 6px', fontSize: 11 }}>
            <span onPointerDown={start('label', a.id)} style={{ cursor: 'move', flex: 1, userSelect: 'none' }} title="Drag to move the comment">
              ⠿ #{n} {a.type}
            </span>
            <button type="button" onClick={() => remove(a.id)} style={{ background: '#C82828', color: '#F5F0E1', borderRadius: 4, padding: '0 6px', fontSize: 11 }} title="Delete this annotation">
              Delete
            </button>
          </div>
        )}
        <textarea
          ref={ta}
          value={a.text}
          readOnly={!live}
          placeholder="Type a comment..."
          rows={1}
          onFocus={() => live && setUI({ selected: a.id })}
          onChange={(e) => patch(a.id, { text: e.target.value })}
          style={{ display: 'block', width: '100%', resize: 'none', overflow: 'hidden', background: '#F5F0E1', color: a.textColor, border: `2px solid ${a.color}`, borderRadius: selected && live ? '0 0 6px 6px' : 6, padding: '4px 6px', fontSize: 13, lineHeight: 1.3, fontFamily: 'inherit', outline: 'none', pointerEvents: live ? 'auto' : 'none' }}
        />
        {a.ctx?.target && live && (
          <div style={{ fontSize: 10, color: '#BCD6C6', background: 'rgba(12,42,29,0.9)', borderRadius: 4, padding: '1px 5px', marginTop: 2 }} title={a.ctx.target.path.join(' > ')}>
            Pointing at: {a.ctx.target.label || a.ctx.target.tag}
          </div>
        )}
        {a.reply && (
          <div style={{ background: '#FFF3C4', color: '#5A4300', border: '2px solid #C48A3F', borderRadius: 6, padding: '4px 6px', fontSize: 12, marginTop: 3, whiteSpace: 'pre-wrap' }}>
            <b>Claude:</b> {a.reply}
          </div>
        )}
      </div>
    </>
  );
}
