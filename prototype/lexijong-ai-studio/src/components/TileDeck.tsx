import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activateDeck, copiesOf, TYPE_INDEX, type ConstructorResult } from '../../shared/mauveProbability.ts';
import { PROP_NAME, SHAPE_NAME, SYMBOL_LABEL, TILE_META, TYPES, valuesOf, type BaseProp, type ModelTile } from '../../shared/deckConfig.ts';
import type { DeckGameDef } from '../../shared/deckGame.ts';
import { SketchTile } from './sketcher/SketchTile.tsx';
import { dispName, evenRotate, swapColors } from './DeckRulesList.tsx';
import { useTileLook } from './sketcher/tileLook.ts';
import { Blk } from './Blocks.tsx';
import { COLOR_HEX } from '../../shared/deckConfig.ts';

type StudyResults = Record<string, ConstructorResult | undefined>;

/** Names players see for the tile values of a deck. */
function shapeName(v: string): string {
  if (v === 'circle_small') return 'Dot';
  if (v.startsWith('line')) return 'Line';
  if (v === 'square_large') return 'Face';
  const n = SHAPE_NAME[v] ?? SYMBOL_LABEL[v] ?? v;
  return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
}
const FILL_NAME: Record<string, string> = { filled: 'Solid', outlined: 'Fill', hatched: 'Hatch' };
const valueName = (p: string, v: string): string => (p === 'shape' ? shapeName(v) : p === 'fill' ? FILL_NAME[v] ?? title(v) : title(v));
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
        <div className={`text-[10px] font-bold tracking-wide text-center leading-tight space-y-0.5 ${legend ? 'text-[#8DB8A2] uppercase text-right self-end' : 'text-[#F5F0E1]'}`}>
          {lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      ) : (
        <div className="text-[10px] font-bold tracking-wide text-[#F5F0E1] text-center leading-tight">{label}</div>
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

function SetKind({ name, text, groups: raw }: { name: string; text: string; groups: string[][] }) {
  const [n, setN] = useState(0);
  const off = useRef(Math.random()).current;
  const groups = useMemo(() => evenRotate(raw), [raw]);
  const g0 = groups.length ? groups[(Math.floor(off * groups.length) + n) % groups.length] : null;
  const g = g0 ? swapColors([g0], (off * 1.7 + n * 0.31) % 1)[0] : null;
  return (
    <div className={`flex flex-col items-center gap-1 ${groups.length > 1 ? 'cursor-pointer' : ''}`} onClick={() => setN((x) => x + 1)} title={groups.length > 1 ? 'Click for another example' : undefined}>
      {g ? (
        <div data-tgroupb className="flex gap-1.5">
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
export function TileTypesBlock({ deck, blocks = false }: { deck: DeckGameDef | null; blocks?: boolean }) {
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
  // On the startup page every piece is its own movable box: each text (by its family) and each display; a display's own captions stay with it.
  const K = (id: string, node: React.ReactNode): React.ReactNode => (blocks ? <Blk key={id} id={id} home="deck">{node}</Blk> : node);
  return (
    <div className={blocks ? 'contents' : 'space-y-3'}>
      {K('deck.tt.h', <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Tile types</div>)}
      {K('deck.tt.p', (
        <p className="text-xs text-[#BCD6C6] leading-snug">
          Every tile has {info.props.length} properties: {propNames}. There are {info.copies} of each unique variation.
        </p>
      ))}
      {K('deck.tiletypes', <PropDisplays deck={deck} gapX={128} />)}
      {info.specials.length > 0 && (
        <div className={blocks ? 'contents' : 'space-y-3'}>
          {K('deck.tt.sh', <div className="text-xs font-semibold text-[#F5F0E1]">Special Tiles</div>)}
          {K('deck.tt.sp', (
            <p className="text-xs text-[#BCD6C6] leading-snug">
              {info.specials.length} Special tiles with no variations. {info.spCopies} of each per deck.
            </p>
          ))}
          {K('deck.tt.sd', (
            <div className="flex flex-wrap justify-center gap-x-[72px] gap-y-3">
              {info.specials[0] && <Labeled legend tile={TILE_META[info.specials[0].key] ?? info.specials[0]} label="" lines={['Shape', 'Color', 'Fill']} times={0} />}
              {info.specials.map((t) => (
                <Labeled key={t.key} tile={TILE_META[t.key] ?? t} label="" lines={[title(specialName(t.special as string)), title(String(t.color ?? '')), title(fillWord(t.specialFill, t.fillWild))].filter(Boolean)} times={copiesOf(TYPE_INDEX[t.key], deck.deck)} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** White, transparent stand-ins for the fills: a solid square, an outlined square, and evenly spaced diagonal lines at the Line shape's angle. */
function FillGlyph({ fill }: { fill: string }) {
  const id = `hg_${fill}`;
  return (
    <svg viewBox="0 0 44 56" preserveAspectRatio="xMidYMid slice" className="w-10 h-13 sm:w-11 sm:h-14 rounded-[7px] border-[2.2px] sm:border-[2.68px] border-white box-border" aria-hidden>
      {fill === 'filled' && <rect x="8" y="14" width="28" height="28" fill="#fff" />}
      {fill === 'outlined' && (
        <>
          <rect x="0" y="0" width="44" height="56" fill="#fff" />
          <rect x="9.5" y="15.5" width="25" height="25" fill="none" stroke="#0C2A1D" strokeWidth="3" />
        </>
      )}
      {fill === 'hatched' && (
        <>
          <clipPath id={id}>
            <rect x="4" y="6" width="36" height="44" />
          </clipPath>
          <g clipPath={`url(#${id})`} stroke="#fff" strokeWidth="2.2">
            {Array.from({ length: 13 }, (_, i) => {
              const o = -40 + i * 8;
              return <line key={i} x1={4 + o} y1={50} x2={4 + o + 44} y2={6} />;
            })}
          </g>
        </>
      )}
    </svg>
  );
}

/** The tile properties as displays side by side (shapes alone, plain colors, white fills), then a fourth with three whole tiles tied by colored lines to the value each one uses. */
export function PropDisplays({ deck, gapX = 64 }: { deck: DeckGameDef | null; gapX?: number }) {
  const look = useTileLook();
  const boxRef = useRef<HTMLDivElement>(null);
  const [links, setLinks] = useState<Array<{ x1: number; y1: number; x2: number; y2: number; c: string }>>([]);
  const [dim, setDim] = useState({ w: 0, h: 0 });
  const rowRef = useRef<HTMLDivElement>(null);
  const gx = gapX; // the spacing gives way first (--pd-sp, tileFit.ts)
  const cfgOk = !!deck;
  const cfg = deck?.cfg;
  const has = (p: string) => !!cfg && cfg.props.includes(p);
  const shapes = cfg && has('shape') ? valuesOf(cfg, 'shape') : [];
  const colors = cfg && has('color') ? valuesOf(cfg, 'color') : [];
  const fills = cfg && has('fill') ? valuesOf(cfg, 'fill').filter((v) => FILL_NAME[v]) : [];
  const color0 = colors[0] ?? (cfg ? valuesOf(cfg, 'color')[0] : undefined);
  const shape0 = shapes[0] ?? (cfg ? valuesOf(cfg, 'shape')[0] : undefined);
  const pick = (list: string[], pred: (v: string) => boolean, i: number): string => list.find(pred) ?? list[i % Math.max(list.length, 1)];
  const three = shapes.length >= 3 && colors.length >= 3 && fills.length >= 3;
  const ex = three
    ? [
        { color: pick(colors, (v) => v === 'red', 0), shape: pick(shapes, (v) => v === 'circle_small', 0), fill: 'filled' },
        { color: pick(colors, (v) => v === 'blue', 1), shape: pick(shapes, (v) => v === 'square_large', 1), fill: 'outlined' },
        { color: pick(colors, (v) => v === 'yellow', 2), shape: pick(shapes, (v) => v.startsWith('line'), 2), fill: 'hatched' },
      ]
    : [];
  const sig = ex.map((e) => `${e.color}${e.shape}${e.fill}`).join();
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || !ex.length) return;
    const measure = () => {
      const r = box.getBoundingClientRect();
      // The lines are drawn inside the (possibly scaled) box: its own pixels, not the screen's.
      const k = box.offsetWidth > 0 ? r.width / box.offsetWidth : 1;
      const out: typeof links = [];
      ex.forEach((e, i) => {
        const src = box.querySelector<HTMLElement>(`[data-ex="${i}"]`);
        if (!src) return;
        const sr = src.getBoundingClientRect();
        const c = look.colors[e.color] ?? COLOR_HEX[e.color] ?? e.color;
        for (const key of [`shape:${e.shape}`, `color:${e.color}`, `fill:${e.fill}`]) {
          const t = box.querySelector<HTMLElement>(`[data-pd="${key}"]`);
          if (!t) continue;
          const tr = t.getBoundingClientRect();
          out.push({ x1: (sr.left + sr.width / 2 - r.left) / k, y1: (sr.top - r.top - 3) / k, x2: (tr.left + tr.width / 2 - r.left) / k, y2: (tr.bottom - r.top + 3) / k, c });
        }
      });
      setLinks(out);
      setDim({ w: r.width / k, h: r.height / k });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    const t = window.setTimeout(measure, 400);
    window.addEventListener('tilefit', measure);
    return () => {
      window.removeEventListener('tilefit', measure);
      ro.disconnect();
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, look, gx]);
  if (!cfgOk || !deck) return null;
  const propBlocks: Array<{ p: BaseProp; node: React.ReactNode }> = [];
  if (colors.length)
    propBlocks.push({
      p: 'color',
      node: colors.map((v) => (
        <div key={v} data-pd={`color:${v}`} className="flex flex-col items-center gap-1">
          <div data-tgroupb>
            <div className="w-10 h-13 sm:w-11 sm:h-14 rounded-[7px] border-[2.6px] sm:border-[3.15px] border-white" style={{ background: look.colors[v] ?? COLOR_HEX[v] ?? v }} />
          </div>
          <div className="text-[10px] font-bold tracking-wide text-[#F5F0E1] text-center leading-tight w-0 min-w-full break-words">{title(v)}</div>
        </div>
      )),
    });
  if (shapes.length)
    propBlocks.push({
      p: 'shape',
      node: shapes.map((v) => (
        <div key={v} data-pd={`shape:${v}`}>
          <Labeled bare tile={demo(deck, { color: 'white', shape: v, fill: 'outlined' })} label={shapeName(v)} />
        </div>
      )),
    });
  if (fills.length)
    propBlocks.push({
      p: 'fill',
      node: fills.map((v) => (
        <div key={v} data-pd={`fill:${v}`} className="flex flex-col items-center gap-1">
          <div data-tgroupb>
            <FillGlyph fill={v} />
          </div>
          <div className="text-[10px] font-bold tracking-wide text-[#F5F0E1] text-center leading-tight w-0 min-w-full break-words">{FILL_NAME[v]}</div>
        </div>
      )),
    });
  if (has('count'))
    propBlocks.push({
      p: 'count',
      node: valuesOf(deck.cfg, 'count').map((v) => <Labeled key={v} tile={demo(deck, { color: color0, shape: shape0, fill: 'filled', count: Number(v) })} label={v} />),
    });

  return (
    <>
      <style>{`.howto-shapeonly .mahjong-tile-face { background: transparent !important; background-image: none !important; box-shadow: none !important; border: 2.55px solid #fff !important; border-radius: 7px !important; } .howto-shapeonly svg > rect:first-child { display: none; }`}</style>
      <div ref={boxRef} data-fitbox className="relative">
        <div ref={rowRef} className="flex flex-nowrap items-start justify-center" style={{ columnGap: `max(8px, calc(${gx}px * var(--pd-sp, 1)))` }}>
          {propBlocks.map((b) => (
            <div key={b.p} data-pb className="flex flex-col items-center space-y-1.5 shrink-0">
              <div className="text-xs font-semibold text-[#F5F0E1] text-center">{(PROP_NAME[b.p] ?? b.p).toUpperCase()}</div>
              <div className="flex" style={{ columnGap: 'max(4px, calc(19px * var(--pd-sp, 1)))' }}>{b.node}</div>
            </div>
          ))}
        </div>
        {ex.length > 0 && (
          <>
            <svg className="absolute left-0 top-0 pointer-events-none" style={{ maxWidth: '100%' }} width={dim.w} height={dim.h} aria-hidden>
              {[...links].sort((a, b) => b.x2 - a.x2).map((l, i) => (
                <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.c} strokeWidth="3.36" strokeLinecap="round" />
              ))}
            </svg>
            <div className="flex justify-center mt-16" style={{ columnGap: 'max(12px, calc(72px * var(--pd-sp, 1)))' }}>
              {ex.map((e, i) => (
                <div key={i} data-ex={i} data-tgroupb>
                  <SketchTile tile={demo(deck, { color: e.color, shape: e.shape, fill: e.fill })} size="sm" />
                </div>
              ))}
            </div>
            <p className="text-center text-[#BCD6C6] mt-3 text-xs sm:text-sm">Every combination of the {deck.cfg.props.length} properties make up the standard tiles.</p>
          </>
        )}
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
        {info.total} tiles in a deck. {info.std * info.copies} standard tiles and {info.specials.length * info.spCopies} special tiles
      </p>
      <p className="text-[#BCD6C6]">A tile has {P} properties:</p>
      <PropDisplays deck={deck} />
      <p className="text-[#BCD6C6]">Combine different tiles to create rare sets!</p>
      {chosen.length > 0 && (
        <div className="flex flex-nowrap justify-center gap-4 overflow-x-auto pb-1">
          {chosen.map((st) => (
            <SetKind key={st.id} name={dispName(st.name)} text={explain(st.spec.slots[0].kinds[0], P, st.name)} groups={groupsOf(st.id)} />
          ))}
        </div>
      )}
      {specials.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-[#F5F0E1] text-center">Special Tiles</h3>
          <p className="text-[#BCD6C6] text-center">
            {specials.length} Special tiles; recognizable by their special border and shape.
            <br />
            Each special tile corresponds to their own color and fill type, which is used when scoring.
            <br />
            The Clover tile's properties do not correspond to any standard tile.
          </p>
          <div className="flex justify-center items-start gap-y-3">
            {specials.map((t) => {
              const clover = t.special === 'clover';
              return (
                <div key={t.key} className="flex flex-col items-center gap-1 w-[108px] shrink-0">
                  <div className="text-[10px] font-bold tracking-wide text-[#F5F0E1]">{title(specialName(t.special as string))}</div>
                  <div data-tgroupb>
                    <SketchTile tile={TILE_META[t.key] ?? t} size="sm" />
                  </div>
                  <div className="text-[10px] font-bold text-[#F5F0E1] text-center leading-tight max-w-[6rem]">
                    {clover ? 'The Clover is unique' : [title(String(t.color ?? '')), title(fillWord(t.specialFill, t.fillWild))].filter(Boolean).map((x, i) => <div key={i}>{x}</div>)}
                  </div>
                </div>
              );
            })}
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
  const spProbeRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [spRow, setSpRow] = useState(true); // the special tiles fit in one row beside the standard tiles (else they wrap)
  useLayoutEffect(() => {
    const measure = () => {
      const b = boxRef.current, pr = probeRef.current, sp = spProbeRef.current;
      if (b && pr) setWide(pr.offsetWidth <= b.clientWidth);
      // Side by side the specials keep one row of all their tiles unless that would leave the standard tiles under half the panel.
      if (b && sp) setSpRow(sp.offsetWidth + 16 <= b.clientWidth * 0.5);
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
      <div ref={spProbeRef} aria-hidden className="absolute left-0 top-0 invisible pointer-events-none flex flex-nowrap gap-1.5 w-max">
        {data.specials.map((t) => cell(t, data.spCopies))}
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
          <div className={wide ? 'space-y-3 pt-3 border-t border-white/10' : `shrink-0 ${spRow ? '' : 'max-w-[45%]'} space-y-3 pl-4 border-l border-white/10`}>
            <div className="text-xs font-bold uppercase tracking-wide text-[#BCD6C6]">Special tiles</div>
            <div className={`flex gap-1.5 ${wide || spRow ? 'flex-nowrap' : 'flex-wrap'}`}>{data.specials.map((t) => cell(t, data.spCopies))}</div>
          </div>
        )}
      </div>
    </div>
  );
}
