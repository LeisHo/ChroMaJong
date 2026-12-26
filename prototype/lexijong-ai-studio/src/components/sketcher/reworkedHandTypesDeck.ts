import { whenSyncSettled } from './githubSync.ts';
import { applyColorDeckFixes } from './oneTimeFixes.ts';
import { getGenExamples, putGenExamplesKeepAll, rewriteTypeExamples } from './resultCache.ts';
import { SINGLE_COLOR_DECK_ID, makeSingleColorDeck, upgradeSingleColorDeck } from './singleColorDeck.ts';

/**
 * One-time deck (Leis, 12-25/26 EST, voice): "Cantonese - COLOR" = a copy of "Cantonese - STUDY (single color)" (same tiles, set types,
 * "no mixing of colors" rule) with the hand types renamed and redone. Hand types of the copy that are not on Leis's list stay in it, switched off.
 * Names (Leis's list, in the coordinator's words; "- S" no specials, "/ S" specials allowed but not scored, "+* S" specials must fit, "+ Pair" the pair must follow the rule too):
 *   333 (every color, shape and fill present) | All Different (every set is P0, the pair never counts) | One Match (every set matches on its own: same shape or same fill, other property different; in this deck = every set P2)
 *   Two Values (whole hand has exactly two shapes or two fills) | Full Range (whole hand has every shape or every fill) | Varied Sets (every set has all different shapes or all different fills)
 *   Four Colors (whole hand has all four colors: red, blue, yellow and the green Clover; the pair always counts, so the Clovers can be just the pair) | Four Colors, Clover Triple (the same, the Clovers are a Triple or Quad) | One Color (whole hand is one color) | Four Specials (every special in its own group; the pair may be one)
 *   SP3, Curved and SQ are copied unchanged.
 * Points: a type keeps the points of the type it replaces (All Different = SP0 2/3, One Match = SP2 4, Two Values = W1P2 3/4/4, One Color = W1P1 12/15); the rest are empty for Leis to set.
 * Examples: public/devpanel/reworked-examples.json (examples already saved anywhere that fit the new type; made offline with the deck's own rules). Odds are not calculated.
 * Every set type, hand type and set row has its own id (single-color deck id + "_rw" instead of "_sc"): nothing done here can reach the single-color deck or STUDY.
 */
export const REWORKED_DECK_ID = 'deck_j965e8ahq7d_reworked';
const STUDY_ID = 'deck_j965e8ahq7d';
const FLAG = 'chromajong.seeded.reworkeddeck.20261226b';
const FLAG_EX = 'chromajong.seeded.reworkeddeck.examples.20261226b';
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';
const OLD = '_sc';
const SUF = '_rw';
/** Hand types copied unchanged (ids of the single-color deck, before the suffix change). */
const KEEP_BASE = ['c_5z52hkd5zpg', 'c_49ms7uouft1', 'c_nuxnol0kp9w']; // SP3, Curved, SQ

type Any = Record<string, any>;
type Sp = '-' | '/' | '+*';

const anyProps = (): Any => ({ color: { rel: 'any', values: [] }, count: { rel: 'any', values: [] }, shape: { rel: 'any', values: [] }, fill: { rel: 'any', values: [] } });
const slot = (kinds: string[], specials: 'allow' | 'exclude', props: Any = anyProps(), size = 3): Any => ({ size, kinds, specials, props, sequence: false, sharedCounts: size === 2 ? [3] : [] });
const diffProps = (): Any => ({ ...anyProps(), color: { rel: 'diff', values: [] }, shape: { rel: 'diff', values: [] }, fill: { rel: 'diff', values: [] } });
const handBase = (): Any => ({ props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false });
const SETS3 = ['set_1same', 'set_2same', 'pure_triple'];
const PAIRK = ['pure_triple', 'set_2same', 'set_1same'];

interface Make {
  id: string; // base id (without suffix)
  name: string;
  points?: number;
  description: string;
  userDescription: string;
  sets: string[]; // kinds of each set slot
  setProps?: Any;
  sp: Sp;
  hand: Any; // changes to the whole-hand rule
  noP0Seeded?: boolean; // the 12-26 "no all-different sets" change is already in this definition
}

function build(m: Make): Any {
  const allow = m.sp !== '-';
  const hand: Any = { ...handBase(), ...m.hand, specialsFree: m.sp === '/' };
  const sets = Array.from({ length: 4 }, () => slot(m.sets, allow ? 'allow' : 'exclude', m.setProps ?? anyProps()));
  const pair = slot(PAIRK, allow ? 'allow' : 'exclude', anyProps(), 2);
  return {
    id: m.id + SUF,
    name: m.name,
    kind: 'hand',
    ...(m.points !== undefined ? { points: m.points } : {}),
    migrated4: true,
    ...(m.noP0Seeded ? { noP0Seeded: true } : {}),
    description: m.description,
    userDescription: m.userDescription,
    spec: { numSets: 5, uniform: false, slots: [...sets, pair], hand, bySize: true, sharedAll: false },
  };
}

/** The base names of the new hand types: change a name here (one place) and the deck is rebuilt with it. Variations are added after the name (" / S", " - S", " +* S", " + Pair"). */
export const NAME = {
  alldiff: 'All Different',
  onematch: 'S1',
  twovalues: 'S2',
  fullrange: '3',
  varied: '33',
  fourcolors: '4Color',
  fourcolorsclover: '4Color+',
  threecolors: '3Color',
  every: '333',
  onecolor: 'One Color',
  fourspecials: 'Very Special',
  /** The three hand types copied from the single-color deck, renamed here only (the other decks keep SP3 / Curved / SQ). */
  triples: 'Triples',
  curves: 'Curves',
  quads: 'Quads',
};

const SP_TXT: Record<Sp, string> = { '-': 'Specials Not Allowed', '/': 'Specials Allowed, Not Scored', '+*': 'Specials Must Also Match' };
const SP_NOTE: Record<Sp, string> = {
  '-': 'Special tiles are not allowed anywhere in the hand.',
  '/': 'Special tiles may be in the hand; groups made of specials are ignored by this rule.',
  '+*': 'Special tiles may be in the hand, but their own properties must also match the rule.',
};
const PAIR_NOTE = (pair: boolean): string => (pair ? 'The pair must follow the rule too.' : 'The pair is ignored.');
const tag = (sp: Sp, pair: boolean, spaces = true): string => ` ${sp} S${pair ? ' + Pair' : ''}`.slice(spaces ? 0 : 1);

/** The new hand types, in the order of Leis's list, with the points of the type each one replaces. */
export function newHandTypes(): Any[] {
  const out: Any[] = [];
  const idOf = (key: string, sp: Sp, pair: boolean): string => `c_rw_${key}_${sp === '-' ? 'ns' : sp === '/' ? 'sn' : 'sm'}${pair ? '_pr' : ''}`;
  // 1 All Different: every set is P0 (all three properties different), the pair never counts. = SP0 / SP0 - S of the single-color deck.
  for (const sp of ['/', '-'] as Sp[]) {
    const m: Make = {
      id: idOf('alldiff', sp, false), name: `${NAME.alldiff}${tag(sp, false)}`, points: sp === '-' ? 3 : 2,
      description: `Every set is P0 (all three properties different) / ${SP_TXT[sp]}`,
      userDescription: `Every set (not the pair) has three tiles that differ in color, shape and fill. The pair does not count. ${SP_NOTE[sp]}`,
      sets: ['set_0same'], setProps: diffProps(), sp, hand: { pairsCount: false },
    };
    out.push(build(m));
  }
  // 2 One Match: every set matches on its own (same shape + different fills, or same fill + different shapes); in the single-color deck that is every set P2. Same rules as SP2.
  for (const sp of ['/', '-'] as Sp[]) {
    out.push(build({
      id: idOf('onematch', sp, false), name: `${NAME.onematch}${tag(sp, false)}`, points: 4,
      description: `Every set matches in one more property than its color: same shape (fills differ) or same fill (shapes differ) / ${SP_TXT[sp]}`,
      userDescription: `Every set, on its own, has the same shape and all different fills, or the same fill and all different shapes (a P2 set in this deck). Different sets may match on different properties. The pair is ignored. ${SP_NOTE[sp]}`,
      sets: ['set_2same'], sp, hand: { pairsCount: false },
    }));
  }
  // 3 Two Values: whole hand has exactly two shapes, or exactly two fills.
  for (const sp of ['/', '-', '+*'] as Sp[]) for (const pair of [false, true]) {
    out.push(build({
      id: idOf('twovalues', sp, pair), name: `${NAME.twovalues}${tag(sp, pair)}`, points: sp === '/' ? 3 : 4,
      description: `Across the hand, only two shapes or only two fills / ${SP_TXT[sp]}${pair ? ' / Pair Counts' : ''}`,
      userDescription: `Across the whole hand, there are exactly two shapes, or exactly two fills. ${SP_NOTE[sp]} ${PAIR_NOTE(pair)}`,
      sets: SETS3, sp, hand: { props: { color: 'any', count: 'any', shape: 'two', fill: 'two' }, propsOr: true, propsMin: 1, pairsCount: pair },
    }));
  }
  // 4 Full Range: whole hand has every shape, or every fill.
  for (const sp of ['/', '-'] as Sp[]) for (const pair of [false, true]) {
    out.push(build({
      id: idOf('fullrange', sp, pair), name: `${NAME.fullrange}${tag(sp, pair)}`,
      description: `Across the hand, every shape or every fill is present (all-different P0 sets not allowed) / ${SP_TXT[sp]}${pair ? ' / Pair Counts' : ''}`,
      userDescription: `Across the whole hand, all three shapes are present, or all three fills are present. All-different sets (P0) are not allowed. ${SP_NOTE[sp]} ${PAIR_NOTE(pair)}`,
      sets: SETS3, sp, hand: { props: { color: 'any', count: 'any', shape: 'three', fill: 'three' }, propsOr: true, propsMin: 1, pairsCount: pair },
    }));
  }
  // 5 Varied Sets: every set (not the pair) has all different shapes, or all different fills (every set that is not a Triple).
  for (const sp of ['/', '-'] as Sp[]) {
    out.push(build({
      id: idOf('varied', sp, false), name: `${NAME.varied}${tag(sp, false)}`,
      description: `Every set has all different shapes or all different fills (all-different P0 sets not allowed) / ${SP_TXT[sp]}`,
      userDescription: `Every set, not counting the pair, has three different shapes or three different fills. All-different sets (P0) are not allowed. The pair is ignored. ${SP_NOTE[sp]}`,
      sets: ['set_1same', 'set_2same'], sp, hand: { pairsCount: false }, noP0Seeded: true,
    }));
  }
  // 5b 333: every color (red, blue, yellow), every shape and every fill appears somewhere in the hand (the green Clover is not needed).
  for (const sp of ['/', '-'] as Sp[]) for (const pair of [false, true]) {
    out.push(build({
      id: idOf('every', sp, pair), name: `${NAME.every}${tag(sp, pair)}`,
      description: `Across the hand, every color, every shape and every fill is present (all-different P0 sets not allowed) / ${SP_TXT[sp]}${pair ? ' / Pair Counts' : ''}`,
      userDescription: `Across the whole hand, all three colors (red, blue, yellow), all three shapes and all three fills are present. All-different sets (P0) are not allowed. ${SP_NOTE[sp]} ${PAIR_NOTE(pair)}`,
      sets: SETS3, sp, hand: { props: { color: 'three', count: 'any', shape: 'three', fill: 'three' }, pairsCount: pair },
    }));
  }
  // 6 Four Colors: whole hand has all four colors (red, blue, yellow and the green Clover). Specials count with their own color. The pair always counts, so the Clovers can be just the pair.
  out.push(build({
    id: idOf('fourcolors', '+*', true), name: NAME.fourcolors,
    description: 'The hand has all four colors (the green Clover is one); the Clovers can be just the pair',
    userDescription: 'Across the whole hand, red, blue, yellow and green are all present. Green only comes from a Clover; red, blue and yellow can be normal tiles or specials. The pair counts, so the Clovers can be just the pair.',
    sets: ['set_0same', ...SETS3], sp: '+*', hand: { props: { color: 'four', count: 'any', shape: 'any', fill: 'any' }, pairsCount: true },
  }));
  // 7 Four Colors, Clover Triple: the same, and the Clovers are a Triple or a Quad (a group of 3 Clovers takes a Quad too).
  for (const pair of [false, true]) {
    const t = build({
      id: idOf('fourcolorsclover', '+*', pair), name: `${NAME.fourcolorsclover}${pair ? ' + Pair' : ''}`,
      description: `The hand has all four colors and the Clovers are a Triple or a Quad${pair ? ' / Pair Counts' : ''}`,
      userDescription: `Across the whole hand, red, blue, yellow and green are all present, and the Clovers are a Triple or a Quad. Red, blue and yellow can be normal tiles or specials. ${PAIR_NOTE(pair)}`,
      sets: SETS3, sp: '+*', hand: { props: { color: 'four', count: 'any', shape: 'any', fill: 'any' }, pairsCount: pair },
    });
    t.spec.slots[0] = { size: 3, kinds: ['pure_triple'], specials: 'only', props: { ...anyProps(), color: { rel: 'same', values: ['green'] }, shape: { rel: 'same', values: ['clover'] } }, sequence: false, sharedCounts: [] };
    out.push(t);
  }
  // 6b Three Colors (added last, at Leis's word): at least one red, one blue and one yellow set of 3 or 4; the pair never counts; a Clover set is not one of the three colors.
  out.push(build({
    id: idOf('threecolors', '+*', false), name: NAME.threecolors,
    description: 'The hand has a red set, a blue set and a yellow set',
    userDescription: 'At least one red set, one blue set and one yellow set (3 or 4 tiles each). The pair never counts. A Clover set is not one of the three colors; a Triple of a red, blue or yellow special counts as that color.',
    sets: SETS3, sp: '+*', hand: { rainbow: { prop: 'color', min: 3 }, pairsCount: false },
  }));
  // 8 One Color: whole hand is one color.
  for (const sp of ['/', '-', '+*'] as Sp[]) for (const pair of [false, true]) {
    out.push(build({
      id: idOf('onecolor', sp, pair), name: `${NAME.onecolor}${tag(sp, pair)}`, points: sp === '/' ? 12 : sp === '-' ? 15 : undefined,
      description: `The whole hand is one color / ${SP_TXT[sp]}${pair ? ' / Pair Counts' : ''}`,
      userDescription: `Across the whole hand, there is only one color. ${SP_NOTE[sp]} ${PAIR_NOTE(pair)}`,
      sets: SETS3, sp, hand: { props: { color: 'single', count: 'any', shape: 'any', fill: 'any' }, pairsCount: pair },
    }));
  }
  // 9 Four Specials: every special in its own group (Triple, Quad, or the pair); the Specials set (4 different specials in one group) does not count.
  out.push(build({
    id: idOf('fourspecials', '+*', false), name: NAME.fourspecials,
    description: 'Every special tile is in its own group; the pair may be one of them',
    userDescription: 'The hand holds all four specials, each in its own group (a Triple or a Quad of it; one of them may be the pair). The Specials set (the four different specials together) does not count for this.',
    sets: SETS3, sp: '+*', hand: { allSpecials: 'any', allSpecialsOwn: true, specialTriplesMin: 3 },
  }));
  return out;
}

const renameIds = (ws: Any): Any => JSON.parse(JSON.stringify(ws).replace(new RegExp(`\\b((?:c|row)_[a-z0-9]+)${OLD}\\b`, 'g'), `$1${SUF}`)) as Any;

const handRule = (c: Any): Any => ({
  id: `hcon:${c.id}`, name: c.name, points: c.points ?? 0,
  slots: c.spec.uniform ? Array.from({ length: c.spec.numSets }, () => c.spec.slots[0]) : c.spec.slots.slice(0, c.spec.numSets),
  conId: c.id, hand: c.spec.hand,
});

/** The new deck's workspace from the single-color deck's (already upgraded) workspace. */
export function makeReworkedWorkspace(singleColor: Any): Any {
  const ws = renameIds(structuredClone(singleColor));
  delete ws.savedExamples;
  const keep = new Set(KEEP_BASE.map((x) => x + SUF));
  const cons: Any[] = ws.constructors ?? [];
  const sets = cons.filter((c) => c.kind === 'set');
  const RENAME: Record<string, [string, string]> = {
    ['c_5z52hkd5zpg' + SUF]: [NAME.triples, 'Every set (not the pair) is a Triple or a Quad. Same rule as SP3.'],
    ['c_49ms7uouft1' + SUF]: [NAME.curves, 'Every tile in the hand is a curved shape (Dot, Clover, Swirl, Squiggle). Same rule as Curved.'],
    ['c_nuxnol0kp9w' + SUF]: [NAME.quads, 'Every set is a Quad (4 identical tiles) and the pair is identical. Same rule as SQ.'],
  };
  const kept = cons.filter((c) => c.kind !== 'set' && keep.has(c.id)).map((c) => ({ ...c, name: RENAME[c.id][0], description: c.description || RENAME[c.id][1], ...(c.userDescription ? {} : { userDescription: RENAME[c.id][1] }) }));
  const oldOff = cons.filter((c) => c.kind !== 'set' && !keep.has(c.id)).map((c) => ({ ...c, off: true }));
  const fresh = newHandTypes();
  ws.constructors = [...sets, ...fresh, ...kept, ...oldOff];
  const sc: Any = (ws.scoring ??= {});
  const hand: Any[] = [...fresh.filter((c) => (c.points ?? 0) > 0), ...kept].map(handRule);
  sc.customHandRules = hand;
  return ws;
}

export function makeReworkedDeck(singleColorDeck: Any): Any {
  return { id: REWORKED_DECK_ID, name: 'Cantonese - COLOR', workspace: makeReworkedWorkspace(singleColorDeck.workspace) };
}

async function seedExamples(): Promise<boolean> {
  if (localStorage.getItem(FLAG_EX)) return true;
  const r = await fetch('/devpanel/reworked-examples.json', { cache: 'no-store' });
  if (!r.ok) return false;
  const byId = (await r.json()) as Record<string, string[][][]>;
  const sig = (ex: string[][]): string => ex.map((g) => [...g].sort().join('.')).sort().join('|');
  const next: Record<string, string[][][]> = {};
  for (const [id, list] of Object.entries(byId)) {
    const have = getGenExamples(id);
    const seen = new Set(have.map(sig));
    const add = list.filter((x) => !seen.has(sig(x)));
    if (add.length) next[id] = [...have, ...add].slice(0, 50);
  }
  putGenExamplesKeepAll(next);
  localStorage.setItem(FLAG_EX, '1');
  return true;
}

/**
 * 12-26 (Leis): a P0 set can be claimed from anybody's discard in the COLOR and single-color decks (see p0ClaimAny in oneTimeFixes.ts).
 * Runs every start after the sync settled and only writes when a deck still needs it (so a stale tab or an older GitHub copy is fixed again).
 */
async function applyColorDeckFixesOnStart(): Promise<void> {
  try {
    if (!(await whenSyncSettled())) return;
    const raw = localStorage.getItem(VARIANTS_KEY);
    if (!raw) return;
    const st = JSON.parse(raw) as { variants?: Any[] };
    if (!Array.isArray(st.variants)) return;
    let changed = false;
    const variants = st.variants.map((v) => {
      const n = applyColorDeckFixes(v as never) as Any;
      if (n !== v) changed = true;
      return n;
    });
    if (!changed) return;
    localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants }));
    window.location.reload();
  } catch {
    /* tried again next start */
  }
}

/**
 * 12-26 (Leis saw P3 and Q sets under P0, and seven-pairs hands in hand types that are not Nico): the first seed let a group of another size pass for a set type (quads under P0..P3, triples under Q). Each set type of COLOR (and its one-property copy)
 * now has an example rule (a set type: one group of its size; a hand type: not a seven-pairs hand) (resultCache.ts: applied here every start and again whenever caches are merged, so a stale tab or GitHub copy cannot bring the wrong ones back; what is taken
 * out is archived, never lost). Once, the correct examples of public/devpanel/set-examples-fix.json (made with the deck's own rules) are added to each COLOR set type.
 * Only these two decks' own set types (ids ending _rw / _op) are touched.
 */
const FLAG_SETEX = 'chromajong.seeded.setexamples.20261226';
async function cleanSetExamples(): Promise<void> {
  try {
    if (!(await whenSyncSettled())) return;
    const raw = localStorage.getItem(VARIANTS_KEY);
    if (!raw) return;
    const decks = ((JSON.parse(raw) as { variants?: Any[] }).variants ?? []).filter((v) => v.id === REWORKED_DECK_ID || v.id === 'deck_j965e8ahq7d_oneprop');
    if (!decks.length) return;
    let fix: Record<string, string[][][]> | null = null;
    if (!localStorage.getItem(FLAG_SETEX)) {
      const r = await fetch('/devpanel/set-examples-fix.json', { cache: 'no-store' }).catch(() => null);
      if (r?.ok) fix = (await r.json()) as Record<string, string[][][]>;
    }
    for (const d of decks) {
      for (const c of (d.workspace?.constructors ?? []) as Any[]) {
        if (!/_(rw|op)$/.test(String(c.id))) continue;
        const rule = c.kind === 'set' ? { size: c.spec?.slots?.[0]?.size ?? 3 } : /nico/i.test(String(c.name)) ? null : { noSevenPairs: true }; // a seven-pairs hand is only an example of a Nico type
        if (rule) rewriteTypeExamples(c.id, rule, d.id === REWORKED_DECK_ID && fix ? fix[c.id] ?? [] : []);
      }
    }
    if (fix) localStorage.setItem(FLAG_SETEX, '1');
  } catch {
    /* tried again next start */
  }
}

export function seedReworkedDeck(): void {
  void applyColorDeckFixesOnStart();
  void cleanSetExamples();
  void (async () => {
    try {
      if (localStorage.getItem(FLAG) && localStorage.getItem(FLAG_EX)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(FLAG) && localStorage.getItem(FLAG_EX)) return;
      let changed = false;
      if (!localStorage.getItem(FLAG)) {
        const raw = localStorage.getItem(VARIANTS_KEY);
        if (!raw) return;
        const st = JSON.parse(raw) as { variants?: Any[]; activeId?: string };
        if (!Array.isArray(st.variants)) return;
        const study = st.variants.find((v) => v.id === STUDY_ID);
        if (!study?.workspace) return; // STUDY not there (yet): try next start
        if (!st.variants.some((v) => v.id === REWORKED_DECK_ID)) {
          // The single-color deck is the source (made first if it is not there yet; the copy never touches it).
          const sc = st.variants.find((v) => v.id === SINGLE_COLOR_DECK_ID);
          const source = sc ? upgradeSingleColorDeck(sc, study as { workspace: Any }) : makeSingleColorDeck(study as { id: string; workspace: Any });
          localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants: [...st.variants, makeReworkedDeck(source)] })); // activeId unchanged
          changed = true;
        } // else: already there (or removed on purpose later: the flag keeps it from coming back)
        localStorage.setItem(FLAG, '1');
      }
      const hasDeck = (JSON.parse(localStorage.getItem(VARIANTS_KEY) ?? '{}') as { variants?: Any[] }).variants?.some((v) => v.id === REWORKED_DECK_ID);
      if (hasDeck) await seedExamples().catch(() => false);
      else localStorage.setItem(FLAG_EX, '1');
      if (changed) window.location.reload();
    } catch {
      /* tried again next start */
    }
  })();
}
