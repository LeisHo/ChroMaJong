import { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { scoreTileGroups, classifyTriple, copiesOf, PROPS, TYPES, TYPE_INDEX, type DeckSpec } from '../../../shared/mauveProbability.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import { CopyExampleButton, CopyAllExamplesButton } from './CopyHandButton.tsx';
import { Breakdown, groupName } from './RankHands.tsx';
import { SketchTile } from './SketchTile.tsx';
import { TILE_META, PROP_NAME, FILL_LABEL, SHAPE_NAME } from '../../../shared/deckConfig.ts';


/** Best way to cut a pile of tiles into sets (triples, identical fours) and at most one pair, by the deck's own points. */
export function bestSplit(keys: string[], allDiff: boolean): { groups: string[][]; left: string[] } {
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
  const pays4 = (q: string[]) => paysFour(q, allDiff);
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
        if (!tried.has(sig) && classifyTriple(t, allDiff)) {
          tried.add(sig);
          go(r.filter((_x, k) => k !== i && k !== j), [...groups, t], left, pair, allowLeft);
        }
        // identical four, or a four that one of the deck's own 4-tile set rules pays for (e.g. ALL SPECIALS)
        for (let k = j + 1; k < r.length; k++) {
          const q = [a, r[i], r[j], r[k]];
          const qsig = 'q' + [...q].sort().join(',');
          if (tried.has(qsig)) continue;
          if (new Set(q).size === 1 || pays4(q)) {
            tried.add(qsig);
            go(r.filter((_x, m) => m !== i && m !== j && m !== k), [...groups, q], left, pair, allowLeft);
          }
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
  return b ? { groups: b.groups, left: b.left } : { groups: [], left: keys };
}

type Slots = Array<string | null>;
interface LoadedHand {
  id: number;
  who: string;
  /** When the game state was copied (ISO). */
  at?: string;
  exposed: string[][];
  concealed: string[];
}
/** The scoring test hands are kept with the other saves (this key syncs to GitHub with Save study and every other save). */
const BENCH_KEY = 'chromajong.scoretest.v1';
interface BenchSaved {
  hands: Array<HandItem | Item>;
  looseSets: Item[];
  loaded: LoadedHand[];
}
function loadBench(): BenchSaved {
  try {
    const v = JSON.parse(localStorage.getItem(BENCH_KEY) ?? 'null') as Partial<BenchSaved> | null;
    return { hands: v?.hands ?? [], looseSets: v?.looseSets ?? [], loaded: v?.loaded ?? [] };
  } catch {
    return { hands: [], looseSets: [], loaded: [] };
  }
}
/** A hand in the Hands tab: finished sets, and the tiles that fit no set ("left over", shown at the right). */
interface HandItem {
  id: string;
  title?: string;
  locked?: boolean;
  notes?: string;
  groups: string[][];
  out: string[];
}
interface Item {
  id: string;
  sets: Slots[];
  /** Name shown instead of "Hand N" (hands pasted from a game). */
  title?: string;
  /** A pasted hand stays as it was copied until Edit is pressed. */
  locked?: boolean;
  /** Tiles of a pasted hand that fit no set (kept out of the scoring). */
  leftover?: string[];
}
let uidN = 0;
const uid = () => `sb${Date.now().toString(36)}${(uidN++).toString(36)}`;

/** Sizes of the sets of a full hand for a deal of n tiles: triples, then a pair (or a four) for what is left over. */
function handShape(n: number): number[] {
  const t = Math.floor(n / 3);
  const r = n % 3;
  const sizes = Array.from({ length: t }, () => 3);
  if (r === 2) sizes.push(2);
  else if (r === 1 && sizes.length) sizes[sizes.length - 1] = 4;
  return sizes.length ? sizes : [3];
}

const cap1 = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
function valueName(p: string, v: unknown): string {
  const x = String(v);
  if (p === 'fill') return FILL_LABEL[x] ?? cap1(x);
  if (p === 'shape') return SHAPE_NAME[x] ?? cap1(x);
  if (p === 'count') return x;
  return cap1(x);
}

/** What a finished set is: its type, the matching properties with their values, and its points if it has any. */
function describeSet(keys: string[], allDiff: boolean): { name: string; detail: string; points: number; labels: string[] } {
  const ix = keys.map((k) => TYPE_INDEX[k]);
  let name = groupName(keys);
  if (keys.length === 2 && name === 'Group') name = 'Not a pair';
  let detail = '';
  if (ix.every((i) => i !== undefined) && keys.length === 3 && !ix.some((i) => TYPES[i].special)) {
    const shared = PROPS.filter((p) => new Set(ix.map((i) => TYPES[i].props[p])).size === 1);
    if (shared.length > 0 && shared.length < PROPS.length) detail = shared.map((p) => `${PROP_NAME[p] ?? p}: ${valueName(p, TYPES[ix[0]].props[p])}`).join(' · ');
  }
  const hp = scoreTileGroups([keys], allDiff);
  return { name, detail, points: hp.total, labels: hp.bonuses.filter((b) => b.points).map((b) => `${b.label} ${b.points >= 0 ? '+' : ''}${b.points}`) };
}

/** One set as empty tile outlines that fill in as tiles are picked; the set and the tile being changed are highlighted. */
function SetBox({
  slots,
  active,
  activeTile,
  allDiff,
  onPickSet,
  onPickTile,
  onClear,
  readOnly,
}: {
  readOnly?: boolean;
  slots: Slots;
  active: boolean;
  activeTile: number;
  allDiff: boolean;
  onPickSet: () => void;
  onPickTile: (i: number) => void;
  onClear: () => void;
}) {
  const done = slots.every((k) => k);
  const info = done ? describeSet(slots as string[], allDiff) : null;
  return (
    <div className="max-w-[220px]">
      <div
        onClick={readOnly ? undefined : onPickSet}
        className={`flex gap-0.5 p-1 rounded-lg border ${readOnly ? '' : 'cursor-pointer'} ${active ? 'border-[#C48A3F] bg-[#12392A]' : 'border-white/10'}`}
        title="Click to edit this set"
      >
        {slots.map((k, i) => (
          <span
            key={i}
            onClick={(e) => {
              e.stopPropagation();
              if (!readOnly) onPickTile(i);
            }}
            className={`rounded-[5px] ${active && activeTile === i ? 'ring-2 ring-[#C48A3F]' : ''}`}
            title={k ? 'Click to change this tile' : 'Empty tile: click, then pick a tile below'}
          >
            {k && TILE_META[k] ? <SketchTile tile={TILE_META[k]} size="dict" /> : <span className="block w-6 h-[30px] rounded-[5px] border border-dashed border-white/30" />}
          </span>
        ))}
      </div>
      <div className="text-[10px] leading-snug mt-0.5 min-h-[14px]">
        {info ? (
          <>
            <div className="text-[#DCEBE2]">{info.name}</div>
            {info.detail && <div className="text-[#8DB8A2]">{info.detail}</div>}
            {info.points > 0 && <div className="text-emerald-300">+{info.points}{info.labels.length ? ` (${info.labels.join(', ')})` : ''}</div>}
          </>
        ) : (
          <span className="text-[#8DB8A2]">{slots.filter(Boolean).length}/{slots.length} tiles</span>
        )}
        {!readOnly && slots.some(Boolean) && (
          <button type="button" onClick={onClear} className="ml-1 text-red-300 hover:underline">clear</button>
        )}
      </div>
    </div>
  );
}

/** "2026-12-20 00:26:48" in New York time for an ISO timestamp. */
function stamp(iso?: string): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const g = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}:${g('second')}`;
}

const paysCache = new Map<string, boolean>();
/** A four that is not four identical tiles still counts if one of the deck's 4-tile set rules pays for it. */
function paysFour(q: string[], allDiff: boolean): boolean {
  const sig = [...q].sort().join(',') + allDiff;
  let v = paysCache.get(sig);
  if (v === undefined) {
    v = scoreTileGroups([q], allDiff).total > 0;
    if (paysCache.size > 5000) paysCache.clear();
    paysCache.set(sig, v);
  }
  return v;
}
/** Does this group of tiles make a set (triple, identical pair, identical or rule-paid four)? */
export function validGroup(g: string[], allDiff: boolean): boolean {
  if (g.some((k) => TYPE_INDEX[k] === undefined)) return false;
  if (g.length === 2) return g[0] === g[1];
  if (g.length === 3) return !!classifyTriple(g, allDiff);
  if (g.length === 4) return new Set(g).size === 1 || paysFour(g, allDiff);
  return false;
}
/** Sets stay as they are; tiles that no longer form a set join the loose tiles, which are cut into new sets where they can be; the rest are "left over". */
function normalizeHand(groupsIn: string[][], outIn: string[], allDiff: boolean): { groups: string[][]; out: string[] } {
  let groups: string[][] = [];
  let out = [...outIn];
  for (const g of groupsIn) {
    if (g.length && validGroup(g, allDiff)) groups.push(g);
    else out.push(...g);
  }
  // A loose tile identical to a pair or triple joins it (pair -> triple, triple -> four).
  groups = groups.map((g) => {
    if (new Set(g).size === 1 && (g.length === 2 || g.length === 3)) {
      const i = out.indexOf(g[0]);
      if (i >= 0) {
        out.splice(i, 1);
        return [...g, g[0]];
      }
    }
    return g;
  });
  if (out.length) {
    const sp = bestSplit(out, allDiff);
    groups = [...groups, ...sp.groups];
    out = sp.left;
  }
  return { groups, out };
}
/** Hands saved by older versions (fixed slots) become sets plus left-over tiles. */
function toHand(x: HandItem | Item): HandItem {
  if ('groups' in x && Array.isArray((x as HandItem).groups)) return { ...(x as HandItem), out: (x as HandItem).out ?? [] };
  const it = x as Item & { leftover?: string[] };
  const groups = it.sets.filter((st) => st.length > 0 && st.every((k) => k)) as string[][];
  const out = [...it.sets.filter((st) => !st.every((k) => k)).flatMap((st) => st.filter((k): k is string => !!k)), ...(it.leftover ?? [])];
  return { id: it.id, title: it.title, locked: it.locked, groups, out };
}
/** A copied game state as a hand: exposed sets kept as their own sets, the concealed tiles cut into their best sets. */
function itemFromState(l: LoadedHand, allDiff: boolean): HandItem {
  const ok = (k: string) => !!TILE_META[k];
  const exposed = l.exposed.map((g) => g.filter(ok)).filter((g) => g.length);
  const sp = l.concealed.length ? bestSplit(l.concealed.filter(ok), allDiff) : { groups: [], left: [] };
  const when = stamp(l.at);
  return { id: uid(), title: when || `Game state: ${l.who}`, locked: true, groups: [...exposed, ...sp.groups], out: sp.left };
}

/** One group of tiles in an edited hand (a set, or the left-over tiles): tiles can be dragged or clicked to move them. */
function FreeGroup({
  tiles,
  allDiff,
  readOnly,
  leftOver,
  heldIdx,
  onTile,
  onBox,
  onTileDragStart,
  onDropHere,
  onGroupDragStart,
  onLeft,
  onRight,
}: {
  tiles: string[];
  allDiff: boolean;
  readOnly: boolean;
  leftOver?: boolean;
  heldIdx: number;
  onTile: (t: number) => void;
  onBox: () => void;
  onTileDragStart: (t: number) => void;
  onDropHere: () => void;
  onGroupDragStart?: () => void;
  onLeft?: () => void;
  onRight?: () => void;
}) {
  const info = !leftOver && validGroup(tiles, allDiff) ? describeSet(tiles, allDiff) : null;
  return (
    <div className="max-w-[240px]">
      <div
        onClick={readOnly ? undefined : onBox}
        onDragOver={(e) => { if (!readOnly) e.preventDefault(); }}
        onDrop={(e) => { if (!readOnly) { e.preventDefault(); e.stopPropagation(); onDropHere(); } }}
        draggable={!readOnly && !!onGroupDragStart}
        onDragStart={(e) => { if (e.target === e.currentTarget) onGroupDragStart?.(); }}
        className={`flex flex-wrap gap-0.5 p-1 rounded-lg border ${leftOver ? 'border-dashed border-amber-300/50' : 'border-white/10'} ${readOnly ? '' : 'cursor-pointer'} min-h-[40px] min-w-[40px]`}
        title={readOnly ? undefined : leftOver ? 'Tiles that fit no set. Drop a tile here to take it out of a set.' : 'Drop a tile here, or drag this box to move the set'}
      >
        {tiles.map((k, i) => (
          <span
            key={i}
            draggable={!readOnly}
            onDragStart={(e) => { e.stopPropagation(); onTileDragStart(i); }}
            onClick={(e) => { e.stopPropagation(); if (!readOnly) onTile(i); }}
            className={`rounded-[5px] ${heldIdx === i ? 'ring-2 ring-[#C48A3F]' : ''}`}
            title={readOnly ? undefined : 'Drag to another set, or click it and then click a set'}
          >
            {TILE_META[k] ? <SketchTile tile={TILE_META[k]} size="dict" /> : null}
          </span>
        ))}
      </div>
      <div className="text-[10px] leading-snug mt-0.5">
        {leftOver ? (
          <span className="text-amber-300">Left over, not scored</span>
        ) : info ? (
          <>
            <div className="text-[#DCEBE2]">{info.name}</div>
            {info.detail && <div className="text-[#8DB8A2]">{info.detail}</div>}
            {info.points > 0 && <div className="text-emerald-300">+{info.points}{info.labels.length ? ` (${info.labels.join(', ')})` : ''}</div>}
          </>
        ) : null}
        {!readOnly && onLeft && onRight && (
          <span className="text-[#8DB8A2]">
            <button type="button" onClick={onLeft} className="px-1 hover:text-white" title="Move this set left">‹</button>
            <button type="button" onClick={onRight} className="px-1 hover:text-white" title="Move this set right">›</button>
          </span>
        )}
      </div>
    </div>
  );
}

/** Section 4: build any groups of tiles by hand and see exactly how the deck's rules score them. Nothing here is saved to the deck. */
export function ScoreBench({
  deck,
  scoring,
  allDiff,
  collapsed,
  onToggleCollapsed,
  mode,
  dealSize,
}: {
  mode: 'sets' | 'hands';
  dealSize: number;
  deck: DeckSpec;
  scoring: DeckScoring;
  allDiff: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  // A hand pasted from the game's "Copy game state": exposed sets stay their own groups, the concealed tiles are split into their best sets.
  const [paste, setPaste] = useState('');
  const [pasteMsg, setPasteMsg] = useState('');
  /** Finds every game state in pasted text: any {...} that parses as JSON and holds players. Words around it ("explain this one") are ignored. */
  const splitJson = (text: string): string[] => {
    const out: string[] = [];
    const endOf = (from: number): number => {
      let depth = 0;
      let inStr = false;
      let esc = false;
      for (let i = from; i < text.length; i++) {
        const c = text[i];
        if (inStr) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === '"') inStr = false;
          continue;
        }
        if (c === '"') inStr = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) return i;
      }
      return -1;
    };
    let i = text.indexOf('{');
    while (i >= 0) {
      const j = endOf(i);
      let took = false;
      if (j > i) {
        const part = text.slice(i, j + 1);
        try {
          const o = JSON.parse(part);
          if (Array.isArray(o?.state?.players ?? o?.players)) {
            out.push(part);
            took = true;
          }
        } catch {
          /* not JSON: look further in */
        }
        if (took) i = text.indexOf('{', j + 1);
        else i = text.indexOf('{', i + 1);
      } else break;
    }
    return out;
  };
  const loadState = () => {
    const parts = splitJson(paste);
    const added: LoadedHand[] = [];
    let bad = 0;
    let failed = 0;
    parts.forEach((part, n) => {
      try {
        const j = JSON.parse(part);
        const players = (j?.state?.players ?? j?.players ?? []) as Array<{ id: string; name?: string; concealedHand?: Array<{ key: string }>; exposedMelds?: Array<{ tiles: Array<{ key: string }> }> }>;
        const me = players.find((pl) => pl.id === (j.viewerId ?? '')) ?? players[0];
        if (!me) throw new Error('no player');
        const exposed = (me.exposedMelds ?? []).map((m) => m.tiles.map((t) => t.key));
        const concealed = (me.concealedHand ?? []).map((t) => t.key);
        bad += [...exposed.flat(), ...concealed].filter((k) => !TILE_META[k]).length;
        added.push({ id: Date.now() + n, who: me.name ?? me.id, at: typeof j.copiedAt === 'string' ? j.copiedAt : undefined, exposed, concealed });
      } catch {
        failed++;
      }
    });
    if (added.length) {
      setHands((prev) => [...prev, ...added.map((l) => itemFromState(l, allDiff))]);
      setPaste('');
    }
    setPasteMsg(
      added.length
        ? `Added ${added.length} hand${added.length === 1 ? '' : 's'}${failed ? `; ${failed} could not be read` : ''}${bad ? `. ${bad} tiles are not in this deck, so they score nothing` : ''}.`
        : 'No game state found in that text. Paste what the in-game "Copy game state" button copies.'
    );
  };
  // Hands tab: +Hand adds a hand with empty sets (from the deck's deal); Sets tab: +Set adds one empty set.
  const [hands, setHands] = useState<HandItem[]>(() => {
    const b = loadBench();
    return [...b.hands.map(toHand), ...b.loaded.map((l) => itemFromState(l, allDiff))];
  });
  /** A tile picked by clicking (to be moved by clicking a set), and what is being dragged. */
  const [held, setHeld] = useState<{ id: string; g: number; t: number } | null>(null);
  const [drag, setDrag] = useState<{ kind: 'tile'; id: string; g: number; t: number } | { kind: 'group'; id: string; g: number } | null>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const toggleOpen = (id: string) => setOpenIds((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [looseSets, setLooseSets] = useState<Item[]>(() => loadBench().looseSets);
  const [sel, setSel] = useState<{ id: string; set: number; tile: number } | null>(null);
  const [selfDraw, setSelfDraw] = useState(false);
  const [concealed, setConcealed] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockedEarly, setLockedEarly] = useState(false);
  const shape = useMemo(() => handShape(dealSize), [dealSize]);
  useEffect(() => {
    try {
      localStorage.setItem(BENCH_KEY, JSON.stringify({ hands, looseSets, loaded: [] }));
    } catch {
      /* storage full: the hands stay for this visit */
    }
  }, [hands, looseSets]);
  const list: Array<{ id: string }> = mode === 'hands' ? hands : looseSets;
  const addHand = () => {
    const it: HandItem = { id: uid(), groups: [], out: [] };
    setHands((p) => [...p, it]);
    setOpenIds((p) => new Set(p).add(it.id));
    setSel({ id: it.id, set: 0, tile: 0 });
  };
  const addSet = (n: number) => {
    const it: Item = { id: uid(), sets: [Array.from({ length: n }, () => null)] };
    setLooseSets((p) => [...p, it]);
    setSel({ id: it.id, set: 0, tile: 0 });
  };
  const used = useMemo(() => {
    const u: Record<string, number> = {};
    if (mode === 'hands') {
      const h = hands.find((x) => x.id === sel?.id);
      for (const k of [...(h?.groups.flat() ?? []), ...(h?.out ?? [])]) u[k] = (u[k] ?? 0) + 1;
    } else {
      const it = looseSets.find((x) => x.id === sel?.id);
      for (const st of it?.sets ?? []) for (const k of st) if (k) u[k] = (u[k] ?? 0) + 1;
    }
    return u;
  }, [mode, hands, looseSets, sel]);
  const patchHand = (id: string, fn: (h: HandItem) => HandItem) => setHands((p) => p.map((x) => (x.id === id ? fn(x) : x)));
  const norm = (h: HandItem): HandItem => ({ ...h, ...normalizeHand(h.groups, h.out, allDiff) });
  /** Moves one tile to a set (index) or to the left-over tiles (-1); a set that would stop being a set sends the tile to the left-over tiles. */
  const moveTile = (id: string, from: { g: number; t: number }, to: number) => {
    if (from.g === to) return;
    patchHand(id, (h) => {
      const groups = h.groups.map((x) => [...x]);
      const out = [...h.out];
      const tile = (from.g < 0 ? out : groups[from.g])?.splice(from.t, 1)[0];
      if (!tile) return h;
      if (to < 0) out.push(tile);
      else {
        const tg = groups[to];
        if (!tg) return h;
        tg.push(tile);
        if (!validGroup(tg, allDiff)) {
          tg.pop();
          out.push(tile);
        }
      }
      return norm({ ...h, groups: groups.filter((g) => g.length), out });
    });
  };
  const moveGroup = (id: string, from: number, to: number) =>
    patchHand(id, (h) => {
      if (from === to || to < 0 || to >= h.groups.length) return h;
      const groups = [...h.groups];
      const [g] = groups.splice(from, 1);
      groups.splice(to, 0, g);
      return { ...h, groups };
    });
  const removeHeld = () => {
    if (!held) return;
    const hd = held;
    setHeld(null);
    patchHand(hd.id, (h) => {
      const groups = h.groups.map((x) => [...x]);
      const out = [...h.out];
      (hd.g < 0 ? out : groups[hd.g])?.splice(hd.t, 1);
      return norm({ ...h, groups: groups.filter((g) => g.length), out });
    });
  };
  const pick = (key: string) => {
    if (!sel) return;
    if (mode === 'hands') {
      const ix0 = TYPES.findIndex((m) => m.key === key);
      if (ix0 < 0 || (used[key] ?? 0) >= copiesOf(ix0, deck)) return;
      patchHand(sel.id, (h) => norm({ ...h, out: [...h.out, key] }));
      return;
    }
    const setList = setLooseSets;
    const it = looseSets.find((x) => x.id === sel.id);
    if (!it) return;
    const ix = TYPES.findIndex((m) => m.key === key);
    const cur = it.sets[sel.set]?.[sel.tile];
    if (ix < 0 || ((used[key] ?? 0) >= copiesOf(ix, deck) && cur !== key)) return;
    const sets = it.sets.map((st) => [...st]);
    sets[sel.set][sel.tile] = key;
    // Move on to the next empty tile: the rest of this set, then the following sets.
    let next = { set: sel.set, tile: sel.tile };
    outer: for (let o = 0; o < sets.length; o++) {
      const si = (sel.set + o) % sets.length;
      for (let t = 0; t < sets[si].length; t++) {
        if (o === 0 && t <= sel.tile) continue;
        if (!sets[si][t]) {
          next = { set: si, tile: t };
          break outer;
        }
      }
    }
    setList((p) => p.map((x) => (x.id === it.id ? { ...x, sets } : x)));
    setSel({ id: it.id, ...next });
  };
  const clearSet = (id: string, si: number) => setLooseSets((p) => p.map((x) => (x.id === id ? { ...x, sets: x.sets.map((st, i) => (i === si ? st.map(() => null) : st)) } : x)));
  const removeItem = (id: string) => {
    setHands((p) => p.filter((x) => x.id !== id));
    setLooseSets((p) => p.filter((x) => x.id !== id));
    setSel((s) => (s?.id === id ? null : s));
  };
  const builtHands = useMemo(
    () =>
      hands.map((it, n) => ({ id: it.id, title: it.title ?? `Hand ${n + 1}`, groups: it.groups, left: it.out, note: '', remove: () => removeItem(it.id), item: null as Item | null, hand: it as HandItem | null })),
    [hands] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const builtSets = useMemo(() => {
    const groups = looseSets.map((it) => it.sets[0]).filter((st) => st.every((k) => k)) as string[][];
    return groups.length ? [{ id: 'loose', title: 'Sets you built', groups, left: [] as string[], note: '', remove: () => setLooseSets([]), item: null as Item | null, hand: null as HandItem | null }] : [];
  }, [looseSets]);
  const scored = (mode === 'hands' ? builtHands : builtSets).map((h) => {
    const hp = scoreTileGroups(h.groups, allDiff);
    const extras: Array<{ label: string; points: number }> = [];
    if (scoring.baseWinPoints) extras.push({ label: 'Win', points: scoring.baseWinPoints });
    if (concealed && scoring.concealed) extras.push({ label: 'Fully concealed', points: scoring.concealed });
    if (selfDraw && scoring.selfDraw) extras.push({ label: 'Self-draw', points: scoring.selfDraw });
    if (locked && scoring.lockedWin) extras.push({ label: 'Locked hand', points: scoring.lockedWin });
    if (locked && lockedEarly && scoring.earlyLock) extras.push({ label: 'Locked early', points: scoring.earlyLock });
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
        {!collapsed && mode === 'hands' && <CopyAllExamplesButton label="Copy all hands" hands={hands.map((h, n) => ({ groups: h.groups, left: h.out, title: h.title ?? `Hand ${n + 1}` }))} />}
        {!collapsed && (
          <button type="button" onClick={() => { if (mode === 'hands') { setHands([]); } else setLooseSets([]); setSel(null); setPaste(''); setPasteMsg(''); }} className="ml-auto px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:border-white/30">
            Clear
          </button>
        )}
      </div>
      {!collapsed && (
        <div className="mt-3 space-y-3">
          <div className="text-[11px] text-[#8DB8A2]">
            {mode === 'hands'
              ? `Add a hand: it comes with ${shape.length} empty sets (${shape.join(' + ')} tiles). Click a set to edit it, click one of its tiles to change just that tile, then pick tiles below.`
              : 'Add a set, then click its tiles and pick tiles below.'}{' '}
            Points use the deck's rules as they are now (types switched off don't count). Everything here is saved with your saves.
          </div>
          <div className="flex flex-wrap gap-2">
            {mode === 'hands' ? (
              <button type="button" onClick={addHand} className="px-3 py-1.5 rounded-lg text-xs border border-emerald-400/50 text-emerald-300 hover:bg-white/10">+ Hand</button>
            ) : (
              <>
                <button type="button" onClick={() => addSet(3)} className="px-3 py-1.5 rounded-lg text-xs border border-emerald-400/50 text-emerald-300 hover:bg-white/10">+ Set</button>
                <button type="button" onClick={() => addSet(4)} className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10">+ Four</button>
                <button type="button" onClick={() => addSet(2)} className="px-3 py-1.5 rounded-lg text-xs border border-white/15 hover:bg-white/10">+ Pair</button>
              </>
            )}
          </div>
          {mode === 'hands' && (
          <div className="rounded-lg bg-[#12392A] border border-white/10 p-2 space-y-1.5">
            <div className="text-[11px] text-[#DCEBE2] font-semibold">Load hands from a game (paste one or several copied game states)</div>
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={2} placeholder='Paste the text from the in-game "Copy game state" button' className="w-full bg-[#0C2A1D] border border-white/15 rounded px-2 py-1 text-[11px] font-mono" />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={!paste.trim()} onClick={loadState} className="px-3 py-1 rounded-lg text-xs border border-emerald-400/50 text-emerald-300 hover:bg-white/10 disabled:opacity-40">Show this hand</button>
              {pasteMsg && <span className="text-[11px] text-[#BCD6C6]">{pasteMsg}</span>}
            </div>
          </div>
          )}
          {mode === 'sets' && looseSets.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {looseSets.map((it) => (
                <div key={it.id}>
                  <SetBox
                    slots={it.sets[0]}
                    active={sel?.id === it.id}
                    activeTile={sel?.id === it.id ? sel.tile : -1}
                    allDiff={allDiff}
                    onPickSet={() => setSel({ id: it.id, set: 0, tile: Math.max(0, it.sets[0].findIndex((k) => !k)) })}
                    onPickTile={(t) => setSel({ id: it.id, set: 0, tile: t })}
                    onClear={() => clearSet(it.id, 0)}
                  />
                  <button type="button" onClick={() => removeItem(it.id)} className="text-[10px] text-red-300 hover:underline">delete set</button>
                </div>
              ))}
            </div>
          )}
          {sel && list.some((x) => x.id === sel.id) ? (
            <div className="flex flex-wrap gap-0.5 max-h-40 overflow-auto rounded-lg bg-[#0C2A1D] border border-[#C48A3F]/40 p-2">
              {TYPES.map((m, i) => {
                const left = copiesOf(i, deck) - (used[m.key] ?? 0);
                return (
                  <button key={m.key} type="button" disabled={left <= 0} onClick={() => pick(m.key)} title={`${m.label} (${left} left)`} className="disabled:opacity-25">
                    <SketchTile tile={TILE_META[m.key]} size="dict" />
                  </button>
                );
              })}
            </div>
          ) : (
            list.length > 0 && <div className="text-[11px] text-[#8DB8A2]">Click a set or a tile to choose what to fill in.</div>
          )}
          <div className="flex flex-wrap gap-3 text-[11px] text-[#DCEBE2]">
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={selfDraw} onChange={(e) => setSelfDraw(e.target.checked)} /> Self-draw</label>
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={concealed} onChange={(e) => setConcealed(e.target.checked)} /> Fully concealed</label>
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} /> Locked hand</label>
            {locked && <label className="inline-flex items-center gap-1"><input type="checkbox" checked={lockedEarly} onChange={(e) => setLockedEarly(e.target.checked)} /> Locked early</label>}
          </div>
          {scored.map((h, hi) => {
            const isOpen = !h.hand || openIds.has(h.id);
            const paid = new Set(h.hp.paidTypes ?? []);
            const typeNames = (h.hp.matchedTypes ?? []).filter((m) => m.id && paid.has(m.id)).map((m) => m.name);
            const it = h.hand;
            return (
              <div
                key={h.id}
                onClick={() => it && !it.locked && setSel({ id: it.id, set: 0, tile: 0 })}
                onDragOver={(e) => { if (dragId && it) e.preventDefault(); }}
                onDrop={() => {
                  if (!dragId || !it || dragId === it.id) return;
                  setHands((prev) => {
                    const from = prev.find((x) => x.id === dragId);
                    if (!from) return prev;
                    const rest = prev.filter((x) => x.id !== dragId);
                    const at = rest.findIndex((x) => x.id === it.id);
                    rest.splice(at, 0, from);
                    return rest;
                  });
                  setDragId(null);
                }}
                className={`rounded-lg bg-[#12392A] border px-2 py-1.5 text-[11px] text-[#BCD6C6] space-y-0.5 ${dragId && dragId === it?.id ? 'opacity-50 border-[#C48A3F]' : 'border-white/10'}`}
              >
                <div
                  className="flex items-center gap-2 text-[#DCEBE2] font-semibold"
                  draggable={!!it}
                  onDragStart={() => it && setDragId(it.id)}
                  onDragEnd={() => setDragId(null)}
                  title={it ? 'Drag to reorder hands' : undefined}
                >
                  {it && (
                    <button type="button" onClick={() => toggleOpen(h.id)} className="p-0.5 rounded hover:bg-white/10" aria-expanded={isOpen} aria-label="Expand or collapse this hand">
                      <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                    </button>
                  )}
                  <span className="shrink-0">{scored.length > 1 || h.title !== 'Sets you built' ? `${hi + 1}. ` : ''}{h.title}</span>
                  {it && !isOpen && (
                    <span className="ml-auto min-w-0 text-right font-normal text-[#BCD6C6] truncate" title={typeNames.join(', ')}>
                      <span className="text-[#8DB8A2]">{typeNames.length ? typeNames.join(', ') : 'no hand type'}</span> · <strong className="text-emerald-300 tabular-nums">{h.total} pts</strong>
                    </span>
                  )}
                  <span className={`${it && !isOpen ? '' : 'ml-auto'} shrink-0 flex items-center gap-2 font-normal`}>
                    {it && (
                      <>
                        <button type="button" onClick={() => setHands((p) => { const i = p.findIndex((x) => x.id === it.id); if (i <= 0) return p; const n = [...p]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} className="hover:text-white" title="Move up">▲</button>
                        <button type="button" onClick={() => setHands((p) => { const i = p.findIndex((x) => x.id === it.id); if (i < 0 || i >= p.length - 1) return p; const n = [...p]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })} className="hover:text-white" title="Move down">▼</button>
                      </>
                    )}
                    {it?.locked && (
                      <button type="button" onClick={() => { setHands((p) => p.map((x) => (x.id === it.id ? { ...x, locked: false } : x))); setOpenIds((p) => new Set(p).add(it.id)); }} className="text-[11px] text-emerald-300 hover:underline" title="Edit this hand's sets and tiles">Edit</button>
                    )}
                    <CopyExampleButton groups={h.groups} left={h.left} title={h.title} />
                    <button type="button" onClick={h.remove} className="text-[11px] text-red-300 hover:underline" title="Delete this hand from the scoring test">Delete</button>
                  </span>
                </div>
                {isOpen && (
                  <>
                    {it && (
                      <div className="flex flex-wrap gap-3 py-1 items-start">
                        {it.groups.map((g, gi) => (
                          <FreeGroup
                            key={gi}
                            tiles={g}
                            allDiff={allDiff}
                            readOnly={!!it.locked}
                            heldIdx={held && held.id === it.id && held.g === gi ? held.t : -1}
                            onTile={(t) => {
                              if (held && held.id === it.id && !(held.g === gi && held.t === t)) {
                                moveTile(it.id, held, gi);
                                setHeld(null);
                              } else setHeld(held && held.id === it.id && held.g === gi && held.t === t ? null : { id: it.id, g: gi, t });
                            }}
                            onBox={() => {
                              if (held && held.id === it.id) {
                                moveTile(it.id, held, gi);
                                setHeld(null);
                              }
                            }}
                            onTileDragStart={(t) => setDrag({ kind: 'tile', id: it.id, g: gi, t })}
                            onDropHere={() => {
                              if (drag?.kind === 'tile' && drag.id === it.id) moveTile(it.id, drag, gi);
                              else if (drag?.kind === 'group' && drag.id === it.id) moveGroup(it.id, drag.g, gi);
                              setDrag(null);
                            }}
                            onGroupDragStart={() => setDrag({ kind: 'group', id: it.id, g: gi })}
                            onLeft={() => moveGroup(it.id, gi, gi - 1)}
                            onRight={() => moveGroup(it.id, gi, gi + 1)}
                          />
                        ))}
                        {!it.locked && (() => {
                          const remain = [...shape];
                          for (const g of it.groups) {
                            const i = remain.indexOf(g.length);
                            if (i >= 0) remain.splice(i, 1);
                          }
                          const tiles = it.groups.reduce((n, g) => n + g.length, 0) + it.out.length;
                          return tiles < dealSize
                            ? remain.map((n, i) => (
                                <div key={`ph${i}`} className="max-w-[240px] opacity-70" title="Empty set still to fill">
                                  <div className="flex gap-0.5 p-1 rounded-lg border border-dashed border-white/15">
                                    {Array.from({ length: n }, (_x, k) => <span key={k} className="block w-6 h-[30px] rounded-[5px] border border-dashed border-white/25" />)}
                                  </div>
                                </div>
                              ))
                            : null;
                        })()}
                        {(it.out.length > 0 || (!it.locked && held?.id === it.id)) && (
                          <FreeGroup
                            tiles={it.out}
                            allDiff={allDiff}
                            readOnly={!!it.locked}
                            leftOver
                            heldIdx={held && held.id === it.id && held.g === -1 ? held.t : -1}
                            onTile={(t) => {
                              if (held && held.id === it.id && !(held.g === -1 && held.t === t)) {
                                moveTile(it.id, held, -1);
                                setHeld(null);
                              } else setHeld(held && held.id === it.id && held.g === -1 && held.t === t ? null : { id: it.id, g: -1, t });
                            }}
                            onBox={() => {
                              if (held && held.id === it.id) {
                                moveTile(it.id, held, -1);
                                setHeld(null);
                              }
                            }}
                            onTileDragStart={(t) => setDrag({ kind: 'tile', id: it.id, g: -1, t })}
                            onDropHere={() => {
                              if (drag?.kind === 'tile' && drag.id === it.id) moveTile(it.id, drag, -1);
                              setDrag(null);
                            }}
                          />
                        )}
                      </div>
                    )}
                    {it && !it.locked && (
                      <div className="text-[10px] text-[#8DB8A2]">
                        Pick tiles below to add them; three tiles that make a set group themselves. Drag a tile (or click it, then click a set) to move it.
                        {held?.id === it.id && <button type="button" onClick={removeHeld} className="ml-2 text-red-300 hover:underline">Remove the picked tile</button>}
                      </div>
                    )}
                    {it && (
                      <textarea
                        value={it.notes ?? ''}
                        onChange={(e) => patchHand(it.id, (x) => ({ ...x, notes: e.target.value }))}
                        onClick={(e) => e.stopPropagation()}
                        rows={2}
                        placeholder="Notes about this hand (saved with it)"
                        className="w-full mt-1 bg-[#0C2A1D] border border-white/15 rounded px-2 py-1 text-[11px]"
                      />
                    )}
                    {h.note && <div className="text-amber-300">{h.note}</div>}
                    {h.groups.length > 0 && <Breakdown groups={h.groups} allDiff={allDiff} hideSets={!!it} />}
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
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
