import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { activateDeck, classifyTriple, copiesOf, groupMatchesSlot, makeGroup, slotSize, type SlotRule, estimateEnumeration, scoreTileGroups, type ConstructorResult, type HandRule } from '../../shared/mauveProbability.ts';
import { TILE_META, TYPES, TYPE_INDEX, PROPS, PROP_NAME, FILL_LABEL } from '../../shared/deckConfig.ts';
import { calcKey, getCachedResult, putCachedResult } from './sketcher/resultCache.ts';
import { SketchTile } from './sketcher/SketchTile.tsx';
import { MAUVE_SCORING, SET_RULES } from '../../shared/mauveEngine.ts';
import type { DeckGameDef } from '../../shared/deckGame.ts';
import { GameRulesList } from './GameRulesList.tsx';
import { TileDeckSection, TileTypesBlock } from './TileDeck.tsx';
import { Blk } from './Blocks.tsx';
import { useDevValues } from '../devpanel/devSettings.ts';
import { setPanelLayout, usePanelLayout } from '../devpanel/panelLayout.ts';

const KINDS = ['pure_triple', 'set_2same', 'set_1same', 'set_0same'] as const;

/** Display names: a Pure Triple (special or not) is just a Triple. Saved decks may still carry the old names. */
export const dispName = (n: string): string => n.replace(/special pure triples?/gi, (m) => (/s$/i.test(m) ? 'Triples' : 'Triple')).replace(/pure triple/gi, (m) => (m[0] === 'P' ? 'Triple' : 'triple'));
const capFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

function Row({ name: rawName, pts, upper, desc, hideZero }: { name: string; pts?: number; upper?: boolean; desc?: string; hideZero?: boolean }) {
  const name = dispName(rawName);
  return (
    <div className="flex justify-between gap-3 text-xs text-[#D0E4D8]">
      <span className={upper ? 'uppercase' : undefined}>{name}</span>
      {desc && <span className="flex-1 min-w-0 text-[11px] text-[#BCD6C6] leading-snug">{desc}</span>}
      {pts !== undefined && !(hideZero && pts === 0) && <span className="text-[#C48A3F] tabular-nums font-mono font-bold">+{pts}</span>}
    </div>
  );
}

type Study = NonNullable<DeckGameDef['studies']>[number];
const AUTO_LIMIT = 400_000;

/** Examples of each set type and hand type of a deck: from the saved results, else counted one by one in a worker. */
export function useStudyResults(deck: DeckGameDef | null): Record<string, ConstructorResult | undefined> {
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
      w.postMessage({ jobId: i, spec: t.study.spec, deck: deck.deck, allDiff: deck.allDiff, dealSize: deck.dealSize, balance: {}, studyId: t.study.id, config: deck.cfg, scoring: deck.scoring });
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
  <div key={gi} data-tgroupb className="flex gap-0.5 p-0.5 rounded-md bg-[#12392A] border border-white/10">
    {g.map((k, ti) => (
      <SketchTile key={ti} tile={TILE_META[k]} size={size} />
    ))}
  </div>
);

/** Hands typed in by hand in the sketcher (Add example), kept when every tile is in the deck. They come first in the example lists. */
const validManual = (manual?: string[][][]): string[][][] => (manual ?? []).filter((h) => h.length > 0 && h.every((g) => g.length > 0 && g.every((k) => TYPE_INDEX[k] !== undefined)));

function HandExample({ res, manual }: { res?: ConstructorResult; manual?: string[][][] }) {
  const [n, setN] = useState(0);
  const list = useMemo(() => {
    const mine = validManual(manual);
    if (!res) return mine;
    const all = [...mine, ...(res.diverseExample ? [res.diverseExample] : []), ...(res.examples ?? [])] as string[][][];
    return all;
  }, [res, manual]);
  if (!list.length) return <div className="text-[11px] text-[#8DB8A2]">{res ? 'No example' : 'Finding an example...'}</div>;
  return (
    <div className={`flex flex-wrap gap-1 ${list.length > 1 ? 'cursor-pointer' : ''}`} onClick={() => setN((x) => x + 1)} title={list.length > 1 ? 'Click for another example' : undefined}>
      {list[n % list.length].map((g, gi) => groupBox(g, gi, 'dict'))}
    </div>
  );
}

/** Plain wording for a set type from its rule, when its description is empty: "Color and Shape Match". */
export function describeSetType(slot?: { kinds?: string[]; props?: Record<string, { rel: string }> }): string {
  if (!slot) return '';
  const kinds = slot.kinds ?? [];
  if (kinds.length === 1 && kinds[0] === 'pure_triple') return '';
  const name = (p: string) => PROP_NAME[p as keyof typeof PROP_NAME] ?? p;
  const same = Object.keys(slot.props ?? {}).filter((p) => slot.props![p].rel === 'same').map(name);
  const diff = Object.keys(slot.props ?? {}).filter((p) => slot.props![p].rel === 'diff').map(name);
  const join = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]);
  if (same.length) return `${join(same)} Match`;
  if (diff.length && diff.length >= PROPS.length) return 'All Properties Different';
  const m = kinds.length === 1 ? /^set_(\d)same$/.exec(kinds[0]) : null;
  if (m) return Number(m[1]) === 0 ? 'All Properties Different' : `${m[1]} Propert${m[1] === '1' ? 'y Matches' : 'ies Match'}`;
  return '';
}

const PER_PAGE = 3;
const WANT_EXAMPLES = 30;

/** Examples of a set type: at least 30 when the deck has them, found straight from the rule. Click to see the next ones. */
function SetExamples({ res, manual, slot, deck }: { res?: ConstructorResult; manual?: string[][][]; slot?: SlotRule; deck: DeckGameDef | null }) {
  const [page, setPage] = useState(0);
  const sets = useMemo(() => {
    const mine = validManual(manual);
    const seen = new Set<string>();
    const out: string[][] = [];
    const add = (g: string[]) => {
      const id = [...g].sort().join(',');
      if (seen.has(id)) return;
      seen.add(id);
      out.push(g);
    };
    for (const ex of mine) for (const g of ex) add(g);
    // Found by rule: every group of the right size that fits (limited), spread out through the list.
    if (slot && deck) {
      activateDeck(deck.cfg, deck.scoring);
      const size = slotSize(slot);
      if (size >= 3 && size <= 4) {
        const n = TYPES.length;
        const copies = TYPES.map((_, i) => copiesOf(i, deck.deck));
        const found: string[][] = [];
        const cur: number[] = [];
        const rec = (start: number) => {
          if (found.length >= 4000) return;
          if (cur.length === size) {
            if (groupMatchesSlot(makeGroup(cur), slot)) found.push(cur.map((i) => TYPES[i].key));
            return;
          }
          for (let i = start; i < n; i++) {
            if (cur.filter((x) => x === i).length >= copies[i]) continue;
            if (slot.specials === 'only' && !TYPES[i].special) continue;
            if (slot.specials === 'exclude' && TYPES[i].special) continue;
            cur.push(i);
            rec(i);
            cur.pop();
          }
        };
        rec(0);
        // Fallback for 4-tile rules: identical fours the deck has copies of (a quad), when the search found none.
        if (!found.length && size === 4) for (let i = 0; i < n; i++) if (copies[i] >= 4 && groupMatchesSlot(makeGroup([i, i, i, i]), slot)) found.push([TYPES[i].key, TYPES[i].key, TYPES[i].key, TYPES[i].key]);
        // Deterministic spread: take evenly spaced groups so the examples differ.
        const step = Math.max(1, Math.floor(found.length / Math.max(WANT_EXAMPLES, 1)));
        for (let i = 0; i < found.length && out.length < Math.max(WANT_EXAMPLES, mine.length); i += step) add(found[i]);
        for (let i = 1; i < found.length && out.length < WANT_EXAMPLES; i++) add(found[i]);
      }
    }
    for (const ex of [...(res?.diverseExample ? [res.diverseExample] : []), ...(res?.examples ?? [])] as string[][][]) for (const g of ex) add(g);
    return out;
  }, [res, manual, slot, deck]);
  if (!sets.length) return <div className="text-[11px] text-[#8DB8A2]">{res ? 'No example' : 'Finding examples...'}</div>;
  const pages = Math.max(1, Math.ceil(sets.length / PER_PAGE));
  const p = page % pages;
  const shown = sets.slice(p * PER_PAGE, p * PER_PAGE + PER_PAGE);
  return (
    <div className={`space-y-1.5 ${pages > 1 ? 'cursor-pointer' : ''}`} onClick={() => setPage((x) => x + 1)} title={pages > 1 ? `Click for other examples (${sets.length} in all)` : undefined}>
      {shown.map((g, i) => {
        const cap = g.length >= 3 ? matchCaption(g) : '';
        return (
          <div key={i} className="flex flex-wrap items-center gap-2">
            {groupBox(g, i, 'sm')}
            {cap && <div className="text-[13px] text-[#BCD6C6] leading-snug flex-1 min-w-[160px] self-center">{cap}</div>}
          </div>
        );
      })}
    </div>
  );
}

/** "2 of the 3 properties match. This set is all red and filled." for a set that shares some (not all) properties. */
function matchCaption(keys: string[]): string {
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((i) => i === undefined)) return '';
  if (new Set(keys).size === 1) return '';
  if (ix.some((i) => TYPES[i].special)) return '';
  const shared = PROPS.filter((p) => new Set(ix.map((i) => TYPES[i].props[p])).size === 1);
  if (shared.length === 0) return '';
  if (shared.length >= PROPS.length) return '';
  const val = (p: (typeof PROPS)[number]): string => String(TYPES[ix[0]].props[p]);
  const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
  const parts: string[] = [];
  if (shared.includes('color')) parts.push(cap(val('color')));
  if (shared.includes('count')) parts.push(val('count'));
  if (shared.includes('fill')) parts.push(FILL_LABEL[val('fill')] ?? cap(val('fill')));
  if (shared.includes('shape')) {
    const sh = val('shape');
    const n = sh.startsWith('line') ? 'Line' : sh === 'circle_small' ? 'Point' : sh === 'square_large' ? 'Square' : cap(sh);
    parts.push(n.endsWith('s') ? n : `${n}s`);
    return parts.length > 1 ? parts.join(' ') : `All ${parts[0]}`;
  }
  return `All ${parts.join(' ')}`;
}

type StudyResults = Record<string, ConstructorResult | undefined>;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** A whole winning hand of the deck, its groups bracketed and named, with what it is worth. Click for another example. */
export function ExampleHand({ deck, results, breakdown = true, plainLabels = false, blk = false }: { deck: DeckGameDef | null; results: StudyResults; breakdown?: boolean; plainLabels?: boolean; blk?: boolean }) {
  const [n, setN] = useState(0);
  const hands = useMemo(() => {
    if (!deck?.studies) return [] as Array<{ groups: string[][]; from: string }>;
    const out: Array<{ groups: string[][]; from: string }> = [];
    const seen = new Set<string>();
    const lists = deck.studies
      .filter((x) => !x.off && (x.kind ?? 'hand') === 'hand')
      .map((st) => {
        const r = results[st.id];
        const all = r ? ([...(r.diverseExample ? [r.diverseExample] : []), ...(r.examples ?? [])] as string[][][]) : [];
        return all.filter((g) => g.reduce((a, x) => a + x.length, 0) === deck.dealSize).map((groups) => ({ groups, from: st.name }));
      });
    // One from each hand type first, then the rest.
    for (let i = 0; lists.some((l) => i < l.length); i++)
      for (const l of lists) {
        const h = l[i];
        if (!h) continue;
        const id = JSON.stringify(h.groups);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(h);
      }
    return out;
  }, [deck, results]);
  if (!deck) return null;
  const cur = hands.length ? hands[n % hands.length] : null;
  if (!cur) return <div className="text-[11px] text-[#8DB8A2]">Finding an example hand...</div>;
  activateDeck(deck.cfg, deck.scoring);
  const groups = cur.groups;
  const label = (g: string[]): string => {
    if (g.length === 2) return 'Pair';
    if (plainLabels) return `${g.length} Tiles`;
    if (g.length === 4) return 'Quad';
    if (g.length !== 3) return `${g.length}-tile set`;
    const c = classifyTriple(g, deck.allDiff);
    if (!c) return 'Set';
    if (c.kind === 'pure_triple') return 'Triple';
    if (c.kind === 'set_0same') return 'All Properties Different';
    const ix = g.map((k) => TYPE_INDEX[k]);
    if (ix.some((i) => i === undefined || TYPES[i].special)) return capFirst(dispName(c.label));
    const shared = PROPS.filter((p) => new Set(ix.map((i) => TYPES[i].props[p])).size === 1).map((p) => PROP_NAME[p] ?? p);
    if (c.kind !== ('set_1same' as typeof c.kind) && c.kind !== ('set_2same' as typeof c.kind)) return capFirst(dispName(c.label));
    return `${shared.length} Property: ${shared.join(' / ')}`;
  };
  // "Whole Hand is 2 shapes and 2 colors": what the whole hand shares, for hand types with whole-hand property conditions.
  const wholeNote = (name: string): string => {
    const rule = (deck.scoring.customHandRules ?? []).find((r) => (r.name || 'Hand rule') === name);
    if (!rule?.hand) return '';
    const parts: string[] = [];
    for (const p of PROPS) {
      const mode = rule.hand.props[p] ?? 'any';
      if (mode === 'any') continue;
      const vals = new Set(groups.flat().map((k) => TYPE_INDEX[k]).filter((i) => i !== undefined && !TYPES[i].special && TYPES[i].props[p] !== undefined).map((i) => TYPES[i].props[p]));
      if (vals.size === 0 || vals.size > 2) continue;
      parts.push(`${vals.size} ${(PROP_NAME[p] ?? p).toLowerCase()}${vals.size === 1 ? '' : 's'}`);
    }
    return parts.length ? `Whole Hand is ${parts.join(' and ')}` : '';
  };
  const sizes = new Map<number, number>();
  for (const g of groups) sizes.set(g.length, (sizes.get(g.length) ?? 0) + 1);
  const parts = [...sizes.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([size, count]) =>
      size === 2 ? plural(count, 'a single matching pair', `${count} matching pairs`) : `${count} ${plural(count, 'set', 'sets')} of ${size} tiles`
    );
  const hp = scoreTileGroups(groups, deck.allDiff);
  const cap = deck.scoring.maxPoints ?? 0;
  const total = cap > 0 ? Math.min(hp.total, cap) : hp.total;
  return (
    <div className={blk ? 'contents' : 'space-y-2'}>
      <Blk id="deck.hand-text" home="deck" off={!blk}>
      <p className="text-sm text-[#DCEBE2]">
        Build a hand of {deck.dealSize} tiles: {parts.join(' and ')}.
      </p>
      </Blk>
      <Blk id="deck.hand" home="deck" off={!blk}>
      <div className={`flex flex-wrap items-start gap-x-2 gap-y-2 ${hands.length > 1 ? 'cursor-pointer' : ''}`} onClick={() => setN((x) => x + 1)} title={hands.length > 1 ? 'Click for another example hand' : undefined}>
        {groups.map((g, gi) => (
          <div key={gi} className="flex flex-col items-center">
            <div data-tgroup className="flex gap-0.5">
              {g.map((k, ti) => (
                <SketchTile key={ti} tile={TILE_META[k]} size="dict" />
              ))}
            </div>
            <div className="w-full h-2 mt-0.5 border-x-2 border-b-2 border-[#C48A3F]/80 rounded-b-md" />
            <div className="text-xs text-[#8DB8A2] text-center leading-tight mt-0.5">{label(g)}</div>
          </div>
        ))}
      </div>
      </Blk>
      {breakdown && (
      <Blk id="deck.hand-points" home="deck" off={!blk}>
      <div className="rounded-lg bg-[#0C2A1D] border border-white/10 px-2.5 py-1.5 text-[11px] text-[#BCD6C6] space-y-0.5">
        <div className="text-xs text-[#F5F0E1]">
          This hand is worth <strong className="text-emerald-300 tabular-nums">{total}</strong> <strong>{plural(total, 'point', 'points')}</strong>
        </div>
        {hp.bonuses.map((b, i) => (
          <div key={i} className="flex justify-between gap-3">
            <span>{b.label}{wholeNote(b.label) ? ` (${wholeNote(b.label)})` : ''}</span>
            <span className="text-emerald-300 tabular-nums font-bold">
              {b.points >= 0 ? '+' : ''}
              {b.points}
            </span>
          </div>
        ))}
      </div>
      </Blk>
      )}
    </div>
  );
}

/** Set types and hand types of the selected deck (or the built-in game) with their points. */
/** place: where the list sits (its tiles are sized by the dev panel's Sizes slider for that place). */
export function DeckRulesList({ deck, place = 'deckPanel', results: given }: { deck: DeckGameDef | null; allDifferentCountsPoints?: boolean; place?: 'deckPanel' | 'howTo'; results?: StudyResults }) {
  const S = deck?.scoring;
  const own = useStudyResults(given ? null : deck);
  const results = given ?? own;
  const studies = (deck?.studies ?? []).filter((x) => !x.off);
  const byPts = <T extends { points?: number }>(a: T[]): T[] => [...a].sort((x, y) => (x.points ?? 0) - (y.points ?? 0));
  const isExcl = (x: { spec?: { slots?: Array<{ kinds?: string[] }> } }) => (x.spec?.slots?.[0]?.kinds ?? []).length === 1 && x.spec!.slots![0].kinds![0] === 'set_0same';
  const setTypes = byPts(studies.filter((x) => x.kind === 'set')).sort((a, b) => Number(isExcl(b)) - Number(isExcl(a)));
  const handTypes = byPts(studies.filter((x) => (x.kind ?? 'hand') === 'hand'));
  const sets = S ? S.customSetRules.filter((r) => r.points) : [];
  const hands = S ? (S.customHandRules ?? []).filter((r) => r.points) : [];
  const hasStudies = studies.length > 0;
  const missingExclusive = !setTypes.some((st) => (st.spec?.slots?.[0]?.kinds ?? []).includes('set_0same' as never));
  const exclusivePts = S?.setBasePoints.set_0same ?? 0;
  const exclusiveRow = <Row name="Exclusive Set" pts={exclusivePts} hideZero upper desc="All Properties Different" />;
  // On the startup page every piece below is a movable object (dev panel sizing mode); elsewhere it is drawn in place.
  const panelMode = place === 'deckPanel';
  const B = (id: string, node: React.ReactNode): React.ReactNode => (panelMode ? <Blk key={id} id={id} home="deck">{node}</Blk> : node);
  return (
    <div data-tileplace={place} className={panelMode ? 'contents' : 'mt-6 pt-5 border-t border-white/10 space-y-5'}>
      {place === 'deckPanel' && <ExampleHand deck={deck} results={results} breakdown={false} plainLabels blk />}
      {place === 'deckPanel' && <Blk id="deck.tiletypes" home="deck"><TileTypesBlock deck={deck} /></Blk>}
      <div className={panelMode ? 'contents' : 'space-y-2'}>
        {B('deck.settypes-h', <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Set types</div>)}
        {deck ? (
          hasStudies ? (
            <>
              {missingExclusive && exclusiveRow}
              {setTypes.map((st) => {
                const only0 = (st.spec?.slots?.[0]?.kinds ?? []).length === 1 && st.spec.slots[0].kinds[0] === 'set_0same';
                return B(`deck.set.${st.id}`, (
                  <div key={st.id} className="space-y-1">
                    <Row name={only0 ? 'Exclusive Set' : st.name || 'Set'} pts={st.points ?? 0} hideZero upper desc={/identical/i.test(st.description ?? '') ? describeSetType(st.spec?.slots?.[0]) : st.description?.trim() || describeSetType(st.spec?.slots?.[0])} />
                    <SetExamples res={results[st.id]} manual={st.manual} slot={st.spec?.slots?.[0]} deck={deck} />
                  </div>
                ));
              })}
              {(S?.customSetRules ?? []).filter((r) => r.id.startsWith('row:') && r.points && (slotSize(r.slot) === 3 || slotSize(r.slot) === 4)).map((r) => (
                <div key={r.id} className="space-y-1">
                  <Row name={r.name || 'Set'} pts={r.points} hideZero upper />
                  <SetExamples slot={r.slot} deck={deck} />
                </div>
              ))}
            </>
          ) : (
            <>
              {KINDS.filter((k) => k === 'set_0same' || (S?.setBasePoints[k] ?? 0) > 0).map((k) => (
                <Row key={k} name={k === 'set_0same' ? 'Exclusive Set' : SET_RULES[k].label} pts={S?.setBasePoints[k] ?? 0} hideZero upper />
              ))}
              {sets.map((r) => (
                <Row key={r.id} name={r.name || 'Set'} pts={r.points} hideZero upper />
              ))}
            </>
          )
        ) : (
          KINDS.map((k) => <Row key={k} name={k === 'set_0same' ? 'Exclusive Set' : SET_RULES[k].label} upper />)
        )}
      </div>
      <div className={panelMode ? 'contents' : 'space-y-2'}>
        {B('deck.handtypes-h', <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Hand types</div>)}
        {deck ? (
          hasStudies ? (
            handTypes.map((st) =>
              B(`deck.hand.${st.id}`, (
                <div key={st.id} className="space-y-1">
                  <Row name={st.name || 'Hand'} pts={st.points ?? 0} />
                  {st.description?.trim() && <p className="text-[11px] text-[#BCD6C6] leading-snug whitespace-pre-line">{st.description.trim()}</p>}
                  <HandExample res={results[st.id]} manual={st.manual} />
                </div>
              ))
            )
          ) : hands.length ? (
            hands.map((r) => <Row key={r.id} name={r.name || 'Hand'} pts={r.points} />)
          ) : (
            <Row name="None" />
          )
        ) : (
          <Row name="Built-in hand bonuses" />
        )}
      </div>
      {B('deck.bonuses', (
        <div className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Bonuses</div>
          <Row name="Concealed" pts={S?.concealed ?? MAUVE_SCORING.concealed} />
          <Row name="Self-draw" pts={S?.selfDraw ?? MAUVE_SCORING.selfDraw} />
          <Row name="Locked win" pts={S?.lockedWin ?? MAUVE_SCORING.lockedWin} />
        </div>
      ))}
    </div>
  );
}

/** "How to play" panel opened from the startup page. */
export function HowToPlayModal({ open, onClose, deck }: { open: boolean; onClose: () => void; deck: DeckGameDef | null }) {
  if (!open) return null;
  return <HowToPlayInner onClose={onClose} deck={deck} />;
}

function HowToPlayInner({ onClose, deck }: { onClose: () => void; deck: DeckGameDef | null }) {
  const results = useStudyResults(deck);
  // Panel sizing mode (dev panel): drag the left or right edge to resize; the panel stays centered.
  const dev = useDevValues();
  const layout = usePanelLayout();
  const editing = dev.chkUiPanelEdit === true && typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
  const [drag, setDrag] = useState<number | null>(null);
  const frac = drag ?? layout?.howToW;
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => {
      const f = (2 * Math.abs(ev.clientX - window.innerWidth / 2)) / window.innerWidth;
      setDrag(Math.max(0.3, Math.min(0.98, Math.round(f * 100) / 100)));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const f = Math.max(0.3, Math.min(0.98, Math.round(((2 * Math.abs(ev.clientX - window.innerWidth / 2)) / window.innerWidth) * 100) / 100));
      if (layout) setPanelLayout({ ...layout, howToW: f });
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget && !editing) onClose(); }} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div data-tileplace="howTo" style={frac ? { width: `${frac * 100}vw`, maxWidth: '100%' } : undefined} className={`relative w-full ${frac ? '' : 'max-w-2xl'} rounded-2xl bg-[#0C2A1D] border border-white/15 shadow-2xl ${editing ? 'overflow-visible outline outline-2 outline-dashed outline-[#C48A3F]' : 'overflow-hidden'}`}>
        {editing && (
          <>
            <div data-no-apptext onPointerDown={startDrag} title="Drag to resize (stays centered)" className="absolute left-[-5px] top-3 bottom-3 w-2.5 rounded bg-[#C48A3F]/70 hover:bg-[#C48A3F] cursor-ew-resize z-10" />
            <div data-no-apptext onPointerDown={startDrag} title="Drag to resize (stays centered)" className="absolute right-[-5px] top-3 bottom-3 w-2.5 rounded bg-[#C48A3F]/70 hover:bg-[#C48A3F] cursor-ew-resize z-10" />
          </>
        )}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h1 className="text-2xl font-bold text-[#F5F0E1]">How to play</h1>
          <button type="button" onClick={onClose} aria-label="Close" className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#BCD6C6] hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-5 text-sm text-[#DCEBE2] max-h-[78vh] overflow-y-auto leading-relaxed">
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Goal</h3>
            <ExampleHand deck={deck} results={results} breakdown={false} plainLabels />
            <p className="text-[#BCD6C6]">Reach the minimum points to win. Each turn you draw a tile, then discard one.</p>
          </div>
          <TileDeckSection deck={deck} results={results} hand={<ExampleHand deck={deck} results={results} />} />
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Sets</h3>
            <p className="text-[#BCD6C6]">A set of 3 tiles: for each property, all three tiles are the same or all different. Three identical tiles are a Triple. Other sets depend on how many properties match.</p>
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
            <DeckRulesList deck={deck} place="howTo" results={results} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Plain wording for the property conditions of a hand type ("One Color, Two Shape values"), empty when it has none. */
export function describeHandProps(hand?: HandRule): string {
  if (!hand) return '';
  const name = (p: string) => PROP_NAME[p as keyof typeof PROP_NAME] ?? p;
  const parts: string[] = [];
  for (const p of PROPS) {
    const m = hand.props?.[p];
    if (!m || m === 'any') continue;
    const n = name(p);
    parts.push(m === 'single' ? `One ${n}` : m === 'two' ? `Two ${n} values` : m === 'max_two' ? `${n}: 2 values or fewer` : m === 'three' ? `${n}: 3 values` : `${n}: not all the same`);
  }
  let out = '';
  if (parts.length) out = hand.propsMin && hand.propsMin < parts.length ? `At least ${hand.propsMin} of: ${parts.join(', ')}` : parts.join(hand.propsOr ? ' or ' : ', ');
  const extra: string[] = [];
  if (hand.sameProp) extra.push('Every set matches on one property, the same in all sets');
  if (hand.matchTypes) extra.push('The same properties match in every set');
  if (hand.matchValues) extra.push(`Matched values: ${({ one: '1 value', two: '2 values', max_two: '1 or 2 values', diff: 'different (3)' } as const)[hand.matchValues]}`);
  if (hand.family) extra.push(hand.family === 'curved' ? 'All curves' : 'All straight lines');
  if (hand.rainbow) extra.push(`${hand.rainbow.min}+ sets of one ${hand.rainbow.prop === 'any' ? 'property value' : name(hand.rainbow.prop)}, all different`);
  if (hand.repeatSets) extra.push(`${hand.repeatSets} identical sets`);
  if (hand.distinctSets) extra.push('All sets different');
  return [out, ...extra].filter(Boolean).join(' · ');
}
