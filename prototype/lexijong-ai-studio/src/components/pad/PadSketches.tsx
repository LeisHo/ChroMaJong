import { useState } from 'react';
import type { editSketches, SketchName } from './padModel';

const btn = 'px-2 py-1 rounded-lg text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/10';

/** The dropdown with the sketches, and New, Rename, Duplicate and Delete. */
export function PadSketches({ at, all, to }: { at: string; all: SketchName[]; to: (to: string | Parameters<typeof editSketches>[0]) => void }) {
  /** What is being asked about the sketch with this id. */
  const [ask, setAsk] = useState<{ id: string; what: 'name' | 'delete' } | null>(null);
  const name = all.find((x) => x.id === at)?.name ?? 'Sketch';
  const what = ask?.id === at ? ask.what : null;
  const close = () => setAsk(null);
  return (
    <div role="group" aria-label="Sketches" className="flex flex-wrap items-center gap-1 rounded-xl border border-white/15 bg-black/25 p-1">
      {what === 'delete' ? (
        <>
          <span className="px-1 text-xs max-w-[320px] truncate" role="alert">Delete “{name}”? This can’t be undone.</span>
          <button type="button" className={`${btn} text-[#FF9A8A]`} onClick={() => { close(); to({ remove: at }); }}>Delete sketch</button>
          <button type="button" autoFocus className={btn} onClick={close}>Cancel</button>
        </>
      ) : (
        <>
          {what === 'name' ? (
            <input
              autoFocus
              aria-label="Sketch name"
              defaultValue={name}
              maxLength={60}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (e.key === 'Escape') e.currentTarget.value = name;
                if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
              }}
              onBlur={(e) => { const v = e.target.value.trim(); close(); if (v && v !== name) to({ rename: at, name: v }); }}
              className="w-44 px-2 py-1 rounded-lg text-xs bg-black/40 border border-[#F4B942]"
            />
          ) : (
            // Lets go of the keyboard after a pick, so that the shortcuts work on the pad again.
            <select aria-label="Sketch" title="Open another sketch. All sketches share the hands and sets on the left." value={at} onChange={(e) => { e.target.blur(); to(e.target.value); }} className="w-44 px-2 py-1 rounded-lg text-xs font-semibold bg-[#0A1F16] border border-white/15">
              {all.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          )}
          <button type="button" className={btn} title="New empty sketch" onClick={() => to({ add: true })}>New</button>
          <button type="button" className={btn} title="Rename this sketch" onClick={() => setAsk({ id: at, what: 'name' })}>Rename</button>
          <button type="button" className={btn} title="Make a copy of this sketch and open it" onClick={() => to({ add: true, from: at })}>Duplicate</button>
          <button type="button" className={btn} title="Delete this sketch (asks first)" onClick={() => setAsk({ id: at, what: 'delete' })}>Delete</button>
        </>
      )}
    </div>
  );
}
