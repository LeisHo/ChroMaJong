import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activateDeck, copiesOf, TYPE_INDEX, type ConstructorResult } from '../../shared/mauveProbability.ts';
import { PROP_NAME, SHAPE_NAME, SYMBOL_LABEL, TILE_META, TYPES, valuesOf, type BaseProp, type ModelTile } from '../../shared/deckConfig.ts';
import type { DeckGameDef } from '../../shared/deckGame.ts';
import { SketchTile } from './sketcher/SketchTile.tsx';
import { dispName } from './DeckRulesList.tsx';
import { useTileLook } from './sketcher/tileLook.ts';
import { COLOR_HEX } from '../../shared/deckConfig.ts';

type StudyResults = Record<string, ConstructorResult | undefined>;

/** Names players see for the tile values of a deck. */
function shapeName(v: string): string {
  if (v === 'circle_small') return 'POINT';
  if (v.startsWith('line')) return 'LINE';
  if (v === 'square_large') return 'SQUARE';
  return (SHAPE_NAME[v] ?? SYMBOL_LABEL[v] ?? v.charAt(0).toUpperCase() + v.slice(1)).toUpperCase();
}
const FILL_NAME: Record<string, string> = { filled: 'SOLID', outlined: 'FILL', hatched: 'HATCH' };
const valueName = (p: string, v: string): string => (p === 'shape' ? shapeName(v) : p === 'fill' ? FILL_NAME[v] ?? v.toUpperCase() : v.toUpperCase());
const specialName = (symbol: string): string => (symbol === 'plus' || symbol === 'cross' ? 'Cross' : symbol === 'clover' ? 'Clover' : SYMBOL_LABEL[symbol] ?? symbol);
const fillWord = (f?: string, wild?: boolean): string => (wild ? 'wild' : f === 'filled' ? 'solid' : f === 'outlined' ? 'fill' : f === 'hatched' ? 'hatch' : f === 'hatchborder' ? 'empty' : f ? f : '');

function demo(deck: DeckGameDef, over: Partial<ModelTile> & { color?: string; shape?: string; fill?: string; count?: number }): ModelTile {
  const color = over.color ?? valuesOf(deck.cfg, 'color')[0] ?? 'red';
  const shape = over.shape ?? valuesOf(deck.cfg, 'shape')[0] ?? 'circle';
  const fill = over.fill ?? 'filled';
  const count = over.count ?? 1;
  return { key: `demo_${color}_${shape}_${fill}_${count}`, props: { color, shape, fill, count: String(count) }, color, count, shape, fill, triple: false, label: '', shortCode: '', ...over } as ModelTile;
}

function Labeled({ tile, label, sub, bare = false, lines, times, legend = false }: { tile: ModelTile; label: string; sub?: string; bare?: boolean; lines?: string[]; times?: number; legend?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div data-tgroupb className={`${bare ? 'tile-shapeonly howto-shapeonly' : ''} ${legend ? 'invisible' : ''}`}>
        <SketchTile tile={tile} size="sm" />
      </div>
      {lines ? (
        <div className={`text-[10px] font-semibold tracking-wide text-center leading-tight space-y-0.5 ${legend ? 'text-[#8DB8A2] uppercase text-right self-end' : 'text-[#F5F0E1]'}`}>
          {lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      ) : (
        <div className="text-[10px] font-semibold tracking-wide text-[#F5F0E1] text-center leading-tight">{label}</div>
      )}
      {sub && <div className="text-[10px] text-[#8DB8A2] text-center leading-tight">{sub}</div>}
      {times !== undefined && <div className={`text-[11px] font-mono font-bold text-[#C48A3F] ${legend ? 'invisible' : ''}`}>×{times}</div>}
    </div>
  );
}

const SET_ORDER = ['pure_triple', 'set_2same', 'set_1same', 'set_0same'];

function explain(kind: string, props: number, name: string): string {
  if (kind === 'pure_triple') return '3 identical tiles.';
  const m = /^set_(\d+)same$/.exec(kind);
  if (!m) return name;
  const k = Number(m[1]);
  if (k === 0) return `All ${props} properties are different.`;
  return `${k} of the ${props} properties are the same, the rest are all different.`;
}

function SetKind({ name, text, groups }: { name: string; text: string; groups: string[][] }) {
  const [n, setN] = useState(0);
  const g = groups.length ? groups[n % groups.length] : null;
  return (
    <div className={`flex flex-col items-center gap-1 ${groups.length > 1 ? 'cursor-pointer' : ''}`} onClick={() => setN((x) => x + 1)} title={groups.length > 1 ? 'Click for another example' : undefined}>
      {g ? (
        <div data-tgroupb className="flex gap-0.5">
          {g.map((k, i) => (
            <SketchTile key={i} tile={TILE_META[k]} size="sm" />
          ))}
        </div>
      ) : (
        <div className="text-[10px] text-[#8DB8A2]">Finding examples...</div>
      )}
      <div className="text-[11px] font-semibold text-[#F5F0E1] text-center leading-tight">{name}</div>
      <div className="text-[10px] text-[#8DB8A2] text-center leading-tight max-w-[10rem]">{text}</div>
    </div>
  );
}

const ORDER = ['shape', 'color', 'fill', 'count'];
const title = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();

/** Start page: what the tiles are. Standard tiles with three different examples, and the special tiles, each labelled with its properties. */
export function TileTypesBlock({ deck }: { deck: DeckGameDef | null }) {
  const info = useMemo(() => {
    if (!deck) return null;
    activateDeck(deck.cfg, deck.scoring);
    const std = TYPES.filter((t) => !t.special);
    const specials = TYPES.filter((t) => t.special);
    const props = ORDER.filter((p) => deck.cfg.props.includes(p));
    const diff = (a: ModelTile, b: ModelTile) => props.filter((p) => a.props[p] !== b.props[p]).length;
    const picks: ModelTile[] = std.length ? [std[0]] : [];
    for (let n = 0; n < 2 && std.length; n++) {
      let best: ModelTile | null = null;
      let bs = -1;
      for (const t of std) {
        if (picks.includes(t)) continue;
        const sc = Math.min(...picks.map((q) => diff(q, t)));
        if (sc > bs) {
          bs = sc;
          best = t;
        }
      }
      if (best) picks.push(best);
    }
    return { std: picks, specials, props, copies: deck.deck.copiesPerTile, spCopies: deck.deck.specialCopies };
  }, [deck]);
  if (!deck || !info) return null;
  const valueTitle = (t: ModelTile, p: string): string => {
    const v = String(t.props[p] ?? '');
    return title(p === 'shape' ? shapeName(v) : p === 'fill' ? FILL_NAME[v] ?? v : v);
  };
  const linesOf = (t: ModelTile): string[] => info.props.map((p) => valueTitle(t, p));
  const propNames = info.props.map((p) => (PROP_NAME[p as BaseProp] ?? p).toLowerCase()).join(', ');
  return (
    <div className="space-y-3">
      <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Tile types</div>
      <p className="text-xs text-[#BCD6C6] leading-snug">
        Every tile has {info.props.length} properties: {propNames}. There are {info.copies} of each unique variation.
      </p>
      <PropDisplays deck={deck} />
      {info.specials.length > 0 && (
        <div className="space-y-3">
          <div className="text-xs font-semibold text-[#F5F0E1]">Special Tiles</div>
          <p className="text-xs text-[#BCD6C6] leading-snug">
            {info.specials.length} Special tiles with no variations. {info.spCopies} of each per deck.
          </p>
          <div className="flex flex-wrap gap-x-[72px] gap-y-3">
            {info.specials[0] && <Labeled legend tile={TILE_META[info.specials[0].key] ?? info.specials[0]} label="" lines={['Shape', 'Color', 'Fill']} times={0} />}
            {info.specials.map((t) => (
              <Labeled key={t.key} tile={TILE_META[t.key] ?? t} label="" lines={[title(specialName(t.special as string)), title(String(t.color ?? '')), title(fillWord(t.specialFill, t.fillWild))].filter(Boolean)} times={copiesOf(TYPE_INDEX[t.key], deck.deck)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** The tile properties as three displays side by side: shapes alone, plain color tiles, and the fills drawn with the matching color and shape of the same position in the other two. */
export function PropDisplays({ deck }: { deck: DeckGameDef | null }) {
  const look = useTileLook();
  if (!deck) return null;
  const cfg = deck.cfg;
  const has = (p: string) => cfg.props.includes(p);
  const shapes = has('shape') ? valuesOf(cfg, 'shape') : [];
  const colors = has('color') ? valuesOf(cfg, 'color') : [];
  const fills = has('fill') ? valuesOf(cfg, 'fill').filter((v) => FILL_NAME[v]) : [];
  const color0 = colors[0] ?? valuesOf(cfg, 'color')[0];
  const shape0 = shapes[0] ?? valuesOf(cfg, 'shape')[0];
  const at = <T,>(a: T[], i: number): T | undefined => (a.length ? a[i % a.length] : undefined);
  const propBlocks: Array<{ p: BaseProp; node: React.ReactNode }> = [];
  if (shapes.length)
    propBlocks.push({
      p: 'shape',
      node: shapes.map((v) => <Labeled key={v} bare tile={demo(deck, { color: 'white', shape: v, fill: 'outlined' })} label={shapeName(v)} />),
    });
  if (colors.length)
    propBlocks.push({
      p: 'color',
      node: colors.map((v) => (
        <div key={v} className="flex flex-col items-center gap-1">
          <div data-tgroupb>
            <div className="w-10 h-13 sm:w-11 sm:h-14 rounded-[7px] border-[2.6px] sm:border-[3.15px] border-white" style={{ background: look.colors[v] ?? COLOR_HEX[v] ?? v }} />
          </div>
          <div className="text-[10px] font-semibold tracking-wide text-[#F5F0E1] text-center leading-tight">{v.toUpperCase()}</div>
        </div>
      )),
    });
  if (fills.length)
    propBlocks.push({
      p: 'fill',
      node: fills.map((v, i) => <Labeled key={v} tile={demo(deck, { color: at(colors, i) ?? color0, shape: at(shapes, i) ?? shape0, fill: v })} label={FILL_NAME[v]} />),
    });
  if (has('count'))
    propBlocks.push({
      p: 'count',
      node: valuesOf(cfg, 'count').map((v) => <Labeled key={v} tile={demo(deck, { color: color0, shape: shape0, fill: 'filled', count: Number(v) })} label={v} />),
    });

  return (
    <>
      <style>{`.howto-shapeonly .mahjong-tile-face { background: transparent !important; background-image: none !important; box-shadow: none !important; border-color: transparent !important; } .howto-shapeonly svg > rect:first-child { display: none; }`}</style>
      <div className="flex flex-wrap items-start justify-center gap-x-8 gap-y-4">
        {propBlocks.map((b) => (
          <div key={b.p} className="flex flex-col items-center space-y-1.5">
            <div className="text-xs font-semibold text-[#F5F0E1] text-center">{(PROP_NAME[b.p] ?? b.p).toUpperCase()}</div>
            <div className="flex gap-3">{b.node}</div>
          </div>
        ))}
      </div>
    </>
  );
}

/** "Tile Deck" section of How to play: what is in the deck, driven by the deck. */
export function TileDeckSection({ deck, results, hand }: { deck: DeckGameDef | null; results: StudyResults; hand: React.ReactNode }) {
  const info = useMemo(() => {
    if (!deck) return null;
    activateDeck(deck.cfg, deck.scoring);
    const std = TYPES.filter((t) => !t.special).length;
    const specials = TYPES.filter((t) => t.special);
    const copies = deck.deck.copiesPerTile;
    const spCopies = deck.deck.specialCopies;
    return { std, specials, copies, spCopies, total: std * copies + specials.length * spCopies };
  }, [deck]);
  if (!deck || !info) return null;
  const cfg = deck.cfg;
  // Three kinds of sets: the deck's own single-kind set types, rarest first.
  const P = cfg.props.length;
  const kinds = (deck.studies ?? [])
    .filter((st) => !st.off && st.kind === 'set' && st.spec.slots[0]?.kinds?.length === 1 && SET_ORDER.includes(st.spec.slots[0].kinds[0]))
    .sort((a, b) => SET_ORDER.indexOf(a.spec.slots[0].kinds[0]) - SET_ORDER.indexOf(b.spec.slots[0].kinds[0]));
  const seen = new Set<string>();
  const chosen = kinds.filter((st) => {
    const k = st.spec.slots[0].kinds[0];
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 3);
  const groupsOf = (id: string): string[][] => {
    const r = results[id];
    if (!r) return [];
    const all = [...(r.diverseExample ? [r.diverseExample] : []), ...(r.examples ?? [])] as string[][][];
    const out: string[][] = [];
    const s = new Set<string>();
    for (const ex of all) for (const g of ex) {
      const key = g.join(',');
      if (!s.has(key)) {
        s.add(key);
        out.push(g);
      }
    }
    return out;
  };

  const specials = info.specials;
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-[#F5F0E1]">Tile Deck</h2>
      <p className="text-[#BCD6C6]">
        {info.total} tiles in a deck. {info.copies} of every standard tile, and {info.spCopies} of every special tile.
      </p>
      <p className="text-[#BCD6C6]">A standard tile has {P} properties:</p>
      <PropDisplays deck={deck} />
      <p className="text-[#BCD6C6]">Combine different tiles to create rare sets!</p>
      {chosen.length > 0 && (
        <div className="flex flex-nowrap gap-4 overflow-x-auto pb-1">
          {chosen.map((st) => (
            <SetKind key={st.id} name={dispName(st.name)} text={explain(st.spec.slots[0].kinds[0], P, st.name)} groups={groupsOf(st.id)} />
          ))}
        </div>
      )}
      {specials.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-[#F5F0E1]">Special Tiles</h3>
          <p className="text-[#BCD6C6]">
            There are {specials.length} special tiles. You can recognize them by their borders. There are only {info.spCopies} of each. They can only create sets with identical tiles.
          </p>
          <div className="flex flex-wrap gap-3">
            {specials.map((t) => (
              <Labeled key={t.key} tile={TILE_META[t.key] ?? t} label={specialName(t.special as string).toUpperCase()} sub={[t.color, fillWord(t.specialFill, t.fillWild)].filter(Boolean).join(', ').toUpperCase()} />
            ))}
          </div>
        </div>
      )}
      <p className="text-[#BCD6C6]">Combine different tiles to create different sets. Combine sets to create hands. Rare hands are worth more points!</p>
      {hand}
    </div>
  );
}

/** Every distinct tile of the deck in a matrix (rows: color and fill, columns: shape and count), each with its copy count in the corner. */
export function FullDeckMatrix({ deck }: { deck: DeckGameDef | null }) {
  const data = useMemo(() => {
    if (!deck) return null;
    activateDeck(deck.cfg, deck.scoring);
    const std = TYPES.filter((t) => !t.special);
    const specials = TYPES.filter((t) => t.special);
    const rowKey = (t: ModelTile) => `${t.props.color ?? ''}|${t.props.fill ?? ''}`;
    const rows = new Map<string, ModelTile[]>();
    for (const t of std) {
      const k = rowKey(t);
      if (!rows.has(k)) rows.set(k, []);
      rows.get(k)!.push(t);
    }
    // One matrix per color (rows: fill, columns: shape): three of them fit side by side when the panel is wide enough.
    const mats = new Map<string, ModelTile[][]>();
    for (const row of rows.values()) {
      const c = row[0]?.props.color ?? '';
      if (!mats.has(c)) mats.set(c, []);
      mats.get(c)!.push(row);
    }
    return { rows: Array.from(rows.values()), mats: Array.from(mats.values()), specials, copies: deck.deck.copiesPerTile, spCopies: deck.deck.specialCopies };
  }, [deck]);
  const boxRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const measure = () => {
      const b = boxRef.current, pr = probeRef.current;
      if (b && pr) setWide(pr.offsetWidth <= b.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (boxRef.current) ro.observe(boxRef.current);
    return () => ro.disconnect();
  }, [data]);
  if (!deck || !data) return null;
  // Side by side, each color's matrix reads shape by shape: one row per shape (in the order the shapes come in), one column per fill.
  // Stacked, the rows stay as they are (color and fill per row, shapes across).
  const turn = (m: ModelTile[][]): ModelTile[][] => {
    const cols = Math.max(...m.map((r) => r.length));
    return Array.from({ length: cols }, (_, c) => m.map((r) => r[c]).filter(Boolean));
  };
  const cell = (t: ModelTile, n: number) => (
    <div key={t.key} className="relative" data-tgroup>
      <SketchTile tile={t} size="sm" />
      <span className="absolute top-0 right-0 translate-x-1/4 -translate-y-1/4 rounded-full bg-[#0C2A1D] text-white text-[9px] font-normal leading-none px-1 py-0.5">x{n}</span>
    </div>
  );
  return (
    <div data-tileplace="fullDeck" ref={boxRef} className="pt-1 relative">
      <div ref={probeRef} aria-hidden className="absolute left-0 top-0 invisible pointer-events-none flex flex-nowrap gap-3 w-max">
        {data.mats.map((m, mi) => (
          <div key={mi} className="space-y-1.5">
            {m.map((row, i) => (
              <div key={i} className="flex flex-nowrap gap-1.5">{row.map((t) => cell(t, data.copies))}</div>
            ))}
          </div>
        ))}
      </div>
      <div className={wide ? 'space-y-3' : 'flex gap-4 items-start'}>
        <div className={wide ? 'space-y-3' : 'min-w-0 flex-1 space-y-3'}>
          <div className="text-xs font-bold uppercase tracking-wide text-[#BCD6C6]">Standard tiles</div>
          {wide ? (
            <div className="flex flex-nowrap gap-3">
              {data.mats.map((m0, mi) => (
                <div key={mi} className="space-y-1.5">
                  {turn(m0).map((row, i) => (
                    <div key={i} className="flex flex-nowrap gap-1.5">{row.map((t) => cell(t, data.copies))}</div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {data.rows.map((row, i) => (
                <div key={i} className="flex flex-wrap gap-1.5">{row.map((t) => cell(t, data.copies))}</div>
              ))}
            </div>
          )}
        </div>
        {data.specials.length > 0 && (
          <div className={wide ? 'space-y-3 pt-3 border-t border-white/10' : 'shrink-0 max-w-[45%] space-y-3 pl-4 border-l border-white/10'}>
            <div className="text-xs font-bold uppercase tracking-wide text-[#BCD6C6]">Special tiles</div>
            <div className="flex flex-wrap gap-1.5">{data.specials.map((t) => cell(t, data.spCopies))}</div>
          </div>
        )}
      </div>
    </div>
  );
}
