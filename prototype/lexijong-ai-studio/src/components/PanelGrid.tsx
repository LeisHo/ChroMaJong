import { Children, cloneElement, isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { useDevValues } from '../devpanel/devSettings.ts';
import { setPanelLayout, usePanelLayout, type PanelLayout, type PanelRect } from '../devpanel/panelLayout.ts';

const GAP_DEFAULT = 20; // spacing between panels (dev panel App Look > Sizes > Panel gap): panels snap to this distance
const SNAP = 12;
const MIN_W = 0.1;
const MIN_H = 80;

/** Snap a moving/resizing rect (in px) to the edges of the other panels, at the grid spacing. */
function snapValue(v: number, targets: number[]): number {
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

/**
 * Container of the startup page panels. Without a saved layout (and outside panel sizing mode) it is the original responsive
 * grid. With a layout, on wide screens, each panel sits where it was put. Panels are children with a data-panel-id.
 */
export function PanelGrid({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const dev = useDevValues();
  const gapRaw = Number(dev.sliderUiPanelGap);
  const GAP = Number.isFinite(gapRaw) && gapRaw >= 0 ? gapRaw : GAP_DEFAULT;
  const layout = usePanelLayout();
  const editing = enabled && dev.chkUiPanelEdit === true && typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
  const boxRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);
  const [draft, setDraft] = useState<PanelLayout | null>(null);
  const [boxW, setBoxW] = useState(1200);
  useEffect(() => {
    const on = () => {
      setWide(window.innerWidth >= 1024);
      if (boxRef.current) setBoxW(boxRef.current.clientWidth || 1200);
    };
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  const kids = Children.toArray(children).filter(isValidElement) as ReactElement<{ 'data-panel-id'?: string }>[];

  // Entering sizing mode without a layout: start from where the panels are now.
  useLayoutEffect(() => {
    if (!editing || layout || !boxRef.current) return;
    const box = boxRef.current.getBoundingClientRect();
    const rects: PanelRect[] = [];
    boxRef.current.querySelectorAll<HTMLElement>(':scope > [data-panel-id]').forEach((el) => {
      const r = el.getBoundingClientRect();
      rects.push({ id: el.dataset.panelId as string, x: (r.left - box.left) / box.width, y: r.top - box.top, w: r.width / box.width, h: r.height });
    });
    if (rects.length) setPanelLayout({ rects, custom: [] });
  }, [editing, layout]);

  const L = draft ?? layout;
  const free = enabled && wide && !!L && (editing || !!layout);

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

  const rectOf = (id: string): PanelRect | undefined => L.rects.find((r) => r.id === id);
  // Saved layouts are spaced 20px apart; the panel gap slider widens or narrows that live by moving each panel's inner edges
  // (edges on the outside of the layout stay put).
  const bottomMost = Math.max(0, ...L.rects.map((r) => r.y + r.h));
  const placeStyle = (r: PanelRect): React.CSSProperties => {
    const d = (GAP - GAP_DEFAULT) / 2;
    const dl = r.x > 0.001 ? d : 0;
    const dr = r.x + r.w < 0.999 ? d : 0;
    const dt = r.y > 1 ? d : 0;
    const db = r.y + r.h < bottomMost - 1 ? d : 0;
    return { left: `calc(${r.x * 100}% + ${dl}px)`, top: r.y + dt, width: `calc(${r.w * 100}% - ${dl + dr}px)`, height: Math.max(20, r.h - dt - db) };
  };
  const height = Math.max(200, ...L.rects.map((r) => r.y + r.h)) + (editing ? 60 : 0);
  const commit = (next: PanelLayout) => setPanelLayout(next);

  const startDrag = (e: React.PointerEvent, id: string, mode: 'move' | 'resize') => {
    e.preventDefault();
    e.stopPropagation();
    const start = rectOf(id);
    if (!start) return;
    const others = L.rects.filter((r) => r.id !== id);
    const px = (r: PanelRect) => ({ l: r.x * boxW, t: r.y, r: (r.x + r.w) * boxW, b: r.y + r.h });
    const xs = (extra: number[] = []) => [0, boxW, ...extra, ...others.flatMap((o) => [px(o).l, px(o).r, px(o).l - GAP_DEFAULT, px(o).r + GAP_DEFAULT])];
    const ys = [0, ...others.flatMap((o) => [px(o).t, px(o).b, px(o).t - GAP_DEFAULT, px(o).b + GAP_DEFAULT])];
    const sx = e.clientX;
    const sy = e.clientY;
    const base = L;
    const update = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      let nx = start.x * boxW;
      let ny = start.y;
      let nw = start.w * boxW;
      let nh = start.h;
      if (mode === 'move') {
        nx += dx;
        ny += dy;
        // Snap the left or right edge, whichever is closer to a target.
        const sl = snapValue(nx, xs());
        const sr = snapValue(nx + nw, xs()) - nw;
        nx = Math.abs(sl - nx) <= Math.abs(sr - nx) ? sl : sr;
        const st = snapValue(ny, ys);
        const sb = snapValue(ny + nh, ys) - nh;
        ny = Math.abs(st - ny) <= Math.abs(sb - ny) ? st : sb;
        nx = Math.max(0, Math.min(boxW - nw, nx));
        ny = Math.max(0, ny);
      } else {
        nw = Math.max(MIN_W * boxW, snapValue(nx + nw + dx, xs()) - nx);
        nh = Math.max(MIN_H, snapValue(ny + nh + dy, ys) - ny);
        nw = Math.min(nw, boxW - nx);
      }
      setDraft({ ...base, rects: base.rects.map((r) => (r.id === id ? { ...r, x: nx / boxW, y: ny, w: nw / boxW, h: nh } : r)) });
    };
    const done = () => {
      window.removeEventListener('pointermove', update);
      window.removeEventListener('pointerup', done);
      setDraft((d) => {
        if (d) commit(d);
        return null;
      });
    };
    window.addEventListener('pointermove', update);
    window.addEventListener('pointerup', done);
  };

  const addPanel = () => {
    const id = `custom_${Date.now().toString(36)}`;
    const y = Math.max(0, ...L.rects.map((r) => r.y + r.h)) + GAP_DEFAULT;
    commit({ rects: [...L.rects, { id, x: 0, y, w: 0.3, h: 200 }], custom: [...L.custom, { id, title: '', body: '' }] });
  };
  const removePanel = (id: string) => commit({ rects: L.rects.filter((r) => r.id !== id), custom: L.custom.filter((c) => c.id !== id) });
  const patchCustom = (id: string, p: { title?: string; body?: string }) => commit({ ...L, custom: L.custom.map((c) => (c.id === id ? { ...c, ...p } : c)) });

  const chrome = (id: string, deletable: boolean) =>
    editing && (
      <>
        <div
          onPointerDown={(e) => startDrag(e, id, 'move')}
          className="absolute top-0 left-0 right-0 h-6 z-20 cursor-move bg-[#C48A3F]/80 text-[10px] font-bold text-[#17211E] flex items-center justify-between px-2 select-none touch-none"
        >
          <span>{id.startsWith('custom_') ? 'Panel' : id}</span>
          {deletable && (
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => removePanel(id)} className="p-0.5 rounded hover:bg-black/20" title="Delete this panel">
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        <div onPointerDown={(e) => startDrag(e, id, 'resize')} className="absolute bottom-0 right-0 w-5 h-5 z-20 cursor-nwse-resize bg-[#C48A3F] rounded-tl select-none touch-none" title="Drag to resize" />
      </>
    );

  return (
    <div ref={boxRef} className="w-full relative" style={{ height }}>
      {kids.map((k, i) => {
        const id = k.props['data-panel-id'];
        const r = id ? rectOf(id) : undefined;
        if (!id || !r) return null;
        return (
          <div key={id ?? i} data-panel-id={id} className="absolute" style={placeStyle(r)}>
            <div className={`h-full overflow-auto rounded-2xl ${editing ? 'outline outline-2 outline-dashed outline-[#C48A3F]/70' : ''}`}>{cloneElement(k as ReactElement<{ style?: React.CSSProperties }>, { style: { height: '100%' } })}</div>
            {chrome(id, false)}
          </div>
        );
      })}
      {L.custom.map((c) => {
        const r = rectOf(c.id);
        if (!r) return null;
        return (
          <div key={c.id} data-panel-id={c.id} className="absolute" style={placeStyle(r)}>
            <div className={`h-full overflow-auto rounded-2xl bg-[#0C2A1D]/85 border border-white/10 p-5 ${editing ? 'pt-8 outline outline-2 outline-dashed outline-[#C48A3F]/70' : ''}`}>
              {editing ? (
                <div className="space-y-2 h-full flex flex-col">
                  <input value={c.title} onChange={(e) => patchCustom(c.id, { title: e.target.value })} placeholder="Title" className="w-full rounded-lg bg-black/30 border border-white/15 px-2.5 py-1.5 text-sm text-[#F5F0E1]" />
                  <textarea value={c.body} onChange={(e) => patchCustom(c.id, { body: e.target.value })} placeholder="Body text" className="w-full flex-1 min-h-[60px] rounded-lg bg-black/30 border border-white/15 px-2.5 py-1.5 text-xs text-[#DCEBE2]" />
                </div>
              ) : (
                <>
                  {c.title && <h2 className="text-sm font-bold text-[#F5F0E1] mb-2">{c.title}</h2>}
                  {c.body && <p className="text-xs text-[#BCD6C6] whitespace-pre-wrap">{c.body}</p>}
                </>
              )}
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
          <button type="button" onClick={() => setPanelLayout(null)} className="px-3 py-2 rounded-lg border border-white/20 text-xs text-[#BCD6C6]" title="Back to the original grid">
            Reset layout
          </button>
        </div>
      )}
    </div>
  );
}
