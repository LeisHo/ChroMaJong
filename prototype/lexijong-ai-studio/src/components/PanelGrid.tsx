import { Children, isValidElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Lock, LockOpen, Plus, X } from 'lucide-react';
import { useDevValues } from '../devpanel/devSettings.ts';
import { BlockHost } from './Blocks.tsx';
import { fitIsCurrent, solveFit, stillOver } from '../devpanel/tileFit.ts';
import { useGuides } from '../devpanel/panelGuides.ts';
import { setPanelLayout, usePanelLayout, usePanelLayoutSettled, type PanelLayout, type PanelRect } from '../devpanel/panelLayout.ts';

const EDGE_DEFAULT = 16; // space between the browser sides and the panels (dev panel Sizes > Panel layout > Panel edge padding)
/** A panel the saved layout does not know yet goes under this panel instead of the default spot. */
const PLACE_BELOW: Record<string, string> = { mahjongdeck: 'fulldeck' };
const GAP_DEFAULT = 20; // spacing between panels (dev panel App Look > Sizes > Panel gap): panels snap to this distance
const SNAP = 12;
const MIN_W = 0.1;
const MIN_H = 80;

/** Round to the grid (0 = no grid) and up to the grid. */
const gsn = (v: number, g: number): number => (g > 0 ? Math.round(v / g) * g : v);
const gup = (v: number, g: number): number => (g > 0 ? Math.ceil(v / g - 1e-9) * g : v);

/** With a grid, panels are always on it: only grid lines count. Without one, a coordinate snaps to the edges of the other panels (within SNAP px). */
function snapValue(v: number, targets: number[], grid = 0): number {
  if (grid > 0) return Math.round(v / grid) * grid;
  let best = v;
  let bd = SNAP + 1;
  for (const t of targets) {
    const d = Math.abs(t - v);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return bd <= SNAP ? best : v;
}

type Drag = { id: string; x: number; y: number; w: number; h: number; fixedH?: boolean; also?: Array<{ id: string; x: number; y: number; w: number; h: number }> };

/** A panel's height: the height dragged by hand, else its content; on the grid (content rounds UP so it always fits). */
function effH(r: { id: string; h: number; fixedH?: boolean }, heights: Record<string, number>, g: number, mins: Mins = {}): number {
  // Never smaller than the content needs, even at the most squeezed spacing.
  return r.fixedH ? Math.max(g > 0 ? g : 1, gsn(r.h, g), gup(mins[r.id]?.h ?? 0, g)) : gup(heights[r.id] ?? r.h, g);
}

/** The smallest a panel can be so that all its content fits (found while the page is shown), px. */
type Mins = Record<string, { h: number; w: number }>;
/** The most the spacing inside a panel is squeezed when a panel is dragged shorter than its content. */
const SQ_MIN = 0.35;
/** The least the tile displays are scaled down to when a panel is narrower than they are. */
const FIT_MIN = 0.3;
/** Scale of the phone view (1 otherwise): sizes read from the page are in screen pixels, the layout works in unscaled ones. */
let measureScale = 1;
/** Width the desktop arrangement is laid out at on a phone, before the whole area is scaled down to the screen. */
const PHONE_DESIGN_W = 1280;

type PxRect = { id: string; l: number; r: number; t: number; b: number };

/**
 * Where every panel really sits, in px: on the grid (when there is one), and never closer to another panel than the gap, sideways or
 * up and down. A panel too close sideways gets narrower from its left side; one too close above or below is moved down.
 */
function resolvePx(rects: PanelRect[], heights: Record<string, number>, boxW: number, g: number, gap: number, pin?: string | string[], mins: Mins = {}): Map<string, PxRect> {
  const pins = new Set(Array.isArray(pin) ? pin : pin ? [pin] : []);
  const lk = new Set(rects.filter((r) => r.locked).map((r) => r.id));
  const minW = Math.max(g, gup(MIN_W * boxW, g));
  const P: PxRect[] = rects.map((r) => {
    const l = gsn(r.x * boxW, g);
    let rr = gsn((r.x + r.w) * boxW, g);
    if (rr - l < Math.max(minW, gup(mins[r.id]?.w ?? 0, g))) rr = l + Math.max(minW, gup(mins[r.id]?.w ?? 0, g));
    const t = gsn(r.y, g);
    return { id: r.id, l, r: rr, t, b: t + effH(r, heights, g, mins) };
  });
  // No panel ever sticks out past the sides of the browser: a panel too far right moves left, one wider than the browser is cut to it.
  const clampSides = () => {
    if (!(boxW > 0)) return;
    for (const p of P) {
      const w = p.r - p.l;
      if (w >= boxW) {
        p.l = 0;
        p.r = boxW;
      } else if (p.r > boxW) {
        p.l = Math.max(0, boxW - w);
        p.r = p.l + w;
      } else if (p.l < 0) {
        p.l = 0;
        p.r = w;
      }
    }
  };
  clampSides();
  for (let pass = 0; pass < 4; pass++) {
    for (const p of P) {
      for (const q of P) {
        if (p === q || !(p.t < q.b && p.b > q.t)) continue;
        if (lk.has(p.id)) {
          // A locked panel stays; the panel left of it gives way.
          if (!lk.has(q.id) && q.r <= p.l && p.l - q.r < gap) {
            q.r = Math.max(q.l + minW, p.l - gap);
          }
          continue;
        }
        if (p.l > q.l && p.l >= q.r && p.l - q.r < gap) {
          p.l = q.r + gap;
          if (p.r - p.l < minW) p.r = p.l + minW;
        }
      }
    }
    clampSides();
    const order = [...P].sort((a, b) => a.t - b.t || a.l - b.l);
    for (let i = 0; i < order.length; i++) {
      const p = order[i];
      for (let k = 0; k < i; k++) {
        const q = order[k];
        if (lk.has(p.id)) {
          // Nothing pushes a locked panel: the panel above it that is too close goes below it instead.
          if (!lk.has(q.id) && p.l < q.r && p.r > q.l && p.t < q.b + gap) {
            const h = q.b - q.t;
            q.t = gup(p.b + gap, g);
            q.b = q.t + h;
          }
          continue;
        }
        if (p.l < q.r && p.r > q.l && p.t < q.b + gap) {
          const d = gup(q.b + gap, g) - p.t;
          p.t += d;
          p.b += d;
        }
      }
    }
  }
  // Panels float up: each one rises until it meets the panel above it (plus the gap) or the top of the layout, so moving a panel away
  // closes the space it left. The panel being dragged (pin) stays where the pointer put it.
  if (P.length) {
    const free = P.filter((p) => !pins.has(p.id));
    const top0 = Math.min(...(free.length ? free : P).map((p) => p.t));
    const order = [...P].sort((a, b) => a.t - b.t || a.l - b.l);
    for (let i = 0; i < order.length; i++) {
      const p = order[i];
      if (pins.has(p.id) || lk.has(p.id)) continue;
      let want = top0;
      for (let k = 0; k < i; k++) {
        const q = order[k];
        if (p.l < q.r && p.r > q.l) want = Math.max(want, gup(q.b + gap, g));
      }
      const h = p.b - p.t;
      p.t = want;
      p.b = want + h;
    }
    // A panel that rose beside another one is now closer to it sideways than the gap allows (it was below it when the sideways check ran):
    // its facing side gives way, so the gap holds on load, after a refresh and when the window is resized.
    for (const p of P) {
      if (pins.has(p.id) || lk.has(p.id)) continue;
      for (const q of P) {
        if (p === q || !(p.t < q.b && p.b > q.t)) continue;
        if (p.l >= q.r && p.l - q.r < gap) {
          p.l = q.r + gap;
          if (p.r - p.l < minW) p.r = p.l + minW;
        } else if (p.r <= q.l && q.l - p.r < gap) {
          p.r = q.l - gap;
          if (p.r - p.l < minW) p.l = p.r - minW;
        }
      }
    }
    clampSides();
  }
  return new Map(P.map((p) => [p.id, p]));
}

/**
 * The layout while one panel is being moved or resized: the panel being edited sits where the pointer put it, and any other
 * panel it would overlap (or come closer to than the gap) is pushed down below it (and whatever that pushes into is pushed too).
 * Always worked out from the layout as it was when the drag started, so dragging back puts the others back.
 */
function resolveDrag(base: PanelLayout, drag: Drag, heights: Record<string, number>, boxW: number, g: number, gap: number, mins: Mins = {}): PanelLayout {
  const dl = gsn(drag.x * boxW, g);
  const dt = gsn(drag.y, g);
  const placed = [{ l: dl, r: gsn((drag.x + drag.w) * boxW, g), t: dt, b: dt + effH(drag, heights, g, mins) }];
  // The other members of a dragged group are placed with it.
  const alsoIds = new Set((drag.also ?? []).map((a) => a.id));
  for (const a of drag.also ?? []) {
    const ar = base.rects.find((r) => r.id === a.id);
    if (ar) placed.push({ l: gsn(a.x * boxW, g), r: gsn((a.x + a.w) * boxW, g), t: gsn(a.y, g), b: gsn(a.y, g) + effH({ ...ar, h: a.h }, heights, g, mins) });
  }
  const ys = new Map<string, number>();
  // Locked panels never move: they are placed first, and the others are pushed around them.
  const others = base.rects.filter((r) => r.id !== drag.id && !alsoIds.has(r.id)).sort((a, b) => Number(!!b.locked) - Number(!!a.locked) || a.y - b.y);
  for (const o of others) {
    const l = gsn(o.x * boxW, g);
    const r = gsn((o.x + o.w) * boxW, g);
    const h = effH(o, heights, g, mins);
    let y = gsn(o.y, g);
    if (o.locked) {
      placed.push({ l, r, t: y, b: y + h });
      ys.set(o.id, y);
      continue;
    }
    for (let guard = 0; guard < 60; guard++) {
      let moved = false;
      for (const p of placed) {
        if (l < p.r && r > p.l && y < p.b + gap && y + h > p.t - gap) {
          y = gup(p.b + gap, g);
          moved = true;
        }
      }
      if (!moved) break;
    }
    placed.push({ l, r, t: y, b: y + h });
    ys.set(o.id, y);
  }
  return {
    ...base,
    rects: base.rects.map((r) => {
      if (r.id === drag.id) return { ...r, x: drag.x, y: drag.y, w: drag.w, h: drag.h, ...(drag.fixedH ? { fixedH: true } : {}) };
      const a = drag.also?.find((x) => x.id === r.id);
      if (a) return { ...r, x: a.x, y: a.y };
      return { ...r, y: ys.get(r.id) ?? r.y };
    }),
  };
}

/** The height a panel's content needs: a panel with a fixed box is measured with its height released for a moment. */
function naturalHeight(el: HTMLElement): number {
  if (!el.dataset.pgfixed) return el.getBoundingClientRect().height / measureScale;
  const inner = el.querySelector<HTMLElement>(':scope > div > [data-panel-id]') ?? el.querySelector<HTMLElement>(':scope > div');
  if (!inner) return el.getBoundingClientRect().height / measureScale;
  const prev = inner.style.height;
  inner.style.height = 'auto';
  const h = inner.getBoundingClientRect().height / measureScale;
  inner.style.height = prev;
  return h;
}

type Edges = { n?: boolean; s?: boolean; e?: boolean; w?: boolean };

/** Resize handles: left and right edges, and the bottom edge (dragging the height keeps it; otherwise a panel's height follows its content). */
const HANDLES: Array<{ k: string; e: Edges; cls: string; cur: string }> = [
  { k: 'w', e: { w: true }, cls: 'left-[-4px] top-3 bottom-3 w-2', cur: 'ew-resize' },
  { k: 'e', e: { e: true }, cls: 'right-[-4px] top-3 bottom-3 w-2', cur: 'ew-resize' },
  { k: 's', e: { s: true }, cls: 'bottom-[-4px] left-3 right-3 h-2', cur: 'ns-resize' },
];

/**
 * Container of the startup page panels. Without a saved layout (and outside panel sizing mode) it is the original responsive
 * grid. With a layout, on wide screens, each panel sits where it was put. Panels are children with a data-panel-id.
 */
export function PanelGrid({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const dev = useDevValues();
  const gapRaw = Number(dev.sliderUiPanelGap);
  const GAP = Number.isFinite(gapRaw) && gapRaw >= 0 ? gapRaw : GAP_DEFAULT;
  const gridRaw = Number(dev.sliderUiPanelSnap);
  const GRID = Number.isFinite(gridRaw) && gridRaw >= 0 ? gridRaw : 10;
  // The gap is a hard minimum between panels, sideways and up and down; with a grid it rounds up to a whole number of grid cells.
  const gapEff = GRID > 0 ? gup(GAP, GRID) : GAP;
  const edgeRaw = Number(dev.sliderUiPanelEdge);
  const EDGE = Number.isFinite(edgeRaw) && edgeRaw >= 0 ? edgeRaw : EDGE_DEFAULT;
  const guides = useGuides();
  const [vw, setVw] = useState(() => (typeof document !== 'undefined' ? document.documentElement.clientWidth : 1440));
  const layout = usePanelLayout();
  const settled = usePanelLayoutSettled();
  const editing = enabled && dev.chkUiPanelEdit === true && typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
  const boxRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Panel sizing mode: panels picked with Ctrl/Shift+click (to group, ungroup or lock), and the right-click menu.
  const [sel, setSel] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const baseRef = useRef<PanelLayout | null>(null);
  const [boxW, setBoxW] = useState(1200);
  // Real heights of the panels: a panel's bottom edge follows its content.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [mins, setMins] = useState<Mins>({});
  const minsRef = useRef(mins);
  minsRef.current = mins;
  const heightsRef = useRef(heights);
  heightsRef.current = heights;
  const boxWRef = useRef(boxW);
  boxWRef.current = boxW;
  const draft = useMemo(() => (drag && baseRef.current ? resolveDrag(baseRef.current, drag, heights, boxW, GRID, gapEff, mins) : null), [drag, heights, boxW, GRID, gapEff, mins]);
  useEffect(() => {
    const on = () => {
      setWide(window.innerWidth >= 1024);
      setVw(document.documentElement.clientWidth);
      if (boxRef.current) setBoxW(boxRef.current.clientWidth || 1200);
    };
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  // The panel area changes width with the edge padding, not only with the window.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBoxW((o) => (box.clientWidth && box.clientWidth !== o ? box.clientWidth : o)));
    ro.observe(box);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide, editing, layout]);

  const kids = Children.toArray(children).filter(isValidElement) as ReactElement<{ 'data-panel-id'?: string }>[];

  // Entering sizing mode without a layout: start from where the panels are now.
  useLayoutEffect(() => {
    if (!editing || layout || !settled || !boxRef.current) return;
    const box = boxRef.current.getBoundingClientRect();
    const rects: PanelRect[] = [];
    boxRef.current.querySelectorAll<HTMLElement>(':scope > [data-panel-id]').forEach((el) => {
      const r = el.getBoundingClientRect();
      rects.push({ id: el.dataset.panelId as string, x: (r.left - box.left) / box.width, y: r.top - box.top, w: r.width / box.width, h: r.height });
    });
    if (rects.length) setPanelLayout({ rects, custom: [] });
  }, [editing, layout, settled]);

  const L = draft ?? layout;
  const lRef = useRef<PanelLayout | null>(null);
  lRef.current = layout;
  const selRef = useRef<string[]>([]);
  selRef.current = sel;
  // Group / ungroup / lock the picked panels (one undo step each).
  const patchRects = (ids: string[], f: (r: PanelRect) => PanelRect) => {
    const cur = lRef.current;
    if (!cur) return;
    setPanelLayout({ ...cur, rects: cur.rects.map((r) => (ids.includes(r.id) ? f(r) : r)) });
  };
  const groupSel = () => {
    const ids = selRef.current;
    const cur = lRef.current;
    if (!cur || ids.length < 2) return;
    const g = `g_${Date.now().toString(36)}`;
    // Panels that were in a group with a picked panel join the new group too.
    const old = new Set(cur.rects.filter((r) => ids.includes(r.id) && r.group).map((r) => r.group));
    setPanelLayout({ ...cur, rects: cur.rects.map((r) => (ids.includes(r.id) || (r.group && old.has(r.group)) ? { ...r, group: g } : r)) });
  };
  const ungroupSel = () => {
    const cur = lRef.current;
    if (!cur) return;
    const gs = new Set(cur.rects.filter((r) => selRef.current.includes(r.id) && r.group).map((r) => r.group));
    if (!gs.size) return;
    setPanelLayout({ ...cur, rects: cur.rects.map((r) => {
      if (!r.group || !gs.has(r.group)) return r;
      const { group: _g, ...rest } = r;
      void _g;
      return rest;
    }) });
  };
  const lockSel = (on: boolean, ids?: string[]) =>
    patchRects(ids ?? selRef.current, (r) => {
      const { locked: _l, ...rest } = r;
      void _l;
      return on ? { ...rest, locked: true } : rest;
    });
  useEffect(() => {
    if (!editing) {
      setSel([]);
      setMenu(null);
      return;
    }
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'g' || e.key === 'G') && selRef.current.length) {
        e.preventDefault();
        if (e.shiftKey) ungroupSel();
        else groupSel();
      } else if (e.key === 'Escape') {
        setMenu(null);
        setSel([]);
      }
    };
    const close = () => setMenu(null);
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', close);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  const idKey = L ? L.rects.map((r) => r.id).join(',') : '';
  useEffect(() => {
    const box = boxRef.current;
    if (!box || !L) return;
    const els = Array.from(box.querySelectorAll<HTMLElement>(':scope > [data-panel-id]'));
    const read = () =>
      setHeights((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const el of els) {
          const id = el.dataset.panelId as string;
          const h = Math.round(naturalHeight(el));
          if (h > 0 && next[id] !== h) {
            next[id] = h;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    read();
    const ro = new ResizeObserver(read);
    els.forEach((el) => ro.observe(el));
    // A panel with a fixed box does not resize when its content does: its content changing (DOM changes, settled for 150 ms) re-reads the heights and re-fits. No timer.
    let t = 0;
    const mo = new MutationObserver(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        read();
        squeezeRef.current();
      }, 150);
    });
    els.forEach((el) => mo.observe(el, { childList: true, subtree: true, characterData: true }));
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idKey, editing, boxW]);
  // Small screens (phones): the desktop arrangement is kept and the whole panel area is scaled down to fit the screen width, instead of stacking the panels.
  const phone = enabled && !wide && !editing && !!L && !!layout;
  const free = enabled && (wide || phone) && !!L && (editing || !!layout);
  measureScale = phone ? Math.min(1, Math.max(0.15, (vw - 2 * EDGE) / PHONE_DESIGN_W)) : 1;

  // A panel the saved layout does not know yet (added to the app later) is put into the layout: stacked above the Game rules
  // panel's column (or the right-most panel), pushing what is below it down, with the same x and width, so it is always aligned.
  const kidIds = kids.map((k) => k.props['data-panel-id']).filter((x): x is string => !!x);
  const kidKey = kidIds.join(',');
  useEffect(() => {
    if (!free || !layout || draft) return;
    const unknown = kidIds.filter((id) => !layout.rects.some((r) => r.id === id));
    if (!unknown.length || unknown.some((id) => heights[id] === undefined)) return;
    // The Original Mahjong Deck panel goes right under the Full deck panel (its x and width); the others above the Game rules column.
    const below = unknown.every((id) => PLACE_BELOW[id]) ? layout.rects.find((r) => r.id === PLACE_BELOW[unknown[0]]) : undefined;
    const base = layout.rects.find((r) => r.id === 'rules') ?? [...layout.rects].sort((a, b) => b.x + b.w - (a.x + a.w))[0];
    const anchor = below ? { ...below, y: below.y + below.h + GAP_DEFAULT } : base;
    if (!anchor) return;
    const total = unknown.reduce((t, id) => t + (heights[id] ?? 200) + GAP_DEFAULT, 0);
    const overlapX = (r: PanelRect) => r.x < anchor.x + anchor.w - 0.001 && r.x + r.w > anchor.x + 0.001;
    let y = anchor.y;
    const added: PanelRect[] = unknown.map((id) => {
      const rect = { id, x: anchor.x, y, w: anchor.w, h: heights[id] ?? 200 };
      y += rect.h + GAP_DEFAULT;
      return rect;
    });
    const moved = layout.rects.map((r) => (overlapX(r) && r.y >= anchor.y - 1 ? { ...r, y: r.y + total } : r));
    setPanelLayout({ ...layout, rects: [...moved, ...added] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [free, layout, draft, heights, kidKey]);

  // The quick buttons at the bottom of the page ask for these through window events.
  const actRef = useRef({ add: () => {}, reset: () => {} });
  useEffect(() => {
    const a = () => actRef.current.add();
    const r = () => actRef.current.reset();
    window.addEventListener('chroma:add-panel', a);
    window.addEventListener('chroma:reset-panels', r);
    return () => {
      window.removeEventListener('chroma:add-panel', a);
      window.removeEventListener('chroma:reset-panels', r);
    };
  }, []);
  // A panel whose height was dragged shorter than its content: the spacing and padding inside shrink to fit (the panel's own outer padding stays).
  // Tailwind's spacing unit (--spacing) is scaled on the panel's children, so every gap, margin and padding inside follows it.
  const solveSqueeze = () => {
    const box = boxRef.current;
    if (!box) return;
    const need: Mins = {};
    // The height each panel really needs now (smallest the content can squeeze to). A minimum measured earlier (at another width, or before content changed) is replaced by it, so it can go down as well as up.
    const fresh: Record<string, number> = {};
    // Same for the width: measured only once the tile fit is settled (a reading in between would pin the panel wide for good).
    const freshW: Record<string, number> = {};
    box.querySelectorAll<HTMLElement>(':scope > [data-panel-id]').forEach((wrap) => {
      const id = wrap.dataset.panelId as string;
      const panel = wrap.querySelector<HTMLElement>(':scope > div > [data-panel-id]');
      if (!panel) return;
      // Content wider than the panel: the tile displays scale down first (tileFit.ts); only if they cannot shrink enough does the panel get a minimum width.
      solveFit(wrap);
      const over = () => stillOver(wrap);
      const settled = fitIsCurrent(wrap);
      if (settled) freshW[id] = 0;
      if (settled && over()) need[id] = { h: 0, w: Math.min(Math.ceil(boxRef.current ? boxRef.current.clientWidth : 4000), Math.ceil(wrap.getBoundingClientRect().width / measureScale + (panel.scrollWidth - panel.clientWidth))) };
      // Only a panel whose height was dragged squeezes; a panel that just sits on the grid follows its content at full spacing.
      if (wrap.dataset.pgfixed !== 'h') {
        if (wrap.style.getPropertyValue('--pg-sq') !== '1') wrap.style.setProperty('--pg-sq', '1');
        if ((minsRef.current[id]?.h ?? 0) > 0) fresh[id] = 0;
        return;
      }
      const target = wrap.getBoundingClientRect().height / measureScale;
      const natural = (sc: number) => {
        wrap.style.setProperty('--pg-sq', String(sc));
        const prev = panel.style.height;
        panel.style.height = 'auto';
        const hh = panel.getBoundingClientRect().height / measureScale;
        panel.style.height = prev;
        return hh;
      };
      // Cheap check first: when the current scale still fits (and is not needlessly small), nothing changes, so no search runs.
      const cur = parseFloat(wrap.style.getPropertyValue('--pg-sq')) || 1;
      if ((minsRef.current[id]?.h ?? 0) > 0) fresh[id] = Math.ceil(Math.min(natural(SQ_MIN), natural(1)));
      const hc = natural(cur);
      if (hc <= target + 0.5 && (cur >= 0.999 || hc >= target - 6)) return;
      let best = 1;
      if (natural(1) > target + 0.5) {
        // Even fully squeezed it does not fit: the panel must be at least that tall.
        const floor = Math.min(natural(SQ_MIN), natural(1));
        if (floor > target + 0.5) {
          // A display slider asking for more than the panel holds must not push the panel: the displays' own scale (--pg-fit) goes down until the content fits.
          const cap = parseFloat(wrap.style.getPropertyValue('--pg-fit')) || 1;
          const atFit = (f: number) => {
            wrap.style.setProperty('--pg-fit', String(f));
            return natural(SQ_MIN);
          };
          best = SQ_MIN;
          const lowest = atFit(FIT_MIN);
          if (lowest <= target + 0.5) {
            let lo = FIT_MIN;
            let hi = cap;
            for (let i = 0; i < 8; i++) {
              const mid = (lo + hi) / 2;
              if (atFit(mid) <= target + 0.5) lo = mid;
              else hi = mid;
            }
            wrap.style.setProperty('--pg-fit', String(lo));
          } else {
            // Even at the smallest display scale it does not fit: only then is the panel at least that tall.
            need[id] = { h: Math.ceil(lowest), w: need[id]?.w ?? 0 };
            fresh[id] = Math.ceil(lowest);
          }
        } else {
          let lo = SQ_MIN;
          let hi = 1;
          best = lo;
          for (let i = 0; i < 9; i++) {
            const mid = (lo + hi) / 2;
            if (natural(mid) <= target + 0.5) {
              best = mid;
              lo = mid;
            } else hi = mid;
          }
        }
      }
      wrap.style.setProperty('--pg-sq', String(best));
    });
    for (const id of Object.keys(need)) if (id in freshW) freshW[id] = need[id].w;
    const ids = [...new Set([...Object.keys(need), ...Object.keys(fresh), ...Object.keys(freshW)])];
    if (ids.length) {
      const prev = minsRef.current;
      const next: Mins = { ...prev };
      let changed = false;
      for (const id of ids) {
        const h = id in fresh ? fresh[id] : Math.max(prev[id]?.h ?? 0, need[id]?.h ?? 0);
        const w = id in freshW ? freshW[id] : Math.max(prev[id]?.w ?? 0, need[id]?.w ?? 0);
        if (Math.abs(h - (prev[id]?.h ?? 0)) > 0.5 || Math.abs(w - (prev[id]?.w ?? 0)) > 0.5) {
          next[id] = { h, w };
          changed = true;
        }
      }
      if (changed) setMins(next);
    }
  };
  // Coalesced to one run per frame (it used to run synchronously on every render, forcing layout each time).
  const squeezeRaf = useRef(0);
  const squeezeRef = useRef(solveSqueeze);
  squeezeRef.current = solveSqueeze;
  // While a panel is held it is only the frame that moves: the heavy fitting of the contents (tile scales, minimum sizes) waits for the drop
  // when the panel is moved, and runs at most five times a second when it is being resized.
  const dragModeRef = useRef<'move' | 'size' | null>(null);
  const dragStart = useRef<{ id: string; l: number; t: number } | null>(null);
  const lastSqueeze = useRef(0);
  useLayoutEffect(() => {
    if (!free) return;
    cancelAnimationFrame(squeezeRaf.current);
    const mode = drag ? dragModeRef.current : null;
    if (mode === 'move') return;
    const wait = mode === 'size' ? Math.max(0, 250 - (performance.now() - lastSqueeze.current)) : 0;
    const t = window.setTimeout(() => {
      squeezeRaf.current = requestAnimationFrame(() => {
        lastSqueeze.current = performance.now();
        squeezeRef.current();
      });
    }, wait);
    return () => window.clearTimeout(t);
  });
  if (!free || !L) {
    return (
      <div ref={boxRef} className="w-full grid lg:grid-cols-12 items-stretch" style={{ gap: GAP }}>
        {children}
        {enabled &&
          layout?.custom.map((c) => (
            <div key={c.id} className="lg:col-span-4 rounded-2xl bg-[#0C2A1D]/85 border border-white/10 p-5">
              {c.title && <h2 className="text-sm font-bold text-[#F5F0E1] mb-2">{c.title}</h2>}
              {c.body && <p className="text-xs text-[#BCD6C6] whitespace-pre-wrap">{c.body}</p>}
            </div>
          ))}
      </div>
    );
  }

  // Where every panel really is, in px: on the grid, and never closer than the gap to another panel.
  const PX = resolvePx(L.rects, heights, boxW, GRID, gapEff, drag ? [drag.id, ...(drag.also ?? []).map((a) => a.id)] : undefined, mins);
  const snapOn = GRID > 0;
  const rectOf = (id: string): PanelRect | undefined => {
    const r = L.rects.find((x) => x.id === id);
    const q = PX.get(id);
    return r && q ? { ...r, x: q.l / boxW, y: q.t, w: (q.r - q.l) / boxW, h: q.b - q.t } : undefined;
  };
  const effRects = L.rects.map((r) => rectOf(r.id)).filter((r): r is PanelRect => !!r);
  const bottomMost = Math.max(0, ...effRects.map((r) => r.y + r.h));
  const placeStyle = (r: PanelRect): React.CSSProperties => {
    const q = PX.get(r.id);
    if (!q) return { left: `${r.x * 100}%`, top: r.y, width: `${r.w * 100}%` };
    // A panel dragged to a height, or any panel on a grid, has an exact box; otherwise the height follows the content.
    const base = { width: q.r - q.l, ...(r.fixedH || snapOn ? { height: q.b - q.t } : {}) };
    // A panel being moved is shifted by the compositor (transform) from where it was picked up, instead of re-laying out its large contents on every frame.
    const mv = dragStart.current;
    if (drag && mv && mv.id === r.id) return { ...base, left: mv.l, top: mv.t, transform: `translate(${q.l - mv.l}px, ${q.t - mv.t}px)`, willChange: 'transform' };
    return { left: q.l, top: q.t, ...base };
  };
  const height = Math.max(200, ...effRects.map((r) => r.y + r.h)) + (editing ? 60 : 0);
  const commit = (next: PanelLayout) => setPanelLayout(next);

  const startDrag = (e: React.PointerEvent, id: string, mode: 'move' | Edges) => {
    e.preventDefault();
    e.stopPropagation();
    const start0 = rectOf(id);
    if (!start0) return;
    // A locked panel cannot be moved or resized; a group with a locked panel cannot be moved.
    if (start0.locked) return;
    const members = mode === 'move' && start0.group ? effRects.filter((r) => r.id !== id && r.group === start0.group) : [];
    if (members.some((m) => m.locked)) return;
    // A group moves as one box: the box around all its panels is what snaps and keeps the gaps.
    const all = [start0, ...members];
    const ul = Math.min(...all.map((r) => r.x * boxW));
    const ut = Math.min(...all.map((r) => r.y));
    const ur = Math.max(...all.map((r) => (r.x + r.w) * boxW));
    const ub = Math.max(...all.map((r) => r.y + r.h));
    const start: PanelRect = members.length ? { ...start0, x: ul / boxW, y: ut, w: (ur - ul) / boxW, h: ub - ut } : start0;
    const memberIds = new Set(members.map((m) => m.id));
    const lockedBoxes = effRects.filter((r) => r.locked && r.id !== id && !memberIds.has(r.id)).map((r) => ({ l: r.x * boxW, t: r.y, r: (r.x + r.w) * boxW, b: r.y + r.h }));
    const others = effRects.filter((r) => r.id !== id && !memberIds.has(r.id)).map((r) => ({ l: r.x * boxW, t: r.y, r: (r.x + r.w) * boxW, b: r.y + r.h }));
    const xs = others.flatMap((o) => [o.l, o.r, o.l - gapEff, o.r + gapEff]);
    const ys = others.flatMap((o) => [o.t, o.b, o.t - gapEff, o.b + gapEff]);
    const sx = e.clientX;
    const sy = e.clientY;
    const sy0 = window.scrollY;
    const sx0 = window.scrollX;
    let ptr = { x: e.clientX, y: e.clientY };
    baseRef.current = L;
    document.documentElement.classList.add('chroma-dragging'); // pauses the dev panel's polling while a panel is held
    dragModeRef.current = mode === 'move' ? 'move' : 'size';
    const px0 = PX.get(id);
    dragStart.current = mode === 'move' && px0 && !members.length ? { id, l: px0.l, t: px0.t } : null;
    let latest: Drag | null = null;
    const minW = Math.max(GRID, MIN_W * boxW, minsRef.current[id]?.w ?? 0);
    const minHh = Math.max(MIN_H, GRID, minsRef.current[id]?.h ?? 0);
    // The page may scroll while the panel is held (wheel or edge auto-scroll): the panel follows the pointer through the scroll.
    const update = () => {
      const dx = ptr.x - sx + (window.scrollX - sx0);
      const dy = ptr.y - sy + (window.scrollY - sy0);
      let left = start.x * boxW;
      let top = start.y;
      let right = left + start.w * boxW;
      let bottom = top + start.h;
      if (mode === 'move') {
        const w = right - left;
        const h = bottom - top;
        left += dx;
        top += dy;
        // Snap the left or right edge (top or bottom edge), whichever is closer to a target. No other limits.
        const sl = snapValue(left, xs, GRID);
        const sr = snapValue(left + w, xs, GRID) - w;
        left = Math.abs(sl - left) <= Math.abs(sr - left) ? sl : sr;
        const st = snapValue(top, ys, GRID);
        const sb = snapValue(top + h, ys, GRID) - h;
        top = Math.abs(st - top) <= Math.abs(sb - top) ? st : sb;
        right = left + w;
        bottom = top + h;
      } else {
        if (mode.s) {
          let v = snapValue(bottom + dy, ys, GRID);
          bottom = Math.max(top + minHh, v);
        }
        if (mode.n) {
          let v = snapValue(top + dy, ys, GRID);
          top = Math.min(bottom - MIN_H, v);
        }
        if (mode.e) {
          let v = snapValue(right + dx, xs, GRID);
          right = Math.max(left + minW, v);
        }
        if (mode.w) {
          let v = snapValue(left + dx, xs, GRID);
          left = Math.min(right - minW, v);
        }
      }
      // Never past the sides of the browser. A resized edge stops at the side (the other edge stays where it is); a moved panel keeps its width.
      if (mode === 'move') {
        const w = right - left;
        left = Math.max(0, Math.min(boxW - w, left));
        right = left + w;
      } else {
        if (mode.w) left = Math.max(0, Math.min(left, right - minW));
        if (mode.e) right = Math.min(boxW, Math.max(right, left + minW));
      }
      // Never closer to another panel than the gap, sideways or up and down (an overlap is dealt with by pushing the others down).
      for (let k = 0; k < 3; k++) {
        for (const o of others) {
          const vOv = top < o.b && bottom > o.t;
          const hOv = left < o.r && right > o.l;
          if (vOv && !hOv) {
            if (left >= o.r && left - o.r < gapEff) {
              if (mode === 'move') {
                const w = right - left;
                left = o.r + gapEff;
                right = left + w;
              } else if (mode.w) left = Math.min(right - minW, o.r + gapEff);
            } else if (right <= o.l && o.l - right < gapEff) {
              if (mode === 'move') {
                const w = right - left;
                right = o.l - gapEff;
                left = right - w;
              } else if (mode.e) right = Math.max(left + minW, o.l - gapEff);
            }
          } else if (hOv && !vOv) {
            if (top >= o.b && top - o.b < gapEff) {
              if (mode === 'move') {
                const h = bottom - top;
                top = o.b + gapEff;
                bottom = top + h;
              } else if (mode.n) top = Math.min(bottom - MIN_H, o.b + gapEff);
            } else if (bottom <= o.t && o.t - bottom < gapEff) {
              if (mode === 'move') {
                const h = bottom - top;
                bottom = o.t - gapEff;
                top = bottom - h;
              } else if (mode.s) bottom = Math.max(top + MIN_H, o.t - gapEff);
            }
          }
        }
      }
      // Locked panels are never moved: the held panel (or group) stops at the gap from them.
      for (let k = 0; k < 3; k++) {
        for (const o of lockedBoxes) {
          if (!(left < o.r + gapEff && right > o.l - gapEff && top < o.b + gapEff && bottom > o.t - gapEff)) continue;
          if (mode === 'move') {
            const w = right - left;
            const h = bottom - top;
            const opts = [
              { d: o.l - gapEff - right, ax: 'x' },
              { d: o.r + gapEff - left, ax: 'x' },
              { d: o.t - gapEff - bottom, ax: 'y' },
              { d: o.b + gapEff - top, ax: 'y' },
            ].sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0];
            if (opts.ax === 'x') {
              left += opts.d;
              right = left + w;
            } else {
              top += opts.d;
              bottom = top + h;
            }
          } else {
            if (mode.e && left < o.l && right > o.l - gapEff) right = Math.max(left + minW, o.l - gapEff);
            if (mode.w && right > o.r && left < o.r + gapEff) left = Math.min(right - minW, o.r + gapEff);
            if (mode.s && top < o.t && bottom > o.t - gapEff) bottom = Math.max(top + MIN_H, o.t - gapEff);
            if (mode.n && bottom > o.b && top < o.b + gapEff) top = Math.min(bottom - MIN_H, o.b + gapEff);
          }
        }
      }
      if (mode === 'move') {
        const w = right - left;
        left = Math.max(0, Math.min(boxW - w, left));
        right = left + w;
      }
      const ddx = left / boxW - start.x;
      const ddy = top - start.y;
      latest = {
        id,
        x: start0.x + ddx,
        y: start0.y + ddy,
        w: members.length ? start0.w : (right - left) / boxW,
        h: members.length ? start0.h : bottom - top,
        fixedH: mode !== 'move' && (mode.n || mode.s) ? true : start0.fixedH,
        ...(members.length ? { also: members.map((m) => ({ id: m.id, x: m.x + ddx, y: m.y + ddy, w: m.w, h: m.h })) } : {}),
      };
      setDrag(latest);
    };
    // At most one layout update per frame, however many pointer events come (a fast mouse sends well over 60 a second).
    let moveRaf = 0;
    const onMove = (ev: PointerEvent) => {
      ptr = { x: ev.clientX, y: ev.clientY };
      if (!moveRaf)
        moveRaf = requestAnimationFrame(() => {
          moveRaf = 0;
          update();
        });
    };
    // Auto-scroll when the pointer is near the top or bottom edge of the window.
    let raf = 0;
    const tick = () => {
      const h = window.innerHeight;
      const edge = 70;
      let v = 0;
      if (ptr.y < edge) v = -Math.ceil(((edge - ptr.y) / edge) * 24);
      else if (ptr.y > h - edge) v = Math.ceil(((ptr.y - (h - edge)) / edge) * 24);
      if (v) window.scrollBy(0, v);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener('scroll', update, true);
    const done = () => {
      document.documentElement.classList.remove('chroma-dragging');
      cancelAnimationFrame(raf);
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
        update();
      }
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', done);
      window.removeEventListener('pointercancel', done);
      if (latest && baseRef.current) commit(resolveDrag(baseRef.current, latest, heightsRef.current, boxWRef.current, GRID, gapEff, minsRef.current));
      baseRef.current = null;
      dragStart.current = null;
      setDrag(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', done);
  };

  const addPanel = () => {
    const id = `custom_${Date.now().toString(36)}`;
    const y = Math.max(0, ...effRects.map((r) => r.y + r.h)) + GAP_DEFAULT;
    commit({ rects: [...L.rects, { id, x: 0, y, w: 0.3, h: 200 }], custom: [...L.custom, { id, title: '', body: '' }] });
  };
  actRef.current = { add: addPanel, reset: () => setPanelLayout(null) };
  const removePanel = (id: string) => commit({ rects: L.rects.filter((r) => r.id !== id), custom: L.custom.filter((c) => c.id !== id) });
  const patchCustom = (id: string, p: { title?: string; body?: string }) => commit({ ...L, custom: L.custom.map((c) => (c.id === id ? { ...c, ...p } : c)) });

  const chrome = (id: string, deletable: boolean) => {
    if (!editing) return null;
    const me = L.rects.find((r) => r.id === id);
    const locked = !!me?.locked;
    const picked = sel.includes(id);
    return (
      <>
        <div
          data-no-apptext
          onPointerDown={(e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              setSel((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
              return;
            }
            if (e.button === 2) return;
            if (!picked) setSel([id]);
            startDrag(e, id, 'move');
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!picked) setSel([id]);
            setMenu({ x: e.clientX, y: e.clientY });
          }}
          className={`absolute top-0 left-0 right-0 h-6 z-20 ${locked ? 'cursor-not-allowed' : 'cursor-move'} ${picked ? 'bg-[#C82828]' : 'bg-[#C48A3F]/80'} text-[10px] font-bold text-[#17211E] flex items-center justify-between px-2 select-none touch-none`}
          title="Drag to move. Ctrl/Shift+click picks several; Ctrl+G groups them; right-click for the menu."
        >
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => lockSel(!locked, picked && sel.length > 1 ? sel : [id])}
              className={`p-0.5 rounded hover:bg-black/20 ${locked ? 'bg-black/30' : ''}`}
              title={locked ? 'Locked: it cannot be moved or resized, and nothing pushes it. Click to unlock.' : 'Lock this panel in place'}
            >
              {locked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
            </button>
            {id.startsWith('custom_') ? 'Panel' : id}
            {me?.group && <span className="px-1 rounded bg-black/25" title="Grouped: dragging one moves them all">group</span>}
          </span>
          {deletable && (
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => removePanel(id)} className="p-0.5 rounded hover:bg-black/20" title="Delete this panel">
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        {!locked &&
          HANDLES.map((h) => (
            <div key={h.k} data-no-apptext onPointerDown={(e) => startDrag(e, id, h.e)} className={`absolute z-30 select-none touch-none ${h.cls}`} style={{ cursor: h.cur }} title="Drag to resize" />
          ))}
      </>
    );
  };
  const anyGrouped = L.rects.some((r) => sel.includes(r.id) && r.group);
  const anyLocked = L.rects.some((r) => sel.includes(r.id) && r.locked);
  const menuEl = editing && menu && (
    <div data-no-apptext onPointerDown={(e) => e.stopPropagation()} className="fixed z-[100] min-w-[11rem] rounded-lg bg-[#17211E] border border-[#C48A3F]/70 shadow-xl text-xs text-[#F5F0E1] py-1" style={{ left: menu.x, top: menu.y }}>
      {sel.length >= 2 && <button type="button" className="block w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { groupSel(); setMenu(null); }}>Group {sel.length} panels (Ctrl+G)</button>}
      {anyGrouped && <button type="button" className="block w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { ungroupSel(); setMenu(null); }}>Ungroup (Ctrl+Shift+G)</button>}
      <button type="button" className="block w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { lockSel(!anyLocked); setMenu(null); }}>{anyLocked ? 'Unlock' : 'Lock'} {sel.length > 1 ? `${sel.length} panels` : 'this panel'}</button>
    </div>
  );

  // Guides of Panel sizing mode, behind the panels: the snap grid, and the lines that bound each panel's gap.
  const guideLayer = editing && (guides.grid || guides.gaps) && (
    <svg data-no-apptext className="absolute left-0 top-0 pointer-events-none" width={boxW} height={height} style={{ zIndex: 0 }} aria-hidden>
      {guides.grid && GRID >= 4 && (
        <>
          <defs>
            <pattern id="pg-grid" width={GRID} height={GRID} patternUnits="userSpaceOnUse">
              <path d={`M ${GRID} 0 L 0 0 0 ${GRID}`} fill="none" stroke="rgba(245,240,225,0.09)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width={boxW} height={height} fill="url(#pg-grid)" />
        </>
      )}
      {guides.gaps &&
        effRects.map((r) => {
          const l = r.x * boxW, rt = (r.x + r.w) * boxW, t = r.y, b = r.y + r.h;
          const st = { stroke: 'rgba(92,225,230,0.75)', strokeWidth: 1, strokeDasharray: '5 4' } as const;
          return (
            <g key={r.id}>
              {[l - gapEff, rt + gapEff].map((x, i) => <line key={'v' + i} x1={x} x2={x} y1={Math.max(0, t - gapEff - 30)} y2={b + gapEff + 30} {...st} />)}
              {[t - gapEff, b + gapEff].map((y, i) => <line key={'h' + i} y1={y} y2={y} x1={Math.max(0, l - gapEff - 30)} x2={rt + gapEff + 30} {...st} />)}
            </g>
          );
        })}
    </svg>
  );

  const phoneScale = phone ? Math.min(1, Math.max(0.15, (vw - 2 * EDGE) / PHONE_DESIGN_W)) : 1;
  return (
    <div style={{ width: vw, marginLeft: `calc(50% - ${vw / 2}px)`, paddingLeft: EDGE, paddingRight: EDGE, boxSizing: 'border-box', ...(phone ? { overflow: 'hidden', height: height * phoneScale } : {}) }}>
    <div ref={boxRef} className={phone ? 'relative' : 'w-full relative'} style={phone ? { height, width: PHONE_DESIGN_W, transform: `scale(${phoneScale})`, transformOrigin: '0 0' } : { height }}>
      {guideLayer}
      {menuEl}
      {kids.map((k, i) => {
        const id = k.props['data-panel-id'];
        // A panel added after the layout was saved has no rect yet: it goes under the others until it is placed.
        const r = id ? rectOf(id) ?? { id, x: 0.7, y: bottomMost + GAP_DEFAULT, w: 0.3, h: 200 } : undefined;
        if (!id || !r) return null;
        return (
          <div key={id ?? i} data-panel-id={id} data-pgfixed={r.fixedH ? 'h' : snapOn ? 's' : undefined} className="absolute" style={placeStyle(r)}>
            <div className={`rounded-2xl ${editing ? 'outline outline-2 outline-dashed outline-[#C48A3F]/70' : ''}`} style={r.fixedH || snapOn ? { height: '100%' } : undefined}>{k}</div>
            {chrome(id, false)}
          </div>
        );
      })}
      {L.custom.map((c) => {
        const r = rectOf(c.id);
        if (!r) return null;
        return (
          <div key={c.id} data-panel-id={c.id} data-pgfixed={r.fixedH ? 'h' : snapOn ? 's' : undefined} className="absolute" style={placeStyle(r)}>
            <div className={`rounded-2xl bg-[#0C2A1D]/85 border border-white/10 p-5 ${editing ? 'pt-8 outline outline-2 outline-dashed outline-[#C48A3F]/70' : ''}`} style={r.fixedH || snapOn ? { height: '100%', boxSizing: 'border-box' } : undefined}>
              {editing ? (
                <div data-no-apptext className="space-y-2 flex flex-col">
                  <input value={c.title} onChange={(e) => patchCustom(c.id, { title: e.target.value })} placeholder="Title" className="w-full rounded-lg bg-black/30 border border-white/15 px-2.5 py-1.5 text-sm text-[#F5F0E1]" />
                  <textarea value={c.body} onChange={(e) => patchCustom(c.id, { body: e.target.value })} placeholder="Body text" className="w-full h-32 rounded-lg bg-black/30 border border-white/15 px-2.5 py-1.5 text-xs text-[#DCEBE2]" />
                </div>
              ) : (
                <>
                  {c.title && <h2 className="text-sm font-bold text-[#F5F0E1] mb-2">{c.title}</h2>}
                  {c.body && <p className="text-xs text-[#BCD6C6] whitespace-pre-wrap">{c.body}</p>}
                </>
              )}
              <BlockHost panel={c.id} className="mt-3" />
            </div>
            {chrome(c.id, true)}
          </div>
        );
      })}
      {editing && (
        <div className="absolute left-0 right-0 flex gap-2" style={{ top: height - 48 }} data-no-apptext>
          <button type="button" onClick={addPanel} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#C48A3F] text-[#17211E] text-xs font-bold">
            <Plus className="w-3.5 h-3.5" /> Add panel
          </button>
          <button type="button" onClick={() => window.dispatchEvent(new Event('chroma:reset-panels'))} className="px-3 py-2 rounded-lg border border-white/20 text-xs text-[#BCD6C6]" title="Back to the original grid">
            Reset layout
          </button>
        </div>
      )}
    </div>
    </div>
  );
}
