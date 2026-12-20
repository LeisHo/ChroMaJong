import { useMemo, useState } from 'react';
import { ChevronDown, ArrowUp, ArrowDown } from 'lucide-react';
import { scoreTileGroups, TYPES, TYPE_INDEX, PROPS, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { DeckConfig } from '../../../shared/deckConfig.ts';
import { TILE_META, PROP_NAME } from '../../../shared/deckConfig.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import { SketchTile } from './SketchTile.tsx';
import { calcKey, getCachedResult } from './resultCache.ts';
import type { ConstructorStudy } from './sketcherStore.ts';

const KEY = 'chromajong.rankhands.v1';
const BATCH = 10;

interface RankedHand {
  id: string;
  batch: number;
  groups: string[][];
  /** Which hand type this hand was drawn from, and the deck's own score for it (hidden unless asked for). */
  type: string;
  deckPoints: number;
  typeOdds?: number;
  /** The points the player thinks this hand should be worth. */
  myPoints?: number;
}
interface Saved {
  hands: RankedHand[];
  batch: number;
}

const load = (): Saved => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (v && Array.isArray(v.hands)) return v;
  } catch { /* fresh */ }
  return { hands: [], batch: 0 };
};


/** "Exclusive Set", "1 Property (Shape)", "Triple", "Quad", "Pair" for one group of tiles. */
export function groupName(keys: string[]): string {
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((i) => i === undefined)) return 'Group';
  const sp = ix.some((i) => TYPES[i].special);
  const ident = new Set(keys).size === 1;
  if (keys.length === 2) return ident ? (sp ? 'Special pair' : 'Pair') : 'Group';
  if (keys.length === 4) return ident ? (sp ? 'Special quad' : 'Quad') : 'Four';
  if (keys.length !== 3) return `${keys.length} tiles`;
  if (ident) return sp ? 'Special triple' : 'Triple';
  if (sp) return 'Specials';
  const shared = PROPS.filter((p) => new Set(ix.map((i) => TYPES[i].props[p])).size === 1);
  if (shared.length === 0) return 'Exclusive Set';
  return `${shared.length} Propert${shared.length === 1 ? 'y' : 'ies'} (${shared.map((p) => PROP_NAME[p] ?? p).join(', ')})`;
}

const handKey = (g: string[][]) => g.map((x) => [...x].sort().join(',')).sort().join('|');

export function Breakdown({ groups, allDiff, hideSets }: { groups: string[][]; allDiff: boolean; hideSets?: boolean }) {
  const r = useMemo(() => scoreTileGroups(groups.filter((g) => g.length), allDiff), [groups, allDiff]);
  const paid = new Set(r.paidTypes ?? []);
  const matched = r.matchedTypes ?? [];
  const pays = matched.filter((m) => m.id && paid.has(m.id));
  const rest = matched.filter((m) => !(m.id && paid.has(m.id)));
  return (
    <div className="mt-1 text-[10px] leading-snug text-[#8DB8A2]">
      {!hideSets && (
        <>
          <span className="text-[#BCD6C6]">{groups.map((g) => groupName(g)).join(' · ')}</span>
          <br />
        </>
      )}
      <span>Hand type: </span>
      {pays.length ? pays.map((m, i) => <span key={i} className="text-emerald-300">{i ? ', ' : ''}{m.name} +{m.points}</span>) : <span>none</span>}
      {rest.length > 0 && <span> · also fits: {rest.map((m) => m.name).join(', ')}</span>}
    </div>
  );
}

/** Section 6: rank hands drawn from your hand types by how much you think they should be worth. The order is saved with the deck's saves. */
export function RankHands({
  deck,
  scoring,
  config,
  allDiff,
  dealSize,
  studies,
  collapsed,
  onToggleCollapsed,
}: {
  deck: DeckSpec;
  scoring: DeckScoring;
  config: DeckConfig;
  allDiff: boolean;
  dealSize: number;
  studies: ConstructorStudy[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const [saved, setSaved] = useState<Saved>(load);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [showBreak, setShowBreak] = useState(true);
  const write = (s: Saved) => {
    setSaved(s);
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
  };

  // Every hand type that is on and has been calculated gives its examples.
  const pool = useMemo(() => {
    const out: Array<{ type: string; odds?: number; groups: string[][] }> = [];
    for (const st of studies) {
      if (st.off || (st.kind ?? 'hand') !== 'hand') continue;
      const hit = getCachedResult(calcKey(st.spec, deck, allDiff, dealSize, config, scoring));
      const r = hit?.result;
      if (!r) continue;
      const all = [...(r.diverseExample ? [r.diverseExample] : []), ...(r.examples ?? [])] as string[][][];
      for (const g of all) if (g.length) out.push({ type: st.name, odds: r.p, groups: g });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studies, deck, allDiff, dealSize, config, scoring, saved.hands.length]);

  const draw = (n: number, taken: Set<string>): RankedHand[] => {
    const byType = new Map<string, typeof pool>();
    for (const x of pool) byType.set(x.type, [...(byType.get(x.type) ?? []), x]);
    const out: RankedHand[] = [];
    const types = [...byType.keys()];
    let guard = 0;
    while (out.length < n && types.length && guard++ < 2000) {
      const t = types[Math.floor(Math.random() * types.length)];
      const list = byType.get(t)!.filter((x) => !taken.has(handKey(x.groups)));
      if (!list.length) {
        types.splice(types.indexOf(t), 1);
        continue;
      }
      const pick = list[Math.floor(Math.random() * list.length)];
      taken.add(handKey(pick.groups));
      out.push({ id: `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`, batch: 0, groups: pick.groups, type: pick.type, typeOdds: pick.odds, deckPoints: scoreTileGroups(pick.groups.filter((g) => g.length), allDiff).total });
    }
    return out;
  };

  const addHands = () => {
    const fresh = draw(BATCH, new Set(saved.hands.map((h) => handKey(h.groups))));
    if (!fresh.length) {
      setNote(pool.length ? 'No new hands left to show.' : 'No hands yet: calculate your hand types in section 3 first (Recalculate uncalculated).');
      return;
    }
    setNote(fresh.length < BATCH ? `Only ${fresh.length} new hands were available.` : '');
    const batch = saved.batch + 1;
    write({ batch, hands: [...saved.hands, ...fresh.map((h) => ({ ...h, batch }))] });
  };

  // New random hands in place of the latest batch, in the same spots.
  const randomizeLatest = () => {
    const last = saved.batch;
    const mine = saved.hands.filter((h) => h.batch === last);
    if (!mine.length) return;
    const taken = new Set(saved.hands.filter((h) => h.batch !== last).map((h) => handKey(h.groups)));
    const fresh = draw(mine.length, taken);
    if (!fresh.length) {
      setNote('No other hands to swap in.');
      return;
    }
    setNote('');
    let k = 0;
    write({ ...saved, hands: saved.hands.map((h) => (h.batch === last && k < fresh.length ? { ...fresh[k++], batch: last } : h)) });
  };

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= saved.hands.length) return;
    const hands = [...saved.hands];
    const [m] = hands.splice(from, 1);
    hands.splice(to, 0, m);
    write({ ...saved, hands });
  };

  return (
    <section className="rounded-2xl bg-[#0C2A1D] border border-white/10 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onToggleCollapsed} className="p-1 rounded hover:bg-white/10" aria-expanded={!collapsed} aria-label="Collapse or expand this section">
          <ChevronDown className={`w-4 h-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
        <h2 className="font-semibold text-sm mr-2">6 · Rank hands</h2>
        {!collapsed && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1 text-[11px] text-[#DCEBE2]"><input type="checkbox" checked={showBreak} onChange={(e) => setShowBreak(e.target.checked)} /> Show breakdown</label>
            <button type="button" onClick={randomizeLatest} disabled={saved.hands.length === 0} title="Swap the hands added last for new random ones" className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30 disabled:opacity-40">Randomize</button>
            <button type="button" onClick={addHands} className="px-3 py-1.5 rounded-lg text-xs bg-[#C48A3F] text-[#1C1C1C] font-bold">Add hands</button>
            <button type="button" onClick={() => { if (saved.hands.length === 0 || window.confirm('Clear all hands and your order?')) write({ hands: [], batch: 0 }); }} className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30">Clear</button>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="mt-3 space-y-2">
          <div className="text-[11px] text-[#8DB8A2]">Drag hands (or use the arrows) so the hands worth the most are at the top, and type the points each should be worth. Add hands for more. Your order and points are saved.</div>
          {note && <div className="text-[11px] text-[#C48A3F]">{note}</div>}
          {saved.hands.length === 0 && <div className="text-[11px] text-[#8DB8A2]">Press Add hands to get {BATCH}.</div>}
          <div className="space-y-1.5">
            {saved.hands.map((h, i) => (
              <div
                key={h.id}
                draggable
                onDragStart={() => setDragFrom(i)}
                onDragOver={(e) => { e.preventDefault(); setDragOver(i); }}
                onDrop={() => { if (dragFrom !== null) move(dragFrom, i); setDragFrom(null); setDragOver(null); }}
                onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
                className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 bg-[#12392A] cursor-grab active:cursor-grabbing ${dragOver === i && dragFrom !== null && dragFrom !== i ? 'border-[#C48A3F]' : 'border-white/10'} ${dragFrom === i ? 'opacity-50' : ''} ${h.batch === saved.batch ? '' : ''}`}
              >
                <div className="flex-1 min-w-0">
                  <div style={{ zoom: 0.5 }} className="flex flex-wrap gap-1.5">
                    {h.groups.map((g, gi) => (
                      <div key={gi} className="flex gap-0.5 p-0.5 rounded-md bg-[#0C2A1D] border border-white/10">
                        {g.map((k, ti) => (
                          <SketchTile key={ti} tile={TILE_META[k]} size="md" />
                        ))}
                      </div>
                    ))}
                  </div>
                  {showBreak && <Breakdown groups={h.groups} allDiff={allDiff} />}
                </div>
                <input
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  placeholder="pts"
                  value={h.myPoints ?? ''}
                  draggable={false}
                  onChange={(e) => {
                    const t = e.target.value;
                    const n = t === '' ? undefined : Math.max(0, Math.round(Number(t)));
                    write({ ...saved, hands: saved.hands.map((x) => (x.id === h.id ? { ...x, myPoints: n !== undefined && Number.isFinite(n) ? n : undefined } : x)) });
                  }}
                  title="How many points this hand should be worth"
                  className="w-16 px-1.5 py-1 rounded-lg bg-[#0C2A1D] border border-white/15 text-xs text-center tabular-nums text-[#F5F0E1] placeholder:text-[#6F9A86]"
                />
                <div className="flex flex-col">
                  <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} className="p-0.5 rounded hover:bg-white/10 disabled:opacity-30" aria-label="Move up"><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => move(i, i + 1)} disabled={i === saved.hands.length - 1} className="p-0.5 rounded hover:bg-white/10 disabled:opacity-30" aria-label="Move down"><ArrowDown className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
