import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { scoreTileGroups, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import { TileGroupBuilder } from './TileGroupBuilder.tsx';
import { Breakdown } from './RankHands.tsx';

/** Section 4: build any groups of tiles by hand and see exactly how the deck's rules score them. Nothing here is saved to the deck. */
export function ScoreBench({
  deck,
  scoring,
  allDiff,
  collapsed,
  onToggleCollapsed,
}: {
  deck: DeckSpec;
  scoring: DeckScoring;
  allDiff: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const [groups, setGroups] = useState<string[][]>([[]]);
  const [selfDraw, setSelfDraw] = useState(false);
  const [concealed, setConcealed] = useState(false);
  const [locked, setLocked] = useState(false);
  const filled = groups.filter((g) => g.length > 0);
  const hp = filled.length ? scoreTileGroups(filled, allDiff) : null;
  const extras: Array<{ label: string; points: number }> = [];
  if (scoring.baseWinPoints) extras.push({ label: 'Win', points: scoring.baseWinPoints });
  if (concealed && scoring.concealed) extras.push({ label: 'Fully concealed', points: scoring.concealed });
  if (selfDraw && scoring.selfDraw) extras.push({ label: 'Self-draw', points: scoring.selfDraw });
  if (locked && scoring.lockedWin) extras.push({ label: 'Locked hand', points: scoring.lockedWin });
  const raw = (hp?.total ?? 0) + extras.reduce((s, e) => s + e.points, 0);
  const max = scoring.maxPoints ?? 0;
  const total = max > 0 ? Math.min(raw, max) : raw;
  return (
    <section className="rounded-2xl bg-[#0C2A1D] border border-white/10 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onToggleCollapsed} className="p-1 rounded hover:bg-white/10" aria-expanded={!collapsed} aria-label="Collapse or expand this section">
          <ChevronDown className={`w-4 h-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
        <h2 className="font-semibold text-sm mr-2">4 · Scoring test</h2>
        {!collapsed && (
          <button type="button" onClick={() => setGroups([[]])} className="ml-auto px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30">
            Clear
          </button>
        )}
      </div>
      {!collapsed && (
        <div className="mt-3 space-y-3">
          <div className="text-[11px] text-[#8DB8A2]">Build sets, fours and pairs by hand. Points use the deck's rules as they are now (types switched off don't count).</div>
          <TileGroupBuilder deck={deck} allDiff={allDiff} groups={groups} onChange={setGroups} />
          <div className="flex flex-wrap gap-3 text-[11px] text-[#DCEBE2]">
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={selfDraw} onChange={(e) => setSelfDraw(e.target.checked)} /> Self-draw</label>
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={concealed} onChange={(e) => setConcealed(e.target.checked)} /> Fully concealed</label>
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} /> Locked hand</label>
          </div>
          {filled.length > 0 && (
            <div className="rounded-lg bg-[#12392A] border border-white/10 px-2 py-1.5 text-[11px] text-[#BCD6C6]">
              <div className="text-[#DCEBE2] font-semibold">What you built</div>
              <Breakdown groups={filled} allDiff={allDiff} />
              <div className="mt-1 text-[10px] text-[#8DB8A2]">{filled.length} group{filled.length === 1 ? '' : 's'}, {filled.reduce((n, g) => n + g.length, 0)} tiles. Shown even if the hand can't win yet.</div>
            </div>
          )}
          {hp && (
            <div className="rounded-lg bg-[#12392A] border border-white/10 px-2 py-1.5 text-[11px] text-[#BCD6C6] space-y-0.5">
              {hp.setPoints ? <div>Sets: <strong className="text-emerald-300 tabular-nums">+{hp.setPoints}</strong></div> : null}
              {[...hp.bonuses, ...extras].map((b, i) => (
                <div key={i}>{b.label}: <strong className="text-emerald-300 tabular-nums">{b.points >= 0 ? '+' : ''}{b.points}</strong></div>
              ))}
              {max > 0 && raw > max && <div>Capped at {max}</div>}
              <div className="border-t border-white/10 pt-0.5">
                Total <strong className="text-emerald-300 tabular-nums">{total}</strong> pts
                {total < scoring.minWinPoints ? <span className="text-amber-300"> · below the {scoring.minWinPoints} needed to win</span> : null}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
