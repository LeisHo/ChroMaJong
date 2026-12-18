import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { activateDeck, estimateEnumeration, type ConstructorResult } from '../../shared/mauveProbability.ts';
import { TILE_META } from '../../shared/deckConfig.ts';
import { calcKey, getCachedResult, putCachedResult } from './sketcher/resultCache.ts';
import { SketchTile } from './sketcher/SketchTile.tsx';
import { MAUVE_SCORING, SET_RULES } from '../../shared/mauveEngine.ts';
import type { DeckGameDef } from '../../shared/deckGame.ts';
import { GameRulesList } from './GameRulesList.tsx';

const KINDS = ['pure_triple', 'set_2same', 'set_1same', 'set_0same'] as const;

function Row({ name, pts }: { name: string; pts?: number }) {
  return (
    <div className="flex justify-between gap-3 text-xs text-[#D0E4D8]">
      <span>{name}</span>
      {pts !== undefined && <span className="text-[#C48A3F] tabular-nums font-mono">+{pts}</span>}
    </div>
  );
}

type Study = NonNullable<DeckGameDef['studies']>[number];
const AUTO_LIMIT = 400_000;

/** Examples of each set type and hand type of a deck: from the saved results, else counted one by one in a worker. */
function useStudyResults(deck: DeckGameDef | null): Record<string, ConstructorResult | undefined> {
  const [out, setOut] = useState<Record<string, ConstructorResult | undefined>>({});
  const workerRef = useRef<Worker | null>(null);
  useEffect(() => {
    setOut({});
    if (!deck?.studies) return;
    activateDeck(deck.cfg, deck.scoring);
    const todo: Array<{ study: Study; key: string }> = [];
    const initial: Record<string, ConstructorResult | undefined> = {};
    for (const st of deck.studies) {
      if (st.off) continue;
      const key = calcKey(st.spec, deck.deck, deck.allDiff, deck.dealSize, deck.cfg, deck.scoring);
      const hit = getCachedResult(key);
      if (hit) initial[st.id] = hit.result;
      else if (estimateEnumeration(st.spec, deck.deck) <= AUTO_LIMIT) todo.push({ study: st, key });
    }
    setOut(initial);
    if (!todo.length) return;
    const w = new Worker(new URL('./sketcher/constructorWorker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    let i = 0;
    const next = () => {
      if (i >= todo.length) {
        w.terminate();
        return;
      }
      const t = todo[i];
      w.postMessage({ jobId: i, spec: t.study.spec, deck: deck.deck, allDiff: deck.allDiff, dealSize: deck.dealSize, balance: {}, config: deck.cfg, scoring: deck.scoring });
    };
    w.onmessage = (e) => {
      const t = todo[i];
      if (e.data.result) {
        putCachedResult(t.key, e.data.result, '');
        setOut((o) => ({ ...o, [t.study.id]: e.data.result as ConstructorResult }));
      }
      if (e.data.result || e.data.error) {
        i++;
        next();
      }
    };
    next();
    return () => w.terminate();
  }, [deck]);
  return out;
}

const groupBox = (g: string[], gi: number, size: 'dict' | 'sm') => (
  <div key={gi} data-tgroup className="flex gap-0.5 p-0.5 rounded-md bg-[#12392A] border border-white/10">
    {g.map((k, ti) => (
      <SketchTile key={ti} tile={TILE_META[k]} size={size} />
    ))}
  </div>
);

function HandExample({ res }: { res?: ConstructorResult }) {
  const [n, setN] = useState(0);
  const list = useMemo(() => {
    if (!res) return [];
    const all = [...(res.diverseExample ? [res.diverseExample] : []), ...(res.examples ?? [])] as string[][][];
    return all;
  }, [res]);
  if (!list.length) return <div className="text-[11px] text-[#8DB8A2]">{res ? 'No example' : 'Finding an example...'}</div>;
  return (
    <div className={`flex flex-wrap gap-1 ${list.length > 1 ? 'cursor-pointer' : ''}`} onClick={() => setN((x) => x + 1)} title={list.length > 1 ? 'Click for another example' : undefined}>
      {list[n % list.length].map((g, gi) => groupBox(g, gi, 'dict'))}
    </div>
  );
}

function SetExamples({ res }: { res?: ConstructorResult }) {
  const sets = useMemo(() => {
    if (!res) return [] as string[][];
    const all = [...(res.diverseExample ? [res.diverseExample] : []), ...(res.examples ?? [])] as string[][][];
    const seen = new Set<string>();
    const out: string[][] = [];
    for (const ex of all) for (const g of ex) {
      const id = g.join(',');
      if (!seen.has(id)) {
        seen.add(id);
        out.push(g);
      }
    }
    return out.slice(0, 3);
  }, [res]);
  if (!sets.length) return <div className="text-[11px] text-[#8DB8A2]">{res ? 'No example' : 'Finding examples...'}</div>;
  return <div className="flex flex-wrap gap-1.5">{sets.map((g, i) => groupBox(g, i, 'sm'))}</div>;
}

/** Set types and hand types of the selected deck (or the built-in game) with their points. */
/** place: where the list sits (its tiles are sized by the dev panel's Sizes slider for that place). */
export function DeckRulesList({ deck, place = 'deckPanel' }: { deck: DeckGameDef | null; allDifferentCountsPoints?: boolean; place?: 'deckPanel' | 'howTo' }) {
  const S = deck?.scoring;
  const results = useStudyResults(deck);
  const studies = (deck?.studies ?? []).filter((x) => !x.off);
  const setTypes = studies.filter((x) => x.kind === 'set');
  const handTypes = studies.filter((x) => (x.kind ?? 'hand') === 'hand');
  const sets = S ? S.customSetRules.filter((r) => r.points) : [];
  const hands = S ? (S.customHandRules ?? []).filter((r) => r.points) : [];
  const hasStudies = studies.length > 0;
  return (
    <div data-tileplace={place} className="mt-6 pt-5 border-t border-white/10 space-y-5">
      <div className="space-y-2">
        <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Set types</div>
        {deck ? (
          hasStudies ? (
            setTypes.map((st) => (
              <div key={st.id} className="space-y-1">
                <Row name={st.name || 'Set'} pts={st.points ?? 0} />
                <SetExamples res={results[st.id]} />
              </div>
            ))
          ) : (
            <>
              {KINDS.filter((k) => (S?.setBasePoints[k] ?? 0) > 0).map((k) => (
                <Row key={k} name={SET_RULES[k].label} pts={S?.setBasePoints[k]} />
              ))}
              {sets.map((r) => (
                <Row key={r.id} name={r.name || 'Set'} pts={r.points} />
              ))}
            </>
          )
        ) : (
          KINDS.filter((k) => k !== 'set_0same').map((k) => <Row key={k} name={SET_RULES[k].label} />)
        )}
      </div>
      <div className="space-y-2">
        <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Hand types</div>
        {deck ? (
          hasStudies ? (
            handTypes.map((st) => (
              <div key={st.id} className="space-y-1">
                <Row name={st.name || 'Hand'} pts={st.points ?? 0} />
                <HandExample res={results[st.id]} />
              </div>
            ))
          ) : hands.length ? (
            hands.map((r) => <Row key={r.id} name={r.name || 'Hand'} pts={r.points} />)
          ) : (
            <Row name="None" />
          )
        ) : (
          <Row name="Built-in hand bonuses" />
        )}
      </div>
      <div className="space-y-1.5">
        <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Bonuses</div>
        <Row name="Concealed" pts={S?.concealed ?? MAUVE_SCORING.concealed} />
        <Row name="Self-draw" pts={S?.selfDraw ?? MAUVE_SCORING.selfDraw} />
        <Row name="Locked win" pts={S?.lockedWin ?? MAUVE_SCORING.lockedWin} />
      </div>
    </div>
  );
}

/** "How to play" panel opened from the startup page. */
export function HowToPlayModal({ open, onClose, deck }: { open: boolean; onClose: () => void; deck: DeckGameDef | null }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div data-tileplace="howTo" className="w-full max-w-2xl rounded-2xl bg-[#0C2A1D] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h1 className="text-2xl font-bold text-[#F5F0E1]">How to play</h1>
          <button type="button" onClick={onClose} aria-label="Close" className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#BCD6C6] hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-5 text-sm text-[#DCEBE2] max-h-[78vh] overflow-y-auto leading-relaxed">
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Goal</h3>
            <p className="text-[#BCD6C6]">Build a full hand of sets (and a pair, if the deck uses one) and reach the minimum points. Each turn you draw a tile, then discard one.</p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Sets</h3>
            <p className="text-[#BCD6C6]">A set of 3 tiles: for each property, all three tiles are the same or all different. Three identical tiles are a Pure Triple. Other sets depend on how many properties match.</p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Claiming</h3>
            <p className="text-[#BCD6C6]">When someone discards, you may claim it to finish a set. Claim rules are in the list below.</p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Rules</h3>
            <GameRulesList className="text-xs" />
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Scoring{deck ? `: ${deck.name}` : ''}</h3>
            <DeckRulesList deck={deck} place="howTo" />
          </div>
        </div>
      </div>
    </div>
  );
}
