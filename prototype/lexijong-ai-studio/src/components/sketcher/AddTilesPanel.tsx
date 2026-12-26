import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import {
  ALL_BASE_PROPS,
  BASE_VALUES,
  CLASSIC_SPECIALS,
  ALL_COLORS,
  COLOR_HEX,
  valuesOf,
  type BaseProp,
  FACE_PATTERNS,
  FILL_LABEL,
  MAX_NUMBER,
  PROP_NAME,
  SPECIAL_SYMBOLS,
  RETIRED_SYMBOLS,
  SYMBOL_LABEL,
  TILE_META,
  TYPES,
  buildTypes,
  type DeckConfig,
  groupDefs,
  addSpecialGroup,
} from '../../../shared/deckConfig.ts';
import { ShapeIcon, SketchTile, SymbolIcon } from './SketchTile.tsx';

const REGULAR_SHAPES = BASE_VALUES.shape;

/** Icon-only shape dropdown. Regular shapes first, then a separator and the special symbols. */
function ShapePicker({ value, color, onChange, plus = false, exclude = [], only }: { value: string; color: string; onChange: (v: string) => void; plus?: boolean; exclude?: string[]; only?: 'regular' | 'symbols' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const hex = COLOR_HEX[color] ?? '#2563EB';
  const icon = (id: string, cls = 'w-8 h-8') => {
    if (REGULAR_SHAPES.includes(id)) return <ShapeIcon shape={id} color={hex} className={cls} />;
    // Clover, Moon and Sun: show the real game tile, so the picker always matches the deck.
    const real = CLASSIC_SPECIALS.includes(id) ? Object.values(TILE_META).find((m) => m.special === id) : undefined;
    if (real) return <span className="inline-flex items-center justify-center"><SketchTile tile={real} size="xs" /></span>;
    return <SymbolIcon symbol={id} bg={hex} className={cls} />;
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Shape"
        aria-expanded={open}
        className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#12392A] border border-white/15 hover:border-white/30"
      >
        {plus ? <Plus className="w-5 h-5 m-1.5" /> : icon(value, 'w-8 h-8')}
        <ChevronDown className="w-3.5 h-3.5 opacity-70" />
      </button>
      {open && (
        <div className="absolute z-40 mt-1 p-2 rounded-xl bg-[#14402F] border border-white/20 shadow-2xl w-[300px]">
          <div className="flex gap-1.5">
            {only !== 'symbols' && REGULAR_SHAPES.filter((id) => !exclude.includes(id)).map((id) => (
              <button key={id} type="button" aria-label={id} onClick={() => { onChange(id); setOpen(false); }} className={`p-0.5 rounded-lg ${value === id ? 'ring-2 ring-[#C48A3F]' : 'hover:bg-white/10'}`}>
                {icon(id)}
              </button>
            ))}
          </div>
          {only === undefined && <div className="my-2 border-t border-white/20" />}
          <div className="grid grid-cols-6 gap-1.5">
            {only !== 'regular' && SPECIAL_SYMBOLS.filter((s) => !exclude.includes(s.id) && !RETIRED_SYMBOLS.includes(s.id) && !REGULAR_SHAPES.includes(s.id)).map((s) => (
              <button key={s.id} type="button" aria-label={s.label} title={s.label} onClick={() => { onChange(s.id); setOpen(false); }} className={`p-0.5 rounded-lg ${value === s.id ? 'ring-2 ring-[#C48A3F]' : 'hover:bg-white/10'}`}>
                {icon(s.id)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const sel = 'bg-[#12392A] border border-white/15 rounded-lg px-2 py-1.5 text-xs';

export function AddTilesPanel({
  config,
  collapsed,
  onToggleCollapsed,
  onRequest,
  copiesStd,
  copiesSpecial,
  onDefaultCopies,
}: {
  config: DeckConfig;
  /** Default copies per standard / special tile (a tile with its own number keeps it). */
  copiesStd: number;
  copiesSpecial: number;
  onDefaultCopies: (n: number) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onRequest: (cfg: DeckConfig, label: string) => void;
}) {
  const [shape, setShape] = useState('star');
  const [color, setColor] = useState('red');
  const [notice, setNotice] = useState<string | null>(null);
  // When on, a symbol picked in the Shape row becomes a special tile (in the colour chosen below) instead of a shape value.
  // Where a picked symbol goes: 'none' = a shape value of the deck, else the id of a group of special tiles (Leis, 12-26).
  const [target, setTarget] = useState<string>('none');
  const [newGroup, setNewGroup] = useState<string | null>(null);
  const groups = groupDefs(config);
  const asSpecial = target !== 'none' && groups.some((g) => g.id === target);
  // Fill of a new special ('' = none: it only counts toward color patterns).
  const [specialFill, setSpecialFill] = useState('');
  const [fillWild, setFillWild] = useState(false);
  const inactive = ALL_BASE_PROPS.filter((p) => !config.props.includes(p));

  const addSpecial = (symbol: string = shape, group: string | undefined = asSpecial ? target : undefined) => {
    // A whole-face pattern has no fill type: it is a special with no fill (color only), like "No fill" (Leis, 12-26).
    const pattern = FACE_PATTERNS.includes(symbol);
    const sf = pattern ? undefined : specialFill || undefined;
    const wild = pattern ? false : fillWild;
    if (config.specials.some((x) => x.symbol === symbol && x.color === color && x.fill === sf && Boolean(x.fillWild) === wild)) {
      setNotice('Already in the deck');
      return;
    }
    const mx = config.specials.reduce((m, x, i) => Math.max(m, x.order ?? i), -1);
    const placed = group && config.specials.some((x) => x.order !== undefined) ? { order: mx + 1 } : {};
    onRequest({ ...config, specials: [...config.specials, { symbol, color, triple: CLASSIC_SPECIALS.includes(symbol), ...(sf ? { fill: sf } : {}), ...(wild ? { fillWild: true } : {}), ...(group ? { group } : {}), ...placed }] }, 'add special');
    setNotice(null);
  };
  /** Add or remove a whole value of a property: the deck gains / loses every combination with it. */
  const setValues = (p: BaseProp, vals: string[], label: string) => onRequest({ ...config, values: { ...config.values, [p]: vals } }, label);
  const addValue = (p: BaseProp, v: string) => {
    setNotice(null);
    setValues(p, [...valuesOf(config, p), v], `add ${p} ${v}`);
  };
  const removeValue = (p: BaseProp, v: string) => {
    const cur = valuesOf(config, p);
    if (cur.length <= 1) return;
    setValues(p, cur.filter((x) => x !== v), `remove ${p} ${v}`);
  };

  const removeExtra = (i: number) => onRequest({ ...config, extra: config.extra.filter((_e, k) => k !== i) }, 'remove tile');
  const removeSpecial = (i: number) => onRequest({ ...config, specials: config.specials.filter((_e, k) => k !== i) }, 'remove special');
  const setProp = (index: number, p: string) => {
    const props = [...config.props];
    props[index] = p;
    onRequest({ ...config, props, extra: [] }, 'swap property');
  };
  const addProp = (p: string) => onRequest({ ...config, props: [...config.props, p], extra: config.extra.map((e) => ({ values: { ...e.values, [p]: BASE_VALUES[p as 'fill'][0] } })) }, 'add property');
  const dropProp = (p: string) => onRequest({ ...config, props: config.props.filter((x) => x !== p), extra: [] }, 'remove property');

  return (
    <div className="rounded-xl bg-[#0F3324] border border-white/10 p-2.5 mb-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onToggleCollapsed} className="p-1 rounded hover:bg-white/10" aria-expanded={!collapsed} aria-label="Collapse or expand the tile editor">
          <ChevronDown className={`w-4 h-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
        <span data-tx="ssh" className="text-xs font-semibold">Deck tiles</span>
        <span data-tx="ssh-sub" className="text-[11px] text-[#8DB8A2] tabular-nums">{TYPES.length} types</span>
        {collapsed && (
          <span data-tx="ssh-tert" className="text-[11px] text-[#8DB8A2]">{config.props.map((p) => PROP_NAME[p]).join(' · ')}</span>
        )}
      </div>
      {!collapsed && (
        <div className="mt-2 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5" title="Copies of each tile type. Applies to every tile, standard and special, including ones you add later. A tile you changed by right-click keeps its own number.">
              <span className="text-[#8DB8A2]">Default copies per tile</span>
              <input
                type="number"
                min={0}
                max={12}
                step={1}
                value={copiesStd === copiesSpecial ? copiesStd : ''}
                placeholder={`${copiesStd} / ${copiesSpecial}`}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  if (e.target.value !== '' && n >= 0 && n <= 12) onDefaultCopies(n);
                }}
                aria-label="Default copies per tile"
                className="w-16 bg-[#12392A] border border-white/15 rounded-lg px-2 py-1 tabular-nums"
              />
            </label>
            {copiesStd !== copiesSpecial && <span className="text-[11px] text-[#8DB8A2]">standard {copiesStd}, special {copiesSpecial}; type a number to set both</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#8DB8A2]">Properties</span>
            {config.props.map((p, i) => (
              <span key={p} className="inline-flex items-center gap-1">
                <select value={p} onChange={(e) => setProp(i, e.target.value)} aria-label={`Property ${i + 1}`} className={sel}>
                  <option value={p}>{PROP_NAME[p]}</option>
                  {inactive.map((q) => (
                    <option key={q} value={q}>
                      {PROP_NAME[q]}
                    </option>
                  ))}
                </select>
                {config.props.length > 3 && (
                  <button type="button" onClick={() => dropProp(p)} title={`Remove ${PROP_NAME[p]}`} className="p-1 rounded hover:bg-red-500/20 text-red-300">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            ))}
            {config.props.length < 4 && inactive.length > 0 && (
              <select value="" onChange={(e) => e.target.value && addProp(e.target.value)} aria-label="Add a property" className={sel}>
                <option value="">+ Add property</option>
                {inactive.map((q) => (
                  <option key={q} value={q}>
                    {PROP_NAME[q]}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-1.5 text-xs">
            {config.props.map((pp) => {
              const p = pp as BaseProp;
              const cur = valuesOf(config, p);
              const missing =
                p === 'color' ? ALL_COLORS.filter((c) => !cur.includes(c))
                : p === 'count' ? Array.from({ length: MAX_NUMBER }, (_x, i) => String(i + 1)).filter((n) => !cur.includes(n))
                : p === 'fill' ? BASE_VALUES.fill.filter((f) => !cur.includes(f))
                : [];
              return (
                <div key={p} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-14 text-[#8DB8A2]">{PROP_NAME[p]}</span>
                  {cur.map((v) => (
                    <span key={v} className="inline-flex items-center gap-1 pl-1.5 pr-1 py-1 rounded-lg bg-[#12392A] border border-white/15">
                      {p === 'color' && <span className="inline-block w-4 h-4 rounded-full border border-white/40" style={{ background: COLOR_HEX[v] }} />}
                      {p === 'shape' && (BASE_VALUES.shape.includes(v) ? <ShapeIcon shape={v} color="#2563EB" className="w-6 h-6" /> : <SymbolIcon symbol={v} bg="#2563EB" className="w-6 h-6" />)}
                      {p === 'count' && <span className="tabular-nums font-semibold">{v}</span>}
                      {p === 'fill' && <span>{FILL_LABEL[v] ?? v}</span>}
                      {cur.length > 1 && (
                        <button type="button" onClick={() => removeValue(p, v)} title={`Remove ${v} from the deck`} className="p-0.5 rounded hover:bg-red-500/30" aria-label={`Remove ${v}`}>
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {p === 'shape' ? (
                    <>
                      <ShapePicker value="" color="#2563EB" plus exclude={cur} onChange={(v) => (asSpecial ? addSpecial(v) : addValue(p, v))} />
                      <select
                        value={newGroup !== null ? '__new' : target}
                        onChange={(e) => {
                          if (e.target.value === '__new') setNewGroup('');
                          else { setNewGroup(null); setTarget(e.target.value); }
                        }}
                        aria-label="Add as special"
                        title="None: the picked symbol becomes a shape value of the deck. A group: it is added as a special tile (colour chosen below) in that group."
                        className={sel}
                      >
                        <option value="none">None (shape value)</option>
                        {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        <option value="__new">Add a new group...</option>
                      </select>
                      {newGroup !== null && (
                        <span className="inline-flex items-center gap-1">
                          <input autoFocus value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="Group name" className={`${sel} w-28`}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                          <button type="button" className="px-2 py-1 rounded-lg border border-white/20 hover:bg-white/10 text-xs" disabled={!newGroup.trim()}
                            onClick={() => { const r = addSpecialGroup(config, newGroup); onRequest(r.cfg, 'add group'); setTarget(r.id); setNewGroup(null); }}>
                            Create
                          </button>
                        </span>
                      )}
                    </>
                  ) : p === 'color' ? (
                    missing.map((c) => (
                      <button key={c} type="button" onClick={() => addValue(p, c)} aria-label={`Add ${c}`} title={`Add ${c}`} className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-dashed border-white/50 hover:border-white relative" style={{ background: COLOR_HEX[c] }}>
                        <Plus className="w-3.5 h-3.5" style={{ color: c === 'white' || c === 'yellow' ? '#1C1C1C' : '#fff' }} />
                      </button>
                    ))
                  ) : (
                    missing.length > 0 && (
                      <select value="" onChange={(e) => e.target.value && addValue(p, e.target.value)} aria-label={`Add ${PROP_NAME[p]}`} className={sel}>
                        <option value="">+ Add</option>
                        {missing.map((v) => (
                          <option key={v} value={v}>
                            {FILL_LABEL[v] ?? v}
                          </option>
                        ))}
                      </select>
                    )
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="w-14 text-[#8DB8A2]">Special</span>
            <ShapePicker value={shape} color={COLOR_HEX[color] ? color : 'blue'} onChange={setShape} />
            <div className="inline-flex gap-1" role="group" aria-label="Color">
              {ALL_COLORS.map((c) => (
                <button key={c} type="button" onClick={() => setColor(c)} aria-label={c} aria-pressed={color === c} title={c[0].toUpperCase() + c.slice(1)} className={`w-7 h-7 rounded-full border-2 ${color === c ? 'border-[#C48A3F] scale-110' : c === 'white' ? 'border-white/40' : c === 'black' ? 'border-white/30' : 'border-transparent opacity-80'}`} style={{ background: COLOR_HEX[c] }} />
              ))}
            </div>
            {!FACE_PATTERNS.includes(shape) && (<>
            <select value={specialFill} onChange={(e) => setSpecialFill(e.target.value)} aria-label="Fill of the special" title="Fill of the special. With a fill it also counts toward fill patterns (needs Fill as a property); with none it only counts toward color." className={sel}>
              <option value="">No fill</option>
              {BASE_VALUES.fill.map((f) => (
                <option key={f} value={f}>
                  {FILL_LABEL[f]}
                </option>
              ))}
              <option value="hatchborder">{FILL_LABEL.hatchborder}</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" title="In whole-hand fill conditions (all filled, all outlined, all hatched...) this special fits whatever the fill is. Not used where specials are excluded or not counted.">
              <input type="checkbox" checked={fillWild} onChange={(e) => setFillWild(e.target.checked)} />
              Scored as all fills
            </label>
            </>)}
            <button type="button" onClick={() => addSpecial()} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#C82828] text-[#F5F0E1] font-bold">
              <Plus className="w-3.5 h-3.5" /> Add special
            </button>
            {notice && <span className="text-amber-300">{notice}</span>}
          </div>

          {(config.extra.length > 0 || config.specials.length > 0) && (
            <div className="flex flex-wrap items-end gap-2">
              {config.extra.map((e, i) => {
                const t = TYPES.find((x) => !x.special && config.props.every((p) => x.props[p] === e.values[p]));
                return t ? (
                  <div key={`e${i}`} className="relative">
                    <SketchTile tile={t} size="sm" />
                    <button type="button" onClick={() => removeExtra(i)} title="Remove from the deck" className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-black/70 hover:bg-red-600 inline-flex items-center justify-center">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : null;
              })}
              {config.specials.map((s, i) => {
                const t = TYPES.find((x) => x.special === s.symbol && x.color === s.color && x.specialFill === s.fill && Boolean(x.fillWild) === Boolean(s.fillWild)) ?? TILE_META[''];
                return t ? (
                  <div key={`s${i}`} title={`${SYMBOL_LABEL[s.symbol] ?? s.symbol}`}>
                    <div className="relative w-fit">
                      <SketchTile tile={t} size="sm" />
                      <button type="button" onClick={() => removeSpecial(i)} title="Remove from the deck" className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-black/70 hover:bg-red-600 inline-flex items-center justify-center">
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    {!FACE_PATTERNS.includes(s.symbol) && <label className="mt-1 flex items-center gap-1 text-[10px] text-[#D0E4D8] cursor-pointer" title="In whole-hand fill conditions (all filled, all outlined, all hatched...) this special fits whatever the fill is. Not used where specials are excluded or not counted.">
                      <input
                        type="checkbox"
                        checked={Boolean(s.fillWild)}
                        onChange={(e) => onRequest({ ...config, specials: config.specials.map((x, k) => (k === i ? { ...x, fillWild: e.target.checked || undefined } : x)) }, 'set special scoring')}
                      />
                      Scored as all fills
                    </label>}
                  </div>
                ) : null;
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
