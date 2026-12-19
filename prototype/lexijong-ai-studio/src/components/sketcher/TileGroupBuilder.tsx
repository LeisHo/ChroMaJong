import { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { TILE_META } from '../../../shared/deckConfig.ts';
import { TYPES, copiesOf, scoreTileGroups, type DeckSpec } from '../../../shared/mauveProbability.ts';
import { SketchTile } from './SketchTile.tsx';

/**
 * Hand-made groups of tiles: click a tile in the palette to put it in the group being filled, click a placed tile to
 * take it out. Used inline by the hand/set type cards (fixed group sizes) and by the scoring test bench (any groups).
 */
export function TileGroupBuilder({
  deck,
  groups,
  onChange,
  sizes,
  allDiff,
  onDone,
  doneLabel = 'Done',
}: {
  deck: DeckSpec;
  groups: string[][];
  onChange: (g: string[][]) => void;
  /** Fixed sizes of the groups (type cards). Absent: free, with buttons to add a set, pair or four. */
  sizes?: number[];
  allDiff: boolean;
  onDone?: () => void;
  doneLabel?: string;
}) {
  const [active, setActive] = useState(0);
  const used = useMemo(() => {
    const u: Record<string, number> = {};
    for (const g of groups) for (const k of g) u[k] = (u[k] ?? 0) + 1;
    return u;
  }, [groups]);
  const cap = (g: number) => (sizes ? sizes[g] : 99);
  const grid: string[][] = sizes ? sizes.map((_n, i) => groups[i] ?? []) : groups;
  const actIdx = Math.min(active, Math.max(0, grid.length - 1));

  const set = (next: string[][]) => onChange(next);
  const pick = (key: string) => {
    const ix = TYPES.findIndex((m) => m.key === key);
    if (ix < 0 || (used[key] ?? 0) >= copiesOf(ix, deck)) return;
    const next = grid.map((g) => [...g]);
    if (next.length === 0) next.push([]);
    // The group being filled, else the first one with room.
    let gi = actIdx;
    if (next[gi].length >= cap(gi)) gi = next.findIndex((g, i) => g.length < cap(i));
    if (gi < 0) return;
    next[gi].push(key);
    setActive(gi);
    set(next);
  };
  const take = (gi: number, ti: number) => {
    const next = grid.map((g) => [...g]);
    next[gi].splice(ti, 1);
    set(sizes ? next : next.filter((g, i) => g.length > 0 || i === actIdx));
  };
  const addGroup = (n: number) => {
    const next = [...grid, []];
    set(next);
    setActive(next.length - 1);
    void n;
  };
  const filled = grid.filter((g) => g.length > 0);
  const hp = filled.length ? scoreTileGroups(filled, allDiff) : null;
  const complete = sizes ? grid.every((g, i) => g.length === sizes[i]) : filled.length > 0;

  return (
    <div className="rounded-lg bg-[#0C2A1D] border border-[#C48A3F]/40 p-2 space-y-2" data-row-picker>
      <div className="flex flex-wrap gap-1.5 items-start">
        {grid.map((g, gi) => (
          <div
            key={gi}
            onClick={() => setActive(gi)}
            className={`flex gap-0.5 p-1 rounded-lg border min-w-[34px] min-h-[34px] items-center cursor-pointer ${gi === actIdx ? 'border-[#C48A3F] bg-[#12392A]' : 'border-white/10'}`}
            title={sizes ? `Group of ${sizes[gi]}` : 'Click to fill this group'}
          >
            {g.map((k, ti) => (
              <span key={ti} onClick={(e) => { e.stopPropagation(); take(gi, ti); }} title="Click to take this tile out">
                <SketchTile tile={TILE_META[k]} size="dict" />
              </span>
            ))}
            {sizes && g.length < sizes[gi] && <span className="text-[10px] text-[#8DB8A2] px-1">{g.length}/{sizes[gi]}</span>}
          </div>
        ))}
        {!sizes && (
          <div className="flex gap-1 items-center">
            <button type="button" onClick={() => addGroup(3)} className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] border border-white/15 hover:bg-white/10">
              <Plus className="w-3 h-3" /> group
            </button>
            {grid.length > 0 && (
              <button type="button" onClick={() => { set(grid.filter((_g, i) => i !== actIdx)); setActive(0); }} title="Remove the group being filled" className="p-1 rounded-lg hover:bg-red-500/20 text-red-300">
                <Minus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-0.5 max-h-40 overflow-auto">
        {TYPES.map((m, i) => {
          const left = copiesOf(i, deck) - (used[m.key] ?? 0);
          return (
            <button key={m.key} type="button" disabled={left <= 0} onClick={() => pick(m.key)} title={`${m.label} (${left} left)`} className="disabled:opacity-25">
              <SketchTile tile={TILE_META[m.key]} size="dict" />
            </button>
          );
        })}
      </div>
      {hp && sizes && (
        <div className="text-[11px] text-[#BCD6C6] space-y-0.5">
          {hp.bonuses.map((b, i) => (
            <div key={i}>
              {b.label}: <strong className="text-emerald-300 tabular-nums">{b.points >= 0 ? '+' : ''}{b.points}</strong>
            </div>
          ))}
          <div className="border-t border-white/10 pt-0.5">
            Total <strong className="text-emerald-300 tabular-nums">{hp.total}</strong> pts
          </div>
        </div>
      )}
      {onDone && (
        <button type="button" disabled={!complete} onClick={onDone} className="px-2.5 py-1 rounded-lg text-[11px] border border-emerald-400/50 text-emerald-300 hover:bg-white/10 disabled:opacity-40">
          {doneLabel}
        </button>
      )}
    </div>
  );
}
