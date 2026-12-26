import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Pin, PinOff, Pipette, RotateCcw, Trash2 } from 'lucide-react';
import { cleanPreviewHtml, saveShownPreviews, saveTilePreviews, uniquifyIds, useTilePreviews } from './tilePreviews.ts';
import { ALL_COLORS, BASE_VALUES, COLOR_HEX, FILL_LABEL, MAX_NUMBER, FACE_PATTERNS, RETIRED_SYMBOLS, SHAPE_NAME, SPECIAL_SYMBOLS, SYMBOL_LABEL, type ModelTile } from '../../../shared/deckConfig.ts';
import { ShapeIcon, SketchTile, SymbolIcon } from './SketchTile.tsx';
import {
  fillKey,
  getTileLook,
  resolveLook,
  resolveBorder,
  resolveColor,
  borderKey,
  colorKey,
  fillName,
  isDefaultLook,
  setBorderEntry,
  setShade3d,
  setSolid3d,
  setSolidOut3d,
  setInner3d, setInnerLine3d, setPattern, setShaded3d, setHatchIn3d, setHatchOut3d,
  setRot3d,
  shades3d,
  setColorLook,
  setFillLook,
  setShapeLook,
  shapeKey,
  useTileLook,
  resetToSaved,
  setEdgeColor,
  setEdgeDepth,
  setEdgeAngle,
  setEdgeGrad,
  defaultEdgeGrad,
  darkenHex,
  replaceTileLook,
  savedLookOf,
  resolveSubList,
  setSolidRing,
  setShapeOutline,
  inferSourceColor,
  concLines,
  type BorderLook,
} from './tileLook.ts';
import { Solid3dView } from './Solid3dView.tsx';
import { DEFAULT_ROT3, type Rot3 } from './solid3d.ts';
import { useTileStyles } from './tileStyles.ts';
import { useTileStyle } from '../../utils/tileStyle.tsx';
import { setLookFollow, startTilePick, stopTilePick, useTilePicking, type PickedTile } from './tilePicker.ts';

const REGULAR = BASE_VALUES.shape;
const SYMBOLS = SPECIAL_SYMBOLS.filter((s) => !REGULAR.includes(s.id) && !RETIRED_SYMBOLS.includes(s.id));

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
const eyeDropper = (): EyeDropperCtor | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper);

/** A color picker with the browser's eye dropper (where it exists): pick any color on the screen. */
const SavedCtx = createContext(false);

type GradStop = { pos: number; color: string };
/** Gradient bar: right-click adds a stop, drag moves it, double-click changes its color, right-click on a stop removes it (two always stay). */
function GradientBar({ stops, onChange }: { stops: GradStop[]; onChange: (s: GradStop[]) => void }) {
  const barRef = useRef<HTMLDivElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const [sel, setSel] = useState(0);
  const sorted = stops.map((st, i) => ({ ...st, i })).sort((a, b) => a.pos - b.pos);
  const css = `linear-gradient(to right, ${sorted.map((st) => `${st.color} ${(st.pos * 100).toFixed(1)}%`).join(', ')})`;
  const posAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };
  const colorAt = (pos: number): string => {
    const a = [...sorted].reverse().find((st) => st.pos <= pos) ?? sorted[0];
    const b = sorted.find((st) => st.pos >= pos) ?? sorted[sorted.length - 1];
    if (a === b || b.pos === a.pos) return a.color;
    const t = (pos - a.pos) / (b.pos - a.pos);
    const pa = parseInt(a.color.slice(1), 16);
    const pb = parseInt(b.color.slice(1), 16);
    const ch = (sh: number) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t).toString(16).padStart(2, '0');
    return `#${ch(16)}${ch(8)}${ch(0)}`;
  };
  const drag = (i: number, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setSel(i);
    const move = (ev: PointerEvent) => onChange(stops.map((st, k) => (k === i ? { ...st, pos: Math.round(posAt(ev.clientX) * 1000) / 1000 } : st)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="relative pt-1 pb-5">
      <div
        ref={barRef}
        className="relative h-5 w-72 max-w-full rounded-md border border-white/20"
        style={{ background: css }}
        title="Right-click the bar to add a color stop"
        aria-label="Gradient color stops"
        onContextMenu={(e) => {
          e.preventDefault();
          const pos = Math.round(posAt(e.clientX) * 1000) / 1000;
          onChange([...stops, { pos, color: colorAt(pos) }]);
          setSel(stops.length);
        }}
      >
        {stops.map((st, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Color stop ${i + 1}`}
            title="Drag to move. Double-click to change its color. Right-click to remove."
            onPointerDown={(e) => drag(i, e)}
            onDoubleClick={() => {
              setSel(i);
              requestAnimationFrame(() => pickRef.current?.click());
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (stops.length > 2) onChange(stops.filter((_x, k) => k !== i));
            }}
            className={`absolute top-full mt-0.5 w-3.5 h-3.5 -ml-[7px] rounded-sm border-2 ${sel === i ? 'border-white' : 'border-white/50'} cursor-grab`}
            style={{ left: `${st.pos * 100}%`, background: st.color }}
          />
        ))}
      </div>
      <input
        ref={pickRef}
        type="color"
        tabIndex={-1}
        aria-label="Color of the selected stop"
        value={stops[Math.min(sel, stops.length - 1)]?.color.length === 7 ? stops[Math.min(sel, stops.length - 1)].color : '#000000'}
        onChange={(e) => onChange(stops.map((st, k) => (k === sel ? { ...st, color: e.target.value } : st)))}
        className="absolute opacity-0 w-0 h-0 pointer-events-none"
      />
    </div>
  );
}

function ColorField({ label, value, onChange, onReset, isSet, onPickTile, selfColor }: { label: string; value: string; onChange: (hex: string) => void; onReset: () => void; isSet: boolean; onPickTile?: () => void; selfColor?: { on: boolean; set: (on: boolean) => void } }) {
  const hasSaved = useContext(SavedCtx);
  const ED = eyeDropper();
  const pick = async () => {
    try {
      const r = await new ED!().open();
      onChange(r.sRGBHex);
    } catch {
      /* cancelled */
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="w-36 text-[#BCD6C6]">{label}</span>
      <label className="flex items-center gap-1 text-[11px]" title="Use the color of the tile itself">
        <input type="checkbox" checked={selfColor?.on ?? false} onChange={(e) => selfColor?.set(e.target.checked)} className={selfColor ? '' : 'hidden'} aria-label={`Self color for ${label}`} />
        {selfColor ? 'Self Color' : ''}
      </label>
      <input type="color" value={value.length === 7 ? value : '#000000'} onChange={(e) => onChange(e.target.value)} aria-label={label} disabled={selfColor?.on} className="w-9 h-7 p-0 bg-transparent border border-white/20 rounded cursor-pointer disabled:opacity-30" />
      <span className="font-mono text-[11px] tabular-nums w-16">{selfColor?.on ? 'self' : value}</span>
      {ED && !selfColor?.on ? (
        <button type="button" onClick={pick} title="Eye dropper: pick a color from anywhere on the screen" aria-label={`Eye dropper for ${label}`} className="p-1.5 rounded-lg border border-white/15 hover:bg-white/10">
          <Pipette className="w-3.5 h-3.5" />
        </button>
      ) : selfColor?.on ? null : (
        <span className="text-[10px] text-white/40" title="This browser has no eye dropper (Chrome and Edge do)">no eye dropper here</span>
      )}
      {onPickTile && <TilePickButton label={label} onClick={onPickTile} />}
      {(isSet || hasSaved) && !selfColor?.on && (
        <button type="button" onClick={onReset} title="Back to the value you last saved (the default if nothing was saved)" className="underline text-[#8DB8A2] hover:text-white">
          saved
        </button>
      )}
    </div>
  );
}

/** Eye dropper that copies this setting from a tile clicked in the deck display. */
function TilePickButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="Copy this setting from a tile in the deck display: click here, then click a tile" aria-label={`Copy ${label} from a tile`} className="p-1.5 rounded-lg border border-[#C48A3F]/50 text-[#C48A3F] hover:bg-[#C48A3F]/20">
      <Pipette className="w-3.5 h-3.5" />
    </button>
  );
}

function Slider({ label, scope, value, def, min, max, step, onChange, onReset, onPickTile, digits = 2 }: { label: string; scope: string; value: number; def: number; min: number; max: number; step: number; onChange: (v: number) => void; onReset: () => void; onPickTile?: () => void; digits?: number }) {
  const hasSaved = useContext(SavedCtx);
  // Every slider starts at 0 (a slider whose range goes negative keeps its negative start) and has no upper limit: the number box takes any value and the slider stretches to it.
  const lo = Math.min(0, min, value);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="w-36 text-[#BCD6C6]">{label}</span>
      <input type="range" min={lo} max={Math.max(max, value)} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className="w-48 accent-[#C48A3F]" />
      <input
        type="number"
        min={lo}
        step={step}
        value={Number(value.toFixed(digits))}
        onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
        aria-label={`${label} value`}
        className="w-16 bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px] font-mono"
      />
      {onPickTile && <TilePickButton label={label} onClick={onPickTile} />}
      {(value !== def || hasSaved) && (
        <button type="button" onClick={onReset} title="Back to the value you last saved (the default if nothing was saved)" className="p-1 rounded hover:bg-white/10">
          <RotateCcw className="w-3 h-3" />
        </button>
      )}
      <span className="text-[10px] text-[#8DB8A2]">{scope}</span>
    </div>
  );
}

/** The big preview can be undocked: it floats above the page, drags anywhere, and remembers where it was. */
const FLOAT_KEY = 'cmj.tilelook.preview';
const FLOAT_PAD = 8;
function useFloatingPreview() {
  const [st, setSt] = useState<{ on: boolean; x: number; y: number }>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(FLOAT_KEY) ?? 'null');
      if (v && typeof v.x === 'number' && typeof v.y === 'number') return { on: Boolean(v.on), x: v.x, y: v.y };
    } catch { /* none saved */ }
    return { on: false, x: 40, y: 120 };
  });
  const save = (n: { on: boolean; x: number; y: number }) => {
    setSt(n);
    try { localStorage.setItem(FLOAT_KEY, JSON.stringify(n)); } catch { /* full */ }
  };
  return [st, save] as const;
}

/** The main preview's size; saved previews use exactly the same scale and box. */
const PREVIEW_SCALE = 1.6;
const PREVIEW_W = 132;
const PREVIEW_H = 172;
const hexOf = (c: string, special: boolean): string => resolveColor(getTileLook(), c, special) ?? COLOR_HEX[c] ?? c;
const chip = (on: boolean) => `px-2 py-1 rounded-lg border text-xs ${on ? 'border-[#C48A3F] bg-[#C48A3F]/20' : 'border-white/15 hover:border-white/30'}`;

/** "Add border": the borders inside the main one, outside in. Each can be deleted, dragged up or down, and follows the line above unless it has its own color or thickness. */
function BorderList({ entry, tip, ownHex, tileColor, onWrite, cb, onConc, concRes }: { tileColor: string; cb: BorderLook; onConc: (patch: BorderLook) => void; concRes: Array<{ c: string; m: number }> | null; entry: { stored?: boolean; subList: Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }>; subAlt: boolean; subRes: Array<{ c: string; m: number }> }; tip: string; ownHex: string; onWrite: (list: Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }>, alt: boolean) => void }) {
  const res = entry.subRes;
  // A line without a color of its own used to follow the line above for ever. Now a color is copied once and then stays: lines of an older list get theirs written
  // the first time the list is edited (the color each line shows without "Alternate"), so nothing changes in how they look.
  const plain = resolveSubList(entry.subList, false);
  const list: Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }> = [];
  entry.subList.forEach((x, i) => {
    const y = { ...x };
    if (y.c === undefined) { y.c = plain[i].c; y.a = true; if (list[i - 1]?.s) y.s = list[i - 1].s; }
    else if (y.s === undefined && y.c.startsWith('#')) y.s = entry.stored ? inferSourceColor(y.c) ?? 'fixed' : 'fixed';
    if (y.w === undefined) y.w = plain[i].m;
    list.push(y);
  });
  const [drag, setDrag] = useState<number | null>(null);
  const [only, setOnly] = useState<Record<number, boolean>>({});
  const hex = (c: string) => (c === 'self' ? ownHex : c);
  /** The line that ends up on top keeps the color and thickness it was showing. */
  const settle = (next: Array<{ c?: string; w?: number; a?: boolean; s?: string; o?: Record<string, string> }>, shown: Array<{ c: string; m: number }>) => {
    if (!next.length) return next;
    const out = next.map((x) => ({ ...x }));
    if (out[0].c === undefined) out[0].c = shown[0].c;
    if (out[0].w === undefined) out[0].w = shown[0].m;
    return out;
  };
  const move = (from: number, to: number) => {
    if (from === to) return;
    const l = list.map((x) => ({ ...x }));
    const r = res.slice();
    const [x] = l.splice(from, 1);
    const [y] = r.splice(from, 1);
    l.splice(to, 0, x);
    r.splice(to, 0, y);
    onWrite(settle(l, r), entry.subAlt);
  };
  const remove = (i: number) => {
    const l = list.filter((_x, k) => k !== i);
    const r = res.filter((_x, k) => k !== i);
    onWrite(settle(l, r), entry.subAlt);
  };
  const patch = (i: number, p: { c?: string | null; w?: number | null; only?: boolean }) => {
    const l = list.map((x) => ({ ...x }));
    const x = l[i];
    if (p.c !== undefined) { if (p.c === null) { x.c = i ? l[i - 1].c : 'self'; x.a = true; } else if (p.only) { x.o = { ...x.o, [tileColor]: p.c }; } else { x.c = p.c; x.s = tileColor; delete x.a; delete x.o; } }
    if (p.w !== undefined) { x.w = p.w ?? x.w; }
    onWrite(l, entry.subAlt);
  };
  if (cb.conc) {
    // FULLY CONCENTRIC: the generated borders, each can still be changed by hand (its own color / thickness); "auto" brings the automatic value back.
    const ov = cb.concOv ?? {};
    const setOv = (i: number, patchv: { c?: string | null; w?: number | null; only?: boolean }) => {
      const cur = { ...(ov[String(i)] ?? {}) };
      if (patchv.c === null) { delete cur.c; delete cur.s; delete cur.o; }
      else if (patchv.c !== undefined) { if (patchv.only) cur.o = { ...cur.o, [tileColor]: patchv.c }; else { cur.c = patchv.c; cur.s = tileColor; delete cur.o; } }
      if (patchv.w === null) delete cur.w; else if (patchv.w !== undefined) cur.w = patchv.w;
      const next = { ...ov };
      if (Object.keys(cur).length) next[String(i)] = cur; else delete next[String(i)];
      onConc({ concOv: Object.keys(next).length ? next : undefined });
    };
    const stops = (cb.grad ?? []).map((g) => ({ pos: g.p, color: g.c }));
    return (
      <div className="flex flex-col gap-1" title={tip}>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Borders fill the whole tile down to the middle, each inside the last.">
            <input type="checkbox" checked onChange={() => onConc({ conc: undefined })} />
            Fully concentric
          </label>
          <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Every second border white, the others in their color.">
            <input type="checkbox" checked={entry.subAlt} onChange={(e) => onWrite(list, e.target.checked)} />
            Alternate with white
          </label>
          <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Each border takes the color of the bar at its place: the first at 0, the last at 1.">
            <input type="checkbox" checked={Boolean(cb.gradOn)} onChange={(e) => onConc({ gradOn: e.target.checked || undefined, grad: e.target.checked && !cb.grad?.length ? [{ p: 0, c: '#FFFFFF', s: tileColor }, { p: 1, c: '#000000', s: tileColor }] : cb.grad })} />
            Gradient colors
          </label>
          <label className="inline-flex items-center gap-1.5 text-[11px]">
            Thickness of every border
            <input type="range" min={0.3} max={6} step={0.1} value={cb.concW ?? 1} onChange={(e) => onConc({ concW: Number(e.target.value) })} className="w-24" />
            <span className="tabular-nums">{(cb.concW ?? 1).toFixed(1)}</span>
          </label>
        </div>
        {cb.gradOn && (
          <GradientBar stops={stops} onChange={(s) => onConc({ grad: s.map((x) => ({ p: x.pos, c: x.color, s: cb.grad?.find((g) => g.p === x.pos && g.c === x.color)?.s ?? tileColor })) })} />
        )}
        <div className="text-[10px] text-[#8DB8A2]">{concRes?.length ?? 0} borders fill the tile. A line you change keeps its own color and thickness; the others follow the settings above.</div>
        <div className="max-h-56 overflow-y-auto flex flex-col gap-1">
          {(concRes ?? []).map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded border border-white/10 px-1.5 py-0.5 text-[11px]">
              <span className="w-14">Border {i + 1}</span>
              <input type="color" aria-label={`Border ${i + 1} color`} value={hex(r.c).length === 7 ? hex(r.c) : '#ffffff'} onChange={(e) => setOv(i, { c: e.target.value, only: only[i] })} />
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(ov[String(i)]?.o?.[tileColor]) || only[i] === true} onChange={(e) => { setOnly((o2) => ({ ...o2, [i]: e.target.checked })); if (!e.target.checked && ov[String(i)]?.o?.[tileColor]) { const o3 = { ...ov[String(i)].o }; delete o3[tileColor]; onConc({ concOv: { ...ov, [String(i)]: { ...ov[String(i)], o: Object.keys(o3).length ? o3 : undefined } } }); } }} />this color only</label>
              <input type="range" aria-label={`Border ${i + 1} thickness`} min={0.2} max={12} step={0.1} value={r.m} onChange={(e) => setOv(i, { w: Number(e.target.value) })} className="w-24" />
              <span className="w-8 tabular-nums">{r.m.toFixed(1)}</span>
              {ov[String(i)] && <button type="button" className="underline" onClick={() => setOv(i, { c: null, w: null })}>Auto</button>}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1" title={tip}>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="px-2 py-0.5 rounded border border-white/20 hover:bg-white/10 text-[11px]" onClick={() => onWrite(list.length ? [...list, { c: plain[plain.length - 1].c, a: true, w: plain[plain.length - 1].m, ...(plain[plain.length - 1].s ? { s: plain[plain.length - 1].s } : {}) }] : [{}], entry.subAlt)}>
          Add border
        </button>
        <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Borders fill the whole tile down to the middle, each inside the last. Your own list is kept for when this is unticked.">
          <input type="checkbox" checked={false} onChange={() => onConc({ conc: true })} />
          Fully concentric
        </label>
        <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="The first border in its color, the second white, the third in the tile's color, the fourth white, and so on. A border with its own color still keeps it.">
          <input type="checkbox" checked={entry.subAlt} onChange={(e) => onWrite(list, e.target.checked)} />
          Alternate with white
        </label>
        {list.length > 0 && (
          <button type="button" className="px-2 py-0.5 rounded border border-white/20 hover:bg-white/10 text-[11px]" title="Remove every added border at once; the main border stays." onClick={() => onWrite([], entry.subAlt)}>
            Delete all borders
          </button>
        )}
      </div>
      {list.map((l, i) => (
        <div
          key={i}
          draggable
          onDragStart={() => setDrag(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => { if (drag !== null) move(drag, i); setDrag(null); }}
          onDragEnd={() => setDrag(null)}
          className={`flex flex-wrap items-center gap-2 rounded border border-white/10 px-1.5 py-1 text-[11px] ${drag === i ? 'opacity-50' : ''}`}
        >
          <span className="cursor-grab select-none text-[#8DB8A2]" title="Drag up or down: higher in the list is further out on the tile">⠿</span>
          <span className="w-14">Border {i + 1}</span>
          <input type="color" aria-label={`Border ${i + 1} color`} title={entry.subAlt && l.a ? 'Colored by "Alternate with white" while that is ticked; pick a color to set this line by hand' : undefined} value={hex(res[i].c).length === 7 ? hex(res[i].c) : '#ffffff'} onChange={(e) => patch(i, { c: e.target.value, only: only[i] })} />
          <label className="inline-flex items-center gap-1" title="Colors on the other tile colors follow this one as the matching tone. Tick to set this line for this tile color only; it then keeps its own."><input type="checkbox" checked={Boolean(l.o?.[tileColor]) || only[i] === true} onChange={(e) => { setOnly((o) => ({ ...o, [i]: e.target.checked })); if (!e.target.checked && l.o?.[tileColor]) { const n = list.map((x) => ({ ...x })); const oo = { ...n[i].o }; delete oo[tileColor]; n[i].o = Object.keys(oo).length ? oo : undefined; onWrite(n, entry.subAlt); } }} />this color only</label>
          <label className="inline-flex items-center gap-1" title="Use the tile's own color"><input type="checkbox" checked={res[i].c === 'self'} onChange={(e) => patch(i, { c: e.target.checked ? 'self' : '#FFFFFF' })} />tile color</label>
          <input type="range" aria-label={`Border ${i + 1} thickness`} min={0.2} max={12} step={0.1} value={res[i].m} onChange={(e) => patch(i, { w: Number(e.target.value) })} className="w-24" />
          <span className="w-8 tabular-nums">{res[i].m.toFixed(1)}</span>
          <button type="button" aria-label={`Delete border ${i + 1}`} className="ml-auto px-1.5 rounded hover:bg-red-600/60" onClick={() => remove(i)}>✕</button>
        </div>
      ))}
    </div>
  );
}

export function TileLookPanel() {
  const look = useTileLook();
  const { styles, activeId } = useTileStyles();
  // Back to saved: a reset goes to the value of the last Save (dev panel), the built-in default only if nothing was saved. Undoable.
  const savedLook = savedLookOf(activeId);
  const [undoLook, setUndoLook] = useState<import('./tileLook.ts').TileLook | null>(null);
  const rs = (fn: () => void) => () => setUndoLook(resetToSaved(fn, savedLookOf(activeId)));
  const styleB = useTileStyle() === 'b';
  const styleName = styles.find((x) => x.id === activeId)?.name ?? '';
  const [open, setOpen] = useState(false);
  const [shape, setShape] = useState('triangle');
  const [fill, setFill] = useState('hatched');
  const [color, setColor] = useState('blue');
  const [count, setCount] = useState(1);
  const [asSpecial, setAsSpecial] = useState(false);
  const isDeckColor = ALL_COLORS.includes(color);
  const previewRef = useRef<HTMLDivElement>(null);
  const [fl, setFl] = useFloatingPreview();
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const FW = PREVIEW_W + 2 * FLOAT_PAD;
  const FH = PREVIEW_H + 2 * FLOAT_PAD;
  const clampPos = (x: number, y: number) => ({ x: Math.max(0, Math.min(window.innerWidth - FW, x)), y: Math.max(0, Math.min(window.innerHeight - FH, y)) });
  const saved = useTilePreviews();
  const shownPreviews = saved.list.filter((p) => saved.shown.includes(p.id));
  const [previewName, setPreviewName] = useState('');
  /** Freeze the tile as it looks right now (its drawing, with ids of its own). */
  const savePreview = () => {
    const html = previewRef.current?.innerHTML;
    if (!html) return;
    const id = `tp_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
    const name = previewName.trim() || `Look ${saved.list.length + 1}`;
    saveTilePreviews([...saved.list, { id, name, html: uniquifyIds(html, `${id}-`), label: tile.label, savedAt: new Date().toISOString() }]);
    saveShownPreviews([...saved.shown, id]);
    setPreviewName('');
  };
  // While open, a click on a tile in All tiles makes this panel edit that tile's type.
  useEffect(() => {
    if (!open) return;
    setLookFollow((t) => {
      const sp = t.special;
      setAsSpecial(Boolean(sp));
      setColor(t.color);
      if (sp) {
        setShape(sp);
        setCount(1);
        setFill(t.specialFill ?? 'none'); // includes 'hatchborder' (the Clover); wild is a scoring flag, not a look
      } else {
        setShape(t.shape);
        setCount(Math.min(3, Math.max(1, Number(t.props?.count ?? t.count) || 1)));
        setFill(t.props?.fill ?? t.fill ?? 'filled');
      }
    });
    return () => setLookFollow(null);
  }, [open]);
  const picking = useTilePicking();
  const [pickLabel, setPickLabel] = useState('');
  /** Wait for a click on a deck tile, then copy one setting from it. */
  const pickFrom = (label: string, apply: (p: PickedTile) => void) => {
    setPickLabel(label);
    startTilePick((p) => apply(p));
  };
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && stopTilePick();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picking]);
  useEffect(() => () => stopTilePick(), []);
  const lookOf = (p: PickedTile) => resolveLook(getTileLook(), p.tile);
  const ED = eyeDropper();

  const effCount = asSpecial ? 1 : count;
  const isPattern = asSpecial && FACE_PATTERNS.includes(shape);
  const effFill = isPattern ? 'none' : asSpecial ? fill : fill === 'none' ? 'hatched' : fill;
  const tile: ModelTile = {
    key: `look_${asSpecial ? 'sp_' : ''}${color}_${effCount}_${shape}_${effFill}`,
    props: { color, count: String(effCount), shape, fill: asSpecial ? 'outlined' : effFill },
    color,
    count: effCount,
    shape,
    fill: asSpecial || effFill === 'none' ? 'outlined' : effFill,
    ...(asSpecial ? { special: shape, specialFill: effFill === 'none' ? undefined : effFill } : {}),
    triple: true,
    label: `${effCount} ${color} ${FILL_LABEL[effFill] ?? effFill} ${SHAPE_NAME[shape] ?? SYMBOL_LABEL[shape] ?? shape}`,
    shortCode: '',
  };
  const fn = fillName(tile);
  const sk = shapeKey(shape, effCount, asSpecial);
  const fk = fillKey(shape, effCount, fn, asSpecial);
  const bk = borderKey(fn, asSpecial, shape);
  const ck = colorKey(color, asSpecial);
  const pickCustomColor = async () => {
    try {
      setColor((await new ED!().open()).sRGBHex);
    } catch {
      /* cancelled */
    }
  };
  const R = resolveLook(look, tile);
  const B = resolveBorder(look, tile);
  const shapeName = (SHAPE_NAME[shape] ?? SYMBOL_LABEL[shape] ?? shape[0].toUpperCase() + shape.slice(1)).toLowerCase();
  const who = asSpecial ? 'special tiles only: ' : '';
  const sameShape = `${who}every tile with ${effCount === 1 ? 'a single' : effCount} ${shapeName}${effCount === 1 ? '' : 's'}, any color or fill`;
  const fillWords = effFill === 'filled' ? 'a solid fill' : effFill === 'outlined' ? 'a fill' : effFill === 'none' ? 'no fill' : effFill === 'hatchborder' ? 'an empty look (hatched border)' : 'hatching';
  const sameFill = `${who}${shapeName} tiles with ${fillWords}, with 1, 2 or 3 shapes (unless a count has its own setting)`;
  const sameBorder = `${who}all tiles with ${fillWords}`;
  const tk = `${shape}|${color}`;
  const baseHex = resolveColor(look, color, asSpecial) ?? COLOR_HEX[color] ?? '#2563EB';
  const baseSet = look.colors[ck] !== undefined;
  const ownHexPanel = baseHex;
  const borderSelf = B.color === 'self';
  const borderHex = borderSelf ? '#FFFFFF' : B.color ?? '#FFFFFF';
  const rot3: Rot3 = look.rot3d?.[shape] ?? DEFAULT_ROT3[shape] ?? [0, 0, 0];
  const is3dShape = ['cube', 'sphere', 'pyramid'].includes(shape);
  const fillOptions = asSpecial ? ['none', ...BASE_VALUES.fill, 'hatchborder'] : BASE_VALUES.fill;
  const fillLabel = (f: string) => (f === 'none' ? 'No fill' : FILL_LABEL[f]);

  return (
    <SavedCtx.Provider value={savedLook !== null}>
    <div data-anno-name="Tile look" data-anno-sel={JSON.stringify({ editingStyle: styleName, color, shape, fill: effFill, count: effCount, special: asSpecial, open })} className="rounded-xl bg-[#0F3324] border border-white/10 p-2.5 mb-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} className="p-1 rounded hover:bg-white/10" aria-expanded={open} aria-label="Collapse or expand the tile look panel">
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        <span data-tx="ssh" className="text-xs font-semibold">Tile look</span>
        <span data-tx="ssh-sub" className="text-[11px] text-[#C48A3F]" title="Edits are saved into the tile style that is picked (bottom-right button)">editing: {styleName}</span>
        <span data-tx="ssh-tert" className="text-[11px] text-[#8DB8A2]">{isDefaultLook(look) ? 'size, spacing, outline, hatch, colors and border' : 'custom look in use'}</span>
        {!isDefaultLook(look) && (
          <button type="button" onClick={() => setUndoLook(replaceTileLook(savedLookOf(activeId)))} title="Every setting back to what you last saved (the defaults if nothing was saved)" className="ml-auto px-2.5 py-1 rounded-lg text-[11px] border border-white/15 hover:border-white/30">
            Everything back to saved
          </button>
        )}
      </div>
      {undoLook && (
        <div className="mt-1 text-[11px] text-[#E9C98F] flex items-center gap-2">
          Went back to the saved value.
          <button type="button" onClick={() => { replaceTileLook(undoLook); setUndoLook(null); }} className="underline hover:text-white">Undo</button>
          <button type="button" onClick={() => setUndoLook(null)} aria-label="Dismiss" className="text-[#8DB8A2] hover:text-white">×</button>
        </div>
      )}
      {picking && (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-[#C48A3F] bg-[#C48A3F]/15 px-3 py-1.5 text-xs">
          <Pipette className="w-3.5 h-3.5" />
          Click a tile in the deck display to copy its {pickLabel}.
          <button type="button" onClick={stopTilePick} className="ml-auto underline">Cancel (Esc)</button>
        </div>
      )}
      {open && (
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,320px)_1fr]">
          <div className="space-y-2.5">
            <ColorField label="3D edge color, all tiles" value={look.edgeColor ?? '#cfc1a8'} onChange={(hex) => setEdgeColor(hex)} onReset={rs(() => setEdgeColor(undefined))} isSet={look.edgeColor !== undefined} />
            <div className="space-y-1">
              <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Fill the 3D edge of ordinary tiles with a linear gradient that spans the whole tile and scales with it">
                <input type="checkbox" checked={look.edgeGrad?.on === true} onChange={(e) => setEdgeGrad(e.target.checked ? { ...(look.edgeGrad ?? defaultEdgeGrad(look.edgeColor)), on: true } : look.edgeGrad ? { ...look.edgeGrad, on: false } : undefined)} />
                Gradient
              </label>
              {look.edgeGrad?.on && (
                <>
                  <Slider label="Gradient angle" scope="0 = up, 90 = right, 180 = down" value={look.edgeGrad.angle} def={90} min={0} max={360} step={1} digits={0} onChange={(v) => setEdgeGrad({ ...look.edgeGrad!, angle: Math.min(360, Math.max(0, v)) })} onReset={rs(() => setEdgeGrad({ ...look.edgeGrad!, angle: 90 }))} />
                  <GradientBar stops={look.edgeGrad.stops} onChange={(stops) => setEdgeGrad({ ...look.edgeGrad!, stops })} />
                  <button type="button" onClick={rs(() => setEdgeGrad(undefined))} className="text-[11px] underline text-[#8DB8A2] hover:text-white">Gradient back to saved</button>
                </>
              )}
            </div>
            <Slider label="3D edge depth, all tiles" scope="every tile (px)" value={look.edgeDepth ?? 3} def={3} min={0} max={10} step={0.5} digits={1} onChange={(v) => setEdgeDepth(v)} onReset={rs(() => setEdgeDepth(undefined))} />
            <Slider label="3D edge angle, all tiles" scope="90 = down, 45 = down and right, 0 = right, 180 = left, 270 = up" value={look.edgeAngle ?? 45} def={45} min={0} max={360} step={1} digits={0} onChange={(v) => setEdgeAngle(Math.min(360, Math.max(0, v)))} onReset={rs(() => setEdgeAngle(undefined))} />
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] text-[#8DB8A2]">Pick a tile to edit</span>
              <label className="flex items-center gap-1.5 text-xs" title="Settings made for a special tile are never used by regular tiles. A special tile uses the regular settings where it has none of its own.">
                <input type="checkbox" checked={asSpecial} onChange={(e) => setAsSpecial(e.target.checked)} aria-label="Special tile" />
                Special tile
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Shape">
              {REGULAR.map((id) => (
                <button key={id} type="button" aria-label={id} aria-pressed={shape === id} onClick={() => setShape(id)} className={`p-0.5 rounded-lg ${shape === id ? 'ring-2 ring-[#C48A3F]' : 'hover:bg-white/10'}`}>
                  <ShapeIcon shape={id} color="#2563EB" className="w-8 h-8" />
                </button>
              ))}
              <span className="w-px bg-white/20 mx-1" />
              {SYMBOLS.map((s) => (
                <button key={s.id} type="button" title={s.label} aria-label={s.label} aria-pressed={shape === s.id} onClick={() => setShape(s.id)} className={`p-0.5 rounded-lg ${shape === s.id ? 'ring-2 ring-[#C48A3F]' : 'hover:bg-white/10'}`}>
                  <SymbolIcon symbol={s.id} bg="#2563EB" className="w-8 h-8" />
                </button>
              ))}
            </div>
            {!isPattern && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Fill">
              {fillOptions.map((f) => (
                <button key={f} type="button" aria-pressed={effFill === f} onClick={() => setFill(f)} className={chip(effFill === f)}>
                  {fillLabel(f)}
                </button>
              ))}
            </div>}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Color">
              {ALL_COLORS.map((c) => (
                <button key={c} type="button" aria-label={c} aria-pressed={color === c} title={c[0].toUpperCase() + c.slice(1)} onClick={() => setColor(c)} className={`w-7 h-7 rounded-full border-2 ${color === c ? 'border-[#C48A3F] scale-110' : 'border-white/30'}`} style={{ background: look.colors[c] ?? COLOR_HEX[c] }} />
              ))}
              <input type="color" aria-label="Any other color" title="Any other color (to try a tile that is not in the deck)" value={isDeckColor ? '#ff69b4' : color} onChange={(e) => setColor(e.target.value)} className={`w-7 h-7 p-0 rounded-full border-2 bg-transparent cursor-pointer ${isDeckColor ? 'border-white/30' : 'border-[#C48A3F]'}`} />
              {ED && (
                <button type="button" onClick={pickCustomColor} title="Eye dropper" aria-label="Eye dropper for the tile color" className="p-1.5 rounded-lg border border-white/15 hover:bg-white/10">
                  <Pipette className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className={`flex flex-wrap gap-1.5 ${asSpecial ? 'hidden' : ''}`} role="group" aria-label="Number of shapes">
              {Array.from({ length: MAX_NUMBER }, (_x, i) => i + 1).map((n) => (
                <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)} className={`${chip(count === n)} w-7 tabular-nums`}>
                  {n}
                </button>
              ))}
            </div>
            {(() => {
              const box = (
                <div ref={previewRef} style={{ transform: `scale(${PREVIEW_SCALE})`, transformOrigin: 'top left' }}>
                  <SketchTile tile={tile} size="xl" />
                </div>
              );
              const dockBtn = (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => (fl.on ? setFl({ ...fl, on: false }) : setFl({ on: true, ...clampPos(fl.x, fl.y) }))}
                  title={fl.on ? 'Dock the preview back into the panel' : 'Undock the preview: it floats above the page and you can drag it'}
                  aria-label={fl.on ? 'Dock the preview' : 'Undock the preview'}
                  className="absolute top-0 right-0 z-10 inline-flex items-center justify-center w-6 h-6 rounded-md bg-black/55 text-white hover:bg-black/75"
                >
                  {fl.on ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                </button>
              );
              if (!fl.on) {
                return (
                  <div className="pt-1 relative" style={{ width: PREVIEW_W, height: PREVIEW_H }}>
                    {box}
                    {dockBtn}
                  </div>
                );
              }
              const pos = clampPos(fl.x, fl.y);
              return createPortal(
                <div
                  className="fixed z-[70] rounded-xl bg-[#0C2A1D] border border-[#C48A3F]/60 shadow-2xl select-none touch-none cursor-move"
                  style={{ left: pos.x, top: pos.y, width: FW, height: FH, padding: FLOAT_PAD }}
                  onPointerDown={(e) => {
                    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (dragRef.current) setFl({ ...fl, ...clampPos(e.clientX - dragRef.current.dx, e.clientY - dragRef.current.dy) });
                  }}
                  onPointerUp={() => { dragRef.current = null; }}
                  onPointerCancel={() => { dragRef.current = null; }}
                  aria-label="Floating tile preview"
                >
                  <div className="relative" style={{ width: PREVIEW_W, height: PREVIEW_H }}>
                    {box}
                  </div>
                  {dockBtn}
                </div>,
                document.body
              );
            })()}
            {/* Saved previews that are ticked: the same size as the main preview, wrapping to more rows when they do not fit. */}
            {shownPreviews.length > 0 && (
              <div className="flex flex-wrap gap-3 pt-1" aria-label="Saved previews shown">
                {shownPreviews.map((p) => (
                  <div key={p.id} className="flex flex-col gap-0.5">
                    <div style={{ width: PREVIEW_W, height: PREVIEW_H }}>
                      <div style={{ transform: `scale(${PREVIEW_SCALE})`, transformOrigin: 'top left' }} dangerouslySetInnerHTML={{ __html: cleanPreviewHtml(p.html) }} />
                    </div>
                    <span className="text-[10px] text-[#8DB8A2] max-w-[132px] truncate" title={`${p.name} · ${p.label}`}>{p.name}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-1 rounded-lg bg-[#0C2A1D] border border-white/10 p-2" data-tx="ssh-sub">
              <div className="text-[11px] font-semibold text-[#D0E4D8]">Saved previews</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  value={previewName}
                  onChange={(e) => setPreviewName(e.target.value)}
                  placeholder="Name this look"
                  aria-label="Name for the saved preview"
                  className="bg-[#12392A] border border-white/15 rounded-lg px-2 py-1 text-[11px] w-36"
                />
                <button type="button" onClick={savePreview} title="Save the tile above exactly as it looks now. Later changes to the look never change it." className="px-2.5 py-1 rounded-lg text-[11px] border border-[#C48A3F]/60 text-[#E9C98F] hover:bg-white/10 font-semibold">
                  Save preview
                </button>
              </div>
              {saved.list.length === 0 ? (
                <div className="text-[10px] text-[#8DB8A2]">None yet. A saved preview keeps the look it had when saved, to compare with the tile you are editing.</div>
              ) : (
                <ul className="space-y-1">
                  {saved.list.map((p) => (
                    <li key={p.id} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={saved.shown.includes(p.id)} onChange={(e) => saveShownPreviews(e.target.checked ? [...saved.shown, p.id] : saved.shown.filter((x) => x !== p.id))} aria-label={`Show ${p.name}`} />
                      <input
                        value={p.name}
                        onChange={(e) => saveTilePreviews(saved.list.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)))}
                        aria-label="Preview name"
                        className="bg-transparent border-b border-white/15 focus:border-[#C48A3F] outline-none text-[11px] px-1 py-0.5 w-36"
                      />
                      <span className="text-[10px] text-[#8DB8A2] truncate" title={p.label}>{p.label}</span>
                      <button type="button" onClick={() => { saveTilePreviews(saved.list.filter((x) => x.id !== p.id)); saveShownPreviews(saved.shown.filter((x) => x !== p.id)); }} title="Delete this saved preview" aria-label={`Delete ${p.name}`} className="ml-auto p-1 rounded hover:bg-red-500/20 text-red-300">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {!(isPattern && shape === 'fullface') && <div className="space-y-1.5">
              <div data-tx="ssh" className="text-[11px] font-semibold text-[#D0E4D8]">{isPattern ? 'Pattern placement' : 'Shape and placement'}</div>
              <Slider label="Shift left / right" onPickTile={() => pickFrom('shift left / right', (p) => setShapeLook(sk, { dx: lookOf(p).dx || undefined }))} scope={sameShape} value={R.dx} def={0} min={-14} max={14} step={0.1} digits={1} onChange={(v) => setShapeLook(sk, { dx: v })} onReset={rs(() => setShapeLook(sk, { dx: undefined }))} />
              <Slider label="Shift up / down" onPickTile={() => pickFrom('shift up / down', (p) => setShapeLook(sk, { dy: lookOf(p).dy || undefined }))} scope={sameShape} value={R.dy} def={0} min={-14} max={14} step={0.1} digits={1} onChange={(v) => setShapeLook(sk, { dy: v })} onReset={rs(() => setShapeLook(sk, { dy: undefined }))} />
              <Slider label="Size of the shape" onPickTile={() => pickFrom('size of the shape', (p) => setShapeLook(sk, { scale: lookOf(p).scale === 1 ? undefined : lookOf(p).scale }))} scope={sameShape} value={R.scale} def={1} min={0.4} max={1.8} step={0.01} onChange={(v) => setShapeLook(sk, { scale: v })} onReset={rs(() => setShapeLook(sk, { scale: undefined }))} />
              {!isPattern && <Slider label="Weight of the shape (grows or shrinks its outline)" onPickTile={() => pickFrom('weight of the shape', (p) => setShapeLook(sk, { weight: lookOf(p).weight || undefined }))} scope={sameShape} value={R.weight} def={0} min={-8} max={8} step={0.1} digits={1} onChange={(v) => setShapeLook(sk, { weight: v || undefined })} onReset={rs(() => setShapeLook(sk, { weight: undefined }))} />}
              <Slider label="Rotation" onPickTile={() => pickFrom('rotation', (p) => setShapeLook(sk, { rotate: lookOf(p).rotate || undefined }))} scope={sameShape} value={R.rotate} def={0} min={-180} max={180} step={1} digits={0} onChange={(v) => setShapeLook(sk, { rotate: v })} onReset={rs(() => setShapeLook(sk, { rotate: undefined }))} />
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#D0E4D8]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer" title={`Mirror left to right (${sameShape})`}>
                  <input type="checkbox" checked={R.flipX} onChange={(e) => setShapeLook(sk, { flipX: e.target.checked || undefined })} />
                  Mirror on x axis
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer" title={`Mirror top to bottom (${sameShape})`}>
                  <input type="checkbox" checked={R.flipY} onChange={(e) => setShapeLook(sk, { flipY: e.target.checked || undefined })} />
                  Mirror on y axis
                </label>
              </div>
              {!is3dShape && !isPattern && (() => {
                const so = look.shapeOutline?.[tk];
                return (
                  <div className="flex flex-col gap-1">
                    <Slider label="Shape outline thickness (0 = none)" scope={`${color} ${shape} tiles`} value={so?.w ?? 0} def={0} min={0} max={3} step={0.1} digits={1} onChange={(v) => setShapeOutline(tk, { w: v, color: so?.color })} onReset={() => setShapeOutline(tk, undefined)} />
                    {so && (
                      <label className="inline-flex items-center gap-1.5 text-[11px]">
                        Outline color
                        <input type="color" value={so.color ?? '#FFFFFF'} onChange={(e) => setShapeOutline(tk, { w: so.w, color: e.target.value })} />
                        <button type="button" className="underline" onClick={() => setShapeOutline(tk, { w: so.w })}>White</button>
                      </label>
                    )}
                  </div>
                );
              })()}
              {effCount > 1 && (
                <Slider label="Rotation offset per shape" onPickTile={() => pickFrom('rotation offset', (p) => setShapeLook(sk, { rotateStep: lookOf(p).rotateStep || undefined }))} scope={`${sameShape} (each next shape turns this much more)`} value={R.rotateStep} def={0} min={-90} max={90} step={1} digits={0} onChange={(v) => setShapeLook(sk, { rotateStep: v })} onReset={rs(() => setShapeLook(sk, { rotateStep: undefined }))} />
              )}
              {effCount > 1 && (
                <Slider label="Spacing between shapes" onPickTile={() => pickFrom('spacing between shapes', (p) => setShapeLook(sk, { spacing: lookOf(p).spacing === 1 ? undefined : lookOf(p).spacing }))} scope={sameShape} value={R.spacing} def={1} min={0.4} max={1.8} step={0.01} onChange={(v) => setShapeLook(sk, { spacing: v })} onReset={rs(() => setShapeLook(sk, { spacing: undefined }))} />
              )}
            </div>}
            {effFill === 'hatchborder' && (
              <div className="space-y-1.5">
                <div data-tx="ssh" className="text-[11px] font-semibold text-[#D0E4D8]">Hatched border</div>
                <div className="text-[10px] text-[#8DB8A2]">The border thickness (in the border settings below) sets how wide the border is. Hatch offset lines of the shape are shown only inside that border.</div>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Fill inside the border">
                  <span className="text-[11px] text-[#8DB8A2]">Fill inside the border</span>
                  {['none', 'filled', 'outlined', 'hatched'].map((f) => (
                    <button key={f} type="button" aria-pressed={(R.inner ?? 'none') === f} onClick={() => setFillLook(fk, { inner: f === 'none' ? undefined : f })} className={chip((R.inner ?? 'none') === f)}>
                      {fillLabel(f)}
                    </button>
                  ))}
                </div>
                <Slider label="Border hatch pattern scale" scope={sameFill} value={R.patScale ?? 1} def={1} min={0.3} max={3} step={0.05} digits={2} onChange={(v) => setFillLook(fk, { patScale: v })} onReset={rs(() => setFillLook(fk, { patScale: undefined }))} />
                <Slider label="Border hatch line thickness" scope={sameFill} value={R.hatchW} def={1} min={0.2} max={3} step={0.05} onChange={(v) => setFillLook(fk, { hatchW: v })} onReset={rs(() => setFillLook(fk, { hatchW: undefined }))} />
                <Slider label="Border hatch line spacing" scope={sameFill} value={R.hatchPitch} def={1} min={0.4} max={3} step={0.05} onChange={(v) => setFillLook(fk, { hatchPitch: v })} onReset={rs(() => setFillLook(fk, { hatchPitch: undefined }))} />
                {(R.inner ?? 'none') !== 'none' && <div className="text-[10px] text-[#8DB8A2]">The inside uses the settings of the {R.inner} special look (select that fill above to edit them).</div>}
              </div>
            )}
            <div className="space-y-1.5">
              <div data-tx="ssh" className="text-[11px] font-semibold text-[#D0E4D8]">Fill and line colors ({styleName || (styleB ? 'Style B' : 'Style A')})</div>
              {is3dShape && <div className="text-[10px] text-[#8DB8A2]">A 3D shape takes its line and face colors from its three shading colors (3D shading, below). Shape color applies to the Fill face.</div>}
              {!(styleB && effFill === 'hatched' && !asSpecial) && effFill !== 'none' && (
                <ColorField
                  label={asSpecial ? 'Symbol color (solid)' : effFill === 'filled' ? 'Shape color' : 'Shape color (behind lines)'}
                  value={R.shapeColor ?? (effFill === 'filled' ? baseHex : '#FFFDF8')}
                  isSet={R.shapeColor !== undefined}
                  onChange={(h) => setFillLook(fk, { shapeColor: h })}
                  onReset={rs(() => setFillLook(fk, { shapeColor: undefined }))}
                  onPickTile={() => pickFrom('shape color', (p) => setFillLook(fk, { shapeColor: lookOf(p).shapeColor }))}
                />
              )}
              {!is3dShape && (effFill === 'hatched' || effFill === 'hatchborder' || (effFill === 'outlined' && !styleB)) && (
                <ColorField
                  label={effFill === 'hatchborder' ? 'Line color (border hatch)' : 'Line color (hatch and outline)'}
                  value={R.lineColor ?? baseHex}
                  isSet={R.lineColor !== undefined}
                  onChange={(h) => setFillLook(fk, { lineColor: h })}
                  onReset={rs(() => setFillLook(fk, { lineColor: undefined }))}
                  onPickTile={() => pickFrom('line color', (p) => setFillLook(fk, { lineColor: lookOf(p).lineColor }))}
                />
              )}
              {effFill === 'outlined' && styleB && !is3dShape && <div className="text-[10px] text-[#8DB8A2]">Style B outlined tiles have no outline line; only the shape color applies.</div>}
            </div>
            <div className="space-y-1.5">
              <div data-tx="ssh" className="text-[11px] font-semibold text-[#D0E4D8]">Fill and hatch</div>
              {!(styleB && effFill === 'outlined' && !is3dShape) && (
              <Slider
                label={effFill === 'hatched' || effFill === 'hatchborder' ? 'Edge line thickness' : 'Fill line thickness'}
                onPickTile={() => pickFrom('outline thickness', (p) => setFillLook(fk, { outline: lookOf(p).outline === 1 ? undefined : lookOf(p).outline }))}
                scope={effFill === 'filled' || effFill === 'none' ? `${effFill === 'none' ? 'no fill' : 'a solid fill'} has no outline` : sameFill}
                value={R.outline}
                def={1}
                min={0}
                max={3}
                step={0.05}
                onChange={(v) => setFillLook(fk, { outline: v })}
                onReset={rs(() => setFillLook(fk, { outline: undefined }))}
              />
              )}
              {(effFill === 'hatched' || effFill === 'hatchborder') && (
                <>
                  {!is3dShape && (<>
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Style B: concentric offset lines inside the edge line">
                    <input type="checkbox" checked={R.hatchIn} onChange={(e) => setFillLook(fk, { hatchIn: e.target.checked ? undefined : false })} />
                    Hatch inside (offset lines inside the edge line)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer ml-3" title="Style B: concentric offset lines outside the edge line">
                    <input type="checkbox" checked={R.hatchOut} onChange={(e) => setFillLook(fk, { hatchOut: e.target.checked ? undefined : false })} />
                    Hatch outside (offset lines outside the edge line)
                  </label>
                  </>)}
                  {effFill !== 'hatchborder' && <Slider label="Hatch line thickness" onPickTile={() => pickFrom('hatch line thickness', (p) => setFillLook(fk, { hatchW: lookOf(p).hatchW === 1 ? undefined : lookOf(p).hatchW }))} scope={sameFill} value={R.hatchW} def={1} min={0.2} max={3} step={0.05} onChange={(v) => setFillLook(fk, { hatchW: v })} onReset={rs(() => setFillLook(fk, { hatchW: undefined }))} />}
                  {effFill !== 'hatchborder' && <Slider label="Hatch line spacing" onPickTile={() => pickFrom('hatch line spacing', (p) => setFillLook(fk, { hatchPitch: lookOf(p).hatchPitch === 1 ? undefined : lookOf(p).hatchPitch }))} scope={sameFill} value={R.hatchPitch} def={1} min={0.4} max={3} step={0.05} onChange={(v) => setFillLook(fk, { hatchPitch: v })} onReset={rs(() => setFillLook(fk, { hatchPitch: undefined }))} />}
                </>
              )}
            </div>
            {FACE_PATTERNS.includes(shape) && (() => {
              const P = (look.patterns?.[tk] ?? {}) as Record<string, number | string | boolean | undefined>;
              const put = (patch: Record<string, number | string | boolean | undefined>) => {
                const m = { ...P, ...patch };
                if (typeof m.min === 'number' && typeof m.max === 'number' && m.min > m.max) { if ('min' in patch) m.max = m.min; else m.min = m.max; }
                setPattern(tk, Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)));
              };
              const num = (label: string, key: string, def: number, mn: number, mx: number, st: number) => (
                <Slider key={key} label={label} scope="this tile" value={(P[key] as number | undefined) ?? def} def={def} min={mn} max={mx} step={st} digits={1} onChange={(v) => put({ [key]: v })} onReset={() => put({ [key]: undefined })} />
              );
              const col = (label: string, key: string, def: string) => (
                <label key={key} className="inline-flex items-center gap-1.5 text-[11px]">
                  {label}
                  <input type="color" value={(P[key] as string | undefined) ?? def} onChange={(e) => put({ [key]: e.target.value })} />
                  <button type="button" className="underline" onClick={() => put({ [key]: undefined })}>Reset</button>
                </label>
              );
              const lbBox = (def: boolean) => (
                <label key="lb" className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Unticked: the lines are drawn above the squares, bands or circles. Ticked: below them.">
                  <input type="checkbox" checked={(P.lb as boolean | undefined) ?? def} onChange={(e) => put({ lb: e.target.checked === def ? undefined : e.target.checked })} />
                  Lines below
                </label>
              );
              const faceHex = color === 'white' ? '#26302B' : '#FFFDF8';
              return (
                <div className="flex flex-col gap-1 mt-1">
                  {shape === 'fullface' && col('Face color', 'c1', baseHex)}
                  {shape === 'checker' && (<>{col('Filled squares', 'c1', baseHex)}{col('Empty squares', 'c2', faceHex)}{col('Lines between', 'c3', '#FFFFFF')}{num('Square size', 'size', 8, 2, 24, 0.5)}{num('Line thickness (0 = none)', 'lw', 0.4, 0, 3, 0.1)}{lbBox(false)}</>)}
                  {shape === 'chevron' && (<>{col('Filled bands', 'c1', baseHex)}{col('Empty bands', 'c2', faceHex)}{col('Lines between', 'c3', '#FFFFFF')}{num('Line thickness (0 = none)', 'lw', 0.4, 0, 3, 0.1)}{lbBox(false)}{num('Filled band thickness', 'fw', 7, 2, 20, 0.5)}{num('Empty band thickness', 'ew', 7, 2, 20, 0.5)}</>)}
                  {shape === 'scribble' && (<>{col('Line color', 'c1', baseHex)}{col('Background', 'c2', faceHex)}{num('Line thickness', 'thick', 1.6, 0.4, 5, 0.1)}</>)}
                  {shape === 'dots' && (<>
                    {col('Background', 'c2', faceHex)}{col('Circles', 'c1', baseHex)}{col('Third color', 'c3', '#FFFFFF')}
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input type="checkbox" checked={Boolean(P.mix)} onChange={(e) => put({ mix: e.target.checked ? true : undefined })} />
                      Spread the third color over the circles (otherwise it outlines every circle)
                    </label>
                    {!P.mix && num('Outline thickness (0 = none, below 0 = inside)', 'lw', 0.4, -3, 3, 0.1)}
                    {!P.mix && lbBox(true)}
                    {num('Randomness (0 = square grid, 1 = random)', 'rand', 1, 0, 1, 0.01)}
                    {num('Spacing between circles', 'gap', 0.8, 0, 6, 0.1)}
                    {num('Smallest circle', 'min', 1.2, 0.5, 12, 0.1)}
                    {num('Largest circle', 'max', 6, 0.5, 14, 0.1)}
                    {num('Size bias (0 = small, 1 = large)', 'bias', 0.25, 0, 1, 0.01)}
                  </>)}
                </div>
              );
            })()}
            {['cube', 'sphere', 'pyramid'].includes(shape) && (
              <div className="space-y-1.5">
                <div data-tx="ssh" className="text-[11px] font-semibold text-[#D0E4D8]">3D shading (light from the top right)</div>
                <div className="relative h-5 w-72 max-w-full rounded-md border border-white/20" style={{ background: `linear-gradient(to right, ${shades3d(baseHex, look).join(', ')})` }} aria-label="Gradient of the three shades">
                  {[0, 50, 100].map((pos, i) => (
                    <span key={pos} className="absolute top-full -mt-1 w-2.5 h-2.5 rounded-full border-2 border-white -translate-x-1/2" style={{ left: `${pos}%`, background: shades3d(baseHex, look)[i] }} />
                  ))}
                </div>
                {(
                  <div className="flex flex-col gap-1">
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="An outline that follows the outer edge of each solid shape. Separate from the tile's border.">
                      <input type="checkbox" checked={Boolean(look.solidOut3d?.[tk])} onChange={(e) => setSolidOut3d(tk, e.target.checked ? { w: 0.12, color: '#FFFFFF' } : undefined)} />
                      Shape outline (a line along the shape's own edge, under the shape; shown wherever the solid shape is shown)
                    </label>
                    {look.solidOut3d?.[tk] && (
                      <>
                        <Slider label="Shape outline thickness" scope="this shape" value={look.solidOut3d[tk].w} def={0.12} min={0.02} max={0.6} step={0.01} digits={2} onChange={(v) => setSolidOut3d(tk, { ...look.solidOut3d![tk], w: v })} onReset={() => setSolidOut3d(tk, { ...look.solidOut3d![tk], w: 0.12 })} />
                        <label className="inline-flex items-center gap-1.5 text-[11px]">
                          Shape outline color
                          <input type="color" value={look.solidOut3d[tk].color ?? shades3d(baseHex, look, tk)[2]} onChange={(e) => setSolidOut3d(tk, { ...look.solidOut3d![tk], color: e.target.value })} />
                          <button type="button" className="underline" onClick={() => setSolidOut3d(tk, { w: look.solidOut3d![tk].w })}>Reset</button>
                        </label>
                      </>
                    )}
                  </div>
                )}
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input type="checkbox" checked={Boolean(look.solid3d?.[shape])} onChange={(e) => setSolid3d(shape, e.target.checked)} />
                  Always show the solid shape (the fill look), whatever the tile's fill
                </label>
                {look.solid3d?.[shape] && (
                  <div className="ml-5 flex flex-col gap-1">
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="An outline that follows the outer edge of each solid shape. Separate from the tile's border.">
                      <input type="checkbox" checked={Boolean(look.solidOut3d?.[shape])} onChange={(e) => setSolidOut3d(shape, e.target.checked ? { w: 0.12 } : undefined)} />
                      Shape outline (around the solid shape itself)
                    </label>
                    {look.solidOut3d?.[shape] && (
                      <>
                        <Slider label="Shape outline thickness" scope="this shape" value={look.solidOut3d[shape].w} def={0.12} min={0.02} max={0.6} step={0.01} digits={2} onChange={(v) => setSolidOut3d(shape, { ...look.solidOut3d![shape], w: v })} onReset={() => setSolidOut3d(shape, { ...look.solidOut3d![shape], w: 0.12 })} />
                        <label className="inline-flex items-center gap-1.5 text-[11px]">
                          Shape outline color
                          <input type="color" value={look.solidOut3d[shape].color ?? shades3d(baseHex, look)[2]} onChange={(e) => setSolidOut3d(shape, { ...look.solidOut3d![shape], color: e.target.value })} />
                          <button type="button" className="underline" onClick={() => setSolidOut3d(shape, { w: look.solidOut3d![shape].w })}>Reset</button>
                        </label>
                      </>
                    )}
                  </div>
                )}
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input type="checkbox" checked={look.hatchIn3d?.[shape] !== false} onChange={(e) => setHatchIn3d(shape, e.target.checked)} />
                  Hatch mode: offset lines inside the shape
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input type="checkbox" checked={look.hatchOut3d?.[shape] !== false} onChange={(e) => setHatchOut3d(shape, e.target.checked)} />
                  Hatch mode: offset lines outside the shape
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input type="checkbox" checked={Boolean(look.inner3d?.[shape])} onChange={(e) => setInner3d(shape, e.target.checked)} />
                  Fill mode: also show the inner lines (the outlines of the parts)
                </label>
                {look.inner3d?.[shape] && (
                  <>
                    <Slider label="Inner line thickness" scope="this tile" value={look.innerLine3d?.[tk]?.w ?? 0.08} def={0.08} min={0.02} max={0.4} step={0.01} digits={2} onChange={(v) => setInnerLine3d(tk, { ...look.innerLine3d?.[tk], w: v })} onReset={() => setInnerLine3d(tk, { ...look.innerLine3d?.[tk], w: 0.08 })} />
                    <label className="inline-flex items-center gap-1.5 text-[11px]">
                      Inner line color
                      <input type="color" value={look.innerLine3d?.[tk]?.color ?? shades3d(baseHex, look, tk)[2]} onChange={(e) => setInnerLine3d(tk, { w: look.innerLine3d?.[tk]?.w ?? 0.08, color: e.target.value })} />
                      <button type="button" className="underline" onClick={() => setInnerLine3d(tk, { w: look.innerLine3d?.[tk]?.w ?? 0.08 })}>Reset</button>
                    </label>
                  </>
                )}
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input type="checkbox" checked={Boolean(look.shaded3d?.[shape])} onChange={(e) => setShaded3d(shape, e.target.checked)} />
                  Fill mode: show the whole shaded shape (the parts in their own colors)
                </label>
                {['Lightest (top right)', 'Middle', 'Darkest (bottom left)'].map((name, i) => (
                  <ColorField
                    key={name}
                    label={name}
                    value={shades3d(baseHex, look, tk)[i]}
                    isSet={look.shade3dBy?.[tk]?.[i] !== undefined}
                    onChange={(h) => setShade3d(i, h, tk)}
                    onReset={rs(() => setShade3d(i, undefined, tk))}
                    onPickTile={() => pickFrom(name.toLowerCase(), (p) => setShade3d(i, shades3d(hexOf(p.tile.color, Boolean(p.tile.special)), getTileLook(), `${p.tile.special ?? p.tile.shape}|${p.tile.color}`)[i], tk))}
                  />
                ))}
                {shape !== 'sphere' ? (
                  <div className="flex flex-wrap items-start gap-4 pt-1">
                    <Solid3dView id={shape} rot={rot3} colors={shades3d(baseHex, look, tk)} onChange={(r) => setRot3d(shape, r)} />
                    <div className="space-y-1.5">
                      <div className="text-[10px] text-[#8DB8A2]">Drag the shape to turn it, or use the sliders (turns about the shape's own axes). Every tile of this shape uses these angles.</div>
                      {(['Turn forward / back (x)', 'Turn left / right (y)', 'Roll (z)'] as const).map((name, i) => (
                        <Slider
                          key={name}
                          label={name}
                          scope=""
                          value={rot3[i]}
                          def={DEFAULT_ROT3[shape][i]}
                          min={-180}
                          max={180}
                          step={1}
                          digits={1}
                          onChange={(v) => setRot3d(shape, rot3.map((x, k) => (k === i ? v : x)) as Rot3)}
                          onReset={rs(() => setRot3d(shape, rot3.map((x, k) => (k === i ? DEFAULT_ROT3[shape][i] : x)) as Rot3))}
                          onPickTile={() => pickFrom(`angle ${i + 1}`, (p) => setRot3d(shape, ((): Rot3 => { const src = getTileLook().rot3d?.[p.tile.special ?? p.tile.shape] ?? DEFAULT_ROT3[shape]; return rot3.map((x, k) => (k === i ? src[i] : x)) as Rot3; })()))}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="text-[10px] text-[#8DB8A2]">A sphere looks the same from every angle.</div>
                )}
                <div className="text-[10px] text-[#8DB8A2]">Colors left on default are shaded from each tile's own color. A color you set is used on every tile.</div>
              </div>
            )}
            <div className="space-y-1.5">
              <div data-tx="ssh" className="text-[11px] font-semibold text-[#D0E4D8]">Colors and border (border is set per fill)</div>
              {isDeckColor ? (
                <ColorField
                  label={`Base color: ${color}`}
                  value={baseHex}
                  isSet={baseSet}
                  selfColor={{ on: !baseSet, set: (on) => setColorLook(ck, on ? undefined : baseHex) }}
                  onChange={(h) => setColorLook(ck, h)}
                  onReset={rs(() => setColorLook(ck, undefined))}
                  onPickTile={() => pickFrom('base color', (p) => setColorLook(ck, hexOf(p.tile.color, Boolean(p.tile.special))))}
                />
              ) : (
                <div className="text-[11px] text-[#8DB8A2]">This color is only for trying a tile out; its shape, size and fill settings still carry over to the deck tiles. Pick a deck color to change its base color.</div>
              )}
              {!asSpecial && fill === 'filled' && (
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="Color decks: the Solid tiles get the white border plus a thin second line in the tile's own color. Set for this deck only. A border you set by hand on the Solid fill stays as you set it.">
                  <input type="checkbox" checked={Boolean(look.solidRing)} onChange={(e) => setSolidRing(e.target.checked)} />
                  White border + thin tile-color line on Solid tiles (this deck)
                </label>
              )}
              <Slider label="Border thickness" onPickTile={() => pickFrom('border thickness', (p) => setBorderEntry(bk, { mul: p.borderMul }))} scope={`${sameBorder} (0 = no border)`} value={B.mul ?? 1} def={1} min={0} max={4} step={0.1} digits={1} onChange={(v) => setBorderEntry(bk, { mul: v })} onReset={rs(() => setBorderEntry(bk, { mul: undefined }))} />
              <ColorField
                label="Border color"
                onPickTile={() => pickFrom('border color', (p) => setBorderEntry(bk, { color: p.borderColor }))}
                value={borderHex}
                isSet={B.color !== undefined}
                selfColor={{ on: borderSelf, set: (on) => setBorderEntry(bk, { color: on ? 'self' : '#FFFFFF' }) }}
                onChange={(h) => setBorderEntry(bk, { color: h, cs: color })}
                onReset={rs(() => setBorderEntry(bk, { color: undefined }))}
              />
              {effFill !== 'hatchborder' && (
                <>
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title={`${sameBorder}. Visual only, it does not change scoring.`}>
                    <input type="checkbox" checked={B.hatch} onChange={(e) => setBorderEntry(bk, { hatch: e.target.checked || undefined })} />
                    Hatched border (visual only: hatch lines in the border ring, border color)
                  </label>
                  {B.hatch && (
                    <>
                      <Slider label="Border hatch pattern scale" scope={sameBorder} value={B.hatchS ?? 1} def={1} min={0.3} max={3} step={0.05} digits={2} onChange={(v) => setBorderEntry(bk, { hatchS: v })} onReset={rs(() => setBorderEntry(bk, { hatchS: undefined }))} />
                      <Slider label="Border hatch line thickness" scope={sameBorder} value={B.hatchW ?? 1} def={1} min={0.3} max={3} step={0.1} digits={1} onChange={(v) => setBorderEntry(bk, { hatchW: v })} onReset={rs(() => setBorderEntry(bk, { hatchW: undefined }))} />
                      <Slider label="Border hatch line spacing" scope={sameBorder} value={B.hatchP ?? 1} def={1} min={0.3} max={3} step={0.1} digits={1} onChange={(v) => setBorderEntry(bk, { hatchP: v })} onReset={rs(() => setBorderEntry(bk, { hatchP: undefined }))} />
                    </>
                  )}
                </>
              )}
              <BorderList
                entry={B}
                tip={sameBorder}
                ownHex={ownHexPanel}
                tileColor={color}
                cb={look.borders?.[bk] ?? {}}
                onConc={(patchc) => setBorderEntry(bk, patchc)}
                concRes={B.conc ? concLines(B.conc, 36, 2.2) : null}
                onWrite={(list, alt) => setBorderEntry(bk, { subList: list.length ? list : undefined, subAlt: alt || undefined, sub: list.length ? true : undefined, subLines: undefined, subColor: undefined, subMul: undefined })}
              />
            </div>
          </div>
        </div>
      )}
    </div>
    </SavedCtx.Provider>
  );
}
