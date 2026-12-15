import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { activateTileStyle, addTileStyle, deleteTileStyle, renameTileStyle, setTileStyleBase, useTileStyles } from './tileStyles.ts';

/** Bottom-right button that opens the tile style panel: pick a style, add one (a copy of the picked style), rename or delete it. */
export function TileStylePanel() {
  const { styles, activeId } = useTileStyles();
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const active = styles.find((s) => s.id === activeId) ?? styles[0];
  if (!active) return null;
  const add = () => {
    addTileStyle(newName || `${active.name} copy`);
    setNewName('');
  };
  return (
    <div className="tile-style-fab fixed bottom-2 right-2 z-[60] text-[#F5F0E1]">
      {open && (
        <div className="mb-1.5 w-72 rounded-xl border border-white/20 bg-[#0F3324] p-3 shadow-2xl space-y-2.5 text-xs" role="dialog" aria-label="Tile styles">
          <div className="flex items-center">
            <span data-tx="ssh" className="font-semibold">Tile style</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close the tile style panel" className="ml-auto p-1 rounded hover:bg-white/10">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <select value={active.id} onChange={(e) => activateTileStyle(e.target.value)} aria-label="Tile style" className="flex-1 bg-[#12392A] border border-white/15 rounded-lg px-2 py-1.5">
              {styles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button type="button" disabled={Boolean(active.builtin)} onClick={() => deleteTileStyle(active.id)} title={active.builtin ? 'Style A and B are built in' : 'Delete this style'} aria-label="Delete this style" className="p-1.5 rounded-lg border border-white/15 hover:bg-red-500/20 text-red-300 disabled:opacity-30 disabled:hover:bg-transparent">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          {!active.builtin && (
            <input value={active.name} onChange={(e) => renameTileStyle(active.id, e.target.value)} aria-label="Style name" className="w-full bg-[#12392A] border border-white/15 rounded-lg px-2 py-1.5" />
          )}
          <div className="flex items-center gap-2">
            <span className="text-[#8DB8A2]">Outline and hatch drawn as</span>
            {(['a', 'b'] as const).map((b) => (
              <button key={b} type="button" aria-pressed={active.base === b} onClick={() => setTileStyleBase(active.id, b)} className={`px-2.5 py-1 rounded-lg border ${active.base === b ? 'border-[#C48A3F] bg-[#C48A3F]/20' : 'border-white/15 hover:border-white/30'}`}>
                {b.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="New style name" aria-label="New style name" className="flex-1 bg-[#12392A] border border-white/15 rounded-lg px-2 py-1.5" />
            <button type="button" onClick={add} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C82828] font-bold">
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
          <div className="text-[10px] text-[#8DB8A2]">A new style starts as a copy of this one. Edits in the Tile look panel (sketcher) are saved into the style that is picked.</div>
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Tile styles" className="px-2 py-1 rounded-md bg-black/40 hover:bg-black/60 text-[10px] font-semibold tracking-wide text-[#F5F0E1]/80 backdrop-blur-sm">
          Tile style: {active.name}
        </button>
      </div>
    </div>
  );
}
