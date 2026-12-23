import { useCallback, useEffect, useMemo, useState } from 'react';
import { activateDeck, activeScoring, claimScopeFor, classifyTriple, generateGroups, groupMatchesSlot, makeGroup, scoreTileGroups, slotSize, type ConstructorSpec } from '../../../shared/mauveProbability.ts';
import { PROP_NAME, TYPES, TYPE_INDEX } from '../../../shared/deckConfig.ts';
import type { DeckGameDef } from '../../../shared/deckGame.ts';
import { loadPlayableDecks, resolveMainDeck } from '../../deckPlay.ts';
import { getDevValues, useDevValues } from '../../devpanel/devSettings.ts';
import { calcKey, getCachedResult } from '../sketcher/resultCache.ts';
import { handTypesOfDeck, qualify, vizScoring } from '../viz/vizModel.ts';
import { valueName } from '../viz/vizScene.ts';
import type { CalcItem } from './padModel.ts';

export interface Study { id: string; name: string; kind?: 'set' | 'hand'; off?: boolean; points?: number; spec: ConstructorSpec; manual?: string[][][]; savedExamples?: { examples: string[][][]; diverse?: string[][] } }
export interface PadDeck { deck: DeckGameDef; sets: Study[]; hands: Study[]; props: string[]; typeName: Map<string, { name: string; points: number }> }

const DECKS_KEY = 'mauvejaune.sketcher.variants.v1';
export interface DeckName { id: string; name: string }
/**
 * A sketcher deck by id, made active for scoring, and the decks there are to choose from. Without that deck in this browser: the main deck.
 * It is read again only when something about it can have changed: another tab saved the decks, or settings with a deck in them arrived from GitHub.
 * Nothing runs in between. A hidden page waits until it is looked at.
 */
export function usePadDeck(id: string): { d: PadDeck | null; decks: DeckName[] } {
  const vals = useDevValues();
  const [got, setGot] = useState<{ deck: DeckGameDef | null; decks: DeckName[]; sig: string; own: boolean }>(() => readDeck(id, getDevValues()));
  const again = useCallback(() => setGot((o) => { const n = readDeck(id, getDevValues()); return n.sig === o.sig ? o : n; }), [id]);
  useEffect(again, [again]);
  // The settings only matter while the main deck stands in for the chosen one.
  const main = got.own ? null : vals;
  useEffect(() => { if (main) again(); }, [main, again]);
  useEffect(() => {
    let wait: ReturnType<typeof setTimeout> | undefined;
    let stale = false;
    const run = () => { if (document.hidden) { stale = true; return; } stale = false; again(); };
    const soon = () => { clearTimeout(wait); wait = setTimeout(run, 150); };
    const onStore = (e: StorageEvent) => { if (e.key === DECKS_KEY || e.key === null) soon(); };
    const onShow = () => { if (stale && !document.hidden) soon(); };
    window.addEventListener('storage', onStore);
    window.addEventListener('chroma-settings-status', soon);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(wait);
      window.removeEventListener('storage', onStore);
      window.removeEventListener('chroma-settings-status', soon);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [again]);
  const deck = got.deck;
  const d = useMemo(() => {
    if (!deck) return null;
    activateDeck(deck.cfg, vizScoring(deck));
    const all = ((deck.studies ?? []) as unknown as Study[]).filter((s) => !s.off && s.spec?.slots?.[0]);
    const byPts = (a: Study, b: Study) => (a.points ?? 0) - (b.points ?? 0) || a.name.localeCompare(b.name);
    return {
      deck,
      sets: all.filter((s) => s.kind === 'set').sort(byPts),
      hands: all.filter((s) => (s.kind ?? 'hand') === 'hand').sort(byPts),
      props: [...deck.cfg.props] as string[],
      typeName: new Map(handTypesOfDeck().map((t) => [t.id, { name: t.name, points: t.points }])),
    };
  }, [deck]);
  return { d, decks: got.decks };
}
function readDeck(id: string, vals: ReturnType<typeof getDevValues>): { deck: DeckGameDef | null; decks: DeckName[]; sig: string; own: boolean } {
  const all = loadPlayableDecks();
  const own = all.find((x) => x.id === id);
  const deck = own ?? resolveMainDeck(all, vals);
  const decks = all.map((x) => ({ id: x.id, name: x.name }));
  return { deck, decks, own: !!own, sig: JSON.stringify([decks, deck && [deck.id, deck.name, deck.cfg, deck.deck, deck.dealSize, deck.scoring, deck.studies]]) };
}

/** Examples of a hand type: made by hand, then calculated in this browser, else the ones saved with the deck. */
export function handExamples(d: PadDeck, s: Study): string[][][] {
  const k = d.deck;
  const r = getCachedResult(calcKey(s.spec, k.deck, k.allDiff, k.dealSize, k.cfg, k.scoring))?.result;
  const found = r?.examples?.length ? (r.examples as string[][][]) : s.savedExamples?.examples ?? [];
  const div = (r?.diverseExample as string[][] | undefined) ?? s.savedExamples?.diverse;
  const seen = new Set<string>();
  return [...(s.manual ?? []), ...(div ? [div] : []), ...found].filter((h) => { const g = JSON.stringify(h); return h?.length > 0 && !seen.has(g) && !!seen.add(g); });
}
/** Every set of a set type that this deck can make. */
export const setsOf = (d: PadDeck, s: Study): string[][] => generateGroups(s.spec.slots[0], d.deck.deck).map((g) => g.tiles.map((i) => TYPES[i].key));

const known = (g: string[]) => g.length > 0 && g.every((k) => TYPE_INDEX[k] !== undefined);
export function setLabel(d: PadDeck, g: string[]): string {
  if (g.length === 2) return 'Pair';
  const hit = matchedSetTypes(d, g)[0];
  if (hit) return hit.name;
  if (g.length === 3) return classifyTriple(g, true)?.label ?? 'Not a set';
  return g.length === 4 && g.every((k) => k === g[0]) ? 'Quad' : `${g.length} tiles`;
}
function matchedSetTypes(d: PadDeck, g: string[]): Study[] {
  if (!known(g)) return [];
  const gt = makeGroup(g.map((k) => TYPE_INDEX[k]));
  return d.sets.filter((s) => slotSize(s.spec.slots[0]) === g.length && groupMatchesSlot(gt, s.spec.slots[0])).sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
}
export function setProps(d: PadDeck, g: string[]): Array<{ prop: string; text: string; same: boolean }> {
  return d.props.map((p) => {
    const vals: string[] = [];
    let sp = 0;
    for (const k of g) {
      const t = TYPES[TYPE_INDEX[k]];
      const v = t && !t.special ? String(t.props[p] ?? '') : '';
      if (v) vals.push(v); else sp++;
    }
    const uniq = [...new Set(vals)];
    const note = sp ? `${vals.length ? ', ' : ''}${sp} special` : '';
    const same = uniq.length === 1 && vals.length > 1;
    const what = same ? `all ${valueName(p, uniq[0])}` : uniq.length === vals.length && vals.length > 1 ? `all different (${vals.map((v) => valueName(p, v)).join(', ')})` : vals.map((v) => valueName(p, v)).join(', ');
    return { prop: PROP_NAME[p] ?? p, text: what + note, same };
  });
}
export interface SetInfo { label: string; points: number; types: Array<{ name: string; points: number }>; claim?: string; props: ReturnType<typeof setProps> }
export function setInfo(d: PadDeck, g: string[]): SetInfo {
  const claim = known(g) ? claimScopeFor(g) : undefined;
  return {
    label: setLabel(d, g),
    points: known(g) ? Math.round(scoreTileGroups([g], true).total) : 0,
    types: matchedSetTypes(d, g).map((s) => ({ name: s.name, points: s.points ?? 0 })),
    claim: claim === 'any' ? 'Anyone can claim it' : claim === 'next' ? 'Only the next player can claim it' : claim === 'none' ? 'Cannot be claimed' : undefined,
    props: setProps(d, g),
  };
}
export interface HandInfo { total: number; lines: Array<{ label: string; points: number }>; paid: Array<{ name: string; points: number }>; also: Array<{ name: string; points: number }> }
export function handInfo(d: PadDeck, groups: string[][]): HandInfo {
  const q = qualify({ id: '', title: '', groups, left: [] }, true);
  const nm = (id: string) => d.typeName.get(id) ?? { name: id, points: 0 };
  const s = scoreTileGroups(groups, true);
  return {
    total: q.total,
    lines: [...(s.setPoints ? [{ label: 'Sets', points: s.setPoints }] : []), ...s.bonuses.map((b) => ({ label: b.label, points: Math.round(b.points) })).filter((b) => b.points !== 0)],
    paid: q.linked.map(nm),
    also: q.replaced.map(nm),
  };
}

/** Points of a hand or a single set. The winning extras (self-draw, concealed, locked) use the deck's own values and count for hands only. */
export function pointsOf(d: PadDeck, kind: 'hand' | 'set', groups: string[][], win: Pick<CalcItem, 'selfDraw' | 'concealed' | 'locked'> = {}): number {
  if (kind === 'set') return setInfo(d, groups[0] ?? []).points;
  const S = activeScoring();
  const t = handInfo(d, groups).total + (win.selfDraw ? S.selfDraw : 0) + (win.concealed ? S.concealed : 0) + (win.locked ? S.lockedWin : 0);
  return Math.round(S.maxPoints ? Math.min(S.maxPoints, t) : t);
}

interface Fact { text: string; points?: number }
/** Remembers the answer for a hand or set as long as its tiles and the deck stay the same, so that moving things on the pad works nothing out again. */
function perDeck<T>(f: (d: PadDeck, kind: 'hand' | 'set', groups: string[][]) => T): (d: PadDeck, kind: 'hand' | 'set', groups: string[][]) => T {
  const seen = new WeakMap<string[][], { d: PadDeck; kind: string; v: T }>();
  return (d, kind, groups) => {
    const hit = seen.get(groups);
    if (hit && hit.d === d && hit.kind === kind) return hit.v;
    const v = f(d, kind, groups);
    seen.set(groups, { d, kind, v });
    return v;
  };
}
/** How many properties a set matches on. Identical tiles match on all of them; a group that is no set gives -1. */
function matchLevel(d: PadDeck, g: string[]): number {
  if (g.every((k) => k === g[0])) return d.props.length;
  const t = makeGroup(g.map((k) => TYPE_INDEX[k]));
  return t.anySpecial || d.props.some((p) => t.rel[p] === 'mixed') ? -1 : t.shared;
}
/** The deck's plain "matches on n properties" set type (no condition on which property or value). */
function plainType(d: PadDeck, n: number): Study | undefined {
  const kind = n >= d.props.length ? 'pure_triple' : `set_${n}same`;
  return d.sets.find((s) => {
    const sl = s.spec.slots[0];
    return slotSize(sl) === 3 && sl.kinds.length === 1 && (sl.kinds[0] as string) === kind && !sl.sequence && sl.specials !== 'only' && d.props.every((p) => { const r = sl.props?.[p]; return !r || (r.rel === 'any' && !r.values.length); });
  });
}
/**
 * Every hand type a hand meets (also the ones a higher type outranks when scoring), or every set type a set meets. For sets "at least" counts:
 * a 2-match set is also a 1-match set, a Triple is both, and a Quad is also a Triple.
 */
const typesOf = perDeck((d, kind, groups): Array<{ name: string; points: number }> => {
  if (kind === 'hand') { const h = handInfo(d, groups); return [...h.paid, ...h.also]; }
  const g = groups[0] ?? [];
  if (!known(g)) return [];
  const out = [...matchedSetTypes(d, g), ...(g.length === 4 && g.every((k) => k === g[0]) ? matchedSetTypes(d, g.slice(0, 3)) : [])].map((s) => ({ name: s.name, points: s.points ?? 0 }));
  if (g.length >= 3) for (let n = matchLevel(d, g); n > 0; n--) {
    const s = plainType(d, n);
    out.push({ name: s?.name ?? (n >= d.props.length ? 'Triple' : `${n}-match set`), points: s?.points ?? 0 });
  }
  return out;
});
/** Everything the similarities panel can say about one hand (or one set). Pairs do not count for the set lines, as in the rules. */
const factsOf = perDeck((d, kind, groups): Fact[] => {
  const out: Fact[] = [];
  const say = (text: string, points?: number) => { if (!out.some((f) => f.text === text)) out.push({ text, points }); };
  for (const t of typesOf(d, kind, groups)) say(t.name, t.points);
  const gs = groups.filter(known);
  const sets = gs.filter((g) => g.length >= 3).map((g) => ({ g, t: makeGroup(g.map((k) => TYPE_INDEX[k])), same: g.every((k) => k === g[0]) }));
  const nm = (p: string) => (PROP_NAME[p] ?? p).toLowerCase();
  const N = d.props.length;
  if (kind === 'hand' && sets.length) {
    // Identical tiles match on everything; a group that is no set (some values shared, some not) matches on nothing.
    const lvl = Math.min(...sets.map((s) => matchLevel(d, s.g)));
    for (let n = 1; n <= Math.min(lvl, N - 1); n++) say(`Every set is at least a ${n}-match set`);
    if (lvl === N) say('Every set is a Triple or a Quad');
    if (sets.every((s) => !s.same && s.t.shared === 0 && d.props.every((p) => s.t.rel[p] === 'diff'))) say('Every set is an Exclusive Set');
    for (const p of d.props) if (sets.every((s) => s.same || s.t.rel[p] === 'same')) say(`Each set has a single ${nm(p)}`);
  }
  const tiles = gs.flat().map((k) => TYPES[TYPE_INDEX[k]]);
  let whole = 0;
  const lines: string[] = [];
  for (const p of d.props) {
    // Same reading as the deck's hand types: a special tile has a color (and a fill if it was given one), otherwise it breaks the match. A Wild fill fits anything.
    const vals = new Set<string>();
    let broken = false;
    for (const t of tiles) {
      if (p === 'fill' && t.special && t.fillWild) continue;
      if (!t.special || p === 'color' || (p === 'fill' && t.specialFill)) vals.add(String(t.props[p] ?? ''));
      else broken = true;
    }
    if (broken || !vals.size) continue;
    if (vals.size === 1) { whole++; lines.push(`One ${nm(p)} across the whole hand`, `Every tile is ${valueName(p, [...vals][0])}`); }
    else if (vals.size === 2) lines.push(`Only two ${nm(p)}s`);
  }
  if (kind === 'hand') for (let n = 1; n <= whole; n++) say(`Whole hand matches on at least ${n} ${n === 1 ? 'property' : 'properties'}`);
  for (const l of lines) say(kind === 'set' ? l.replace('whole hand', 'whole set') : l);
  if (sets.some((s) => s.same && s.g.length === 3)) say('Has a Triple');
  if (sets.some((s) => s.same && s.g.length === 4)) say('Has a Quad');
  if (tiles.length) say(tiles.every((t) => t.special) ? 'Only special tiles' : tiles.some((t) => t.special) ? 'Has special tiles' : 'No special tiles');
  return out;
});
type In = { kind: 'hand' | 'set'; groups: string[][] };
export interface Shared { text: string; points?: number; /** Positions in the list of the hands or sets that have it. */ who: number[] }
/** Everything two or more of them share: by points first, then what has no points of its own (most widely shared first). */
export function similarities(d: PadDeck, list: In[]): Shared[] {
  const m = new Map<string, Shared>();
  list.forEach((h, i) => factsOf(d, h.kind, h.groups).forEach((f) => { const e = m.get(f.text); if (e) e.who.push(i); else m.set(f.text, { ...f, who: [i] }); }));
  return [...m.values()].filter((e) => e.who.length > 1).sort((a, b) => (b.points ?? -1) - (a.points ?? -1) || b.who.length - a.who.length);
}
/** The ones that have nothing in common with any other, going by the rows of similarities(). */
export const outliers = (rows: Shared[], n: number): number[] => { const some = new Set(rows.flatMap((r) => r.who)); return [...Array(n).keys()].filter((i) => !some.has(i)); };
/**
 * The highest type they share. Each hand is listed once, under the highest type it shares with another connected hand.
 * `all` is the highest type every one of them meets, `alone` the ones that share no type with any other.
 */
export function bestShared(d: PadDeck, list: In[]): { all: Shared | null; rows: Shared[]; alone: number[] } {
  const m = new Map<string, Shared>();
  list.forEach((h, i) => { for (const t of typesOf(d, h.kind, h.groups)) { const e = m.get(t.name); if (!e) m.set(t.name, { text: t.name, points: t.points, who: [i] }); else if (!e.who.includes(i)) e.who.push(i); } });
  const shared = [...m.values()].filter((e) => e.who.length > 1).sort((a, b) => b.points! - a.points! || b.who.length - a.who.length);
  const left = new Set(list.keys());
  const rows: Shared[] = [];
  for (const e of shared) {
    const who = e.who.filter((i) => left.has(i));
    if (!who.length) continue;
    who.forEach((i) => left.delete(i));
    rows.push({ ...e, who });
  }
  return { all: shared.find((e) => e.who.length === list.length) ?? null, rows, alone: [...left] };
}
