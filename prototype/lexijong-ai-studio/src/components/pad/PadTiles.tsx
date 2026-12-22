import { memo, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { TILE_META } from '../../../shared/deckConfig.ts';
import { SketchTile } from '../sketcher/SketchTile.tsx';
import { bestShared, handInfo, pointsOf, setInfo, similarities, type PadDeck, type Shared, type SetInfo } from './padDeck.ts';
import { autoName, nameOf } from './padModel.ts';
import type { CalcItem, TilesItem } from './padModel.ts';

/** Tiles only, set by set. A tile this deck does not have shows as an empty red tile (its key is in the tooltip). */
export function Tiles({ groups, left, wrap = false }: { groups: string[][]; left?: string[]; wrap?: boolean }) {
  const one = (k: string, j: number) => (TILE_META[k] ? <SketchTile key={j} tile={TILE_META[k]} size="dict" /> : <span key={j} title={`${k} is not in this deck`} className="w-6 h-[30px] rounded-[5px] border border-red-400 bg-red-400/20" />);
  return (
    <div className={`flex gap-1 ${wrap ? 'flex-wrap' : ''}`}>
      {groups.map((g, i) => <div key={i} className="flex gap-0.5 p-0.5 rounded-md border border-white/10">{g.map(one)}</div>)}
      {!!left?.length && <div className="flex gap-0.5 p-0.5 rounded-md border border-dashed border-amber-300/50">{left.map(one)}</div>}
    </div>
  );
}

const Row = ({ name, points, dim }: { name: string; points: number; dim?: boolean }) => (
  <div className={`flex gap-3 ${dim ? 'text-[#98a49d]' : ''}`}><span className="flex-1">{name}</span><span className="tabular-nums">{points} pts</span></div>
);
const Head = ({ children }: { children: React.ReactNode }) => <div className="pt-1 text-[10px] font-semibold text-[#8DB8A2]">{children}</div>;
const Props = ({ i }: { i: SetInfo }) => (
  <>{i.props.map((p) => <div key={p.prop} className="flex gap-2 text-[10px]"><span className="w-12 shrink-0 text-[#8DB8A2]">{p.prop}</span><span className={p.same ? 'text-emerald-300' : 'text-[#BCD6C6]'}>{p.text}</span></div>)}</>
);

function Details({ it, d }: { it: TilesItem; d: PadDeck }) {
  if (it.kind === 'set') {
    const i = setInfo(d, it.groups[0] ?? []);
    return (
      <div className="text-[11px] space-y-0.5">
        <div className="flex gap-3 font-semibold"><span className="flex-1">{i.label}</span><span className="text-emerald-300 tabular-nums">{i.points} pts</span></div>
        <Props i={i} />
        <Head>Set types it matches</Head>
        {i.types.length ? i.types.map((t, k) => <Row key={k} {...t} />) : <div className="text-[#98a49d]">None in this deck</div>}
        {i.claim && <div className="pt-1 text-[10px] text-[#BCD6C6]">{i.claim}</div>}
      </div>
    );
  }
  const h = handInfo(d, it.groups);
  return (
    <div className="text-[11px] space-y-0.5">
      <div className="flex gap-3 font-semibold"><span className="flex-1">{it.title}</span><span className="text-emerald-300 tabular-nums">{h.total} pts</span></div>
      <Head>Qualifies for</Head>
      {h.paid.length ? h.paid.map((t, k) => <Row key={k} {...t} />) : <div className="text-[#98a49d]">No hand type</div>}
      {h.also.length > 0 && <Head>Also meets, not scored</Head>}
      {h.also.map((t, k) => <Row key={k} {...t} dim />)}
      {h.lines.length > 0 && <Head>Where the points come from</Head>}
      {h.lines.map((l, k) => <Row key={k} name={l.label} points={l.points} />)}
      <Head>Sets</Head>
      {it.groups.map((g, k) => {
        const i = setInfo(d, g);
        return (
          <div key={k} className="rounded bg-black/20 px-1.5 py-1">
            <div className="flex gap-3"><span className="flex-1">{i.label}</span><span className="tabular-nums">{i.points} pts</span></div>
            <Props i={i} />
          </div>
        );
      })}
      {!!it.left?.length && <div className="text-[#98a49d]">Left over: {it.left.length} tiles</div>}
      <div className="pt-1 text-[10px] text-[#98a49d]">Without Concealed, self-draw or lock points.</div>
    </div>
  );
}

/** A hand or set on the pad: collapsed it is only tiles, expanded it also shows what they score and why. */
export const TilesPanel = memo(function TilesPanel({ it, d, naming, onToggle, onName }: { it: TilesItem; d: PadDeck | null; naming: boolean; onToggle: (id: string) => void; onName: (id: string, name: string | null) => void }) {
  return (
    <div className="w-max relative">
      {/* The name sits above the panel, outside its box, so naming never moves the tiles. */}
      {naming ? <NameField it={it} auto={autoName(it)} onName={onName} /> : <div data-pad-name className="absolute bottom-full left-0 w-full pb-0.5 text-[13px] leading-tight font-semibold text-[#F5F0E1] break-words">{nameOf(it)}</div>}
    <div className="w-max rounded-lg bg-[#0C2A1D] border border-white/20 shadow-lg text-[#DCEBE2]">
      <div className="flex items-center gap-1 p-1">
        <button type="button" data-pad-btn aria-expanded={!!it.open} aria-label={it.open ? 'Collapse details' : 'Expand details'} title={it.open ? 'Collapse' : 'Show details'} onClick={() => onToggle(it.id)} className="p-0.5 rounded hover:bg-white/15">
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${it.open ? '' : '-rotate-90'}`} />
        </button>
        <Tiles groups={it.groups} left={it.left} />
      </div>
      {/* width 0 + min-width 100%: the text wraps to the width of the tiles instead of widening the panel */}
      {it.open && <div className={it.kind === 'set' ? 'px-2 pb-2 w-56' : 'px-2 pb-2 w-0 min-w-full'}>{d ? <Details it={it} d={d} /> : <span className="text-[11px]">Waiting for the main deck…</span>}</div>}
    </div>
    </div>
  );
});

export function NameField({ it, auto = 'Name', onName }: { it: { id: string; name?: string }; auto?: string; onName: (id: string, name: string | null) => void }) {
  const [v, setV] = useState(it.name ?? '');
  return (
    <input
      data-pad-btn
      autoFocus
      value={v}
      aria-label="Name"
      placeholder={auto}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onName(it.id, v)}
      onKeyDown={(e) => { if (e.key === 'Enter') onName(it.id, v); else if (e.key === 'Escape') onName(it.id, null); e.stopPropagation(); }}
      className="absolute bottom-full left-0 mb-0.5 w-full min-w-24 rounded border border-[#F4B942] bg-[#12392A] px-1 text-[13px] text-[#F5F0E1] outline-none"
    />
  );
}

type CalcProps = { it: CalcItem; inputs: TilesItem[]; d: PadDeck | null; onCalc: (id: string, p: Partial<CalcItem>) => void };

/** The points of every hand and set wired to the panel, one per line, with its name. */
function Score({ it, inputs, d, onCalc }: CalcProps & { d: PadDeck }) {
  const rows = inputs.map((i) => ({ i, p: pointsOf(d, i.kind, i.groups, it) }));
  if (it.sort) rows.sort((a, b) => (it.sort === 'up' ? a.p - b.p : b.p - a.p));
  return (
    <>
      <div data-pad-btn className="grid gap-0.5 border-b border-white/15 pb-1 text-[11px]">
        {([['selfDraw', 'Self-drawn'], ['concealed', 'Fully concealed'], ['locked', 'Locked']] as const).map(([k, label]) => (
          <label key={k} className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={!!it[k]} onChange={(e) => onCalc(it.id, { [k]: e.target.checked })} />{label}</label>
        ))}
        <select aria-label="Sort" value={it.sort ?? ''} onChange={(e) => { onCalc(it.id, { sort: (e.target.value || undefined) as CalcItem['sort'] }); e.target.blur(); }} className="rounded border border-white/20 bg-[#12392A] px-1 py-0.5">
          <option value="">Order connected</option>
          <option value="up">Points, low to high</option>
          <option value="down">Points, high to low</option>
        </select>
      </div>
      <div data-score className="pt-1 text-[13px] space-y-0.5">
        {rows.length === 0 && <span className="text-[11px] text-[#98a49d]">Wire hands or sets here</span>}
        {rows.map(({ i, p }) => <div key={i.id} className="flex gap-3"><span className="flex-1 min-w-0 break-words">{nameOf(i)}</span><span className="tabular-nums">{p}</span></div>)}
      </div>
    </>
  );
}

/** One line that opens to show which hands (or sets) it is about. A nameless one is shown with its tiles, so it can be told apart. */
function Entry({ e, list, open, onToggle }: { e: Shared; list: TilesItem[]; open: boolean; onToggle: () => void }) {
  return (
    <div data-entry>
      <button type="button" data-pad-btn aria-expanded={open} onClick={onToggle} className="flex w-full items-start gap-1 rounded text-left hover:bg-white/10">
        <ChevronDown className={`mt-0.5 h-3 w-3 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
        <span className="flex-1 min-w-0 break-words">{e.text}</span>
        <span className="shrink-0 tabular-nums text-[#8DB8A2]">{e.points !== undefined && <span className="text-[#F4B942]">{e.points} pts · </span>}{e.who.length} of {list.length}</span>
      </button>
      {open && <div className="space-y-1 py-0.5 pl-4 text-[11px]">{e.who.map((i) => <div key={i}>{nameOf(list[i])}{!list[i].name && <Tiles groups={list[i].groups} left={list[i].left} wrap />}</div>)}</div>}
    </div>
  );
}

/** Similarities or highest shared type, for one kind (hands or sets). */
function Shares({ op, kind, list, d, titled }: { op: 'compare' | 'best'; kind: 'hand' | 'set'; list: TilesItem[]; d: PadDeck; titled: boolean }) {
  const [open, setOpen] = useState<string[]>([]);
  const best = useMemo(() => (op === 'best' && list.length > 1 ? bestShared(d, list) : null), [op, list, d]);
  const rows = useMemo(() => best?.rows ?? (list.length > 1 ? similarities(d, list) : []), [best, list, d]);
  const names = (w: number[]) => w.map((i) => nameOf(list[i])).join(', ');
  const total = list.length === 2 ? `Both ${kind}s` : `All ${list.length} ${kind}s`;
  return (
    <div data-shares={kind} className="space-y-0.5 text-[12px]">
      {titled && <Head>{kind === 'hand' ? 'Hands' : 'Sets'}</Head>}
      {list.length < 2 ? <div className="text-[11px] text-[#98a49d]">Wire one more {kind} to compare it</div> : (
        <>
          {best && <div className={best.all ? 'text-emerald-300' : 'text-amber-300'}>{best.all ? `${total} qualify for ${best.all.text} (${best.all.points} pts)` : `No ${kind} type covers ${list.length === 2 ? 'both' : `all ${list.length}`} ${kind}s`}</div>}
          {rows.map((e) => <Entry key={e.text} e={e} list={list} open={open.includes(e.text)} onToggle={() => setOpen((o) => (o.includes(e.text) ? o.filter((x) => x !== e.text) : [...o, e.text]))} />)}
          {best && best.alone.length > 0 && <div className="text-amber-300">Shares no {kind} type with the others: {names(best.alone)}</div>}
          {!best && !rows.length && <div>Nothing in common</div>}
        </>
      )}
    </div>
  );
}
/** Hands are compared with hands and sets with sets; with both wired, each kind gets its own part. */
function Compare({ it, inputs, d }: CalcProps & { d: PadDeck }) {
  const hands = useMemo(() => inputs.filter((i) => i.kind === 'hand'), [inputs]);
  const sets = useMemo(() => inputs.filter((i) => i.kind === 'set'), [inputs]);
  if (!inputs.length) return <span className="text-[11px] text-[#98a49d]">Wire two or more hands or sets here</span>;
  const op = it.op === 'best' ? 'best' : 'compare';
  return <>{hands.length > 0 && <Shares op={op} kind="hand" list={hands} d={d} titled={sets.length > 0} />}{sets.length > 0 && <Shares op={op} kind="set" list={sets} d={d} titled={hands.length > 0} />}</>;
}

/** A panel that reports on the hands and sets wired to it. */
export function CalcPanel(p: CalcProps & { naming: boolean; onName: (id: string, name: string | null) => void }) {
  const title = p.it.op === 'score' ? 'Score' : p.it.op === 'best' ? 'Highest shared type' : 'Similarities';
  return (
    <div style={{ width: p.it.w }} className={`${p.it.w ? '' : 'w-max max-w-80'} min-w-36 rounded-lg border border-[#F4B942]/60 bg-[#1C1C1C] text-[#F5F0E1] shadow-lg`}>
      <div data-pad-title title="Double-click to rename" className="relative border-b border-white/15 px-2 py-1 text-[11px] font-semibold text-[#F4B942] break-words">{p.it.name ?? title}{p.naming && <NameField it={p.it} auto={title} onName={p.onName} />}</div>
      <div className="px-2 py-1">{!p.d ? <span className="text-[11px]">Waiting for the main deck…</span> : p.it.op === 'score' ? <Score {...p} d={p.d} /> : <Compare {...p} d={p.d} />}</div>
    </div>
  );
}
