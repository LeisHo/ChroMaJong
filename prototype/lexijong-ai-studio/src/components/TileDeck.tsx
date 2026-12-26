import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activateDeck, copiesOf, TYPE_INDEX, type ConstructorResult } from '../../shared/mauveProbability.ts';
import { PROP_NAME, SHAPE_NAME, SYMBOL_LABEL, TILE_META, TYPES, valuesOf, type BaseProp, type ModelTile } from '../../shared/deckConfig.ts';
import type { DeckGameDef } from '../../shared/deckGame.ts';
import { SketchTile } from './sketcher/SketchTile.tsx';
import { dispName, evenRotate, swapColors } from './DeckRulesList.tsx';
import { useTileLook } from './sketcher/tileLook.ts';
import { createPortal } from 'react-dom';
import { Blk, blockHost, setBlockSizes, useBlockEditing, useBlockList } from './Blocks.tsx';
import { useBlockLayout } from '../devpanel/blockLayout.ts';
import { useDevValues } from '../devpanel/devSettings.ts';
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

function Labeled({ tile, label, sub, bare = false, lines, times, legend = false, info = false }: { info?: boolean; tile: ModelTile; label: string; sub?: string; bare?: boolean; lines?: string[]; times?: number; legend?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div {...(info ? { 'data-tinfo': '' } : { 'data-tgroupb': '' })} className={`${bare ? 'tile-shapeonly howto-shapeonly' : ''} ${legend ? 'invisible' : ''}`}>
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
        <div data-tgroupb data-g="st" className="flex">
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
            // The special tiles are centered on the panel's middle; the Shape / Color / Fill legend sits to their left and does not count for the centering.
            <div className="grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_1fr] items-start gap-x-6">
              <div className="justify-self-end">
                {info.specials[0] && <Labeled legend tile={TILE_META[info.specials[0].key] ?? info.specials[0]} label="" lines={['Shape', 'Color', 'Fill']} times={0} />}
              </div>
              {(() => {
                const solidSp = info.specials.filter((t) => ['cube', 'sphere', 'pyramid'].includes(String(t.special)));
                const flatSp = info.specials.filter((t) => !solidSp.includes(t));
                const mixed = solidSp.length > 0 && flatSp.length > 0;
                const row = (list: typeof info.specials) => (
                  <div className="flex flex-wrap justify-center gap-x-[72px] gap-y-3">
                    {list.map((t) => (
                      <Labeled key={t.key} tile={TILE_META[t.key] ?? t} label="" lines={[title(specialName(t.special as string)), title(String(t.color ?? '')), t.special === 'clover' ? '' : title(fillWord(t.specialFill, t.fillWild))].filter(Boolean)} times={copiesOf(TYPE_INDEX[t.key], deck.deck)} />
                    ))}
                  </div>
                );
                return mixed ? (
                  <div className="space-y-3">
                    <div><div className="text-[11px] font-semibold text-[#F5F0E1] text-center pb-1">Flat</div>{row(flatSp)}</div>
                    <div><div className="text-[11px] font-semibold text-[#F5F0E1] text-center pb-1">3D</div>{row(solidSp)}</div>
                  </div>
                ) : row(info.specials);
              })()}
              <div />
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
      {fill === 'filled' && <rect x="11.3" y="17.3" width="21.4" height="21.4" fill="#fff" />}
      {fill === 'outlined' && (
        <>
          {/* An empty square (the background shows through) in the same size as the Face shape, with the thin second outline the hatched tile has. */}
          <rect x="11.3" y="17.3" width="21.4" height="21.4" fill="none" stroke="#fff" strokeWidth="2.4" />
          <rect x="4" y="6" width="36" height="44" fill="none" stroke="#fff" strokeWidth="1.2" opacity="0.7" />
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
  const dv = useDevValues();
  const num = (k: string, d: number): number => (Number.isFinite(Number(dv[k])) && dv[k] !== '' && dv[k] !== null && dv[k] !== undefined ? Number(dv[k]) : d);
  // The Tile info display's spacing sliders (dev panel, UI > Sizes > Tile info display); the spacing gives way first when the panel is narrow (--pd-sp, tileFit.ts).
  const gx = num('sliderUiInfoSetGap', gapX === 128 ? 90 : gapX);
  const tg = num('sliderUiInfoTileGap', 19);
  const tg3 = num('sliderUiInfoTileGap3', 72);
  const drop = num('sliderUiInfoDrop', 64);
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
  }, [sig, look, gx, tg, tg3, drop]);
  if (!cfgOk || !deck) return null;
  const propBlocks: Array<{ p: BaseProp; node: React.ReactNode }> = [];
  if (colors.length)
    propBlocks.push({
      p: 'color',
      node: colors.map((v) => (
        <div key={v} data-pd={`color:${v}`} className="flex flex-col items-center gap-1">
          <div data-tinfo>
            <div className="w-10 h-13 sm:w-11 sm:h-14 rounded-[7px] border-[2.6px] sm:border-[3.15px] border-white" style={{ background: look.colors[v] ?? COLOR_HEX[v] ?? v }} />
          </div>
          <div className="text-[10px] font-bold tracking-wide text-[#F5F0E1] leading-tight w-0 min-w-full flex justify-center whitespace-nowrap">{title(v)}</div>
        </div>
      )),
    });
  if (shapes.length)
    propBlocks.push({
      p: 'shape',
      node: shapes.map((v) => (
        <div key={v} data-pd={`shape:${v}`}>
          <Labeled bare info tile={demo(deck, { color: 'white', shape: v, fill: 'outlined' })} label={shapeName(v)} />
        </div>
      )),
    });
  if (fills.length)
    propBlocks.push({
      p: 'fill',
      node: fills.map((v) => (
        <div key={v} data-pd={`fill:${v}`} className="flex flex-col items-center gap-1">
          <div data-tinfo>
            <FillGlyph fill={v} />
          </div>
          <div className="text-[10px] font-bold tracking-wide text-[#F5F0E1] leading-tight w-0 min-w-full flex justify-center whitespace-nowrap">{FILL_NAME[v]}</div>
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
              <div className="flex" style={{ columnGap: `max(4px, calc(${tg}px * var(--pd-sp, 1)))` }}>{b.node}</div>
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
            <div className="flex justify-center" style={{ marginTop: drop, columnGap: `max(12px, calc(${tg3}px * var(--pd-sp, 1)))` }}>
              {ex.map((e, i) => (
                <div key={i} data-ex={i} data-tinfo>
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
          {(() => {
            const solidSp = specials.filter((t) => ['cube', 'sphere', 'pyramid'].includes(String(t.special)));
            const flatSp = specials.filter((t) => !solidSp.includes(t));
            const mixed = solidSp.length > 0 && flatSp.length > 0;
            const row = (list: typeof specials) => (
              <div className="flex flex-wrap justify-center items-start gap-y-3">
            {list.map((t) => {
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
            );
            return mixed ? (
              <div className="space-y-2">
                <div><div className="text-[11px] font-semibold text-[#F5F0E1] text-center pb-1">Flat</div>{row(flatSp)}</div>
                <div><div className="text-[11px] font-semibold text-[#F5F0E1] text-center pb-1">3D</div>{row(solidSp)}</div>
              </div>
            ) : row(specials);
          })()}
        </div>
      )}
      <p className="text-[#BCD6C6]">Combine different tiles to create different sets. Combine sets to create hands. Rare hands are worth more points!</p>
      {hand}
    </div>
  );
}

/** Every distinct tile of the deck, in four boxes (Standard tiles title, the standard tiles, Special tiles title, the special tiles) of the Full deck panel.
 *  Wide enough for all three color matrices side by side: they sit on top, full width, and the special tiles go underneath.
 *  Otherwise the specials sit beside the standard tiles with a draggable line between them (boxes of 12 columns, Blocks.tsx). */
export function FullDeckBlocks({ deck }: { deck: DeckGameDef | null }) {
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
  const probeRef = useRef<HTMLDivElement>(null);
  const spProbeRef = useRef<HTMLDivElement>(null);
  const [arr, setArr] = useState<{ wide: boolean; cSp: number }>({ wide: false, cSp: 4 });
  const [line, setLine] = useState<{ x: number; top: number; h: number } | null>(null);
  const editing = useBlockEditing();
  const list = useBlockList('fulldeck');
  const layout = useBlockLayout();
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setHost(blockHost('fulldeck'));
  });
  useLayoutEffect(() => {
    if (!host) return;
    const measure = () => {
      const pr = probeRef.current, sp = spProbeRef.current;
      const hw = host.clientWidth;
      const g = parseFloat(getComputedStyle(host).columnGap) || 16;
      if (pr && sp && hw > 0) {
        const u = (hw + g) / 12;
        const cSp = Math.max(3, Math.min(6, Math.ceil((sp.offsetWidth + g) / u)));
        // The change to "wide" needs a little more room than staying wide does, so the arrangement does not flicker at the edge.
        setArr((o) => {
          const wide = o.wide ? pr.offsetWidth <= hw : pr.offsetWidth + 12 <= hw;
          return o.wide === wide && o.cSp === cSp ? o : { wide, cSp };
        });
      }
      // The line between the standard and the special tiles, wherever the two boxes sit side by side.
      const std = host.querySelector<HTMLElement>('[data-block-id="fulldeck.std"]');
      const spb = host.querySelector<HTMLElement>('[data-block-id="fulldeck.sp"]');
      const hr = host.getBoundingClientRect();
      if (std && spb) {
        const a = std.getBoundingClientRect(), b = spb.getBoundingClientRect();
        const top = Math.min(a.top, b.top, ...['fulldeck.stdh', 'fulldeck.spth'].map((id) => host.querySelector(`[data-block-id="${id}"]`)?.getBoundingClientRect().top ?? 1e9));
        const bottom = Math.max(a.bottom, b.bottom);
        const beside = b.left >= a.right - 1 && a.top < b.bottom && b.top < a.bottom;
        const next = beside ? { x: Math.round((a.right + b.left) / 2 - hr.left), top: Math.round(top - hr.top), h: Math.round(bottom - top) } : null;
        setLine((o) => (o === next || (o && next && o.x === next.x && o.top === next.top && o.h === next.h) ? o : next));
      } else setLine((o) => (o ? null : o));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    host.querySelectorAll('[data-block-id^="fulldeck."]').forEach((e) => ro.observe(e));
    return () => ro.disconnect();
  });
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
  const { wide, cSp } = arr;
  const hasSp = data.specials.length > 0;
  const solid = data.specials.filter((t) => ['cube', 'sphere', 'pyramid'].includes(String(t.special)));
  const flat = data.specials.filter((t) => !solid.includes(t));
  const group = hasSp ? ['fulldeck.stdh', 'fulldeck.std', 'fulldeck.spth', 'fulldeck.sp'] : ['fulldeck.stdh', 'fulldeck.std'];
  // The arrangement is automatic until the boxes are moved or sized by hand: the split from the divider (std n columns, specials 12-n) only
  // applies side by side; a panel wide enough for all three color matrices still puts them on top with the specials underneath.
  const inList = list.filter((x) => group.includes(x));
  const order = inList.join(',');
  const ordOk = order === group.join(',') || (hasSp && order === ['fulldeck.stdh', 'fulldeck.spth', 'fulldeck.std', 'fulldeck.sp'].join(','));
  const cs = group.map((g) => layout?.sizes?.[g]?.c);
  const none = cs.every((c) => c === undefined);
  const n = cs[0];
  const split = !none && hasSp && n !== undefined && cs[1] === n && cs[2] === 12 - n && cs[3] === 12 - n ? n : null;
  const hand = !ordOk || (!none && split === null);
  const cStd = split ?? 12 - cSp;
  const auto = (id: string): { group: string[]; c: number; rank: number; join?: boolean } | null => {
    if (hand) return null;
    if (wide || !hasSp) return { group, c: 12, rank: group.indexOf(id) };
    const side = ['fulldeck.stdh', 'fulldeck.spth', 'fulldeck.std', 'fulldeck.sp'];
    return { group: side, c: id === 'fulldeck.stdh' || id === 'fulldeck.std' ? cStd : 12 - cStd, rank: side.indexOf(id), join: id === 'fulldeck.spth' || id === 'fulldeck.sp' };
  };
  const head = 'text-xs font-bold uppercase tracking-wide text-[#BCD6C6]';
  const total = data.rows.reduce((a, r) => a + r.length, 0) * data.copies + data.specials.length * data.spCopies;
  return (
    <>
      <Blk id="fulldeck.title" home="fulldeck">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-[#F5F0E1]">Full deck</h2>
          <span className="text-xs font-semibold text-[#BCD6C6] whitespace-nowrap">{total} tiles</span>
        </div>
      </Blk>
      {/* Unseen copies of the displays, only to learn how wide they want to be. They sit in a zero-size clip so they never count as content of the panel. */}
      <div aria-hidden className="absolute left-0 top-0 w-0 h-0 overflow-hidden invisible pointer-events-none">
       <div data-tileplace="fullDeck">
        <div ref={probeRef} data-fdprobe="std" data-g="fs" className="flex flex-nowrap w-max">
          {data.mats.map((m, mi) => (
            <div key={mi} className="space-y-1.5">
              {m.map((row, i) => (
                <div key={i} data-g="ft" className="flex flex-nowrap">{row.map((t) => cell(t, data.copies))}</div>
              ))}
            </div>
          ))}
        </div>
        <div ref={spProbeRef} data-fdprobe="sp" data-g="ft" className="flex flex-nowrap w-max">
          {data.specials.map((t) => cell(t, data.spCopies))}
        </div>
       </div>
      </div>
      <Blk id="fulldeck.stdh" home="fulldeck" auto={auto('fulldeck.stdh')}>
        <div className={head}>Standard tiles - {data.rows.reduce((a, r) => a + r.length, 0) * data.copies}</div>
      </Blk>
      <Blk id="fulldeck.std" home="fulldeck" auto={auto('fulldeck.std')}>
        <div data-tileplace="fullDeck" className="pt-1">
          {wide ? (
            <div data-g="fs" className="flex flex-nowrap">
              {data.mats.map((m0, mi) => (
                <div key={mi} className="space-y-1.5">
                  {turn(m0).map((row, i) => (
                    <div key={i} data-g="ft" className="flex flex-nowrap">{row.map((t) => cell(t, data.copies))}</div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {data.rows.map((row, i) => (
                <div key={i} data-g="ftg" className="flex flex-wrap">{row.map((t) => cell(t, data.copies))}</div>
              ))}
            </div>
          )}
        </div>
      </Blk>
      {data.specials.length > 0 && (
        <>
          <Blk id="fulldeck.spth" home="fulldeck" auto={auto('fulldeck.spth')}>
            <div className={head}>Special tiles - {data.specials.length * data.spCopies}</div>
          </Blk>
          <Blk id="fulldeck.sp" home="fulldeck" auto={auto('fulldeck.sp')}>
            <div data-tileplace="fullDeck" className="pt-1">
              {flat.length > 0 && flat.length < data.specials.length ? (
                // A deck with 3D specials as well: the original ones are "Flat", the new ones "3D", each with its own count.
                <div className="space-y-2">
                  <div>
                    <div className="text-[11px] font-semibold text-[#F5F0E1] pb-1">Flat - {flat.length * data.spCopies}</div>
                    <div data-g="ftg" className="flex flex-wrap">{flat.map((t) => cell(t, data.spCopies))}</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#F5F0E1] pb-1">3D - {solid.length * data.spCopies}</div>
                    <div data-g="ftg" className="flex flex-wrap">{solid.map((t) => cell(t, data.spCopies))}</div>
                  </div>
                </div>
              ) : (
                <div data-g="ftg" className="flex flex-wrap">{data.specials.map((t) => cell(t, data.spCopies))}</div>
              )}
            </div>
          </Blk>
        </>
      )}
      {host && line && createPortal(
        <div
          data-no-apptext
          title={editing ? 'Drag to move the special tiles closer to or further from the standard tiles' : undefined}
          onPointerDown={editing ? (e) => {
            e.preventDefault();
            e.stopPropagation();
            const t = e.currentTarget;
            t.setPointerCapture(e.pointerId);
            const move = (ev: PointerEvent) => {
              const hr = host.getBoundingClientRect();
              const g = parseFloat(getComputedStyle(host).columnGap) || 16;
              const u = (hr.width + g) / 12;
              const n = Math.max(2, Math.min(10, Math.round((ev.clientX - hr.left + g / 2) / u)));
              setBlockSizes({ 'fulldeck.stdh': n, 'fulldeck.std': n, 'fulldeck.spth': 12 - n, 'fulldeck.sp': 12 - n }, { panel: 'fulldeck', ids: ['fulldeck.stdh', 'fulldeck.spth', 'fulldeck.std', 'fulldeck.sp'] }, ['fulldeck.spth', 'fulldeck.sp']);
            };
            const up = () => {
              t.removeEventListener('pointermove', move);
              t.removeEventListener('pointerup', up);
              t.removeEventListener('pointercancel', up);
            };
            t.addEventListener('pointermove', move);
            t.addEventListener('pointerup', up);
            t.addEventListener('pointercancel', up);
          } : undefined}
          className={`absolute z-40 flex justify-center ${editing ? 'cursor-col-resize' : 'pointer-events-none'}`}
          style={{ left: line.x - 6, top: line.top, width: 12, height: line.h }}
        >
          <div className="h-full w-px bg-white/40" />
        </div>,
        host
      )}
    </>
  );
}
