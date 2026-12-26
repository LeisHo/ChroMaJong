import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronsDown, ClipboardPaste, Hand, Layers, X } from 'lucide-react';
import { copiesOf, scoreTileGroups } from '../../../shared/mauveProbability.ts';
import { TILE_META, TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import { SketchTile } from '../sketcher/SketchTile.tsx';
import { bestSplit } from '../sketcher/ScoreBench.tsx';
import { parseHandsText } from '../sketcher/handShare.ts';
import { loadViz } from '../viz/vizModel.ts';
import { moreExamples, handExamples, noExample, setLabel, setsOf, type PadDeck, type Study } from './padDeck.ts';
import { autoName, LEFT_W, padUid, type Stock } from './padModel.ts';
import { PadButton } from './PadButton.tsx';
import { Tiles } from './PadTiles.tsx';

export type Kind = 'hand' | 'set';
export type NewStock = Omit<Stock, 'id'>;
const PAGE = 30;

/** One collapsible list. Its content is only worked out and drawn while it is open. */
function Fold({ id, title, open, toggle, color, load }: { id: string; title: string; open: boolean; toggle: (id: string) => void; color?: string; load: () => React.ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#12392A]">
      <button type="button" onClick={() => toggle(id)} aria-expanded={open} className="w-full flex items-center gap-1 px-1.5 py-1 text-left text-[11px]">
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
        <span className="flex-1 min-w-0 break-words" style={color ? { color } : undefined}>{title}</span>
      </button>
      {open && <div className="px-1.5 pb-1.5 space-y-1">{load()}</div>}
    </div>
  );
}

/** Name field of a hand or set in the list. Enter or leaving it keeps the name, Escape drops it; empty brings the automatic one back. */
function ListName({ s, auto, onDone }: { s: Stock; auto: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(s.name ?? '');
  const done = useRef(false);
  const end = (x: string | null) => { if (done.current) return; done.current = true; onDone(x); };
  return <input autoFocus value={v} aria-label="Name" placeholder={auto} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(v)} onKeyDown={(e) => { if (e.key === 'Enter') end(v); else if (e.key === 'Escape') end(null); e.stopPropagation(); }} className="flex-1 min-w-0 w-24 rounded border border-[#F4B942] bg-[#12392A] px-1 text-[11px] text-[#F5F0E1] outline-none" />;
}

function List({ list, kind, onGrab, onDelete, onRename, empty }: { onRename?: (id: string, name: string) => void; list: Stock[]; kind: Kind; onGrab: (e: React.PointerEvent, kind: Kind, s: NewStock) => void; onDelete?: (id: string) => void; empty: string }) {
  const [n, setN] = useState(PAGE);
  const [naming, setNaming] = useState<string | null>(null);
  if (!list.length) return <div className="text-[10px] text-[#8DB8A2]">{empty}</div>;
  return (
    <>
      <div className={kind === 'set' ? 'flex flex-wrap gap-1' : 'space-y-1'}>
        {list.slice(0, n).map((s) => (
          <div key={s.id} data-stock={kind} title={onRename ? 'Drag onto the pad. Right-click to name it' : `${s.title}. Drag onto the pad.`} onContextMenu={onRename && ((e) => { if ((e.target as HTMLElement).closest('input')) return; e.preventDefault(); setNaming(s.id); })} onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button, input')) onGrab(e, kind, s); }} className="relative group rounded-md bg-[#0C2A1D] border border-white/10 p-1 cursor-grab select-none hover:border-[#F4B942]">
            {onDelete && (
              <div className="flex items-center gap-1 text-[10px]">
                {naming === s.id && onRename ? <ListName s={s} auto={autoName({ kind, no: s.no })} onDone={(v) => { setNaming(null); if (v !== null) onRename(s.id, v); }} /> : <span data-stock-name className="flex-1 min-w-0 truncate" onDoubleClick={() => setNaming(s.id)}>{s.name ?? autoName({ kind, no: s.no })}</span>}
                <PadButton small red icon={X} name={`Delete ${s.name ?? autoName({ kind, no: s.no })} from the list`} tip="The ones already on a pad stay" onClick={() => onDelete(s.id)} />
              </div>
            )}
            <Tiles groups={s.groups} left={s.left} wrap />
          </div>
        ))}
      </div>
      {list.length > n && <div className="flex items-center gap-1.5 text-[11px] text-[#8DB8A2]"><PadButton small icon={ChevronsDown} name="Show more" tip={`Show the next ${Math.min(PAGE, list.length - n)}`} onClick={() => setN(n + PAGE)} />{list.length - n} more</div>}
    </>
  );
}

const memo = new WeakMap<PadDeck, Map<string, Stock[]>>();
export function cached(d: PadDeck, key: string, make: () => Stock[]): Stock[] {
  let m = memo.get(d);
  if (!m) memo.set(d, (m = new Map()));
  let v = m.get(key);
  if (!v) m.set(key, (v = make()));
  return v;
}

export function PadLeft({ d, hands, sets, width, onWidth, openIds, toggle, onAdd, onDelete, onRename, onGrab, edit, onEdited }: {
  d: PadDeck | null;
  hands: Stock[];
  sets: Stock[];
  width: number;
  onWidth: (w: number) => void;
  openIds: string[];
  toggle: (id: string) => void;
  onAdd: (kind: Kind, list: Stock[]) => void;
  onDelete: (kind: Kind, id: string) => void;
  onRename: (kind: Kind, id: string, name: string) => void;
  onGrab: (e: React.PointerEvent, kind: Kind, s: NewStock) => void;
  /** A hand or set on the pad to open in the builder (a new object each time it is asked for). */
  edit: (NewStock & { id: string; kind: Kind }) | null;
  onEdited: (id: string, s: NewStock) => void;
}) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [build, setBuild] = useState<{ kind: Kind; tiles: string[]; title: string; id?: string } | null>(null);
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!edit) return;
    setBuild({ kind: edit.kind, tiles: [...edit.groups.flat(), ...(edit.left ?? [])], title: edit.name ?? '', id: edit.id });
    top.current?.scrollTo({ top: 0 });
  }, [edit]);
  const is = (id: string) => openIds.includes(id);
  const vizHands = useMemo(() => loadViz().hands, []);
  const doImport = () => {
    const r = parseHandsText(text, (k) => TYPE_INDEX[k] !== undefined);
    if (!r.hands.length) return setMsg('No copied hand found in that text.');
    const mk = (h: (typeof r.hands)[number], base: string): Stock => ({ id: padUid('s'), title: h.title || base, ...(h.title ? { name: h.title } : {}), groups: h.groups, ...(h.left?.length ? { left: h.left } : {}) });
    const one = r.hands.filter((h) => h.groups.length === 1 && !h.left?.length);
    const many = r.hands.filter((h) => !one.includes(h));
    if (one.length) onAdd('set', one.map((h) => mk(h, 'Your set')));
    if (many.length) onAdd('hand', many.map((h) => mk(h, 'Your hand')));
    setText('');
    setMsg(`Added ${r.hands.length}.${r.unknownTiles ? ` ${r.unknownTiles} tiles are not in this deck.` : ''}`);
  };
  const max = build?.kind === 'set' ? 4 : 18;
  const split = useMemo(() => (build && d && build.kind === 'hand' && build.tiles.length ? bestSplit(build.tiles, true) : null), [build, d]);
  const save = () => {
    if (!build || !d) return;
    const g = build.kind === 'set' ? [build.tiles] : split!.groups;
    const title = build.title.trim() || (build.kind === 'set' ? setLabel(d, build.tiles) : 'Your hand');
    const s: NewStock = { title, ...(build.title.trim() ? { name: title } : {}), groups: g, ...(split?.left.length ? { left: split.left } : {}) };
    if (build.id) onEdited(build.id, s);
    else onAdd(build.kind, [{ id: padUid('s'), ...s }]);
    setBuild(null);
  };
  const examples = (s: Study) => cached(d!, `h${s.id}`, () => { const l = handExamples(d!, s); return (l.length ? l : moreExamples(d!, s)).map((g, i) => ({ id: `${s.id}:${i}`, title: `${s.name} example ${i + 1}`, groups: g })); });
  const setList = (s: Study) => cached(d!, `s${s.id}`, () => setsOf(d!, s).map((g, i) => ({ id: `${s.id}:${i}`, title: s.name, groups: [g] })));
  const pts = (s: Study) => `${s.name} · ${s.points ?? 0} pts`;
  return (
    <div className="relative shrink-0 flex max-w-[60vw]" style={{ width }}>
    <aside ref={top} className="flex-1 min-w-0 overflow-y-auto border-r border-white/10 p-2 space-y-2 text-[#DCEBE2]">
      <div className="space-y-1">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Paste copied hands" placeholder='Paste hands from "Copy example" here' className="w-full bg-[#12392A] border border-white/15 rounded px-2 py-1 text-[11px] font-mono resize-none" />
        <div className="flex flex-wrap items-center gap-1">
          <PadButton icon={ClipboardPaste} disabled={!text.trim()} name="Import" tip="Add the hands pasted above to My hands and My sets" onClick={doImport} />
          <PadButton icon={Hand} plus disabled={!d} name="New hand" tip="Build a hand from tiles and add it to My hands" onClick={() => setBuild({ kind: 'hand', tiles: [], title: '' })} />
          <PadButton icon={Layers} plus disabled={!d} name="New set" tip="Build a set from tiles and add it to My sets" onClick={() => setBuild({ kind: 'set', tiles: [], title: '' })} />
        </div>
        {msg && <div className="text-[10px] text-[#BCD6C6]">{msg}</div>}
      </div>
      {build && d && (
        <div className="rounded-lg bg-[#12392A] border border-[#C48A3F]/60 p-2 space-y-1.5">
          <input value={build.title} onChange={(e) => setBuild({ ...build, title: e.target.value })} aria-label="Name" placeholder={build.kind === 'set' ? 'Set name (optional)' : 'Hand name (optional)'} className="w-full bg-[#0C2A1D] border border-white/15 rounded px-2 py-0.5 text-[11px]" />
          <div className="flex flex-wrap gap-0.5 min-h-[30px]">
            {build.tiles.map((k, i) => <button key={i} type="button" title="Take this tile out" onClick={() => setBuild({ ...build, tiles: build.tiles.filter((_, j) => j !== i) })}>{TILE_META[k] ? <SketchTile tile={TILE_META[k]} size="dict" /> : <span className="text-[9px] text-red-300">{k}</span>}</button>)}
          </div>
          {split && <Tiles groups={split.groups} left={split.left} wrap />}
          {split && <div className="text-[10px] text-emerald-300">{Math.round(scoreTileGroups(split.groups, true).total)} pts{split.left.length ? `, ${split.left.length} tiles fit no set` : ''}</div>}
          <div className="flex flex-wrap gap-0.5 max-h-40 overflow-auto rounded bg-[#0C2A1D] p-1">
            {TYPES.map((m, i) => {
              const left = copiesOf(i, d.deck.deck) - build.tiles.filter((k) => k === m.key).length;
              return <button key={m.key} type="button" data-pick={m.key} disabled={left <= 0 || build.tiles.length >= max} title={`${m.label} (${left} left)`} className="disabled:opacity-25" onClick={() => setBuild({ ...build, tiles: [...build.tiles, m.key] })}><SketchTile tile={TILE_META[m.key]} size="dict" /></button>;
            })}
          </div>
          <div className="flex gap-1">
            <PadButton icon={Check} disabled={build.tiles.length < 2} name={build.id ? 'Save changes' : `Add ${build.kind}`} tip={build.id ? 'Change it on the pad' : `Add it to My ${build.kind}s (two tiles or more)`} onClick={save} />
            <PadButton icon={X} name="Cancel" tip="Close without keeping it" onClick={() => setBuild(null)} />
          </div>
        </div>
      )}
      {!d && <div className="text-[11px] text-[#8DB8A2]">Waiting for the deck…</div>}
      {d && (
        <>
          <Fold id="hands" title="Hands" open={is('hands')} toggle={toggle} load={() => (
            <>
              <Fold id="h:mine" title={`My hands (${hands.length})`} color="#F4B942" open={is('h:mine')} toggle={toggle} load={() => <List list={hands} kind="hand" onGrab={onGrab} onDelete={(id) => onDelete('hand', id)} onRename={(id, v) => onRename('hand', id, v)} empty="Import a copied hand or make one with the New hand button." />} />
              <Fold id="h:viz" title={`From the Hand visualizer (${vizHands.length})`} color="#F4B942" open={is('h:viz')} toggle={toggle} load={() => <List list={vizHands} kind="hand" onGrab={onGrab} empty="The visualizer has no hands yet." />} />
              {d.hands.map((s) => <Fold key={s.id} id={`h:${s.id}`} title={pts(s)} open={is(`h:${s.id}`)} toggle={toggle} load={() => <List list={examples(s)} kind="hand" onGrab={onGrab} empty={examples(s).length ? '' : noExample(d, s)} />} />)}
            </>
          )} />
          <Fold id="sets" title="Sets" open={is('sets')} toggle={toggle} load={() => (
            <>
              <Fold id="s:mine" title={`My sets (${sets.length})`} color="#F4B942" open={is('s:mine')} toggle={toggle} load={() => <List list={sets} kind="set" onGrab={onGrab} onDelete={(id) => onDelete('set', id)} onRename={(id, v) => onRename('set', id, v)} empty="Make one with the New set button." />} />
              {d.sets.map((s) => <Fold key={s.id} id={`s:${s.id}`} title={pts(s)} open={is(`s:${s.id}`)} toggle={toggle} load={() => <List list={setList(s)} kind="set" onGrab={onGrab} empty="This deck cannot make this set." />} />)}
            </>
          )} />
        </>
      )}
    </aside>
      <div
        role="separator"
        aria-label="Panel width"
        aria-orientation="vertical"
        title="Drag to change the width. Double-click for the usual width"
        className="absolute -right-1 inset-y-0 z-10 w-2 cursor-col-resize touch-none hover:bg-[#F4B942]/50"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onWidth(Math.round(Math.max(200, Math.min(window.innerWidth * 0.6, e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left)))); }}
        onDoubleClick={() => onWidth(LEFT_W)}
      />
    </div>
  );
}
