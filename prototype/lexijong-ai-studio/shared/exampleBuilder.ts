/**
 * Generate examples for a hand type by BUILDING hands from its rules (no counting, no odds):
 * the most restrictive groups are placed first (e.g. the groups that must be specials), the whole-hand conditions
 * (one color, two fills, a family of shapes, ...) are decided up front and used to leave out every tile that could
 * not fit, and the rest is filled in group by group, backing up when a choice does not fit.
 * The finished hand is always checked by the real scorer, so only hands that pay this very type are returned.
 *
 * Call activateDeck(config, scoring) first (the engine must know the deck and the type's own scoring rule).
 */
import { outrankedDetail } from './outranked.ts';
import { fallbackFor } from './exampleFallback.ts';
import { jackpotWin, jackpotSecond, type PlayerLook } from './jackpot.ts';
import {
  handFitsType,
  PROPS,
  TYPES,
  activeScoring,
  copiesOf,
  generateGroups,
  makeGroup,
  onePropertyKeysOk,
  onePropertyWin,
  quadsOn,
  sharedNeed,
  scoreTileGroups,
  slotSize,
  specialsSetGroups,
  isSpecialsSet,
  tileInFamily,
  type ConstructorSpec,
  type DeckSpec,
  type GroupType,
  type HandPropMode,
  useSpecMix,
  typeGroupOf,
} from './mauveProbability.ts';
import type { CustomHandRule } from './deckScoring.ts';

/**
 * The scoring to activate before building: the type's own rule must be in it, so hands can be checked against it.
 * A type that is off or has no points is added with 1 point (it is only used to check the hands, never saved).
 */
export function scoringForBuild<S extends { customHandRules?: CustomHandRule[] }>(scoring: S, study: { id: string; name?: string; spec: ConstructorSpec }): S {
  if ((scoring.customHandRules ?? []).some((r) => r.conId === study.id)) return scoring;
  const m = study.spec.uniform ? study.spec.numSets : Math.min(study.spec.numSets, study.spec.slots.length);
  const rule: CustomHandRule = {
    id: `hcon:${study.id}`,
    name: study.name || 'Hand type',
    points: 1,
    slots: Array.from({ length: m }, (_x, i) => (study.spec.uniform ? study.spec.slots[0] : study.spec.slots[i])),
    conId: study.id,
    hand: study.spec.hand,
  };
  return { ...scoring, customHandRules: [...(scoring.customHandRules ?? []), rule] };
}

export interface BuildOptions {
  allDiff?: boolean;
  /** The hand type's id (examples must be paid under it). */
  studyId: string;
  /** How many new examples to return at most. */
  want: number;
  /** Examples the type already has (never repeated). */
  existing?: string[][][];
  /** Stop looking after this many milliseconds. */
  maxMs?: number;
  seed?: number;
  /** Probability of every type by id: a hand that also fits a higher-paying (or, at equal points, rarer) switched-on type is not an example of this one. */
  oddsById?: Record<string, number>;
  /** The type is off or has no points: nothing is paid under it, so a hand only has to fit its rules. */
  unpaid?: boolean;
}

export interface BuildResult {
  examples: string[][][];
  /** Hands completed and checked (valid or not). */
  checked: number;
  ms: number;
  /** Why fewer than wanted were found. */
  note?: string;
  /** The hands are paid as another, higher type: no hand of the type's own was found (shared/exampleFallback.ts). */
  fallback?: boolean;
}

const sigOf = (ex: string[][]): string => ex.map((g) => [...g].sort().join('.')).sort().join('|');

function rng(seed: number): () => number {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x100000000;
  };
}

const tileVal = (ti: number, p: string): string | undefined => {
  const t = TYPES[ti];
  if (t.special) return p === 'color' ? t.props[p] : p === 'fill' && t.specialFill ? t.props[p] : undefined;
  return t.props[p];
};

/** "Every hand found also fits One Color - S, which pays more (17 vs 15)." for the (up to 3) types that take the hands. */
function outrankNote(m: Map<string, { n: number; points: number; myPoints: number }>): string {
  const list = [...m.entries()].sort((a, b) => b[1].points - a[1].points || b[1].n - a[1].n).slice(0, 2);
  const parts = list.map(([name, e]) => (e.points > e.myPoints ? `${name}, which pays more (${e.points} vs ${e.myPoints})` : `${name}, which is rarer and pays the same (${e.points})`));
  return `No example to show: every hand found for this type also fits ${parts.join(' and ')}, so it is paid as that instead. Nothing is wrong with this type's rules.`;
}

/**
 * Jackpot hand types (shared/jackpot.ts): the Specials set, one P1 set in each regular color, and a 14th tile that depends on the player's identity.
 * Built directly. The 14th tile (and the identity it needs, for Jackpot+ and Jackpot any) is picked first, then the hand is judged by the real jackpot check.
 */
function buildJackpotExamples(specIn: ConstructorSpec, deck: DeckSpec, opts: BuildOptions): BuildResult {
  const t0 = Date.now();
  const maxMs = opts.maxMs ?? 2500;
  const j = specIn.hand.jackpot as { extra: 'special' | 'color' | 'any'; concealed?: boolean };
  if (onePropertyWin()) {
    return { examples: [], checked: 0, ms: 0, note: 'This hand can never win in this deck: a winning hand here keeps all its regular tiles to one color, one shape or one fill, and the Jackpot needs three colors.' };
  }
  let seed = opts.seed ?? 4321;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = <T,>(a: T[]): T => a[Math.floor(rand() * a.length)];
  const specials = TYPES.map((t, i) => (t.special ? i : -1)).filter((i) => i >= 0);
  const colors = [...new Set(TYPES.filter((t) => !t.special).map((t) => t.color))];
  const cap = (i: number) => copiesOf(i, deck);
  const props = PROPS.filter((p) => p !== 'color' && p !== 'count');
  // every triple of one color whose tiles all differ in every property
  const triples: Record<string, number[][]> = {};
  for (const c of colors) {
    const tiles = TYPES.map((t, i) => (!t.special && t.color === c && cap(i) >= 1 ? i : -1)).filter((i) => i >= 0);
    const out: number[][] = [];
    for (let a = 0; a < tiles.length; a++) for (let b = a + 1; b < tiles.length; b++) for (let d = b + 1; d < tiles.length; d++) {
      const g = [tiles[a], tiles[b], tiles[d]];
      if (props.every((p) => new Set(g.map((i) => (TYPES[i].props as Record<string, string>)[p])).size === 3)) out.push(g);
    }
    triples[c] = out;
  }
  if (colors.length !== 3 || specials.length < 2 || colors.some((c) => !triples[c].length) || specials.some((i) => cap(i) < 1)) {
    return { examples: [], checked: 0, ms: Date.now() - t0, note: 'No Jackpot hand exists in this deck: it needs 3 regular colors with a set of 3 tiles that all differ, and the special tiles.' };
  }
  const seen = new Set<string>((opts.existing ?? []).map((e) => sigOf(e)));
  const picked: string[][][] = [];
  let checked = 0;
  while (picked.length < opts.want && Date.now() - t0 < maxMs && checked < 20000) {
    checked++;
    const sets = colors.map((c) => pick(triples[c]));
    const used = new Map<number, number>();
    for (const i of [...specials, ...sets.flat()]) used.set(i, (used.get(i) ?? 0) + 1);
    // the 14th tile
    const pool = j.extra === 'special' ? specials : j.extra === 'color' ? specials : TYPES.map((_t, i) => i);
    const x = pick(pool);
    if ((used.get(x) ?? 0) + 1 > cap(x)) continue;
    const mx = TYPES[x];
    // the player this hand wins for: Jackpot+ = the 14th tile's color; Jackpot any = one property the 14th tile shares
    let look: PlayerLook | null = null;
    if (j.extra === 'color') look = { colors: [mx.color], symbols: [], shapes: [], fills: [] };
    else if (j.extra === 'any') {
      const how = pick(['color', 'shape', 'fill']);
      look = { colors: [], symbols: [], shapes: [], fills: [] };
      if (how === 'color') look.colors.push(mx.color);
      else if (how === 'shape') { if (mx.special) look.symbols.push(mx.special); else look.shapes.push((mx.props as Record<string, string>).shape); }
      else if (mx.special) look.fills.push(mx.fillWild ? '*' : (mx.specialFill ?? 'outlined'));
      else look.fills.push((mx.props as Record<string, string>).fill);
    }
    const groups = [specials.map((i) => TYPES[i].key as string), ...sets.map((g) => g.map((i) => TYPES[i].key as string)), [TYPES[x].key as string]];
    const sg = sigOf(groups);
    if (seen.has(sg)) continue;
    if (!jackpotWin(groups.flat() as never, [], { extra: j.extra, concealed: j.concealed }, look)) continue;
    // (Jackpots are paid by their own rule, not by scoreTileGroups, so a paid check here would reject every hand; jackpotWin above is the judge. Blank points do not matter either.)
    seen.add(sg);
    picked.push(groups);
  }
  const who = j.extra === 'special' ? '' : j.extra === 'color' ? ' The 14th tile is a special in the player\'s own color.' : ' The 14th tile shares the player\'s color, shape or fill.';
  return { examples: picked, checked, ms: Date.now() - t0, note: picked.length ? `Jackpot: nothing exposed, 14 tiles.${who}` : 'No Jackpot hand found.' };
}

/**
 * JP7 hand types (shared/jackpot.ts, COLOR EXPANDED): the Specials set of four, the set of the three new specials, two all-different sets with no repeated tile and one loose
 * special. Built directly, then judged by the real jackpot check.
 */
function buildJp7Examples(specIn: ConstructorSpec, deck: DeckSpec, opts: BuildOptions): BuildResult {
  const t0 = Date.now();
  const maxMs = opts.maxMs ?? 2500;
  const j = specIn.hand.jackpot as { kind?: 'jp7' | 'jj7'; pair?: 'special' | 'own' | 'color' | 'any' | 'plain' | 'identity'; second?: string[]; secondGroup?: string; claimAny?: boolean };
  const jj = j.kind === 'jj7';
  if (onePropertyWin()) return { examples: [], checked: 0, ms: 0, note: 'This hand can never win in this deck: a winning hand here keeps all its regular tiles to one color, one shape or one fill.' };
  let seed = opts.seed ?? 4321;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = <T,>(a: T[]): T => a[Math.floor(rand() * a.length)];
  const second = jackpotSecond(j as never);
  const specials = TYPES.map((t, i) => (t.special ? i : -1)).filter((i) => i >= 0);
  const four = specials.filter((i) => !second.has(TYPES[i].special!));
  const three = specials.filter((i) => second.has(TYPES[i].special!));
  const cap = (i: number) => copiesOf(i, deck);
  const regular = TYPES.map((t, i) => (!t.special && cap(i) >= 1 ? i : -1)).filter((i) => i >= 0);
  if (!four.length || !three.length || specials.some((i) => cap(i) < 2)) return { examples: [], checked: 0, ms: 0, note: 'No JP7 hand exists in this deck: it needs the four original specials and the three new ones, with two copies of each.' };
  const props = PROPS.filter((p) => p !== 'count');
  const isP0 = (g: number[]) => props.every((p) => new Set(g.map((i) => (TYPES[i].props as Record<string, string>)[p])).size === 3);
  const seen = new Set<string>((opts.existing ?? []).map((e) => sigOf(e)));
  const picked: string[][][] = [];
  let checked = 0;
  while (picked.length < opts.want && Date.now() - t0 < maxMs && checked < 20000) {
    checked++;
    const used = new Set<number>();
    const sets: number[][] = [];
    for (let s = 0; s < 2; s++) {
      // an All Different set built on purpose: each next tile differs from the ones before in every property
      const g: number[] = [];
      for (let k = 0; k < 3; k++) {
        const ok = regular.filter((x) => !used.has(x) && g.every((y) => props.every((p) => (TYPES[x].props as Record<string, string>)[p] !== (TYPES[y].props as Record<string, string>)[p])));
        if (!ok.length) break;
        const x = pick(ok); used.add(x); g.push(x);
      }
      if (g.length !== 3 || !isP0(g)) break;
      sets.push(g);
    }
    if (sets.length !== 2) continue;
    const x = pick(jj && (j.pair === 'any' || j.pair === 'plain') ? (j.pair === 'plain' ? regular : TYPES.map((_t, i) => i)) : specials);
    let look: PlayerLook | null = j.pair === 'color' ? { colors: [TYPES[x].color], symbols: [], shapes: [], fills: [] } : null;
    if (j.pair === 'identity') {
      // the player's identity matches the special pair in one of color, shape or fill (picked at random among the ones the tile has)
      const m = TYPES[x];
      const ways: PlayerLook[] = [{ colors: [m.color], symbols: [], shapes: [], fills: [] }, { colors: [], symbols: [m.special!], shapes: [], fills: [] }];
      if (m.specialFill) ways.push({ colors: [], symbols: [], shapes: [], fills: [m.specialFill] });
      look = pick(ways);
    }
    const need = (i: number) => (jj ? 2 : 1) + (specials.includes(i) ? 1 : 0) + (j.pair === 'plain' ? 0 : sets.flat().filter((y) => y === i).length) + (j.pair === 'plain' ? sets.flat().filter((y) => y === i).length : 0);
    if (need(x) > cap(x)) continue;
    const loose = jj ? [TYPES[x].key as string, TYPES[x].key as string] : [TYPES[x].key as string];
    const groups = [four.map((i) => TYPES[i].key as string), three.map((i) => TYPES[i].key as string), ...sets.map((g) => g.map((i) => TYPES[i].key as string)), loose];
    const sg = sigOf(groups);
    if (seen.has(sg)) continue;
    const expo = jj ? [groups[0]] : [];
    const inHand = jj ? groups.slice(1).flat() : groups.flat();
    if (!jackpotWin(inHand as never, expo as never, specIn.hand.jackpot as never, look)) continue;
    // (Jackpots are paid by their own rule, so jackpotWin above is the judge; blank points do not matter.)
    seen.add(sg);
    picked.push(groups);
  }
  const who = jj ? (j.pair === 'identity' ? " The pair is a special that matches the player's identity in color, shape or fill." : j.pair === 'plain' ? ' The pair is a regular tile that appears nowhere else in the hand.' : j.pair === 'color' ? " The pair is a special in the player's own color." : j.pair === 'any' ? ' The pair is any two identical tiles.' : ' The pair is any special.') : j.pair === 'color' ? " The loose tile is a second copy of a special in the player's own color." : ' The loose tile is a second copy of any special.';
  return { examples: picked, checked, ms: Date.now() - t0, note: picked.length ? (jj ? `JJ7: the four flat specials exposed, 15 tiles.${who}` : `JP7: nothing exposed, 14 tiles.${who}`) : jj ? 'No JJ7 hand found.' : 'No JP7 hand found.' };
}

export function buildExamples(specIn: ConstructorSpec, deck: DeckSpec, opts: BuildOptions): BuildResult {
  if ((specIn.hand?.jackpot?.kind === 'jp7' || specIn.hand?.jackpot?.kind === 'jj7')) return buildJp7Examples(specIn, deck, opts);
  if (specIn.hand?.jackpot) return buildJackpotExamples(specIn, deck, opts);
  const spec = quadsOn(specIn);
  useSpecMix(spec);
  const t0 = Date.now();
  const maxMs0 = opts.maxMs ?? 2500;
  // Types that may show fallback hands (shared/exampleFallback.ts) search three times as long for a hand of their own before giving up.
  const useFallback = fallbackFor(opts.studyId) && !opts.unpaid;
  const maxMsLong = useFallback ? maxMs0 * 3 : maxMs0;
  const maxMs = maxMs0;
  const rand = rng(opts.seed ?? 12345);
  const allDiff = Boolean(opts.allDiff);
  const m = spec.uniform ? spec.numSets : Math.min(spec.numSets, spec.slots.length);
  const slots = Array.from({ length: m }, (_x, i) => (spec.uniform ? spec.slots[0] : spec.slots[i]));
  const hand = spec.hand;
  const specialsFree = Boolean(hand.specialsFree) && slots.some((sl) => sl.specials !== 'exclude');
  const NT = TYPES.length;
  const caps = TYPES.map((_t, i) => copiesOf(i, deck));
  const shuffle = <T,>(a: T[]): T[] => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  // ---- candidate groups per slot (the same candidates the counter uses) ----
  const baseLists: GroupType[][] = [];
  const listCache = new Map<string, GroupType[]>();
  for (const slot of slots) {
    const ck = JSON.stringify(slot);
    let list = listCache.get(ck);
    if (!list) {
      list = generateGroups(slot, deck);
      if (hand.quadsAsTriples && slotSize(slot) === 3) {
        const quads = list.filter((g) => g.kind === 'pure_triple' && caps[g.tiles[0]] >= 4).map((g) => makeGroup([g.tiles[0], g.tiles[0], g.tiles[0], g.tiles[0]]));
        list = [...list, ...quads];
      }
      if (hand.specialsSet && (slotSize(slot) === 3 || slotSize(slot) === 4)) {
        const haveS = new Set(list.map((g) => g.key));
        list = [...list, ...specialsSetGroups(deck).filter((g) => !haveS.has(g.key))];
      }
      if (specialsFree && slotSize(slot) === 2) {
        const have = new Set(list.map((g) => g.key));
        for (let i = 0; i < NT; i++) if (TYPES[i].special && caps[i] >= 2 && !have.has(`${i}.${i}`)) list.push(makeGroup([i, i]));
      }
      if (specialsFree && slotSize(slot) === 3) {
        const have = new Set(list.map((g) => g.key));
        for (let i = 0; i < NT; i++) if (TYPES[i].special && caps[i] >= 3 && !have.has(`${i}.${i}.${i}`)) list.push(makeGroup([i, i, i], 'pure_triple'));
      }
      listCache.set(ck, list);
    }
    baseLists.push(list);
  }
  if (m === 0 || baseLists.some((l) => l.length === 0)) {
    return { examples: [], checked: 0, ms: Date.now() - t0, note: 'No group of this type can be made from the deck.' };
  }

  const isSpecialTriple = (g: GroupType) => g.anySpecial && (g.kind === 'pure_triple' || (g.size === 2 && g.tiles[0] === g.tiles[1]) || (g.size >= 4 && g.tiles.every((t) => TYPES[t].special)));

  // ---- the whole-hand property conditions ----
  const limited = PROPS.filter((p) => ['single', 'two', 'max_two'].includes(hand.props[p] ?? 'any'));
  const checkedAll = PROPS.filter((p) => (hand.props[p] ?? 'any') !== 'any').length;
  const needAll = checkedAll === 0 ? 0 : hand.propsMin !== undefined ? Math.min(hand.propsMin, checkedAll) : hand.propsOr ? 1 : checkedAll;
  const valuesOf = (p: string): string[] => [...new Set(TYPES.filter((t) => !t.special && t.props[p] !== undefined).map((t) => t.props[p]))];

  /** One random plan: which tiles may be used at all, and the pinned groups. */
  interface Plan {
    allowed: boolean[];
    sameProp?: string[];
    /** Slot index -> the single value (of a property) every tile of that group must have. */
    single: Map<number, { p: string; v: string }>;
    /** Slot index that must hold every special. */
    allSpecialsSlot?: number;
    /** Slot index -> the special tile whose Triple/Quad (or pair) it must be (hand.specialsRepresented). */
    pinTile?: Map<number, number>;
    /** The first `n` slots in "repeat" order must be identical groups. */
    repeatN: number;
  }
  const makePlan = (): Plan => {
    const allowed = new Array(NT).fill(true);
    // Which of the limited properties are enforced in this plan (at least needAll of the checked ones must hold).
    const enforced = shuffle([...limited]).slice(0, Math.max(0, Math.min(limited.length, needAll)));
    for (const p of enforced) {
      const mode = hand.props[p] as HandPropMode;
      const vals = valuesOf(p);
      const k = mode === 'single' ? 1 : mode === 'two' ? 2 : rand() < 0.5 ? 1 : 2;
      const pickV = new Set(shuffle([...vals]).slice(0, Math.min(k, vals.length)));
      for (let i = 0; i < NT; i++) {
        const t = TYPES[i];
        if (!allowed[i]) continue;
        if (p === 'fill' && t.special && t.fillWild) continue;
        const v = tileVal(i, p);
        if (v === undefined || !pickV.has(v)) allowed[i] = false;
      }
    }
    if (hand.family) for (let i = 0; i < NT; i++) if (!TYPES[i].special && !tileInFamily(i, hand.family)) allowed[i] = false;
    // One-property deck: the whole hand commits to one color, one shape or one fill; regular tiles outside it are left out (specials stay).
    if (onePropertyWin()) {
      const cands: Array<[string, string]> = [];
      for (const p of ['color', 'shape', 'fill'] as const) if (PROPS.includes(p)) for (const v of valuesOf(p)) cands.push([p, v]);
      for (const [p, v] of shuffle(cands)) {
        if (!TYPES.some((t, i) => !t.special && allowed[i] && t.props[p] === v)) continue; // nothing left of this value under the type's own conditions
        for (let i = 0; i < NT; i++) if (!TYPES[i].special && TYPES[i].props[p] !== v) allowed[i] = false;
        break;
      }
    }
    const plan: Plan = { allowed, single: new Map(), repeatN: hand.repeatSets && hand.repeatSets > 1 ? hand.repeatSets : 0 };
    if (sharedNeed(hand) > 0) plan.sameProp = shuffle([...PROPS]).slice(0, sharedNeed(hand));
    if (hand.rainbow && hand.rainbow.min > 0) {
      const p = hand.rainbow.prop === 'any' ? shuffle([...PROPS])[0] : hand.rainbow.prop;
      const vals = shuffle(valuesOf(p)).slice(0, hand.rainbow.min);
      const idx = shuffle(slots.map((sl, i) => (slotSize(sl) === 3 ? i : -1)).filter((i) => i >= 0));
      vals.forEach((v, k) => idx[k] !== undefined && plan.single.set(idx[k], { p, v }));
    }
    if (hand.specialsRepresented) {
      const need = TYPES.map((t, i) => (t.special && hand.specialsRepresented!.groups.includes(typeGroupOf(i) ?? '') ? i : -1)).filter((i) => i >= 0);
      const bigSlots = shuffle(slots.map((sl, i) => (slotSize(sl) >= 3 ? i : -1)).filter((i) => i >= 0));
      const pairSlots = slots.map((sl, i) => (slotSize(sl) === 2 ? i : -1)).filter((i) => i >= 0);
      const order = shuffle([...need]);
      plan.pinTile = new Map();
      // with pairCounts one of the specials may be the pair
      if (hand.specialsRepresented.pairCounts && pairSlots.length && order.length > 1 && rand() < 0.5) plan.pinTile.set(pairSlots[0], order.pop()!);
      order.forEach((t, k) => bigSlots[k] !== undefined && plan.pinTile!.set(bigSlots[k], t));
    }
    if (hand.allSpecials) {
      const spIdx = TYPES.map((t, i) => (t.special ? i : -1)).filter((i) => i >= 0);
      const cands = slots
        .map((_sl, i) => i)
        .filter((i) => baseLists[i].some((g) => spIdx.every((s) => g.tiles.includes(s)) && (hand.allSpecials !== 'notPair' || g.size !== 2)));
      if (cands.length) plan.allSpecialsSlot = cands[Math.floor(rand() * cands.length)];
    }
    return plan;
  };

  const groupSame = (g: GroupType, p: string): boolean => {
    const v0 = tileVal(g.tiles[0], p);
    return v0 !== undefined && g.tiles.every((t) => tileVal(t, p) === v0);
  };

  const prepare = (plan: Plan): GroupType[][] =>
    baseLists.map((list, si) => {
      const pin = plan.single.get(si);
      const sp = plan.allSpecialsSlot === si ? TYPES.map((t, i) => (t.special ? i : -1)).filter((i) => i >= 0) : null;
      const pinT = plan.pinTile?.get(si);
      return list.filter((g) => {
        if (pinT !== undefined && !g.tiles.every((t) => t === pinT)) return false;
        if (specialsFree && isSpecialTriple(g) && !pin && !sp) return true;
        if (hand.specialsSet && isSpecialsSet(g) && !pin && !sp) return true;
        if (!g.tiles.every((t) => plan.allowed[t])) return false;
        if (plan.sameProp && g.size >= 3 && !plan.sameProp.every((q) => groupSame(g, q))) return false;
        if (pin && !g.tiles.every((t) => tileVal(t, pin.p) === pin.v)) return false;
        if (sp && !sp.every((s) => g.tiles.includes(s))) return false;
        return true;
      });
    });

  // ---- the final judge: is the finished hand paid under this very type? ----
  const ownRule = (activeScoring().customHandRules ?? []).find((r) => r.conId === opts.studyId);
  /** Hands that fit this type but are paid as a higher type (kept for the fallback). */
  const fbHands: string[][][] = [];
  const paysThis = (groups: string[][]): boolean => {
    if (onePropertyWin() && !onePropertyKeysOk(groups.flat())) return false; // a hand of mixed properties can never win in this deck
    if (!ownRule) return true; // nothing to check against (the type is not in the scoring)
    if (opts.unpaid) return handFitsType(specIn, groups);
    const sc = scoreTileGroups(groups, allDiff);
    if (!(sc.paidTypes ?? []).includes(opts.studyId)) {
      // Fits the rules but another type is paid instead: remember which one, for the "no example" note.
      const mine = (sc.matchedTypes ?? []).find((x) => x.id === opts.studyId);
      if (useFallback && mine && fbHands.length < 60) fbHands.push(groups);
      for (const id of sc.paidTypes ?? []) {
        const o = (sc.matchedTypes ?? []).find((x) => x.id === id);
        if (!o || !mine || o.id === opts.studyId) continue;
        const op = opts.oddsById?.[o.id as string], mp = opts.oddsById?.[opts.studyId];
        if (!(o.points > mine.points || (o.points === mine.points && op !== undefined && mp !== undefined && op < mp))) continue;
        const e = outranks.get(o.name) ?? { n: 0, points: o.points, myPoints: mine.points };
        e.n++;
        outranks.set(o.name, e);
      }
      return false;
    }
    if (!opts.oddsById) return true;
    const out = outrankedDetail(groups, opts.studyId, opts.oddsById);
    if (!out) return true;
    if (useFallback && fbHands.length < 60) fbHands.push(groups);
    const e = outranks.get(out.name) ?? { n: 0, points: out.points, myPoints: out.myPoints };
    e.n++;
    outranks.set(out.name, e);
    return false;
  };
  /** Hands that fit this type but also fit a switched-on type that takes them: name -> how often, points. */
  const outranks = new Map<string, { n: number; points: number; myPoints: number }>();

  // ---- build ----
  const seen = new Set<string>((opts.existing ?? []).map((e) => sigOf(e)));
  const pool: { ex: string[][]; groups: GroupType[] }[] = [];
  let checked = 0;
  let plans = 0;
  const target = Math.max(opts.want + 10, 30);
  const used = new Array(NT).fill(0);

  const tryPlan = (plan: Plan): void => {
    const lists = prepare(plan);
    if (lists.some((l) => l.length === 0)) return;
    // Most restrictive first: the shortest candidate lists, so e.g. the groups that must be specials go in first.
    // "Must Be an Existing Tile": those groups go in last, and only groups whose tiles are already in one of the chosen sets of 3 or 4 are tried.
    const mustSlot = slots.map((sl) => Boolean(sl.mustExist) && slotSize(sl) <= 2);
    const order = slots.map((_s, i) => i).sort((a, b) => Number(mustSlot[a]) - Number(mustSlot[b]) || lists[a].length - lists[b].length);
    const shuffled = lists.map((l) => shuffle([...l]));
    const chosen: GroupType[] = new Array(m);
    let pureNow = 0;
    let spTripNow = 0;
    let nodes = 0;
    const NODE_CAP = 3000;
    const dfs = (depth: number): boolean => {
      if (Date.now() - t0 > (pool.length ? maxMs0 : maxMsLong) || pool.length >= target) return true;
      if (depth === m) {
        checked++;
        const groups = chosen.map((g) => g.tiles.map((t) => TYPES[t].key as string));
        const sg = sigOf(groups);
        if (seen.has(sg)) return false;
        if (!paysThis(groups)) return false;
        seen.add(sg);
        pool.push({ ex: groups, groups: [...chosen] });
        return pool.length >= 1 && rand() < 0.5; // one hand per plan most of the time: more variety across plans
      }
      const si = order[depth];
      const list = shuffled[si];
      let setTiles: Set<number> | null = null;
      if (mustSlot[si]) {
        setTiles = new Set<number>();
        for (let d = 0; d < depth; d++) if (chosen[order[d]].size >= 3) for (const t of chosen[order[d]].tiles) setTiles.add(t);
      }
      const remaining = m - depth - 1;
      for (let k = 0; k < list.length; k++) {
        if (++nodes > NODE_CAP) return false;
        const g = list[k];
        if (setTiles && !g.tiles.every((t) => setTiles!.has(t))) continue;
        // forced repeats: slots placed first must match the first group
        if (plan.repeatN > 0 && depth > 0 && depth < plan.repeatN && g.key !== chosen[order[0]].key) continue;
        let ok = true;
        for (const t of g.tiles) {
          used[t]++;
          if (used[t] > caps[t]) ok = false;
        }
        const isPure = g.size === 3 && g.kind === 'pure_triple';
        const isSpT = isPure && g.anySpecial;
        if (isPure) pureNow++;
        if (isSpT) spTripNow++;
        if (ok && hand.pureMax !== undefined && hand.pureMax < m && pureNow > hand.pureMax) ok = false;
        if (ok && hand.pureMin > 0 && pureNow + remaining < hand.pureMin) ok = false;
        if (ok && hand.specialTriplesMin > 0 && spTripNow + remaining < hand.specialTriplesMin) ok = false;
        if (ok && hand.distinctSets) for (let d = 0; d < depth; d++) if (chosen[order[d]].key === g.key) ok = false;
        if (ok && hand.noRepeats && !(specialsFree && isSpecialTriple(g))) {
          // Every tile once (a pair counts its tile once); groups of special tiles are ignored when specials are Not Scored.
          const seen = new Set<number>();
          for (let d = 0; d < depth; d++) {
            const c = chosen[order[d]];
            if (specialsFree && isSpecialTriple(c)) continue;
            for (const t of c.size === 2 ? c.tiles.slice(0, 1) : c.tiles) seen.add(t);
          }
          for (const t of g.size === 2 ? g.tiles.slice(0, 1) : g.tiles) {
            if (seen.has(t)) ok = false;
            seen.add(t);
          }
        }
        let done = false;
        if (ok) {
          chosen[si] = g;
          done = dfs(depth + 1);
        }
        if (isPure) pureNow--;
        if (isSpT) spTripNow--;
        for (const t of g.tiles) used[t]--;
        if (done) return true;
      }
      return false;
    };
    dfs(0);
  };

  let note: string | undefined;
  while (pool.length < target && Date.now() - t0 <= (pool.length ? maxMs0 : maxMsLong)) {
    const before = pool.length;
    tryPlan(makePlan());
    plans++;
    if (plans > 3000 && pool.length === before && pool.length === 0) break;
  }

  // No hand of the type's own: the hands that fit it but are paid as a higher type (only for the decks and types in shared/exampleFallback.ts).
  let usedFallback = false;
  if (pool.length === 0 && fbHands.length) {
    const uniq = new Map<string, string[][]>();
    for (const g of fbHands) uniq.set(sigOf(g), g);
    for (const g of uniq.values()) if (!seen.has(sigOf(g))) pool.push({ ex: g, groups: g.map((grp) => makeGroup(grp.map((k) => TYPES.findIndex((t) => t.key === k)).filter((i) => i >= 0))) });
    usedFallback = pool.length > 0;
  }
  // ---- choose the most varied of what was found ----
  const tally = new Map<string, number>();
  const bump = (g: GroupType[], d: number) => {
    for (const grp of g) for (const t of grp.tiles) for (const p of PROPS) {
      const v = tileVal(t, p);
      if (v !== undefined) tally.set(`${p}:${v}`, (tally.get(`${p}:${v}`) ?? 0) + d);
    }
  };
  for (const e of opts.existing ?? []) {
    const gs = e.map((g) => makeGroup(g.map((k) => TYPES.findIndex((t) => t.key === k)).filter((i) => i >= 0)));
    bump(gs, 1);
  }
  const picked: string[][][] = [];
  const left = [...pool];
  while (picked.length < opts.want && left.length) {
    let best = 0;
    let bestScore = -1;
    for (let i = 0; i < left.length; i++) {
      let s = 0;
      for (const grp of left[i].groups) for (const t of grp.tiles) for (const p of PROPS) {
        const v = tileVal(t, p);
        if (v !== undefined) s += 1 / (1 + (tally.get(`${p}:${v}`) ?? 0));
      }
      s += rand() * 0.01;
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    }
    const [x] = left.splice(best, 1);
    picked.push(x.ex);
    bump(x.groups, 1);
  }
  if (picked.length < opts.want) {
    note = picked.length === 0 ? (onePropertyWin() ? 'No hand found. In this deck a winning hand must keep all its regular tiles to one color, one shape or one fill (specials ignored), so this type may be impossible here, or too tight to build quickly.' : (outranks.size ? outrankNote(outranks) : 'No hand found that pays this type (it may be impossible, or too tight to build quickly).')) : `Only ${picked.length} found in ${Math.round((Date.now() - t0) / 100) / 10}s.`;
  }
  return { examples: picked, checked, ms: Date.now() - t0, note: usedFallback ? 'No hand of its own found: these hands fit the type but are paid as a higher type.' : note, ...(usedFallback ? { fallback: true } : {}) };
}
