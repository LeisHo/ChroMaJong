import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, GripVertical, Maximize2, RotateCcw, Shuffle } from 'lucide-react';
import { activateDeck, copiesOf, scoreTileGroups } from '../../../shared/mauveProbability.ts';
import { COLOR_HEX, PROP_NAME, TILE_META, TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import type { DeckGameDef } from '../../../shared/deckGame.ts';
import { loadPlayableDecks, resolveMainDeck } from '../../deckPlay.ts';
import { useDevValues } from '../../devpanel/devSettings.ts';
import { SketchTile } from '../sketcher/SketchTile.tsx';
import { bestSplit } from '../sketcher/ScoreBench.tsx';
import { CopyExampleButton, CopyAllExamplesButton, copyText } from '../sketcher/CopyHandButton.tsx';
import { buildHandExport, parseHandsText } from '../sketcher/handShare.ts';
import { defaultViz, dominantValue, handFacts, handTypesOfDeck, loadViz, qualify, type Qualification, saveViz, vizScoring, vizUid, type VizHand, type VizState } from './vizModel.ts';
import { VizScene, valueName, type SceneModel } from './vizScene.ts';

/** Hand types get colors along a linear gradient (blue for the fewest points to red for the most). */
const cap1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
function gradColor(i: number, n: number, from = 215, to = 0): string {
  const h = n <= 1 ? from : from + ((to - from) * i) / (n - 1);
  const sN = 0.75, lN = 0.55;
  const a = sN * Math.min(lN, 1 - lN);
  const f = (k: number) => {
    const kk = (k + h / 30) % 12;
    const c = lN - a * Math.max(-1, Math.min(kk - 3, 9 - kk, 1));
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** A full winning hand: four sets of three and a pair. */
const FULL_HAND = 14;
const btn = 'px-2.5 py-1 rounded-lg text-xs border border-white/15 hover:bg-white/10';
const btnGo = 'px-2.5 py-1 rounded-lg text-xs border border-emerald-400/50 text-emerald-300 hover:bg-white/10 disabled:opacity-40';

function Section({ title, open, onToggle, children, right }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-[#0C2A1D] border border-white/10">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button type="button" onClick={onToggle} className="p-0.5 rounded hover:bg-white/10" aria-expanded={open} aria-label={`Collapse or expand ${title}`}>
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        <h2 className="font-semibold text-xs flex-1">{title}</h2>
        {right}
      </div>
      {open && <div className="px-2 pb-2 space-y-2">{children}</div>}
    </section>
  );
}

/** Hands of the deck are drawn with its own tile art. */
function TileRow({ groups, left }: { groups: string[][]; left?: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {groups.map((g, i) => (
        <div key={i} className="flex gap-0.5 p-0.5 rounded-md border border-white/10">
          {g.map((k, j) => (TILE_META[k] ? <SketchTile key={j} tile={TILE_META[k]} size="dict" /> : <span key={j} className="text-[9px] text-red-300">?{k}</span>))}
        </div>
      ))}
      {left && left.length > 0 && (
        <div className="flex gap-0.5 p-0.5 rounded-md border border-dashed border-amber-300/50">
          {left.map((k, j) => (TILE_META[k] ? <SketchTile key={j} tile={TILE_META[k]} size="dict" /> : null))}
        </div>
      )}
    </div>
  );
}

/** One hand in the left list. Memoized: a hover, a slider or a camera move never re-renders the 900 cards. */
const HandCard = memo(function HandCard({ h, i, q, lesser, blocked, blockedName, maxPer, selected, names, onSelect, onEdit, onDelete }: {
  h: VizHand;
  i: number;
  q: ReturnType<typeof qualify> | undefined;
  lesser: boolean;
  blocked: string | undefined;
  blockedName: string;
  maxPer: number;
  selected: boolean;
  names: Map<string, string>;
  onSelect: (id: string) => void;
  onEdit: (h: VizHand) => void;
  onDelete: (id: string) => void;
}) {
  const nm = (id: string) => names.get(id) ?? id;
  return (
    <div onClick={() => onSelect(h.id)} className={`rounded-lg bg-[#12392A] border px-2 py-1.5 space-y-1 cursor-pointer ${blocked ? 'opacity-55' : ''} ${selected ? 'border-[#F4B942]' : 'border-white/10'}`}>
      <div className="flex items-center gap-2 text-[11px]">
        <strong className="text-[#DCEBE2] truncate">{i + 1}. {h.title}</strong>
        <span className="text-emerald-300 tabular-nums">{q?.total ?? 0} pts</span>
        <span className="ml-auto flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <CopyExampleButton groups={h.groups} left={h.left} title={h.title} />
          <button type="button" className="text-emerald-300 hover:underline" onClick={() => onEdit(h)}>Edit</button>
          <button type="button" className="text-red-300 hover:underline" onClick={() => onDelete(h.id)}>Delete</button>
        </span>
      </div>
      <TileRow groups={h.groups} left={h.left} />
      <div className="text-[10px] text-[#8DB8A2]">
        {q && q.linked.length ? q.linked.map(nm).join(' · ') : 'no hand type'}
        {lesser && q && q.replaced.length > 0 && <span className="text-[#98a49d]"> · not scored: {q.replaced.filter((id) => !q.linked.includes(id)).map(nm).join(', ')}</span>}
        {q && q.lost.length > 0 && <span className="text-[#98a49d]"> · lost without specials: {q.lost.map(nm).join(', ')}</span>}
      </div>
      {blocked && <div className="text-[10px] text-amber-300">Not shown: {blockedName} already has {maxPer} units.</div>}
    </div>
  );
});

type LinkItem = { handId: string; typeId: string; style: 'normal' | 'grey' | 'faint' };
/** The lines from units to hand type markers. Memoized: only a change of links, colors, selection or highlight redraws them. */
const LinkPaths = memo(function LinkPaths({ list, typeColor, selected, active, pathEls, lineOpacity, mul }: { mul: Map<string, number>; list: LinkItem[]; typeColor: Map<string, string>; selected: string | null; active: string[] | null; lineOpacity: number; pathEls: { current: Map<string, SVGPathElement> } }) {
  return (
    <>
      {list.map((l) => {
        const sel = selected === l.handId;
        const k = `${l.handId}|${l.typeId}`;
        return (
          <path
            key={k}
            ref={(el) => { if (el) pathEls.current.set(k, el); else pathEls.current.delete(k); }}
            fill="none"
            stroke={l.style === 'grey' ? '#6d7a73' : typeColor.get(l.typeId) ?? '#888'}
            strokeWidth={sel ? 3 : 1.4}
            strokeDasharray={l.style === 'faint' ? '5 4' : undefined}
            opacity={lineOpacity * (sel ? 1 : (mul.get(l.typeId) ?? 1)) * (active !== null && !active.includes(l.typeId) ? 0.06 : 1) * (l.style === 'normal' ? (selected && !sel ? 0.25 : 0.85) : 0.35)}
          />
        );
      })}
    </>
  );
});

/** For one set: per property, whether its tiles all share a value, are all different, or mix (special tiles have no value for most properties). */
function describeSet(group: string[], props: string[]): Array<{ prop: string; text: string; kind: 'same' | 'different' | 'mixed' | 'none' }> {
  return props.map((prop) => {
    const vals: string[] = [];
    let specials = 0;
    for (const k of group) {
      const t = TYPES[TYPE_INDEX[k]];
      const v = t && !t.special ? String(t.props[prop] ?? '') : '';
      if (v) vals.push(v); else specials++;
    }
    const note = specials ? ` (${specials} special)` : '';
    const uniq = new Set(vals);
    if (vals.length === 0) return { prop, text: `no value${note}`, kind: 'none' as const };
    if (uniq.size === 1 && vals.length >= 2) return { prop, text: `${valueName(prop, vals[0])} ×${vals.length}${note}`, kind: 'same' as const };
    if (uniq.size === vals.length && vals.length >= 2) return { prop, text: `all different: ${vals.map((v) => valueName(prop, v)).join(', ')}${note}`, kind: 'different' as const };
    return { prop, text: `mixed: ${vals.map((v) => valueName(prop, v)).join(', ')}${note}`, kind: 'mixed' as const };
  });
}

/** Two-handle range slider (both ends on one track). Keeps local values while dragging and commits shortly after. */
function DualRange({ lo, hi, min, max, onCommit }: { lo: number; hi: number; min: number; max: number; onCommit: (lo: number, hi: number) => void }) {
  const [v, setV] = useState<[number, number]>([lo, hi]);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => { setV([lo, hi]); }, [lo, hi]);
  useEffect(() => () => window.clearTimeout(t.current), []);
  const set = (a: number, b: number) => { setV([a, b]); window.clearTimeout(t.current); t.current = window.setTimeout(() => onCommit(a, b), 120); };
  const span = Math.max(1, max - min);
  const thumb = '[&::-webkit-slider-thumb]:pointer-events-auto [&::-moz-range-thumb]:pointer-events-auto';
  return (
    <div className="relative h-5 flex-1 min-w-0">
      <div className="absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded bg-white/15" />
      <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-[#F4B942]" style={{ left: `${Math.min(100, Math.max(0, ((v[0] - min) / span) * 100))}%`, right: `${Math.min(100, Math.max(0, 100 - ((v[1] - min) / span) * 100))}%` }} />
      <input type="range" min={min} max={max} step={1} value={v[0]} aria-label="Range minimum" className={`absolute inset-0 w-full pointer-events-none appearance-none bg-transparent ${thumb}`} style={{ zIndex: v[0] > min + span / 2 ? 3 : 1 }} onChange={(e) => set(Math.min(Number(e.target.value), v[1]), v[1])} />
      <input type="range" min={min} max={max} step={1} value={v[1]} aria-label="Range maximum" className={`absolute inset-0 w-full pointer-events-none appearance-none bg-transparent ${thumb}`} style={{ zIndex: 2 }} onChange={(e) => set(v[0], Math.max(Number(e.target.value), v[0]))} />
    </div>
  );
}

/** The hand types a hand qualifies for: the scored ones, plus (when on) the lesser ones it meets but that are not scored. */
const qualIds = (q: Qualification | undefined, lesser: boolean): string[] => (q ? (lesser ? [...q.linked, ...q.replaced.filter((id) => !q.linked.includes(id))] : q.linked) : []);
const NOT_SCORED = 'not scored (a higher or non-stacking type is scored instead)';

/** Plain-text report of a hand for pasting into a chat: tiles by name, sets with their property values, points, hand types, and the import text. */
function buildVizHandReport(h: VizHand, q: Qualification | undefined, props: string[], types: Array<{ id: string; name: string; points: number }>, lesser: boolean): string {
  const pts = new Map(types.map((t) => [t.id, t]));
  const tileName = (k: string): string => {
    const t = TYPES[TYPE_INDEX[k]];
    if (!t) return k;
    if (t.special) return `${k} (special)`;
    return `${props.map((p) => valueName(p, String(t.props[p] ?? ''))).join(' ')} [${k}]`;
  };
  const L: string[] = [];
  L.push(`ChroMaJong hand: ${h.title}`);
  L.push(`Points: ${q?.total ?? 0}`);
  L.push('');
  h.groups.forEach((g, i) => {
    L.push(`${g.length === 2 ? 'Pair' : `Set ${i + 1}`} (${g.length} tiles): ${g.map(tileName).join(', ')}`);
    for (const d of describeSet(g, props)) L.push(`    ${PROP_NAME[d.prop] ?? d.prop}: ${d.text}`);
  });
  if (h.left.length) L.push(`Left over: ${h.left.map(tileName).join(', ')}`);
  L.push('');
  L.push(`Most used value in the whole hand: ${props.map((p) => `${PROP_NAME[p] ?? p} ${valueName(p, dominantValue(h, p)) || 'none'}`).join(', ')}`);
  const nm = (id: string) => { const t = pts.get(id); return t ? `${t.name} (${t.points} pts)` : id; };
  L.push(`Qualifies for (scored): ${q && q.linked.length ? q.linked.map(nm).join('; ') : 'no hand type'}`);
  const notScored = q ? q.replaced.filter((id) => !q.linked.includes(id)) : [];
  if (lesser && notScored.length) L.push(`Also meets, ${NOT_SCORED}: ${notScored.map(nm).join('; ')}`);
  if (q?.lost.length) L.push(`Lost when specials do not count: ${q.lost.map(nm).join('; ')}`);
  L.push('');
  L.push('Import text (paste into the visualizer):');
  L.push(buildHandExport(h.groups, h.title, h.left));
  return L.join('\n');
}

const sqBtn = 'inline-flex items-center justify-center w-8 h-8 rounded-lg border border-white/15 hover:bg-white/10';
const PANEL_GAP = 8;
const PANEL_SNAP = 12;
/** Height of the hand-type band at the bottom; the 3D view runs behind it, floating panels stay above it. */
const BAND_H = 190;

/** A panel floating over the 3D view: drag it by its header (it snaps to the window edges and to other panels), collapse it with the arrow;
 *  position and collapsed state are saved. Panels snapped below it follow when it collapses or expands. */
function FloatPanel({ id, panels, onChange, hostRef, width, defX, defY, defRight, border, bodyMax, header, children }: {
  id: string;
  panels: VizState['panels'];
  onChange: (id: string, p: { x?: number; y?: number; w?: number; collapsed?: boolean }) => void;
  hostRef: { current: HTMLDivElement | null };
  width: number;
  defX?: number;
  defY: number;
  defRight?: boolean;
  border?: string;
  /** Tailwind max-height class of the panel body. */
  bodyMax?: string;
  header: React.ReactNode;
  children: React.ReactNode;
}) {
  const p = panels[id] ?? {};
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ dx: number; dy: number } | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const elRef = useRef<HTMLDivElement>(null);
  const pending = useRef<{ h0: number; below: { id: string; y: number }[] } | null>(null);
  const [size, setSize] = useState({ w: hostRef.current?.clientWidth ?? 900, h: hostRef.current?.clientHeight ?? 600 });
  // Follows the window: a panel never stays past the sides of the browser after a resize.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const upd = () => setSize((s) => (s.w === host.clientWidth && s.h === host.clientHeight ? s : { w: host.clientWidth, h: host.clientHeight }));
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(host);
    return () => ro.disconnect();
  }, [hostRef]);
  const [rsz, setRsz] = useState<{ x: number; w: number } | null>(null);
  const rs = useRef<{ side: 'l' | 'r'; startX: number; x0: number; w0: number } | null>(null);
  const rlast = useRef<{ x: number; w: number } | null>(null);
  const w = Math.min(rsz?.w ?? p.w ?? width, Math.max(120, size.w - 2));
  const clampX = (x: number) => Math.min(Math.max(0, x), Math.max(0, size.w - w));
  const clampY = (y: number) => Math.min(Math.max(0, y), Math.max(0, size.h - BAND_H - 28));
  const base = { x: clampX(p.x ?? (defRight ? Math.max(8, size.w - width - 8) : defX ?? 8)), y: clampY(p.y ?? defY) };
  const pos = rsz ? { x: rsz.x, y: base.y } : drag ?? base;
  const others = () => [...(hostRef.current?.querySelectorAll<HTMLElement>('[data-fpanel]') ?? [])].filter((o) => o.dataset.fpanel !== id);
  /** Pulls a dragged position onto the window edges and the edges of the other panels (even gap, sides or tops lined up). */
  const snap = (x: number, y: number) => {
    const h = elRef.current?.offsetHeight ?? 100;
    const xs = [PANEL_GAP, size.w - w - PANEL_GAP];
    const ys = [PANEL_GAP];
    for (const o of others()) {
      const ox = o.offsetLeft, oy = o.offsetTop, ow = o.offsetWidth, oh = o.offsetHeight;
      const near = PANEL_SNAP * 4;
      const vOver = y < oy + oh + near && y + h > oy - near;
      const hOver = x < ox + ow + near && x + w > ox - near;
      xs.push(ox, ox + ow - w);
      ys.push(oy, oy + oh - h);
      if (vOver) xs.push(ox + ow + PANEL_GAP, ox - w - PANEL_GAP);
      if (hOver) ys.push(oy + oh + PANEL_GAP, oy - h - PANEL_GAP);
    }
    const pick = (v: number, c: number[]) => c.reduce<number | null>((b, k) => (Math.abs(k - v) <= PANEL_SNAP && (b === null || Math.abs(k - v) < Math.abs(b - v)) ? k : b), null) ?? v;
    return { x: clampX(pick(x, xs)), y: clampY(pick(y, ys)) };
  };
  /** Resizing by an edge: the width snaps to the width of a neighbouring panel (and its edges / the window edges). */
  const resizeTo = (clientX: number) => {
    const r0 = rs.current;
    if (!r0) return;
    const dx = clientX - r0.startX;
    const MIN = 220;
    const widths: number[] = [];
    const lefts: number[] = [PANEL_GAP];
    const rights: number[] = [size.w - PANEL_GAP];
    for (const o of others()) { widths.push(o.offsetWidth); lefts.push(o.offsetLeft, o.offsetLeft + o.offsetWidth + PANEL_GAP); rights.push(o.offsetLeft + o.offsetWidth, o.offsetLeft - PANEL_GAP); }
    const near = (v: number, c: number[]) => c.reduce<number | null>((b, k) => (Math.abs(k - v) <= PANEL_SNAP && (b === null || Math.abs(k - v) < Math.abs(b - v)) ? k : b), null);
    let x = r0.x0;
    let nw: number;
    if (r0.side === 'r') {
      nw = r0.w0 + dx;
      const sn = near(nw, widths) ?? (() => { const e = near(x + nw, rights); return e === null ? null : e - x; })();
      if (sn !== null) nw = sn;
      nw = Math.min(Math.max(MIN, nw), Math.max(MIN, size.w - x));
    } else {
      const right = r0.x0 + r0.w0;
      nw = r0.w0 - dx;
      const sn = near(nw, widths) ?? (() => { const e = near(right - nw, lefts); return e === null ? null : right - e; })();
      if (sn !== null) nw = sn;
      nw = Math.min(Math.max(MIN, nw), right);
      x = right - nw;
    }
    rlast.current = { x, w: nw };
    setRsz(rlast.current);
  };
  const edge = (side: 'l' | 'r') => (
    <div
      className={`absolute top-0 bottom-0 w-2 cursor-ew-resize touch-none z-10 ${side === 'l' ? '-left-1' : '-right-1'}`}
      title="Drag to change the width"
      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); rs.current = { side, startX: e.clientX, x0: base.x, w0: w }; }}
      onPointerMove={(e) => resizeTo(e.clientX)}
      onPointerUp={() => { if (rs.current && rlast.current) onChange(id, { x: rlast.current.x, w: rlast.current.w }); rs.current = null; rlast.current = null; setRsz(null); }}
    />
  );
  const toggle = () => {
    const el = elRef.current;
    if (el) {
      // Remember which panels sit right below this one (and below those), so they can follow its new height.
      const h0 = el.offsetHeight;
      const group = new Set<HTMLElement>([el]);
      const below: { id: string; y: number }[] = [];
      for (let grew = true; grew; ) {
        grew = false;
        for (const o of others()) {
          if (group.has(o)) continue;
          for (const g of group) {
            const gb = g.offsetTop + g.offsetHeight + PANEL_GAP;
            if (Math.abs(o.offsetTop - gb) <= 3 && o.offsetLeft < g.offsetLeft + g.offsetWidth && o.offsetLeft + o.offsetWidth > g.offsetLeft) {
              group.add(o);
              below.push({ id: o.dataset.fpanel ?? '', y: o.offsetTop });
              grew = true;
              break;
            }
          }
        }
      }
      pending.current = { h0, below };
    }
    onChange(id, { collapsed: !p.collapsed });
  };
  useLayoutEffect(() => {
    const pd = pending.current;
    pending.current = null;
    if (!pd || !elRef.current) return;
    const d = elRef.current.offsetHeight - pd.h0;
    if (d) for (const b of pd.below) onChange(b.id, { y: Math.max(0, b.y + d) });
  }, [p.collapsed]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={elRef} data-fpanel={id} className={`absolute z-20 rounded-xl bg-[#0C2A1D]/95 border ${border ?? 'border-white/20'} shadow-xl`} style={{ left: pos.x, top: pos.y, width: w }}>
      {edge('l')}
      {edge('r')}
      <div
        className="flex items-center gap-2 px-2 py-1 text-[11px] cursor-move select-none touch-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button, input, a')) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          start.current = { dx: e.clientX - base.x, dy: e.clientY - base.y };
        }}
        onPointerMove={(e) => { if (start.current) { last.current = snap(e.clientX - start.current.dx, e.clientY - start.current.dy); setDrag(last.current); } }}
        onPointerUp={() => { if (start.current && last.current) onChange(id, { x: last.current.x, y: last.current.y }); start.current = null; last.current = null; setDrag(null); }}
      >
        <button type="button" className="text-[#8DB8A2] hover:text-white w-4" aria-label={p.collapsed ? 'Expand panel' : 'Collapse panel'} onClick={toggle}>{p.collapsed ? '▸' : '▾'}</button>
        {header}
      </div>
      {!p.collapsed && <div className={`px-2 pb-2 ${bodyMax ?? 'max-h-[min(70vh,calc(100vh-260px))]'} overflow-y-auto`}>{children}</div>}
    </div>
  );
}

/** Range slider that keeps its own value while dragging and commits (debounced) so the scene is not rebuilt on every tick. */
function DRange({ value, onCommit, min, max, step, className, ...rest }: { value: number; onCommit: (v: number) => void; min: number; max: number; step: number; className?: string; 'aria-label'?: string }) {
  const [local, setLocal] = useState(value);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => { setLocal(value); }, [value]);
  useEffect(() => () => window.clearTimeout(t.current), []);
  return <input type="range" min={min} max={max} step={step} value={local} className={className} {...rest}
    onChange={(e) => { const v = Number(e.target.value); setLocal(v); window.clearTimeout(t.current); t.current = window.setTimeout(() => onCommit(v), 120); }} />;
}
export function HandVisualizer({ onBack }: { onBack: () => void }) {
  const devVals = useDevValues();
  // The main deck, re-read now and then (the copy saved on GitHub can arrive a moment after the page opens). The page only
  // re-renders when the deck actually changed.
  const deckRef = useRef<{ sig: string; deck: DeckGameDef | null }>({ sig: '', deck: null });
  const deckIdRef = useRef<string>('');
  const deckNamesRef = useRef('');
  const [deckList, setDeckList] = useState<{ id: string; name: string }[]>([]);
  const devValsRef = useRef(devVals);
  devValsRef.current = devVals;
  const readDeck = (): boolean => {
    const all = loadPlayableDecks();
    const d = (deckIdRef.current ? all.find((x) => x.id === deckIdRef.current) : undefined) ?? resolveMainDeck(all, devValsRef.current);
    const names = all.map((x) => `${x.id}\u0001${x.name}`).join('\u0002');
    if (names !== deckNamesRef.current) {
      deckNamesRef.current = names;
      setDeckList(all.map((x) => ({ id: x.id, name: x.name })));
    }
    const sig = d ? `${d.id}|${JSON.stringify(d.cfg)}|${JSON.stringify((d.scoring.customHandRules ?? []).map((r) => [r.conId, r.name, r.points, r.slots.length]))}|${JSON.stringify((d.studies ?? []).map((c) => [c.id, c.points, c.off]))}` : '';
    if (sig === deckRef.current.sig) return false;
    deckRef.current = { sig, deck: d };
    return true;
  };
  const [deck, setDeck] = useState<DeckGameDef | null>(() => {
    readDeck();
    return deckRef.current.deck;
  });
  useEffect(() => {
    const run = () => {
      if (readDeck()) setDeck(deckRef.current.deck);
    };
    run();
    const t = setInterval(run, 2500);
    return () => clearInterval(t);
  }, [devVals]);
  // Activate before anything reads the tile list or scores a hand.
  const ready = useMemo(() => {
    if (!deck) return null;
    activateDeck(deck.cfg, vizScoring(deck));
    return { tiles: [...TYPES], types: handTypesOfDeck(), props: [...deck.cfg.props] as string[] };
  }, [deck]);

  const [viz, setViz] = useState<VizState>(() => ({ ...loadViz(), deckId: '' })) // opens on the main deck; a deck picked here lasts until reload;
  // Picking another deck changes the hand types (and everything scored from them) on this page.
  useEffect(() => {
    if (deckIdRef.current === viz.deckId) return;
    deckIdRef.current = viz.deckId;
    if (readDeck()) setDeck(deckRef.current.deck);
  }, [viz.deckId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every change is saved in the browser at once and goes to GitHub through the saves sync a few seconds later.
  useEffect(() => {
    const t = setTimeout(() => saveViz(viz), 300);
    return () => clearTimeout(t);
  }, [viz]);
  const patch = useCallback((p: Partial<VizState>) => setViz((v) => ({ ...v, ...p })), []);

  const axisOrder = useMemo(() => {
    const props = ready?.props ?? [];
    return [...viz.axisOrder.filter((p) => props.includes(p)), ...props.filter((p) => !viz.axisOrder.includes(p))];
  }, [viz.axisOrder, ready]);

  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Hover: only the hand id is state (so the page re-renders when it changes); the popup follows the mouse without re-rendering.
  const [hoverId, setHoverId] = useState<string | null>(null);
  const hoverPos = useRef({ x: 0, y: 0 });
  const popupRef = useRef<HTMLDivElement>(null);
  const placePopup = useCallback(() => {
    const el = popupRef.current;
    const host = hostRef.current;
    if (!el || !host) return;
    const rect = host.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(hoverPos.current.x - rect.left + 14, rect.width - 330))}px`;
    el.style.top = `${Math.max(4, Math.min(hoverPos.current.y - rect.top + 14, rect.height - 190))}px`;
  }, []);
  const [open, setOpen] = useState({ hands: true, grid: true });

  // ---- which hand types each hand reaches ----
  const quals = useMemo(() => {
    const m = new Map<string, ReturnType<typeof qualify>>();
    if (!ready) return m;
    for (const h of viz.hands) m.set(h.id, qualify(h, viz.specials));
    return m;
  }, [ready, viz.hands, viz.specials]);
  const typeIds = useMemo(() => new Set((ready?.types ?? []).map((t) => t.id)), [ready]);
  const typeColor = useMemo(() => new Map((ready?.types ?? []).map((t, i, a) => [t.id, viz.typeColors[t.id] ?? gradColor(i, a.length, viz.gradFrom, viz.gradTo)])), [ready, viz.gradFrom, viz.gradTo, viz.typeColors]);

  // Hand types unticked in the Filters panel: their units and lines are removed (a hand that also scores a ticked type stays, without the line to the unticked one).
  const hiddenSet = useMemo(() => new Set(viz.hiddenTypes), [viz.hiddenTypes]);
  // Ticks in the Filters panel are a draft until Apply is pressed (one refresh for many clicks); only the applied list is used and saved.
  const [draftHidden, setDraftHidden] = useState<string[] | null>(null);
  const draft = draftHidden ?? viz.hiddenTypes;
  const draftDirty = draftHidden !== null && (draftHidden.length !== viz.hiddenTypes.length || draftHidden.some((x) => !viz.hiddenTypes.includes(x)));
  const qIdsOf = (id: string) => qualIds(quals.get(id), viz.lesser).filter((x) => !hiddenSet.has(x));
  const pool = useMemo(() => {
    if (!hiddenSet.size) return viz.hands;
    return viz.hands.filter((h) => {
      const ids = qualIds(quals.get(h.id), viz.lesser).filter((x) => typeIds.has(x));
      return ids.length ? ids.some((x) => !hiddenSet.has(x)) : !hiddenSet.has('__none');
    });
  }, [viz.hands, hiddenSet, quals, viz.lesser, typeIds]);

  // Randomize: a seed (not saved) that re-picks which hands are shown under the cap and re-sorts the units inside each block.
  const [seed, setSeed] = useState(0);
  const rndKey = useMemo(() => {
    const m = new Map<string, number>();
    if (!seed) return m;
    for (const h of viz.hands) {
      let x = (seed * 2654435761) ^ [...h.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
      x = Math.imul(x ^ (x >>> 15), 2246822519);
      x = Math.imul(x ^ (x >>> 13), 3266489917);
      m.set(h.id, ((x ^ (x >>> 16)) >>> 0) / 4294967296 + 1e-9);
    }
    return m;
  }, [seed, viz.hands]);

  // A hand that qualifies for a type that is already full (max units) is not shown. Hands are taken in the order they were added.
  // Where a hand is drawn: in the property matrix (null), or in a separate group of the same scene: "outside" = it does not
  // place in the matrix (it holds a quad, or has no dominant value on a sort property, e.g. all special tiles); "none" = it
  // matches no hand type.
  const placeOf = (h: VizHand): 'outside' | 'none' | null => {
    if (h.groups.some((g) => g.length >= 4) || axisOrder.slice(0, 3).some((p) => !dominantValue(h, p))) return 'outside';
    return (quals.get(h.id)?.linked ?? []).some((id) => typeIds.has(id)) ? null : 'none';
  };
  // Filters: a hand matches when it passes every filter that is on. Matching units stay lit; the rest are dimmed.
  const ptsMax = useMemo(() => Math.max(1, ...viz.hands.map((h) => quals.get(h.id)?.total ?? 0)), [viz.hands, quals]);
  const typesMax = Math.max(1, ready?.types.length ?? 1);
  const filterOn = viz.fPts !== null || viz.fTypes !== null || viz.fTriple || viz.fQuad || viz.fSp3 || viz.fSp2 || viz.fClover;
  const filterMatch = useMemo(() => {
    if (!filterOn) return null;
    const out = new Map<string, boolean>();
    for (const h of viz.hands) {
      const q = quals.get(h.id);
      const pts = q?.total ?? 0;
      const nTypes = qualIds(q, viz.lesser).filter((id) => typeIds.has(id)).length;
      const f = handFacts(h);
      out.set(h.id,
        (!viz.fPts || (pts >= viz.fPts[0] && pts <= viz.fPts[1])) &&
        (!viz.fTypes || (nTypes >= viz.fTypes[0] && nTypes <= viz.fTypes[1])) &&
        (!viz.fTriple || f.triple) && (!viz.fQuad || f.quad) && (!viz.fSp3 || f.sp3) && (!viz.fSp2 || f.sp2) && (!viz.fClover || f.clover));
    }
    return out;
  }, [filterOn, viz.lesser, viz.hands, viz.fPts, viz.fTypes, viz.fTriple, viz.fQuad, viz.fSp3, viz.fSp2, viz.fClover, quals, typeIds]);
  const shown = useMemo(() => {
    // Rarest hand types are kept first. Rarity = points (the points were set from the odds); hands of equal rarity are taken in the
    // order added, or randomly after Randomize, so Randomize never lets a commoner hand push out a rarer one.
    const pts = new Map((ready?.types ?? []).map((t) => [t.id, t.points]));
    const tier = (id: string) => Math.max(-1, ...(quals.get(id)?.linked ?? []).map((x) => pts.get(x) ?? -1));
    const ranked = pool
      .map((h, i) => ({ h, i, t: tier(h.id), r: rndKey.get(h.id) ?? 0 }))
      .sort((a, b) => b.t - a.t || (seed ? a.r - b.r : a.i - b.i));
    // Selection. Every pick is the hand whose values (EVERY property: color, shape, fill, ... and EVERY value of it) are the least
    // used among the hands already SHOWN, then the least used color/shape/fill combination, so a limit (Max units per hand type) never
    // fills up with one value because those hands were added first or fit under the caps more easily.
    const bal = (ready?.props ?? []).length ? ready!.props : axisOrder;
    const vals = new Map<string, string[]>(pool.map((h) => [h.id, bal.map((p) => dominantValue(h, p))]));
    const cellOf = (h: VizHand) => axisOrder.slice(0, 3).map((p) => dominantValue(h, p)).join('|');
    const used = bal.map(() => new Map<string, number>());
    const counts = new Map<string, number>();
    const cells = new Map<string, number>();
    const visible = new Set<string>();
    const blockedBy = new Map<string, string>();
    const linkedOf = (h: VizHand) => (quals.get(h.id)?.linked ?? []).filter((id) => typeIds.has(id));
    // A 0-point type is very common, so it only limits hands that have no paying type; it never pushes out hands of paying types.
    const limiting = (h: VizHand) => {
      const l = linkedOf(h);
      return l.some((id) => (pts.get(id) ?? 0) > 0) ? l.filter((id) => (pts.get(id) ?? 0) > 0) : l;
    };
    const fits = (h: VizHand) => !limiting(h).some((id) => (counts.get(id) ?? 0) >= viz.maxPer);
    const add = (h: VizHand) => {
      visible.add(h.id);
      if (!placeOf(h)) {
        // Only hands drawn in the matrix count toward the balance.
        const cell = cellOf(h);
        cells.set(cell, (cells.get(cell) ?? 0) + 1);
        vals.get(h.id)!.forEach((x, j) => used[j].set(x, (used[j].get(x) ?? 0) + 1));
      }
      for (const id of linkedOf(h)) counts.set(id, (counts.get(id) ?? 0) + 1);
    };
    const score = (h: VizHand) => {
      const v = vals.get(h.id)!;
      let sc = 0;
      for (let j = 0; j < v.length; j++) sc += used[j].get(v[j]) ?? 0;
      return sc + 0.5 * (cells.get(cellOf(h)) ?? 0);
    };
    // 1) Reach the minimum desired units per type group (a color/shape/fill combination) first, thinnest group first.
    if (viz.minCell > 0) {
      for (;;) {
        let best: VizHand | null = null;
        let bk: [number, number, number] = [Infinity, 0, 0];
        for (const x of ranked) {
          const h = x.h;
          if (visible.has(h.id) || placeOf(h) || !fits(h)) continue;
          const c = cells.get(cellOf(h)) ?? 0;
          if (c >= viz.minCell) continue;
          const k: [number, number, number] = [c, -x.t, score(h)];
          if (!best || k[0] < bk[0] || (k[0] === bk[0] && (k[1] < bk[1] || (k[1] === bk[1] && k[2] < bk[2])))) {
            best = h;
            bk = k;
          }
        }
        if (!best) break;
        add(best);
      }
    }
    // 2) Everything else that can still be shown: rarest tier first; inside a tier the least represented values first.
    for (let a = 0; a < ranked.length; ) {
      let b = a;
      while (b < ranked.length && ranked[b].t === ranked[a].t) b++;
      const pool = ranked.slice(a, b).map((x) => x.h).filter((h) => !visible.has(h.id));
      for (;;) {
        let bi = -1;
        let bs = Infinity;
        for (let i = 0; i < pool.length; i++) {
          if (!fits(pool[i])) continue;
          const sc = score(pool[i]);
          if (sc < bs) {
            bs = sc;
            bi = i;
          }
        }
        if (bi < 0) break;
        add(pool.splice(bi, 1)[0]);
      }
      a = b;
    }
    for (const h of pool) if (!visible.has(h.id)) blockedBy.set(h.id, limiting(h).find((id) => (counts.get(id) ?? 0) >= viz.maxPer) ?? '');
    return { counts, visible, blockedBy };
  }, [pool, viz.maxPer, viz.minCell, axisOrder, quals, typeIds, ready, seed, rndKey]);

  // Units shown per hand type (for the marker): scored links, plus the lesser ones when included.
  const typeUnits = useMemo(() => {
    const out = new Map<string, number>();
    for (const h of viz.hands) {
      if (!shown.visible.has(h.id)) continue;
      for (const id of qualIds(quals.get(h.id), viz.lesser)) if (!hiddenSet.has(id)) out.set(id, (out.get(id) ?? 0) + 1);
    }
    return out;
  }, [viz.hands, viz.lesser, shown, quals, hiddenSet]);
  const links = useMemo(() => {
    const out: Array<{ handId: string; typeId: string; style: 'normal' | 'grey' | 'faint' }> = [];
    const hadLost = new Set<string>();
    for (const h of viz.hands) {
      if (!shown.visible.has(h.id)) continue;
      const q = quals.get(h.id);
      if (!q) continue;
      for (const id of q.linked) if (typeIds.has(id) && !hiddenSet.has(id)) out.push({ handId: h.id, typeId: id, style: 'normal' });
      for (const id of q.lost) if (typeIds.has(id) && !hiddenSet.has(id)) { out.push({ handId: h.id, typeId: id, style: 'grey' }); hadLost.add(id); }
      if (viz.lesser) for (const id of q.replaced) if (typeIds.has(id) && !hiddenSet.has(id) && !q.linked.includes(id)) out.push({ handId: h.id, typeId: id, style: 'faint' });
    }
    return { list: out, hadLost };
  }, [viz.hands, viz.lesser, shown, quals, typeIds, hiddenSet]);
  // Hand types with many lines get thinner lines, so they look about as clear as types with few (strength = Line balance; 0 = off).
  // Reference = the typical (median) line count; types at or under it keep full strength, busier ones fade down to a floor.
  const lineMul = useMemo(() => {
    const out = new Map<string, number>();
    if (viz.lineBalance <= 0) return out;
    const n = new Map<string, number>();
    for (const l of links.list) if (l.style !== 'grey') n.set(l.typeId, (n.get(l.typeId) ?? 0) + 1);
    const counts = [...n.values()].sort((a, b) => a - b);
    if (!counts.length) return out;
    const ref = Math.max(4, counts[Math.floor(counts.length / 2)]);
    for (const [id, c] of n) out.set(id, Math.min(1, Math.max(0.1, Math.pow(ref / c, viz.lineBalance))));
    return out;
  }, [links, viz.lineBalance]);

  // ---- the 3D scene ----
  const containerRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<VizScene | null>(null);
  const framedRef = useRef(false);
  const pathEls = useRef(new Map<string, SVGPathElement>());
  const markerEls = useRef(new Map<string, HTMLElement>());
  const linksRef = useRef(links.list);
  linksRef.current = links.list;

  /** Draws the lines from each visible unit (3D, follows the camera) down to its hand-type markers (flat, never move with the 3D). */
  const redraw = useCallback(() => {
    const c = containerRef.current;
    const sc = sceneRef.current;
    const host = hostRef.current;
    if (!c || !sc || !host) return;
    const cr = c.getBoundingClientRect();
    const hr = host.getBoundingClientRect();
    const ox = hr.left - cr.left;
    const oy = hr.top - cr.top;
    // Read every marker's position once (one layout read per marker, not per line).
    const centers = new Map<string, { x: number; y: number }>();
    for (const [id, m] of markerEls.current) {
      const mr = m.getBoundingClientRect();
      centers.set(id, { x: mr.left + mr.width / 2 - cr.left, y: mr.top + mr.height / 2 - cr.top });
    }
    for (const l of linksRef.current) {
      const el = pathEls.current.get(`${l.handId}|${l.typeId}`);
      const mc = centers.get(l.typeId);
      const u = sc.screenPos(l.handId);
      if (!el || !mc || !u) continue;
      const ux = ox + u.x;
      const uy = oy + u.y;
      const mx = mc.x;
      const my = mc.y;
      const midY = (uy + my) / 2;
      el.setAttribute('d', `M${ux},${uy} C${ux},${midY} ${mx},${midY} ${mx},${my}`);
    }
  }, []);
  const redrawRef = useRef(redraw);
  redrawRef.current = redraw;

  useEffect(() => {
    if (!hostRef.current) return;
    const s = new VizScene(hostRef.current, {
      onHandPicked: (id) => setSelected((cur) => (cur === id ? null : id)),
      onEmptyRightClick: () => setSelected(null),
      onBlockMoved: (block, x) => setViz((v) => ({ ...v, blockX: { ...v.blockX, [block]: x } })),
      onHover: (id, x, y) => {
        hoverPos.current = { x, y };
        placePopup();
        setHoverId((prev) => (prev === id ? prev : id));
      },
      onFrame: () => redrawRef.current(),
    });
    sceneRef.current = s;
    return () => {
      s.dispose();
      sceneRef.current = null;
    };
  }, []);

  const sceneModel = useMemo<SceneModel | null>(() => {
    if (!ready) return null;
    return {
      tiles: ready.tiles,
      axisOrder,
      ext: viz.ext,
      colSp: viz.colSp,
      rowSp: viz.rowSp,
      unitSp: viz.unitSp,
      groupSp: viz.groupSp,
      maxCols: viz.maxCols,
      maxRows: viz.maxRows,
      unitSize: viz.unitSize,
      outlineW: viz.outlineW,
      blockX: viz.blockX,
      bottomInset: BAND_H,
      hands: viz.hands
        .filter((h) => shown.visible.has(h.id))
        .map((h) => ({
          id: h.id,
          vals: axisOrder.map((p) => dominantValue(h, p)),
          selected: h.id === selected,
          color: (axisOrder.includes('color') || ready.props.includes('color')) ? COLOR_HEX[dominantValue(h, 'color')] ?? '#e6eee9' : '#e6eee9',
          rnd: rndKey.get(h.id) ?? 0,
          outside: placeOf(h),
          dim: (viz.active !== null && placeOf(h) !== 'none' && !qIdsOf(h.id).some((id) => viz.active!.includes(id))) || (filterMatch !== null && !filterMatch.get(h.id)),
          outline: qIdsOf(h.id).filter((id) => typeIds.has(id)).map((id) => typeColor.get(id) ?? '#888888'),
        })),
    };
  }, [ready, axisOrder, viz.ext, viz.colSp, viz.rowSp, viz.unitSp, viz.groupSp, viz.maxCols, viz.maxRows, viz.unitSize, viz.outlineW, viz.blockX, rndKey, viz.active, filterMatch, viz.lesser, viz.hands, shown, selected, quals, typeIds, typeColor, hiddenSet]);
  useLayoutEffect(() => {
    redraw();
  }, [redraw, links, shown, viz.active, sceneModel]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s || !sceneModel) return;
    s.update(sceneModel);
    if (!framedRef.current && sceneModel.hands.length) {
      framedRef.current = true;
      s.fit();
    }
  }, [sceneModel]);

  // ---- hand-type markers: a flat row along the bottom ----
  const markerPos = (_id: string, i: number, n: number) => ({ x: (i + 0.5) / n, y: 0.42 });
  // ---- adding hands ----
  const [picker, setPicker] = useState<{ id: string; x: number; y: number } | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  // Any click outside the hand-type panel closes it (a click on another marker's right-click then opens that one's panel).
  useEffect(() => {
    if (!picker) return;
    const close = (e: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPicker(null);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [picker]);
  // "Highlight related": the types linked to the units of the picked type get their marker and lines lit, without turning their units on.
  // Only valid while the highlighted set is unchanged.
  const [rel, setRel] = useState<{ sig: string; ids: string[] } | null>(null);
  const relIds = rel && rel.sig === JSON.stringify(viz.active) ? rel.ids : [];
  // The hand types of the selected unit are lit too (markers and lines), without turning their units on.
  const selLinked = selected ? qualIds(quals.get(selected), viz.lesser) : [];
  // A selected unit takes over the marker/line highlight (so it also shows when every type is switched on): only the types it qualifies for stay lit.
  const lit = useMemo(() => (selLinked.length > 0 ? selLinked : viz.active === null ? null : [...viz.active, ...relIds]), [viz.active, relIds.join('|'), selLinked.join('|')]);
  const relatedOf = (id: string): string[] => {
    const hands = new Set(links.list.filter((l) => l.typeId === id && l.style !== 'grey').map((l) => l.handId));
    const out = new Set<string>([id]);
    for (const l of links.list) if (l.style !== 'grey' && hands.has(l.handId)) out.add(l.typeId);
    return [...out];
  };
  const setPanel = useCallback((id: string, p: { x?: number; y?: number; w?: number; collapsed?: boolean }) => setViz((v) => ({ ...v, panels: { ...v.panels, [id]: { ...v.panels[id], ...p } } })), []);
  const toggleType = (id: string) => {
    const cur = viz.active;
    // Turning off a type the selected unit qualifies for deselects the unit.
    if (selected && cur?.includes(id) && qualIds(quals.get(selected), viz.lesser).includes(id)) setSelected(null);
    patch({ active: cur === null ? [id] : cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  };
  const [importText, setImportText] = useState('');
  const [msg, setMsg] = useState('');
  const doImport = () => {
    const { hands, unknownTiles } = parseHandsText(importText, (k) => TYPE_INDEX[k] !== undefined);
    if (!hands.length) {
      setMsg('No copied hand found. Press "Copy example" on an example or Scoring test hand, then paste here.');
      return;
    }
    setViz((v) => ({
      ...v,
      hands: [...v.hands, ...hands.map((h, i) => ({ id: vizUid(), title: h.title || `Hand ${v.hands.length + i + 1}`, groups: h.groups, left: h.left ?? [] }))],
    }));
    setImportText('');
    setMsg(`Added ${hands.length} hand${hands.length === 1 ? '' : 's'}${unknownTiles ? `. ${unknownTiles} tiles are not in this deck, so they score nothing` : ''}.`);
  };

  // New hand / edit: pick tiles; they are cut into sets and a pair by the deck's own points.
  const [builder, setBuilder] = useState<{ editId: string | null; title: string; tiles: string[] } | null>(null);
  const split = useMemo(() => (builder && ready ? bestSplit(builder.tiles, true) : null), [builder, ready]);
  const builderScore = useMemo(() => (split ? scoreTileGroups(split.groups, true) : null), [split]);
  const used = useMemo(() => {
    const u: Record<string, number> = {};
    for (const k of builder?.tiles ?? []) u[k] = (u[k] ?? 0) + 1;
    return u;
  }, [builder]);
  const canSave = !!builder && !!split && split.left.length === 0 && builder.tiles.length === FULL_HAND;
  const saveHand = () => {
    if (!builder || !split || !canSave) return;
    const h: VizHand = { id: builder.editId ?? vizUid(), title: builder.title.trim() || `Hand ${viz.hands.length + 1}`, groups: split.groups, left: [] };
    setViz((v) => ({ ...v, hands: builder.editId ? v.hands.map((x) => (x.id === h.id ? h : x)) : [...v.hands, h] }));
    setBuilder(null);
  };
  const [groupLimit, setGroupLimit] = useState<Record<string, number>>({});
  const handIndex = useMemo(() => new Map(viz.hands.map((h, i) => [h.id, i])), [viz.hands]);
  /** One group per hand type (in marker order) holding the hands that score it, then the hands with no type. A hand shows in every group it scores. */
  const handGroups = useMemo(() => {
    const byType = new Map<string, VizHand[]>((ready?.types ?? []).map((t) => [t.id, []]));
    const none: VizHand[] = [];
    for (const h of viz.hands) {
      const ids = qualIds(quals.get(h.id), viz.lesser).filter((x) => byType.has(x));
      if (!ids.length) none.push(h);
      for (const id of ids) byType.get(id)!.push(h);
    }
    return [
      ...(ready?.types ?? []).map((t) => ({ id: t.id, name: t.name, points: t.points as number | null, color: typeColor.get(t.id) ?? '#888', hands: byType.get(t.id) ?? [] })),
      { id: '__none', name: 'No hand type', points: null as number | null, color: '#7d8a83', hands: none },
    ];
  }, [viz.hands, quals, viz.lesser, ready, typeColor]);
  const typeNames = useMemo(() => new Map((ready?.types ?? []).map((t) => [t.id, t.name])), [ready]);
  const onSelectHand = useCallback((id: string) => setSelected((s) => (s === id ? null : id)), []);
  const onEditHand = useCallback((h: VizHand) => setBuilder({ editId: h.id, title: h.title, tiles: [...h.groups.flat(), ...h.left] }), []);
  const deleteHand = useCallback((id: string) => {
    setViz((v) => ({ ...v, hands: v.hands.filter((h) => h.id !== id) }));
    setSelected((s) => (s === id ? null : s));
    setBuilder((b) => (b?.editId === id ? null : b));
  }, []);

  // ---- axis order (drag to reorder) ----
  const [dragProp, setDragProp] = useState<string | null>(null);
  const moveProp = (from: string, to: string) => {
    if (from === to) return;
    const next = axisOrder.filter((p) => p !== from);
    next.splice(next.indexOf(to), 0, from);
    patch({ axisOrder: next });
  };
  const axisRole = ['X · columns', 'Y · rows', 'Z · extrusion'];
  const typeName = (id: string) => ready?.types.find((t) => t.id === id)?.name ?? id;
  const nTypes = ready?.types.length ?? 0;

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-[#0A1F16] text-[#DCEBE2]">
      <header className="flex flex-wrap items-center gap-3 px-3 py-2 border-b border-white/10 bg-[#0C2A1D]">
        <h1 className="font-semibold text-sm">Hand visualizer</h1>
        <label className="inline-flex items-center gap-1 text-[11px] text-[#8DB8A2]" title="Pick the deck whose hand types are shown. The hand types, scores and lines change with it.">
          Deck:
          <select value={viz.deckId} onChange={(e) => patch({ deckId: e.target.value })} className="max-w-[200px] bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-xs text-[#DCEBE2]">
            <option value="">{deck && !viz.deckId ? `Main deck (${deck.name})` : 'Main deck'}</option>
            {deckList.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          {!deck && <span>No deck found yet</span>}
        </label>
        <button type="button" onClick={() => sceneRef.current?.fit()} className={sqBtn} title="Fit view: frame the whole grid" aria-label="Fit view"><Maximize2 className="w-4 h-4" /></button>
        <button type="button" onClick={() => setSeed((n) => n + 1)} className={`${sqBtn} border-emerald-400/50 text-emerald-300`} title="Randomize data set: re-pick which hands are shown (when the max units cap cuts some off) and re-sort the units inside each block" aria-label="Randomize data set"><Shuffle className="w-4 h-4" /></button>
        {seed > 0 && <button type="button" onClick={() => setSeed(0)} className={sqBtn} title="Usual order: back to the usual order" aria-label="Usual order"><RotateCcw className="w-4 h-4" /></button>}
      </header>
      {/* Fixed top panel: import, limit and sorting stay in view while the hand list scrolls. */}
      <div className="flex flex-wrap items-start gap-x-5 gap-y-2 px-3 py-2 border-b border-white/10 bg-[#0C2A1D]/70">
        <div className="flex flex-wrap items-center gap-2 min-w-[340px] flex-1">
          <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={1} placeholder='Paste copied hands here (from "Copy example" / "Copy all examples")' className="flex-1 min-w-[200px] bg-[#12392A] border border-white/15 rounded px-2 py-1 text-[11px] font-mono resize-none" />
          <button type="button" className={btnGo} disabled={!importText.trim()} onClick={doImport}>Import</button>
          <button type="button" className={btnGo} disabled={!ready} onClick={() => setBuilder({ editId: null, title: '', tiles: [] })}>New hand</button>
          {msg && <span className="text-[11px] text-[#BCD6C6]">{msg}</span>}
        </div>
        <label className="inline-flex items-center gap-1.5 text-xs" title="A hand that qualifies for a hand type that already has this many units is not shown">
          <span className="uppercase">Max units/ type</span>
          <input type="number" min={1} step={1} value={viz.maxPer} onChange={(e) => patch({ maxPer: Math.max(1, Math.round(Number(e.target.value) || 1)) })} className="w-16 bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-xs tabular-nums" />
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs" title="Minimum desired units for every type group (a color / shape / fill combination). It only picks hands for thin groups first and never hides units that could be shown; Max units per hand type still has priority.">
          <span className="uppercase">Min units/ group</span>
          <DRange min={0} max={30} step={1} value={viz.minCell} onCommit={(v) => patch({ minCell: v })} className="w-24" />
          <span className="w-6 tabular-nums">{viz.minCell === 0 ? 'off' : viz.minCell}</span>
        </label>
        <label className="inline-flex items-center gap-1 text-xs" title="Off: a hand type a hand reaches only through its special tiles is disconnected and greyed out">
          <input type="checkbox" checked={viz.specials} onChange={(e) => patch({ specials: e.target.checked })} /> Specials
        </label>
        <label className="inline-flex items-center gap-1 text-xs" title="Include the lesser hand types a hand meets but that are not scored (outranked by, or not stacking with, a scored type): lines (dashed), marker sizes, highlights, filters, panel and copied text. Points still count only the scored types.">
          <input type="checkbox" checked={viz.lesser} onChange={(e) => patch({ lesser: e.target.checked })} /> <span className="uppercase">Lesser type</span>
        </label>
        <div className="inline-flex items-center gap-1 text-xs" title="Click hand type markers to highlight them and their hands">
          <span>Hand types:</span>
          <button type="button" className={btn} onClick={() => patch({ active: (ready?.types ?? []).map((t) => t.id) })}>All on</button>
          <button type="button" className={btn} onClick={() => { if (selected && qualIds(quals.get(selected), viz.lesser).length) setSelected(null); patch({ active: [] }); }}>All off</button>
          {viz.active !== null && <button type="button" className={btn} onClick={() => patch({ active: null })}>Clear</button>}
        </div>
  <span className="ml-auto text-xs font-semibold text-[#F4B942] tabular-nums" title="Units shown: hands drawn as units (out of all imported/added hands)">{shown.visible.size} of {viz.hands.length}</span>
      </div>
      <div className="flex-1 min-h-0 flex">
        <div className="w-[340px] shrink-0 flex flex-col border-r border-white/10 min-h-0">
        <aside className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
          {builder && ready && (
            <div className="rounded-lg bg-[#12392A] border border-[#C48A3F]/50 p-2 space-y-1.5">
              <div className="flex items-center gap-2">
                <input value={builder.title} onChange={(e) => setBuilder({ ...builder, title: e.target.value })} placeholder={builder.editId ? 'Hand name' : `Hand ${viz.hands.length + 1}`} className="flex-1 bg-[#0C2A1D] border border-white/15 rounded px-2 py-0.5 text-[11px]" />
                <span className="text-[11px] tabular-nums text-[#8DB8A2]">{builder.tiles.length}/{FULL_HAND} tiles</span>
              </div>
              {split && <TileRow groups={split.groups} left={split.left} />}
              {builder.tiles.length > 0 && (
                <div className="flex flex-wrap gap-0.5">
                  {builder.tiles.map((k, i) => (
                    <button key={i} type="button" title="Click to take this tile out" onClick={() => setBuilder((b) => (b ? { ...b, tiles: b.tiles.filter((_x, j) => j !== i) } : b))}>
                      {TILE_META[k] ? <SketchTile tile={TILE_META[k]} size="dict" /> : null}
                    </button>
                  ))}
                </div>
              )}
              <div className="text-[10px] text-[#8DB8A2]">Pick tiles below. A full hand is four sets of three and a pair ({FULL_HAND} tiles); they are cut into the best sets by the deck's points.</div>
              <div className="flex flex-wrap gap-0.5 max-h-36 overflow-auto rounded-lg bg-[#0C2A1D] border border-white/10 p-1.5">
                {TYPES.map((m, i) => {
                  const left = copiesOf(i, deck!.deck) - (used[m.key] ?? 0);
                  return (
                    <button key={m.key} type="button" disabled={left <= 0 || builder.tiles.length >= FULL_HAND} title={`${m.label} (${left} left)`} className="disabled:opacity-25" onClick={() => setBuilder((b) => (b && b.tiles.length < FULL_HAND ? { ...b, tiles: [...b.tiles, m.key] } : b))}>
                      <SketchTile tile={TILE_META[m.key]} size="dict" />
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                {builderScore && <span className="text-emerald-300 tabular-nums">{Math.round(builderScore.total)} pts</span>}
                {builder.tiles.length === FULL_HAND && split && split.left.length > 0 && <span className="text-amber-300">{split.left.length} tiles fit no set</span>}
                <button type="button" className={`${btnGo} ml-auto`} disabled={!canSave} onClick={saveHand}>Save hand</button>
                <button type="button" className={btn} onClick={() => setBuilder(null)}>Cancel</button>
              </div>
            </div>
          )}
          <Section title={`Hands (${shown.visible.size}${shown.visible.size < viz.hands.length ? ` of ${viz.hands.length} shown` : ''})`} open={open.hands} onToggle={() => setOpen((o) => ({ ...o, hands: !o.hands }))} right={<CopyAllExamplesButton label="Copy all hands" hands={viz.hands.map((h) => ({ groups: h.groups, left: h.left, title: h.title }))} />}>
            {viz.hands.length === 0 && <div className="text-[11px] text-[#8DB8A2]">No hands yet. Import copied hands or press New hand above.</div>}
            {handGroups.map((g) => {
              const isOpen = viz.openGroups.includes(g.id);
              const lim = groupLimit[g.id] ?? 60;
              return (
                <div key={g.id} className="rounded-lg border border-white/10 bg-[#0C2A1D]/60">
                  <button type="button" className="w-full flex items-center gap-2 px-2 py-1 text-left text-[11px] hover:bg-white/5" onClick={() => patch({ openGroups: isOpen ? viz.openGroups.filter((x) => x !== g.id) : [...viz.openGroups, g.id] })}>
                    <span className="text-[#8DB8A2] w-3">{isOpen ? '▾' : '▸'}</span>
                    <span className="inline-block w-3 h-3 rounded-full shrink-0" style={{ background: g.color }} />
                    <span className="font-semibold truncate flex-1">{g.name}</span>
                    {g.points !== null && <span className="text-emerald-300 tabular-nums">{g.points} pts</span>}
                    <span className="text-[#BCD6C6] tabular-nums whitespace-nowrap text-right">{g.hands.length} hand{g.hands.length === 1 ? '' : 's'}</span>
                  </button>
                  {isOpen && (
                    <div className="px-1.5 pb-1.5 space-y-1.5">
                      {g.hands.length === 0 && <div className="text-[11px] text-[#8DB8A2] px-1">No hands score this type.</div>}
                      {g.hands.slice(0, lim).map((h) => (
                        <HandCard key={h.id} h={h} i={handIndex.get(h.id) ?? 0} q={quals.get(h.id)} lesser={viz.lesser} blocked={shown.blockedBy.get(h.id)} blockedName={typeName(shown.blockedBy.get(h.id) ?? '')} maxPer={viz.maxPer} selected={selected === h.id} names={typeNames} onSelect={onSelectHand} onEdit={onEditHand} onDelete={deleteHand} />
                      ))}
                      {g.hands.length > lim && <button type="button" className={btn} onClick={() => setGroupLimit((m) => ({ ...m, [g.id]: lim + 60 }))}>Show 60 more ({g.hands.length - lim} not listed; all are still in the 3D view)</button>}
                    </div>
                  )}
                </div>
              );
            })}
          </Section>
        </aside>
        </div>
        <div ref={containerRef} className="flex-1 min-w-0 relative flex flex-col bg-[#0d241b]" onContextMenu={(e) => e.preventDefault()}>
          <div ref={hostRef} className="absolute inset-0 z-[1]">
            {!deck && <div className="absolute inset-0 flex items-center justify-center text-sm text-[#8DB8A2] pointer-events-none">Waiting for the main deck (the saved "Pair copy" deck)…</div>}
            <FloatPanel id="settings" panels={viz.panels} onChange={setPanel} hostRef={hostRef} width={330} defX={8} defY={8} header={<><span className="font-semibold text-xs flex-1">Spacing and extrusion</span><button type="button" className="text-[10px] text-[#8DB8A2] hover:text-white" onClick={() => { const d = defaultViz(); patch({ unitSp: d.unitSp, groupSp: d.groupSp, ext: d.ext, maxCols: 0, maxRows: 0, unitSize: 1, outlineW: d.outlineW, lineOpacity: d.lineOpacity, lineBalance: d.lineBalance, gradFrom: d.gradFrom, gradTo: d.gradTo, typeColors: {} }); }}>Reset</button></>}>
              <div className="p-0 space-y-1 text-[11px]">
          {([['unitSize', 'Unit size', 0.3, 3, 0.05], ['outlineW', 'Outline thickness', 0.5, 10, 0.1], ['lineOpacity', 'Line opacity', 0, 1, 0.05], ['lineBalance', 'Line balance', 0, 1, 0.05], ['unitSp', 'Unit spacing', 0.9, 2.5, 0.05], ['groupSp', 'Group spacing', 0.2, 4, 0.05], ['ext', 'Extrusion amount', 0.2, 3, 0.05]] as const).map(([key, label, min, max, step]) => (
            <label key={key} className="flex items-center gap-2">
              <span className="w-28">{label}</span>
              <DRange min={min} max={key === 'ext' ? Math.max(max, viz.ext) : max} step={step} value={viz[key]} onCommit={(v) => patch({ [key]: v } as Partial<VizState>)} className="flex-1" />
              {key === 'ext' ? (
                <input type="number" min={0.05} step={0.1} value={viz.ext} aria-label="Extrusion amount" title="No upper limit: click and type a value" className="w-14 bg-[#12392A] border border-white/15 rounded px-1 py-0 text-right tabular-nums" onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) patch({ ext: v }); }} />
              ) : (
                <span className="w-9 text-right tabular-nums">{viz[key].toFixed(2)}</span>
              )}
            </label>
          ))}
          {([['maxCols', 'Max columns'], ['maxRows', 'Max rows']] as const).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2" title="Limits the shape of each property block; 0 = automatic. Sorting and display rules are unchanged (if both limits cannot hold every hand, the rows limit wins).">
              <span className="w-28">{label}</span>
              <DRange min={0} max={20} step={1} value={viz[key]} onCommit={(v) => patch({ [key]: v } as Partial<VizState>)} className="flex-1" />
              <span className="w-9 text-right tabular-nums">{viz[key] === 0 ? 'auto' : viz[key]}</span>
            </label>
          ))}
          <div className="flex items-center gap-2" title="Colors of the hand types run along this gradient, fewest points first. Right-click a marker to set its own color.">
            <span className="w-28">Type gradient</span>
            <div className="flex-1 space-y-0.5">
              <div className="h-2 rounded" style={{ background: `linear-gradient(90deg, ${Array.from({ length: 8 }, (_, k) => gradColor(k, 8, viz.gradFrom, viz.gradTo)).join(',')})` }} />
              <DRange min={0} max={360} step={1} value={viz.gradFrom} onCommit={(v) => patch({ gradFrom: v })} className="w-full" aria-label="Gradient start hue" />
              <DRange min={0} max={360} step={1} value={viz.gradTo} onCommit={(v) => patch({ gradTo: v })} className="w-full" aria-label="Gradient end hue" />
            </div>
          </div>
          <div className="text-[10px] text-[#8DB8A2]">Group spacing = gap between the property blocks.</div>
              </div>
            </FloatPanel>
            <FloatPanel id="sort" panels={viz.panels} onChange={setPanel} hostRef={hostRef} width={330} defX={350} defY={8} header={<span className="font-semibold text-xs flex-1">Sort by</span>}>
        <div className="flex flex-wrap items-center gap-1.5 text-xs pt-0.5">
          <span title="Drag to reorder: 1st = X (columns), 2nd = Y (rows), 3rd = Z (extrusion). Each hand sits in the cell of the values it mostly uses.">Sort by</span>
          {axisOrder.map((p, i) => (
            <div
              key={p}
              draggable
              onDragStart={() => setDragProp(p)}
              onDragEnd={() => setDragProp(null)}
              onDragOver={(e) => { if (dragProp) e.preventDefault(); }}
              onDrop={() => { if (dragProp) moveProp(dragProp, p); setDragProp(null); }}
              className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 cursor-grab bg-[#12392A] ${dragProp === p ? 'opacity-50 border-[#C48A3F]' : 'border-white/15'}`}
              title={axisRole[i] ?? 'not shown'}
            >
              <GripVertical className="w-3 h-3 text-[#8DB8A2]" />
              <span className="tabular-nums text-[#8DB8A2]">{i + 1}.</span>
              <strong>{PROP_NAME[p] ?? p}</strong>
              <span className="text-[10px] text-[#F4B942]">{axisRole[i] ?? ''}</span>
            </div>
          ))}
        </div>
            </FloatPanel>
            <FloatPanel id="filters" panels={viz.panels} onChange={setPanel} hostRef={hostRef} width={330} defX={350} defY={120} bodyMax="max-h-[max(120px,calc(100vh-550px))]" header={<span className="font-semibold text-xs flex-1 truncate">Filters (highlight matching units){filterOn && filterMatch ? ` · ${[...shown.visible].filter((id) => filterMatch.get(id)).length} of ${shown.visible.size} shown match` : ''}</span>}>
              <div className="text-[11px]">
          <div className="p-2 pt-0 space-y-1.5">
            <div className="flex items-center gap-2" title="Only units whose hand scores inside this range stay lit.">
              <span className="w-24 shrink-0">Points</span>
              <DualRange lo={viz.fPts?.[0] ?? 0} hi={viz.fPts?.[1] ?? ptsMax} min={0} max={ptsMax} onCommit={(a, b) => patch({ fPts: a <= 0 && b >= ptsMax ? null : [a, b] })} />
              <span className="w-12 shrink-0 text-right tabular-nums">{viz.fPts ? `${viz.fPts[0]}-${viz.fPts[1]}` : 'any'}</span>
            </div>
            <div className="flex items-center gap-2" title="Only hands that qualify for this many hand types stay lit.">
              <span className="w-24 shrink-0">Qualifies for</span>
              <DualRange lo={viz.fTypes?.[0] ?? 0} hi={viz.fTypes?.[1] ?? typesMax} min={0} max={typesMax} onCommit={(a, b) => patch({ fTypes: a <= 0 && b >= typesMax ? null : [a, b] })} />
              <span className="w-12 shrink-0 text-right tabular-nums">{viz.fTypes ? `${viz.fTypes[0]}-${viz.fTypes[1]}` : 'any'}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
              {([['fTriple', 'Has a triple'], ['fQuad', 'Has a quad'], ['fSp3', 'Specials set (3 tiles)'], ['fSp2', 'Specials pair (2 tiles)'], ['fClover', 'Has a clover set']] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={viz[key]} onChange={(e) => patch({ [key]: e.target.checked } as Partial<VizState>)} />{label}</label>
              ))}
            </div>
            <div className="pt-1 border-t border-white/10">
              <div className="flex items-center gap-2 mb-1">
                <span className="font-semibold">Show hand types</span>
                <button type="button" className="text-[10px] text-[#8DB8A2] hover:text-white" onClick={() => setDraftHidden([])}>All</button>
                <button type="button" className="text-[10px] text-[#8DB8A2] hover:text-white" onClick={() => setDraftHidden([...(ready?.types ?? []).map((t) => t.id), '__none'])}>None</button>
                <button type="button" disabled={!draftDirty} className={`ml-auto text-[11px] px-2 py-0.5 rounded-lg border ${draftDirty ? 'border-[#F4B942] bg-[#F4B942] text-[#06120c] font-semibold' : 'border-white/15 text-[#8DB8A2] opacity-60'}`} title="Unticked hand types lose their units and lines. Nothing changes until you press Apply." onClick={() => { patch({ hiddenTypes: draft }); setDraftHidden(null); }}>Apply</button>
              </div>
              <div className="max-h-28 overflow-y-auto space-y-0.5 pr-1">
                {[...(ready?.types ?? []).map((t) => ({ id: t.id, name: t.name, color: typeColor.get(t.id) ?? '#888' })), { id: '__none', name: 'No hand type', color: '#7d8a83' }].map((t) => (
                  <label key={t.id} className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={!draft.includes(t.id)} onChange={(e) => setDraftHidden(e.target.checked ? draft.filter((x) => x !== t.id) : [...draft, t.id])} />
                    <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: t.color }} />
                    <span className="truncate">{t.name}</span>
                  </label>
                ))}
              </div>
            </div>
            {filterOn && <button type="button" className={btn} onClick={() => patch({ fPts: null, fTypes: null, fTriple: false, fQuad: false, fSp3: false, fSp2: false, fClover: false })}>Clear filters</button>}
          </div>
              </div>
            </FloatPanel>
            {selected && ready && (() => {
              const h = viz.hands.find((x) => x.id === selected);
              if (!h) return null;
              const q = quals.get(h.id);
              const pts = new Map(ready.types.map((t) => [t.id, t.points]));
              const row = (id: string, faint?: boolean) => (
                <div key={id} className={`flex items-center gap-1.5 ${faint ? 'text-[#98a49d]' : 'text-[#DCEBE2]'}`}>
                  <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: typeColor.get(id) ?? '#888' }} />
                  <span className="truncate">{typeName(id)}</span>
                  <span className="ml-auto tabular-nums text-[#BCD6C6]">{pts.get(id) ?? 0} pts</span>
                </div>
              );
              return (
                <FloatPanel id="unit" panels={viz.panels} onChange={setPanel} hostRef={hostRef} width={330} defRight defY={8} border="border-[#F4B942]/70" header={<>
                    <strong className="text-[#DCEBE2] truncate">{h.title}</strong>
                    <span className="text-emerald-300 tabular-nums">{q?.total ?? 0} pts</span>
                    <button type="button" className="ml-auto text-emerald-300 hover:underline" onClick={async () => { const ok = await copyText(buildVizHandReport(h, q, ready.props, ready.types, viz.lesser)); setCopied(ok ? h.id : null); window.setTimeout(() => setCopied((c) => (c === h.id ? null : c)), 1500); }}>{copied === h.id ? 'Copied!' : 'Copy hand'}</button>
                    <button type="button" className="text-[#8DB8A2] hover:text-white" aria-label="Close hand panel" onClick={() => setSelected(null)}>✕</button>
                  </>}>
                  <TileRow groups={h.groups} left={h.left} />
                  <div className="text-[10px] font-semibold text-[#8DB8A2]">Sets and their properties</div>
                  <div className="text-[10px] space-y-1">
                    {h.groups.map((g, gi) => (
                      <div key={gi} className="rounded bg-black/20 px-1.5 py-1">
                        <div className="text-[#DCEBE2] font-semibold">{g.length === 2 ? 'Pair' : `Set ${gi + 1}`} · {g.length} tiles</div>
                        {describeSet(g, ready.props).map((d) => (
                          <div key={d.prop} className="flex gap-1.5">
                            <span className="w-12 shrink-0 text-[#8DB8A2]">{PROP_NAME[d.prop] ?? d.prop}</span>
                            <span className={d.kind === 'same' ? 'text-emerald-300' : d.kind === 'different' ? 'text-sky-300' : 'text-[#BCD6C6]'}>{d.text}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                    {h.left.length > 0 && <div className="text-[#98a49d]">Left over: {h.left.length} tiles</div>}
                  </div>
                  <div className="text-[10px] font-semibold text-[#8DB8A2]">Whole hand (most used value)</div>
                  <div className="text-[10px] text-[#BCD6C6]">{ready.props.map((pr) => `${PROP_NAME[pr] ?? pr}: ${valueName(pr, dominantValue(h, pr)) || 'none'}`).join(' · ')}</div>
                  <div className="text-[10px] font-semibold text-[#8DB8A2]">Qualifies for</div>
                  <div className="text-[11px] space-y-0.5">
                    {q && q.linked.length ? q.linked.map((id) => row(id)) : <div className="text-[#98a49d]">No hand type</div>}
                    {viz.lesser && q && q.replaced.filter((id) => !q.linked.includes(id)).length > 0 && <div className="pt-1 text-[10px] text-[#98a49d]">Also meets, {NOT_SCORED}:</div>}
                    {viz.lesser && q?.replaced.filter((id) => !q.linked.includes(id)).map((id) => row(id, true))}
                    {q?.lost.map((id) => row(id, true))}
                  </div>
                  {q && q.lost.length > 0 && <div className="text-[10px] text-[#98a49d]">Grey: lost when specials do not count.</div>}
                </FloatPanel>
              );
            })()}
            {hoverId && ready && (() => {
              const h = viz.hands.find((x) => x.id === hoverId);
              if (!h) return null;
              const q = quals.get(h.id);
              return (
                <div ref={(el) => { popupRef.current = el; if (el) placePopup(); }} className="absolute z-10 pointer-events-none w-[310px] rounded-xl bg-[#0C2A1D]/95 border border-[#F4B942]/60 p-2 shadow-xl space-y-1">
                  <div className="flex items-center gap-2 text-[11px]">
                    <strong className="text-[#DCEBE2] truncate">{h.title}</strong>
                    <span className="ml-auto text-emerald-300 tabular-nums">{q?.total ?? 0} pts</span>
                  </div>
                  <TileRow groups={h.groups} left={h.left} />
                  <div className="text-[10px] text-[#BCD6C6]">{q && q.linked.length ? q.linked.map(typeName).join(' · ') : 'no hand type'}</div>
                </div>
              );
            })()}
          </div>
          {/* Flat row of hand types along the bottom: not part of the 3D, so it never pans, zooms or rotates. */}
          <div ref={bandRef} className="absolute left-0 right-0 bottom-0 z-[2] pointer-events-none border-t border-white/15" style={{ height: BAND_H }}>
            {(ready?.types ?? []).map((t, i) => {
              const p = markerPos(t.id, i, nTypes);
              const n = typeUnits.get(t.id) ?? 0;
              const greyed = !n && links.hadLost.has(t.id);
              const size = Math.min(64, 20 + 3.4 * n);
              const color = greyed ? '#6d7a73' : typeColor.get(t.id) ?? '#888';
              const on = lit === null || lit.includes(t.id);
              return (
                <div key={t.id} className="absolute flex flex-col items-center cursor-pointer select-none pointer-events-auto" onClick={() => toggleType(t.id)} onContextMenu={(e) => { e.preventDefault(); const r = bandRef.current?.getBoundingClientRect(); setPicker({ id: t.id, x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) }); }} style={{ opacity: hiddenSet.has(t.id) ? 0.18 : on ? 1 : 0.3, left: `${p.x * 100}%`, top: `${p.y * 100}%`, transform: 'translate(-50%, -50%)' }}>
                  <div ref={(el) => { if (el) markerEls.current.set(t.id, el); else markerEls.current.delete(t.id); }} className={`rounded-full border-2 ${selLinked.includes(t.id) ? 'border-white ring-2 ring-white' : viz.active?.includes(t.id) ? 'border-white ring-2 ring-[#F4B942]' : 'border-[#06120c]'}`} style={{ width: size, height: size, background: color, boxShadow: `inset -${size / 6}px -${size / 6}px 0 rgba(0,0,0,0.22)` }} />
                  <div className={`mt-1 w-[130px] text-center text-[11px] leading-tight font-semibold ${greyed ? 'text-[#98a49d]' : 'text-white'}`}>{t.name}</div>
                  <div className="text-[10px] text-[#BCD6C6]">{n} unit{n === 1 ? '' : 's'}</div>
                  <div className="text-[10px] text-[#BCD6C6]">{t.points} pts</div>
                </div>
              );
            })}
            {picker && (
              <div ref={pickerRef} className="absolute z-20 pointer-events-auto rounded-lg bg-[#0C2A1D] border border-[#F4B942]/60 p-2 shadow-xl text-[11px] space-y-1.5" style={{ left: Math.max(4, picker.x), top: Math.max(4, picker.y - 70) }} onClick={(e) => e.stopPropagation()}>
                <div className="font-semibold truncate max-w-[160px]">{typeName(picker.id)}</div>
                <input type="color" value={typeColor.get(picker.id) ?? '#888888'} onChange={(e) => patch({ typeColors: { ...viz.typeColors, [picker.id]: e.target.value } })} className="w-full h-7 bg-transparent" aria-label="Hand type color" />
                <button type="button" className={`${btn} w-full`} onClick={() => {
                  const related = relatedOf(picker.id);
                  const act = [picker.id];
                  patch({ active: act });
                  setRel({ sig: JSON.stringify(act), ids: related.filter((x) => x !== picker.id) });
                  setPicker(null);
                }}>Highlight related</button>
                <button type="button" className={`${btn} w-full`} onClick={() => { patch({ active: relatedOf(picker.id) }); setPicker(null); }}>Turn On All Related</button>
                <div className="flex gap-2">
                  <button type="button" className={btn} onClick={() => { const { [picker.id]: _x, ...rest } = viz.typeColors; patch({ typeColors: rest }); }}>Reset</button>
                  <button type="button" className={btn} onClick={() => setPicker(null)}>Close</button>
                </div>
              </div>
            )}
          </div>
          <svg className="absolute inset-0 z-0 w-full h-full pointer-events-none overflow-visible">
            <LinkPaths list={links.list} typeColor={typeColor} selected={selected} active={lit} pathEls={pathEls} lineOpacity={viz.lineOpacity} mul={lineMul} />
          </svg>
        </div>
      </div>
    </div>
  );
}
