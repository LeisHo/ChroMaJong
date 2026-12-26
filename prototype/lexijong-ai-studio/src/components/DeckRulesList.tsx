import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { activateDeck, classifyTriple, copiesOf, groupMatchesSlot, makeGroup, slotSize, type SlotRule, estimateEnumeration, scoreTileGroups, type ConstructorResult, type HandRule } from '../../shared/mauveProbability.ts';
import { TILE_META, TYPES, TYPE_INDEX, PROPS, PROP_NAME, FILL_LABEL, SHAPE_NAME, SYMBOL_LABEL } from '../../shared/deckConfig.ts';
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
      {pts !== undefined && !(hideZero && pts === 0) && <span className="text-[#C48A3F] tabular-nums font-mono font-extrabold">+{pts}</span>}
    </div>
  );
}

/** Examples on the left, the points vertically centered on them on the right. */
function WithPts({ pts, hideZero, tight, children }: { pts?: number; hideZero?: boolean; tight?: boolean; children: React.ReactNode }) {
  const show = pts !== undefined && !(hideZero && pts === 0);
  return (
    <div className="relative">
      {/* The empty space beside the display shrinks first (--pd-sp, tileFit.ts); the points keep their own room. */}
      <div className="min-w-0" style={{ paddingLeft: `max(4px, calc(${tight ? 28 : 44}px * var(--pd-sp, 1)))`, paddingRight: `max(${show ? 26 : 4}px, calc(${tight ? 28 : 44}px * var(--pd-sp, 1)))` }}>{children}</div>
      {show && <span className="absolute right-0 top-1/2 -translate-y-1/2 text-xs text-[#C48A3F] tabular-nums font-mono font-extrabold">+{pts}</span>}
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
      else if (st.savedExamples) initial[st.id] = { examples: st.savedExamples.examples, diverseExample: st.savedExamples.diverse } as unknown as ConstructorResult; // saved with the deck: no search
      else if (estimateEnumeration(st.spec, deck.deck) <= AUTO_LIMIT) todo.push({ study: st, key });
      else initial[st.id] = { examples: [] } as unknown as ConstructorResult; // too big to search here: say so instead of waiting forever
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

// Set displays ('sm') all share one tile size and hand displays ('dict') another (tileFit.ts keeps each kind equal when panels shrink).
const groupBox = (g: string[], gi: number, size: 'dict' | 'sm') => (
  <div key={gi} {...(size === 'sm' ? { 'data-tgroupset': '', 'data-tfit': 'set' } : { 'data-tgroupb': '', 'data-tfit': 'hand' })} data-g={size === 'sm' ? 'stp' : 'ht'} className={`flex p-0.5 rounded-md bg-[#12392A] border border-white/10`}>
    {g.map((k, ti) => (
      <SketchTile key={ti} tile={TILE_META[k]} size={size} />
    ))}
  </div>
);

/** Hands typed in by hand in the sketcher (Add example), kept when every tile is in the deck. They come first in the example lists. */
const validManual = (manual?: string[][][]): string[][][] => (manual ?? []).filter((h) => h.length > 0 && h.every((g) => g.length > 0 && g.every((k) => TYPE_INDEX[k] !== undefined)));

/** A hand built straight from a hand type's set rules when no example was counted: one group per slot that fits the rule and the copies in the deck. Only for hand types with no whole-hand conditions. */
const builtHands = new Map<string, string[][][]>();
/** The same hands are asked for again whenever the page re-renders (a slider, a drag): remembered, keyed by what they are built from. */
function buildHands(study: Study, deck: DeckGameDef): string[][][] {
  const key = `${study.id}|${JSON.stringify(study.spec)}|${JSON.stringify(deck.cfg)}|${JSON.stringify(deck.deck)}`;
  const hit = builtHands.get(key);
  if (hit) return hit;
  const out = buildHandsNow(study, deck);
  if (builtHands.size > 200) builtHands.clear();
  builtHands.set(key, out);
  return out;
}
function buildHandsNow(study: Study, deck: DeckGameDef): string[][][] {
  const spec = study.spec;
  const slots = spec.uniform ? Array.from({ length: spec.numSets }, () => spec.slots[0]) : spec.slots.slice(0, spec.numSets);
  const hp = spec.hand;
  if (hp && (PROPS.some((p) => (hp.props?.[p] ?? 'any') !== 'any') || hp.family || hp.rainbow || hp.sameProp || hp.matchTypes || hp.matchValues || hp.repeatSets)) return [];
  const cands = slots.map((sl) => groupsForSlot(sl, deck, 600));
  if (cands.some((c) => !c.length)) return [];
  const copies = new Map<string, number>(TYPES.map((t, i) => [t.key, copiesOf(i, deck.deck)]));
  const out: string[][][] = [];
  for (let h = 0; h < 8 && out.length < 6; h++) {
    const left = new Map(copies);
    const hand: string[][] = [];
    let fail = false;
    for (let si = 0; si < slots.length && !fail; si++) {
      const c = cands[si];
      let placed = false;
      for (let t = 0; t < c.length && !placed; t++) {
        const g = c[(t + h * 7 + si * 3) % c.length];
        const need = new Map<string, number>();
        g.forEach((k) => need.set(k, (need.get(k) ?? 0) + 1));
        if ([...need].every(([k, v]) => (left.get(k) ?? 0) >= v)) {
          need.forEach((v, k) => left.set(k, (left.get(k) ?? 0) - v));
          hand.push(g);
          placed = true;
        }
      }
      if (!placed) fail = true;
    }
    if (!fail) {
      const id = JSON.stringify(hand);
      if (!out.some((x) => JSON.stringify(x) === id)) out.push(hand);
    }
  }
  return out;
}

/** Hand type displays share one size: the widest hand (Quads) fills a single row, the others scale the same. */
const handNat = new Map<object, number>();
const handSubs = new Set<() => void>();
let handMax = 0;
const handWidthSet = (k: object, w: number | null) => {
  if (w === null) handNat.delete(k);
  else handNat.set(k, w);
  const m = Math.max(0, ...handNat.values());
  if (m !== handMax) {
    handMax = m;
    handSubs.forEach((f) => f());
  }
};
const handSub = (f: () => void) => {
  handSubs.add(f);
  return () => {
    handSubs.delete(f);
  };
};

function HandExample({ res, manual, study, deck, onShown }: { res?: ConstructorResult; manual?: string[][][]; study?: Study; deck?: DeckGameDef | null; onShown?: (groups: string[][] | null) => void }) {
  const [n, setN] = useState(0);
  const list = useMemo(() => {
    const mine = validManual(manual);
    const all = [...mine, ...(res?.diverseExample ? [res.diverseExample] : []), ...(res?.examples ?? [])] as string[][][];
    if (!all.length && study && deck) return buildHands(study, deck);
    return all;
  }, [res, manual, study, deck]);
  const key = useRef({}).current;
  const off = useRef(Math.random()).current;
  const boxRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  const [natH, setNatH] = useState(0);
  const maxNat = useSyncExternalStore(handSub, () => handMax);
  const cur0 = list.length ? list[(Math.floor(off * list.length) + n) % list.length] : null;
  const cur = useMemo(() => (cur0 ? swapColors(shuffled(cur0, off + n * 0.137), (off * 1.7 + n * 0.31) % 1) : null), [cur0, off, n]);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || !cur) return;
    setNatH(row.offsetHeight);
  }, [cur, key]);
  // The hand type's text beside it is told which example is on screen.
  useEffect(() => { onShown?.(cur ?? null); }, [cur, onShown]);
  // Every row is sized from the widest example it could show, so cycling examples never changes any size.
  const natMax = useMemo(() => Math.max(0, ...list.map((h) => { const t = h.reduce((a, g) => a + g.length, 0); return 24 * t + 2 * (t - h.length) + 6 * h.length + 4 * (h.length - 1); })), [list]);
  useLayoutEffect(() => {
    handWidthSet(key, list.length ? natMax : null);
  }, [natMax, list.length, key]);
  useLayoutEffect(() => () => handWidthSet(key, null), [key]);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const m = () => setAvail(box.clientWidth);
    m();
    const ro = new ResizeObserver(m);
    ro.observe(box);
    return () => ro.disconnect();
  }, [cur]);
  if (!cur) return <div className="text-[11px] text-[#8DB8A2]">{res ? 'No example yet (calculate this hand type in the Set sketcher, then Save in the dev panel)' : 'Finding an example...'}</div>;
  // Every hand display is drawn at the same scale (the hand tile slider times the shared fit, tileFit.ts): no growing of single rows to fill their space.
  const zoom = 1;
  void maxNat; void avail; void natH;
  return (
    <div ref={boxRef} className="w-full flex justify-center">
      <div ref={rowRef} data-tfit-row="hand" style={{ transform: `scale(${zoom})`, transformOrigin: 'center top' }} data-g="hs" className={`flex flex-nowrap w-max self-start ${list.length > 1 ? 'cursor-pointer' : ''}`} onClick={() => setN((x) => x + 1)} title={list.length > 1 ? 'Click for another example' : undefined}>
        {cur.map((g, gi) => groupBox(g, gi, 'dict'))}
      </div>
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

/** A 3-tile group must be a real set (each property all the same or all different) of one of the slot's kinds; other sizes follow the slot rule. */
function fitsSlot(keys: string[], slot: SlotRule): boolean {
  const ix = keys.map((k) => TYPE_INDEX[k]);
  if (ix.some((x) => x === undefined)) return false;
  if (ix.length === 3) {
    const c = classifyTriple(keys, true);
    if (!c) return false;
    if (slot.kinds.length > 0 && !slot.kinds.includes(c.kind) && c.kind !== ('custom' as typeof c.kind)) return false;
  }
  return groupMatchesSlot(makeGroup(ix), slot);
}

/** Every group of the right size (2 to 4 tiles) that fits a slot rule, found straight from the rule (limited). Identical fours stand in for a quad when nothing else fits. */
function groupsForSlot(slot: SlotRule, deck: DeckGameDef, cap = 4000): string[][] {
  activateDeck(deck.cfg, deck.scoring);
  const size = slotSize(slot);
  if (size < 2 || size > 4) return [];
  const n = TYPES.length;
  const copies = TYPES.map((_, i) => copiesOf(i, deck.deck));
  const found: string[][] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (found.length >= cap) return;
    if (cur.length === size) {
      const ks = cur.map((i) => TYPES[i].key);
      if (fitsSlot(ks, slot)) found.push(ks);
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
  if (!found.length && size === 4) for (let i = 0; i < n; i++) if (copies[i] >= 4 && groupMatchesSlot(makeGroup([i, i, i, i]), slot)) found.push([TYPES[i].key, TYPES[i].key, TYPES[i].key, TYPES[i].key]);
  return found;
}

const PER_PAGE = 3;
const WANT_EXAMPLES = 30;

/** Examples of a set type: at least 30 when the deck has them, found straight from the rule. Click to see the next ones. */
/** Seeded random numbers, so a display keeps its own look for the whole visit but differs from every other display. */
function rng(seed: number): () => number {
  let a = Math.floor(seed * 4294967296) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled<T>(a: T[], seed: number): T[] {
  const r = rng(seed);
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
}
/** The same example with the colors swapped around (a bijection, so the sets and the hand keep their kind): no color always leads. */
export function swapColors(groups: string[][], seed: number): string[][] {
  const colors = Array.from(new Set(TYPES.filter((t) => !t.special).map((t) => String(t.props.color))));
  if (colors.length < 2) return groups;
  const to = shuffled(colors, seed);
  const perm: Record<string, string> = {};
  colors.forEach((c, i) => (perm[c] = to[i]));
  const byProps = new Map<string, string>();
  for (const t of TYPES) if (!t.special) byProps.set(`${t.props.color}|${t.props.shape}|${t.props.fill}|${t.props.count ?? ''}`, t.key);
  return groups.map((g) =>
    g.map((k) => {
      const i = TYPE_INDEX[k];
      if (i === undefined || TYPES[i].special) return k;
      const t = TYPES[i];
      return byProps.get(`${perm[String(t.props.color)]}|${t.props.shape}|${t.props.fill}|${t.props.count ?? ''}`) ?? k;
    }),
  );
}

/** Reorders set examples so they rotate evenly: across which properties match, and within those across every matched value. */
export function evenRotate(groups: string[][]): string[][] {
  const byProps = new Map<string, Map<string, string[][]>>();
  for (const g of groups) {
    const ix = g.map((k) => TYPE_INDEX[k]);
    if (ix.some((i) => i === undefined)) continue;
    const shared = PROPS.filter((p) => new Set(ix.map((i) => TYPES[i].props[p])).size === 1);
    const pk = shared.join(',');
    const vk = shared.map((p) => String(TYPES[ix[0]].props[p])).join(',');
    if (!byProps.has(pk)) byProps.set(pk, new Map());
    const vm = byProps.get(pk)!;
    if (!vm.has(vk)) vm.set(vk, []);
    vm.get(vk)!.push(g);
  }
  // Inside each property combination: one per value, round and round.
  const lanes = Array.from(byProps.values()).map((vm) => {
    const qs = Array.from(vm.values()).map((q) => [...q]);
    const out: string[][] = [];
    while (qs.some((q) => q.length)) for (const q of qs) if (q.length) out.push(q.shift()!);
    return out;
  });
  const out: string[][] = [];
  const pos = lanes.map(() => 0);
  while (lanes.some((l, i) => pos[i] < l.length)) lanes.forEach((l, i) => { if (pos[i] < l.length) out.push(l[pos[i]++]); });
  return out;
}

function SetExamples({ res, manual, slot, deck }: { res?: ConstructorResult; manual?: string[][][]; slot?: SlotRule; deck: DeckGameDef | null }) {
  const [page, setPage] = useState(0);
  const off = useRef(Math.random()).current;
  const pagesList = useMemo(() => {
    const mine = validManual(manual);
    const seen = new Set<string>();
    const out: string[][] = [];
    // A "N properties match" type shows standard tiles only, and every example must really be that kind (no rarer set, no other kind).
    const plainMatch = !!slot && slot.kinds.length > 0 && slot.kinds.every((k) => /^set_\d+same$/.test(k));
    const ok = (g: string[]): boolean => {
      const ix = g.map((k) => TYPE_INDEX[k]);
      if (ix.some((x) => x === undefined)) return false;
      if (plainMatch && ix.some((x) => TYPES[x].special)) return false;
      if (slot && g.length === slotSize(slot)) return fitsSlot(g, slot);
      return true;
    };
    const add = (g: string[]) => {
      const id = [...g].sort().join(',');
      if (seen.has(id) || !ok(g)) return;
      seen.add(id);
      out.push(g);
    };
    if (deck) activateDeck(deck.cfg, deck.scoring);
    for (const ex of mine) for (const g of ex) add(g);
    // Found by rule: every group of the right size that fits (limited), spread out through the list.
    if (slot && deck) {
      const size = slotSize(slot);
      if (size >= 3 && size <= 4) {
        const found = evenRotate(groupsForSlot(slot, deck).filter(ok));
        // Deterministic spread: take evenly spaced groups so the examples differ.
        const step = Math.max(1, Math.floor(found.length / Math.max(WANT_EXAMPLES, 1)));
        for (let i = 0; i < found.length && out.length < Math.max(WANT_EXAMPLES, mine.length); i += step) add(found[i]);
        for (let i = 1; i < found.length && out.length < WANT_EXAMPLES; i++) add(found[i]);
      }
    }
    for (const ex of [...(res?.diverseExample ? [res.diverseExample] : []), ...(res?.examples ?? [])] as string[][][]) for (const g of ex) add(g);
    // The three examples on a page must not share a matched shape, color or fill value.
    const sig = (g: string[]): string[] => {
      const ix = g.map((k) => TYPE_INDEX[k]);
      return PROPS.filter((p) => new Set(ix.map((x) => TYPES[x].props[p])).size === 1).map((p) => `${p}:${TYPES[ix[0]].props[p]}`);
    };
    const rest = [...out];
    const pages: string[][][] = [];
    while (rest.length) {
      const pg = [rest.shift()!];
      const used = new Set(sig(pg[0]));
      const usedTiles = new Set(pg[0]);
      for (let k = 0; k < rest.length && pg.length < PER_PAGE; ) {
        const sg = sig(rest[k]);
        if (sg.every((x) => !used.has(x)) && rest[k].every((t) => !usedTiles.has(t))) {
          const g = rest.splice(k, 1)[0];
          pg.push(g);
          sg.forEach((x) => used.add(x));
          g.forEach((t) => usedTiles.add(t));
        } else k++;
      }
      while (pg.length < PER_PAGE && rest.length) pg.push(rest.shift()!);
      pages.push(pg);
    }
    // A short last page is filled up from the start of the list, so every page shows the same number of examples.
    const last = pages[pages.length - 1];
    if (last && last.length < PER_PAGE && out.length >= PER_PAGE) {
      const have = new Set(last.map((g) => [...g].sort().join(',')));
      for (const g of out) {
        if (last.length >= PER_PAGE) break;
        const id = [...g].sort().join(',');
        if (!have.has(id)) {
          have.add(id);
          last.push(g);
        }
      }
    }
    return pages;
  }, [res, manual, slot, deck]);
  if (!pagesList.length) return <div className="text-[11px] text-[#8DB8A2]">{res ? 'No example' : 'Finding examples...'}</div>;
  const pages = pagesList.length;
  const total = pagesList.reduce((a, b) => a + b.length, 0);
  const p = (page + Math.floor(off * pages)) % pages;
  const pg0 = pagesList[p];
  const shown = swapColors(shuffled(pg0, off), off * 1.7 % 1);
  return (
    <div className={`space-y-2 ${pages > 1 ? 'cursor-pointer' : ''}`} onClick={() => setPage((x) => x + 1)} title={pages > 1 ? `Click for other examples (${total} in all)` : undefined}>
      {shown.map((g, i) => {
        const cap = g.length >= 3 ? matchCaption(g) : '';
        return (
          <div key={i} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <div />
            {groupBox(g, i, 'sm')}
            {cap ? <div className="text-[13px] text-[#BCD6C6] leading-snug self-center">{cap}</div> : <div />}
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
    const n = sh.startsWith('line') ? 'Line' : sh === 'circle_small' ? 'Dot' : sh === 'square_large' ? 'Face' : cap(sh);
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
  const off = useRef(Math.random()).current;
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
    // Every hand type that is on gets its turn, so rare, high-point types come up as often as the common ones: the hands are dealt out one
    // type at a time (the best-spread example of each type first, then each type's next one), never sorted across types.
    const spread = (h: { groups: string[][] }): number => {
      let sc = 0;
      for (const p of ['color', 'shape', 'fill'] as const) {
        const cnt = new Map<string, number>();
        for (const k of h.groups.flat()) {
          const i = TYPE_INDEX[k];
          if (i === undefined || TYPES[i].special) continue;
          const v = String(TYPES[i].props[p]);
          cnt.set(v, (cnt.get(v) ?? 0) + 1);
        }
        for (const c of cnt.values()) sc += c * c;
      }
      // Plain hands first: no special tiles, the usual single pair.
      const flat = h.groups.flat();
      const sp = flat.filter((k) => TYPE_INDEX[k] !== undefined && TYPES[TYPE_INDEX[k]].special).length;
      const pairs = h.groups.filter((g) => g.length === 2).length;
      return sc + sp * 1000 + Math.max(0, pairs - 1) * 500;
    };
    activateDeck(deck.cfg, deck.scoring);
    const sorted = lists.map((l) => l.map((h, i) => ({ h, i, sc: spread(h) })).sort((x, y) => x.sc - y.sc || x.i - y.i).map((x) => x.h));
    for (let i = 0; sorted.some((l) => i < l.length); i++)
      for (const l of sorted) {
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
  const cur = hands.length ? hands[(Math.floor(off * hands.length) + n) % hands.length] : null;
  if (!cur) return <div className="text-[11px] text-[#8DB8A2]">Finding an example hand...</div>;
  activateDeck(deck.cfg, deck.scoring);
  // Set order shuffled too (the pair stays last), so no color always leads.
  const swapped = swapColors(cur.groups, (off * 1.7 + n * 0.31) % 1);
  const groups = [...shuffled(swapped.filter((g) => g.length !== 2), off + n * 0.137), ...swapped.filter((g) => g.length === 2)];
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
      <Blk id="deck.hand-text" home="deck" before="deck.handtypes-h" off={!blk}>
      <p className="text-sm text-[#DCEBE2]">
        Build a hand of {deck.dealSize} tiles: {parts.join(' and ')}.
      </p>
      </Blk>
      <Blk id="deck.hand" home="deck" before="deck.handtypes-h" off={!blk}>
      <div data-g="hs2" className={`flex flex-wrap justify-center items-start gap-y-2 ${hands.length > 1 ? 'cursor-pointer' : ''}`} onClick={() => setN((x) => x + 1)} title={hands.length > 1 ? 'Click for another example hand' : undefined}>
        {groups.map((g, gi) => (
          <div key={gi} className="flex flex-col items-center">
            <div data-tgroupb data-tfit="hand" data-g="ht2" className="flex">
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
      <Blk id="deck.hand-points" home="deck" before="deck.handtypes-h" off={!blk}>
      <div className="rounded-lg bg-[#0C2A1D] border border-white/10 px-2.5 py-1.5 text-[11px] text-[#BCD6C6] space-y-0.5">
        <div className="text-xs text-[#F5F0E1]">
          This hand is worth <strong className="text-emerald-300 tabular-nums">{total}</strong> <strong>{plural(total, 'point', 'points')}</strong>
        </div>
        {hp.bonuses.map((b, i) => (
          <div key={i} className="flex justify-between gap-3">
            <span>{b.label}{wholeNote(b.label) ? ` (${wholeNote(b.label)})` : ''}</span>
            <span className="text-emerald-300 tabular-nums font-extrabold">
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

/**
 * For a hand type about which property values the whole hand shares (W1P1, W1P2, W2P2: not the set-matching WS types), the sentence that says
 * what the example on screen shares: "In the following example, all sets are Red and either Hatch or Solid." Worked out from the example itself.
 * Decided by the type's settings, never its name. Empty when the type is not of that kind or the example does not show it.
 */
export function sharedValuesSentence(hand: HandRule | undefined, groups: string[][] | null): string {
  if (!hand || !groups) return '';
  // Set-matching types (WS=P1, WS=P2): the property types that every set of the example matches on, in every set alike.
  if (hand.sameProp || hand.sharedProps || hand.matchTypes) {
    const sets = groups.filter((g) => g.length >= 3);
    const shared = PROPS.filter((p) => sets.length > 0 && sets.every((g) => {
      const vals = new Set<string>();
      for (const k of g) {
        const i = TYPE_INDEX[k];
        if (i === undefined || TYPES[i].special) continue;
        vals.add(String(TYPES[i].props[p]));
      }
      return vals.size === 1;
    }));
    if (!shared.length) return '';
    const names = shared.map((p) => PROP_NAME[p] ?? capFirst(p));
    return `In the following example, every set is a ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`} matched set.`;
  }
  const props = PROPS.filter((p) => (hand.props?.[p] ?? 'any') !== 'any');
  if (!props.length) return '';
  const label = (p: string, v: string) => (p === 'fill' ? FILL_LABEL[v] ?? capFirst(v) : p === 'shape' ? SHAPE_NAME[v] ?? SYMBOL_LABEL[v] ?? capFirst(v) : capFirst(v));
  const clauses: string[] = [];
  for (const p of props) {
    const vals: string[] = [];
    for (const k of groups.flat()) {
      const i = TYPE_INDEX[k];
      if (i === undefined || TYPES[i].special) continue;
      const v = String(TYPES[i].props[p]);
      if (!vals.includes(v)) vals.push(v);
    }
    const m = hand.props[p];
    const ok = m === 'single' ? vals.length === 1 : m === 'two' ? vals.length === 2 : m === 'max_two' ? vals.length >= 1 && vals.length <= 2 : m === 'three' ? vals.length === 3 : vals.length >= 2;
    if (!ok || !vals.length) continue;
    const names = vals.map((v) => label(p, v));
    clauses.push(names.length === 1 ? names[0] : names.length === 2 ? `either ${names[0]} or ${names[1]}` : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);
  }
  return clauses.length ? `In the following example, all sets are ${clauses.length === 1 ? clauses[0] : `${clauses.slice(0, -1).join(', ')} and ${clauses[clauses.length - 1]}`}.` : '';
}

/** One hand type of the list: name, Leis's description, the line about the example on screen, the example. */
function HandTypeEntry({ st, deck, res, B }: { st: Study; deck: DeckGameDef; res?: ConstructorResult; B: (id: string, node: React.ReactNode, before?: string) => React.ReactNode }) {
  const [shown, setShown] = useState<string[][] | null>(null);
  const line = useMemo(() => { if (!shown) return ''; activateDeck(deck.cfg, deck.scoring); return sharedValuesSentence(st.spec?.hand, shown); }, [shown, st, deck]);
  const desc = st.description?.trim() ?? '';
  return (
    <Fragment>
      {B(`deck.hand.${st.id}.t`, <Row name={st.name || 'Hand'} />)}
      {desc || line ? B(`deck.hand.${st.id}.d`, <div className="space-y-1">{desc ? <p className="text-[11px] text-[#BCD6C6] leading-snug whitespace-pre-line">{desc}</p> : null}{line ? <p className="text-[11px] text-[#BCD6C6] leading-snug">{line}</p> : null}</div>, `deck.hand.${st.id}`) : null}
      {B(`deck.hand.${st.id}`, <WithPts pts={st.points ?? 0} tight><HandExample res={res} manual={st.manual} study={st} deck={deck} onShown={setShown} /></WithPts>)}
    </Fragment>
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
  const B = (id: string, node: React.ReactNode, before?: string): React.ReactNode => (panelMode ? <Blk key={id} id={id} home="deck" before={before}>{node}</Blk> : node);
  return (
    <div data-tileplace={place} className={panelMode ? 'contents' : 'mt-6 pt-5 border-t border-white/10 space-y-5'}>
      {place === 'deckPanel' && <TileTypesBlock deck={deck} blocks />}
      <div className={panelMode ? 'contents' : 'space-y-2'}>
        {B('deck.settypes-h', <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Set types</div>)}
        {deck ? (
          hasStudies ? (
            <>
              {missingExclusive && exclusiveRow}
              {setTypes.map((st) => {
                const only0 = (st.spec?.slots?.[0]?.kinds ?? []).length === 1 && st.spec.slots[0].kinds[0] === 'set_0same';
                const desc = /identical/i.test(st.description ?? '') ? describeSetType(st.spec?.slots?.[0]) : st.description?.trim() || describeSetType(st.spec?.slots?.[0]);
                return (
                  <Fragment key={st.id}>
                  {B(`deck.set.${st.id}.t`, <Row name={only0 ? 'Exclusive Set' : st.name || 'Set'} upper />)}
                  {desc ? B(`deck.set.${st.id}.d`, <p className="text-[11px] text-[#BCD6C6] leading-snug">{desc}</p>) : null}
                  {B(`deck.set.${st.id}`, (
                  <div className="space-y-2">
                    <WithPts pts={st.points ?? 0} hideZero><SetExamples res={results[st.id]} manual={st.manual} slot={st.spec?.slots?.[0]} deck={deck} /></WithPts>
                  </div>
                  ))}
                  </Fragment>
                );
              })}
              {(S?.customSetRules ?? []).filter((r) => r.id.startsWith('row:') && r.points && (slotSize(r.slot) === 3 || slotSize(r.slot) === 4)).map((r) =>
                <Fragment key={r.id}>
                  {B(`deck.setrow.${r.id}.t`, <div className="pt-3"><Row name={r.name || 'Set'} upper /></div>)}
                  {B(`deck.setrow.${r.id}`, <WithPts pts={r.points} hideZero><SetExamples slot={r.slot} deck={deck} /></WithPts>)}
                </Fragment>
              )}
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
        {place === 'deckPanel' && B('deck.handex-h', <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Combine sets to build a hand</div>)}
        {place === 'deckPanel' && <ExampleHand deck={deck} results={results} breakdown={false} plainLabels blk />}
        {B('deck.handtypes-h', <div className="text-[10px] uppercase tracking-wide text-[#8DB8A2]">Hand types</div>)}
        {deck ? (
          hasStudies ? (
            handTypes.map((st) => <HandTypeEntry key={st.id} st={st} deck={deck} res={results[st.id]} B={B} />)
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
          <Row name="Locked early" pts={S?.earlyLock ?? MAUVE_SCORING.earlyLock} />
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
    <div data-howto-modal onMouseDown={(e) => { if (e.target === e.currentTarget && !editing) onClose(); }} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div data-tileplace="howTo" data-fit-scope style={frac ? { width: `${frac * 100}vw`, maxWidth: '100%' } : undefined} className={`relative w-full ${frac ? '' : 'max-w-2xl'} rounded-2xl bg-[#0C2A1D] border border-white/15 shadow-2xl ${editing ? 'overflow-visible outline outline-2 outline-dashed outline-[#C48A3F]' : 'overflow-hidden'}`}>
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
        <div data-howto-scroll className="relative p-5 space-y-5 text-sm text-[#DCEBE2] max-h-[78vh] overflow-y-auto leading-relaxed">
          <div className="space-y-1.5">
            <h3 className="font-semibold text-[#F5F0E1]">Goal</h3>
            <ExampleHand deck={deck} results={results} breakdown={false} plainLabels />
            <p className="text-[#BCD6C6]">Reach the minimum points to win. Each turn you draw a tile, then discard one.</p>
          </div>
          <TileDeckSection deck={deck} results={results} hand={<ExampleHand deck={deck} results={results} />} />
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
