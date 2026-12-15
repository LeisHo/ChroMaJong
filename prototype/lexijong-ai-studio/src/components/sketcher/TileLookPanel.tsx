import { useEffect, useState } from 'react';
import { ChevronDown, Pipette, RotateCcw } from 'lucide-react';
import { ALL_COLORS, BASE_VALUES, COLOR_HEX, FILL_LABEL, MAX_NUMBER, SPECIAL_SYMBOLS, SYMBOL_LABEL, type ModelTile } from '../../../shared/deckConfig.ts';
import { ShapeIcon, SketchTile, SymbolIcon } from './SketchTile.tsx';
import {
  fillKey,
  getTileLook,
  resolveLook,
  isDefaultLook,
  resetTileLook,
  setBorderLook,
  setColorLook,
  setFillLook,
  setShapeLook,
  shapeKey,
  useTileLook,
} from './tileLook.ts';
import { useTileStyles } from './tileStyles.ts';
import { startTilePick, stopTilePick, useTilePicking, type PickedTile } from './tilePicker.ts';

const REGULAR = BASE_VALUES.shape;
const SYMBOLS = SPECIAL_SYMBOLS.filter((s) => !REGULAR.includes(s.id));

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
const eyeDropper = (): EyeDropperCtor | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper);

/** A color picker with the browser's eye dropper (where it exists): pick any color on the screen. */
function ColorField({ label, value, onChange, onReset, isSet, onPickTile }: { label: string; value: string; onChange: (hex: string) => void; onReset: () => void; isSet: boolean; onPickTile?: () => void }) {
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
      <input type="color" value={value.length === 7 ? value : '#000000'} onChange={(e) => onChange(e.target.value)} aria-label={label} className="w-9 h-7 p-0 bg-transparent border border-white/20 rounded cursor-pointer" />
      <span className="font-mono text-[11px] tabular-nums w-16">{value}</span>
      {ED ? (
        <button type="button" onClick={pick} title="Eye dropper: pick a color from anywhere on the screen" aria-label={`Eye dropper for ${label}`} className="p-1.5 rounded-lg border border-white/15 hover:bg-white/10">
          <Pipette className="w-3.5 h-3.5" />
        </button>
      ) : (
        <span className="text-[10px] text-white/40" title="This browser has no eye dropper (Chrome and Edge do)">no eye dropper here</span>
      )}
      {onPickTile && <TilePickButton label={label} onClick={onPickTile} />}
      {isSet && (
        <button type="button" onClick={onReset} className="underline text-[#8DB8A2] hover:text-white">
          default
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
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="w-36 text-[#BCD6C6]">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className="w-48 accent-[#C48A3F]" />
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number(value.toFixed(digits))}
        onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
        aria-label={`${label} value`}
        className="w-16 bg-[#12392A] border border-white/15 rounded px-1.5 py-0.5 text-[11px] font-mono"
      />
      {onPickTile && <TilePickButton label={label} onClick={onPickTile} />}
      {value !== def && (
        <button type="button" onClick={onReset} title="Back to the default" className="p-1 rounded hover:bg-white/10">
          <RotateCcw className="w-3 h-3" />
        </button>
      )}
      <span className="text-[10px] text-[#8DB8A2]">{scope}</span>
    </div>
  );
}

const hexOf = (c: string): string => getTileLook().colors[c] ?? COLOR_HEX[c] ?? c;
const chip = (on: boolean) => `px-2 py-1 rounded-lg border text-xs ${on ? 'border-[#C48A3F] bg-[#C48A3F]/20' : 'border-white/15 hover:border-white/30'}`;

export function TileLookPanel() {
  const look = useTileLook();
  const { styles, activeId } = useTileStyles();
  const styleName = styles.find((x) => x.id === activeId)?.name ?? '';
  const [open, setOpen] = useState(false);
  const [shape, setShape] = useState('triangle');
  const [fill, setFill] = useState('hatched');
  const [color, setColor] = useState('blue');
  const [count, setCount] = useState(1);
  const isDeckColor = ALL_COLORS.includes(color);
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
  const lookOf = (p: PickedTile) => resolveLook(getTileLook(), p.tile.shape, p.tile.count, p.tile.fill);
  const ED = eyeDropper();

  const effCount = count;
  const tile: ModelTile = {
    key: `look_${color}_${count}_${shape}_${fill}`,
    props: { color, count: String(effCount), shape, fill },
    color,
    count: effCount,
    shape,
    fill,
    triple: true,
    label: `${effCount} ${color} ${fill} ${SYMBOL_LABEL[shape] ?? shape}`,
    shortCode: '',
  };
  const sk = shapeKey(shape, effCount);
  const fk = fillKey(shape, effCount, fill);
  const pickCustomColor = async () => {
    try {
      setColor((await new ED!().open()).sRGBHex);
    } catch {
      /* cancelled */
    }
  };
  const S = look.shapes[sk] ?? {};
  const F = look.fills[fk] ?? {};
  const shapeName = (SYMBOL_LABEL[shape] ?? shape[0].toUpperCase() + shape.slice(1)).toLowerCase();
  const sameShape = `every tile with ${effCount === 1 ? 'a single' : effCount} ${shapeName}${effCount === 1 ? '' : 's'}, any color or fill`;
  const sameFill = `${effCount === 1 ? 'single' : effCount} ${shapeName}${effCount === 1 ? '' : 's'} with ${fill === 'filled' ? 'a solid fill' : fill === 'outlined' ? 'an outline' : 'hatching'}`;
  const baseHex = look.colors[color] ?? COLOR_HEX[color] ?? '#2563EB';
  const borderHex = look.borderColor ?? '#FFFFFF';

  return (
    <div className="rounded-xl bg-[#0F3324] border border-white/10 p-2.5 mb-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} className="p-1 rounded hover:bg-white/10" aria-expanded={open} aria-label="Collapse or expand the tile look panel">
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        <span className="text-xs font-semibold">Tile look</span>
        <span className="text-[11px] text-[#C48A3F]" title="Edits are saved into the tile style that is picked (bottom-right button)">editing: {styleName}</span>
        <span className="text-[11px] text-[#8DB8A2]">{isDefaultLook(look) ? 'size, spacing, outline, hatch, colors and border' : 'custom look in use'}</span>
        {!isDefaultLook(look) && (
          <button type="button" onClick={resetTileLook} className="ml-auto px-2.5 py-1 rounded-lg text-[11px] border border-white/15 hover:border-white/30">
            Reset everything
          </button>
        )}
      </div>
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
            <div className="text-[11px] text-[#8DB8A2]">Pick a tile to edit</div>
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
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Fill">
              {BASE_VALUES.fill.map((f) => (
                <button key={f} type="button" aria-pressed={fill === f} onClick={() => setFill(f)} className={chip(fill === f)}>
                  {FILL_LABEL[f]}
                </button>
              ))}
            </div>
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
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Number of shapes">
              {Array.from({ length: MAX_NUMBER }, (_x, i) => i + 1).map((n) => (
                <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)} className={`${chip(count === n)} w-7 tabular-nums`}>
                  {n}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-4 pt-1">
              <div style={{ width: 132, height: 172 }}>
                <div style={{ transform: 'scale(1.6)', transformOrigin: 'top left' }}>
                  <SketchTile tile={tile} size="xl" />
                </div>
              </div>
              <div className="flex flex-col gap-1 text-[10px] text-[#8DB8A2]">
                <span>live preview</span>
                <div className="flex gap-1">
                  {BASE_VALUES.fill.map((f) => (
                    <SketchTile key={f} tile={{ ...tile, fill: f, key: `${tile.key}_${f}`, props: { ...tile.props, fill: f } }} size="sm" />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#D0E4D8]">Shape and placement</div>
              <Slider label="Shift left / right" onPickTile={() => pickFrom('shift left / right', (p) => setShapeLook(sk, { dx: lookOf(p).dx || undefined }))} scope={sameShape} value={S.dx ?? 0} def={0} min={-14} max={14} step={0.1} digits={1} onChange={(v) => setShapeLook(sk, { dx: v })} onReset={() => setShapeLook(sk, { dx: undefined })} />
              <Slider label="Shift up / down" onPickTile={() => pickFrom('shift up / down', (p) => setShapeLook(sk, { dy: lookOf(p).dy || undefined }))} scope={sameShape} value={S.dy ?? 0} def={0} min={-14} max={14} step={0.1} digits={1} onChange={(v) => setShapeLook(sk, { dy: v })} onReset={() => setShapeLook(sk, { dy: undefined })} />
              <Slider label="Size of the shape" onPickTile={() => pickFrom('size of the shape', (p) => setShapeLook(sk, { scale: lookOf(p).scale === 1 ? undefined : lookOf(p).scale }))} scope={sameShape} value={S.scale ?? 1} def={1} min={0.4} max={1.8} step={0.01} onChange={(v) => setShapeLook(sk, { scale: v })} onReset={() => setShapeLook(sk, { scale: undefined })} />
              {effCount > 1 && (
                <Slider label="Spacing between shapes" onPickTile={() => pickFrom('spacing between shapes', (p) => setShapeLook(sk, { spacing: lookOf(p).spacing === 1 ? undefined : lookOf(p).spacing }))} scope={sameShape} value={S.spacing ?? 1} def={1} min={0.4} max={1.8} step={0.01} onChange={(v) => setShapeLook(sk, { spacing: v })} onReset={() => setShapeLook(sk, { spacing: undefined })} />
              )}
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#D0E4D8]">Outline and hatch</div>
              <Slider
                label={fill === 'hatched' ? 'Edge line thickness' : 'Outline thickness'}
                onPickTile={() => pickFrom('outline thickness', (p) => setFillLook(fk, { outline: lookOf(p).outline === 1 ? undefined : lookOf(p).outline }))}
                scope={fill === 'filled' ? 'a solid fill has no outline' : sameFill}
                value={F.outline ?? 1}
                def={1}
                min={0}
                max={3}
                step={0.05}
                onChange={(v) => setFillLook(fk, { outline: v })}
                onReset={() => setFillLook(fk, { outline: undefined })}
              />
              {fill === 'hatched' && (
                <>
                  <Slider label="Hatch line thickness" onPickTile={() => pickFrom('hatch line thickness', (p) => setFillLook(fk, { hatchW: lookOf(p).hatchW === 1 ? undefined : lookOf(p).hatchW }))} scope={sameFill} value={F.hatchW ?? 1} def={1} min={0.2} max={3} step={0.05} onChange={(v) => setFillLook(fk, { hatchW: v })} onReset={() => setFillLook(fk, { hatchW: undefined })} />
                  <Slider label="Hatch line spacing" onPickTile={() => pickFrom('hatch line spacing', (p) => setFillLook(fk, { hatchPitch: lookOf(p).hatchPitch === 1 ? undefined : lookOf(p).hatchPitch }))} scope={sameFill} value={F.hatchPitch ?? 1} def={1} min={0.4} max={3} step={0.05} onChange={(v) => setFillLook(fk, { hatchPitch: v })} onReset={() => setFillLook(fk, { hatchPitch: undefined })} />
                </>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#D0E4D8]">Colors and border (the same for every tile)</div>
              {isDeckColor ? (
                <ColorField label={`Base color: ${color}`} value={baseHex} isSet={look.colors[color] !== undefined} onChange={(h) => setColorLook(color, h)} onReset={() => setColorLook(color, undefined)} onPickTile={() => pickFrom('base color', (p) => setColorLook(color, hexOf(p.tile.color)))} />
              ) : (
                <div className="text-[11px] text-[#8DB8A2]">This color is only for trying a tile out; its shape, size and fill settings still carry over to the deck tiles. Pick a deck color to change its base color.</div>
              )}
              <Slider label="Border thickness" onPickTile={() => pickFrom('border thickness', (p) => setBorderLook({ borderMul: p.borderMul === 1 ? null : p.borderMul }))} scope="all tiles (0 = no border)" value={look.borderMul ?? 1} def={1} min={0} max={4} step={0.1} digits={1} onChange={(v) => setBorderLook({ borderMul: v })} onReset={() => setBorderLook({ borderMul: null })} />
              <ColorField label="Border color" onPickTile={() => pickFrom('border color', (p) => setBorderLook({ borderColor: p.borderColor === '#FFFFFF' ? null : p.borderColor }))} value={borderHex} isSet={look.borderColor !== undefined} onChange={(h) => setBorderLook({ borderColor: h })} onReset={() => setBorderLook({ borderColor: null })} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
