import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { scoreTileGroups, classifyTriple, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import { TileGroupBuilder } from './TileGroupBuilder.tsx';
import { Breakdown } from './RankHands.tsx';


/** Best way to cut a pile of tiles into sets (triples, identical fours) and at most one pair, by the deck's own points. */
function bestSplit(keys: string[], allDiff: boolean): { groups: string[][]; left: string[] } {
  const seen = new Set<string>();
  let best: { groups: string[][]; left: string[]; score: number } | null = null;
  let evals = 0;
  const evalIt = (groups: string[][], left: string[]) => {
    const sig = groups.map((g) => [...g].sort().join(',')).sort().join('|') + '#' + left.length;
    if (seen.has(sig) || evals > 600) return;
    seen.add(sig);
    evals++;
    const total = scoreTileGroups(groups, allDiff).total;
    const score = total - left.length * 1000;
    if (!best || score > best.score) best = { groups, left, score };
  };
  let nodes = 0;
  const go = (rest: string[], groups: string[][], left: string[], pair: boolean, allowLeft: boolean) => {
    if (++nodes > 60000) return;
    if (rest.length === 0) return evalIt(groups, left);
    const [a, ...r] = rest;
    const tried = new Set<string>();
    for (let i = 0; i < r.length; i++) {
      for (let j = i + 1; j < r.length; j++) {
        const t = [a, r[i], r[j]];
        const sig = [...t].sort().join(',');
        if (tried.has(sig) || !classifyTriple(t, allDiff)) continue;
        tried.add(sig);
        go(r.filter((_x, k) => k !== i && k !== j), [...groups, t], left, pair, allowLeft);
        // identical four
        for (let k = j + 1; k < r.length; k++) {
          const q = [a, r[i], r[j], r[k]];
          if (new Set(q).size === 1) go(r.filter((_x, m) => m !== i && m !== j && m !== k), [...groups, q], left, pair, allowLeft);
        }
      }
    }
    if (!pair) {
      const i = r.indexOf(a);
      if (i >= 0) go(r.filter((_x, k) => k !== i), [...groups, [a, a]], left, true, allowLeft);
    }
    if (allowLeft) go(r, groups, [...left, a], pair, allowLeft);
  };
  go(keys, [], [], false, false);
  if (!best) go(keys, [], [], false, true);
  const b = best as { groups: string[][]; left: string[] } | null;
  return b ? { groups: b.groups, left: b.left } : { groups: [keys], left: [] };
}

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
  // A group of 5+ tiles is a whole hand: cut into its best sets and scored on its own. Smaller groups together make one hand.
  const hands = useMemo(() => {
    const out: Array<{ title: string; groups: string[][]; left: string[] }> = [];
    const small = filled.filter((g) => g.length <= 4);
    if (small.length) out.push({ title: 'Sets you built', groups: small, left: [] });
    for (const g of filled.filter((x) => x.length > 4)) {
      const sp = bestSplit(g, allDiff);
      out.push({ title: `Hand of ${g.length} tiles`, groups: sp.groups, left: sp.left });
    }
    return out;
  }, [filled, allDiff]);
  const scored = hands.map((h) => {
    const hp = scoreTileGroups(h.groups, allDiff);
    const extras: Array<{ label: string; points: number }> = [];
    if (scoring.baseWinPoints) extras.push({ label: 'Win', points: scoring.baseWinPoints });
    if (concealed && scoring.concealed) extras.push({ label: 'Fully concealed', points: scoring.concealed });
    if (selfDraw && scoring.selfDraw) extras.push({ label: 'Self-draw', points: scoring.selfDraw });
    if (locked && scoring.lockedWin) extras.push({ label: 'Locked hand', points: scoring.lockedWin });
    const raw = hp.total + extras.reduce((n, e) => n + e.points, 0);
    const max = scoring.maxPoints ?? 0;
    return { ...h, hp, extras, raw, max, total: max > 0 ? Math.min(raw, max) : raw };
  });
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
          <div className="text-[11px] text-[#8DB8A2]">Build sets, fours and pairs by hand. A group of 5 or more tiles is read as a whole hand (split into its best sets); each such group is scored as its own hand. Points use the deck's rules as they are now (types switched off don't count).</div>
          <TileGroupBuilder deck={deck} allDiff={allDiff} groups={groups} onChange={setGroups} />
          <div className="flex flex-wrap gap-3 text-[11px] text-[#DCEBE2]">
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={selfDraw} onChange={(e) => setSelfDraw(e.target.checked)} /> Self-draw</label>
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={concealed} onChange={(e) => setConcealed(e.target.checked)} /> Fully concealed</label>
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} /> Locked hand</label>
          </div>
          {scored.map((h, hi) => (
            <div key={hi} className="rounded-lg bg-[#12392A] border border-white/10 px-2 py-1.5 text-[11px] text-[#BCD6C6] space-y-0.5">
              <div className="text-[#DCEBE2] font-semibold">{scored.length > 1 || h.title !== 'Sets you built' ? `${hi + 1}. ` : ''}{h.title}</div>
              <Breakdown groups={h.groups} allDiff={allDiff} />
              {h.left.length > 0 && <div className="text-amber-300">{h.left.length} tile{h.left.length === 1 ? '' : 's'} don't fit any set, so they aren't scored.</div>}
              {h.hp.setPoints ? <div>Sets: <strong className="text-emerald-300 tabular-nums">+{h.hp.setPoints}</strong></div> : null}
              {[...h.hp.bonuses, ...h.extras].map((b, i) => (
                <div key={i}>{b.label}: <strong className="text-emerald-300 tabular-nums">{b.points >= 0 ? '+' : ''}{b.points}</strong></div>
              ))}
              {h.max > 0 && h.raw > h.max && <div>Capped at {h.max}</div>}
              <div className="border-t border-white/10 pt-0.5">
                Total <strong className="text-emerald-300 tabular-nums">{h.total}</strong> pts
                {h.total < scoring.minWinPoints ? <span className="text-amber-300"> · below the {scoring.minWinPoints} needed to win</span> : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
