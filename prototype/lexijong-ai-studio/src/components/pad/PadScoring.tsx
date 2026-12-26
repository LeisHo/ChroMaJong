import { useEffect, useState } from 'react';
import { ListOrdered, X } from 'lucide-react';
import { moreExamples, handExamples, noExample, setsOf, wasSearched, type PadDeck, type Study } from './padDeck.ts';
import { cached, type Kind, type NewStock } from './PadLeft.tsx';
import { PadButton } from './PadButton.tsx';
import { Tiles } from './PadTiles.tsx';

/** Open or closed, and the width: this browser's layout only, not part of the saves. */
const UI_KEY = 'sketchpad.scoring';
const WIDTH = 340;
const loadUi = (): { open: boolean; w: number } => {
  try {
    const v = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { open?: boolean; w?: number };
    return { open: v.open === true, w: Math.min(900, Math.max(220, Number(v.w) || WIDTH)) };
  } catch {
    return { open: false, w: WIDTH };
  }
};

function Types({ title, kind, list, d, onGrab }: { title: string; kind: Kind; list: Study[]; d: PadDeck; onGrab: (e: React.PointerEvent, kind: Kind, s: NewStock) => void }) {
  // The first of the same lists the left panel shows.
  const example = (s: Study) => cached(d, `x:${kind}:${s.id}`, () => {
    const g = kind === 'set' ? setsOf(d, s).slice(0, 1).map((x) => [x]) : handExamples(d, s, 1);
    return g.map((groups) => ({ id: s.id, title: s.name, groups }));
  })[0];
  // Types without a saved example get one looked for, one type at a time, so that the page never waits for all of them.
  const [, setTurn] = useState(0);
  const next = kind === 'hand' ? list.find((s) => !example(s) && !wasSearched(d, s)) : undefined;
  useEffect(() => {
    if (!next) return;
    const t = setTimeout(() => { moreExamples(d, next); setTurn((n) => n + 1); }, 20);
    return () => clearTimeout(t);
  }, [next, d]);
  const found = (s: Study): NewStock | undefined => { const g = kind === 'hand' && wasSearched(d, s) ? moreExamples(d, s)[0] : undefined; return g && { title: s.name, groups: g }; };
  const byPts = [...list].sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || a.name.localeCompare(b.name));
  return (
    <section data-scoring={kind} className="space-y-1">
      <h2 className="text-xs font-semibold text-[#F4B942]">{title}</h2>
      {byPts.map((s) => {
        const x = example(s) ?? found(s);
        return (
          <div key={s.id} data-type className="rounded-md border border-white/10 bg-[#12392A] px-1.5 py-1">
            <div className="flex gap-3 text-[11px]"><span className="flex-1 min-w-0 break-words">{s.name}</span><span className="shrink-0 tabular-nums text-emerald-300">{s.points ?? 0} pts</span></div>
            {x ? <div title="Drag onto the pad" onPointerDown={(e) => onGrab(e, kind, x)} className="mt-0.5 w-fit max-w-full cursor-grab select-none"><Tiles groups={x.groups} wrap /></div> : <div className="text-[10px] text-[#8DB8A2]">{kind === 'set' ? 'This deck cannot make this set' : wasSearched(d, s) ? noExample(d, s) : 'Looking for an example…'}</div>}
          </div>
        );
      })}
      {!byPts.length && <div className="text-[11px] text-[#8DB8A2]">None in this deck</div>}
    </section>
  );
}

/** What every set type and hand type of the deck in use is worth, with one example each: a panel on the right of the pad that opens and closes like the sketcher's General notes. */
export function PadScoring({ d, onGrab }: { d: PadDeck | null; onGrab: (e: React.PointerEvent, kind: Kind, s: NewStock) => void }) {
  const [ui, setUi] = useState(loadUi);
  const save = (next: { open: boolean; w: number }) => {
    setUi(next);
    try { localStorage.setItem(UI_KEY, JSON.stringify(next)); } catch { /* only layout */ }
  };
  if (!ui.open) {
    return (
      <div className="absolute right-2 top-2 z-10 rounded-lg bg-[#0A2418]">
        <PadButton icon={ListOrdered} name="Scoring" tip="Show what every hand type and set type of this deck is worth, with an example" onClick={() => save({ ...ui, open: true })} />
      </div>
    );
  }
  return (
    // Ends above the page buttons at the bottom right.
    <div className="relative shrink-0 flex max-w-[60vw] mb-12" style={{ width: ui.w }}>
      <div
        role="separator"
        aria-label="Scoring panel width"
        aria-orientation="vertical"
        title="Drag to change the width. Double-click for the usual width"
        className="absolute -left-1 inset-y-0 z-10 w-2 cursor-col-resize touch-none hover:bg-[#F4B942]/50"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { const w = Math.round(Math.max(220, Math.min(window.innerWidth * 0.6, e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX))); setUi((u) => ({ ...u, w })); } }}
        onPointerUp={() => save(ui)}
        onDoubleClick={() => save({ ...ui, w: WIDTH })}
      />
      <aside aria-label="Scoring" className="flex-1 min-w-0 flex flex-col rounded-bl-xl border-l border-b border-[#C48A3F]/40 bg-[#0A2418]">
        <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold text-[#E8B86A]"><span className="flex-1 min-w-0 truncate">Scoring{d ? `: ${d.deck.name}` : ''}</span><PadButton small icon={X} name="Close scoring" tip="Close this panel" onClick={() => save({ ...ui, open: false })} /></div>
        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3 space-y-3">
          {d ? <><Types title="Hand types" kind="hand" list={d.hands} d={d} onGrab={onGrab} /><Types title="Set types" kind="set" list={d.sets} d={d} onGrab={onGrab} /></> : <div className="text-[11px] text-[#8DB8A2]">Waiting for the deck…</div>}
        </div>
      </aside>
    </div>
  );
}
