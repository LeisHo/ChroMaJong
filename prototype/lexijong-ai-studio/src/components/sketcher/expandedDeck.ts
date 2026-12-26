import { whenSyncSettled } from './githubSync.ts';
import { REWORKED_DECK_ID } from './reworkedHandTypesDeck.ts';
import { applyColorDeckFixes } from './oneTimeFixes.ts';
import { jackpotThreeTypes } from './jackpot3.ts';
import { addJpTo } from './jackpotHandTypes.ts';
import { colorAsItWillBe, jackpotSeeded, readVariants, sleep, withFreshIds } from './onePropertyDeck.ts';

/**
 * One-time deck (Leis, 12-26 EST, voice): "Cantonese - COLOR EXPANDED" = a copy of Leis's saved "Cantonese - COLOR" (as it is when this runs, with the pending
 * COLOR fixes applied to the copy's source) plus THREE NEW SPECIAL TILES, four copies of each (124 + 12 = 136 tiles, like real mahjong):
 *   yellow Sphere (Solid = filled), red Cube (Hatch = hatched), blue 3D Triangle = the Pyramid (Fill = outlined). (Leis first had blue Sphere / yellow triangle, then flipped them, 12-26 6:31 AM EST.)
 * (Leis: alphabetical colors blue/red/yellow, shapes circle/square/triangle, fills filled/hatch/solid are matched in order.)
 *  - They are specials in every sense (config.specials), so "/ S", "- S" and "+* S" hand types treat them as specials too (Leis, 11:06 PM EST... 6:06 AM EST).
 *  - The Specials set (4 different specials), the jackpots JP / JJ and "Very Special"'s Specials-set logic keep meaning the original four (the row names its values).
 *  - Three identical new tiles = one more point: one set row each ("Spheres", "Cubes", "Pyramids"), like the Clovers row, points 1, set by hand in the row.
 *    One of each together scores nothing (no row); it is an ordinary all-different set.
 *  - Look: the object is always drawn solid in its full color (look.solid3d), the fill shows in the background (outlined / hatch / solid), white border plus a
 *    thinner second border in the tile's own color (look.borders "sp:<shape>|<fill>", sub = on, subColor "self"). Written into every saved tile style, only these keys.
 * Every set type, hand type and row of the copy has its own id (source id + "_ex"); nothing here can reach COLOR or any other deck.
 * Added once (a flag, set only after a later start SEES the deck stored): deleting the deck later keeps it deleted.
 */
export const EXPANDED_DECK_ID = 'deck_j965e8ahq7d_expanded';
export const EXPANDED_DECK_NAME = 'Cantonese - COLOR EXPANDED';
const FLAG = 'chromajong.seeded.expandeddeck.20261226';
const SUF = '_ex';
const RELOADS = 'chromajong.expandeddeck.reloads';
const STYLES_KEY = 'mauvejaune.tilestyles.v1';
const VARIANTS_KEY = 'mauvejaune.sketcher.variants.v1';

type Any = Record<string, any>;

/** The three new specials: [symbol, color, fill (internal id), row name, plural]. Fill ids: outlined = "Fill", hatched = "Hatch", filled = "Solid". */
export const NEW_SPECIALS: Array<{ symbol: string; color: string; fill: string; label: string; rowName: string }> = [
  { symbol: 'sphere', color: 'yellow', fill: 'filled', label: 'Sphere', rowName: 'Spheres' },
  { symbol: 'cube', color: 'red', fill: 'hatched', label: 'Cube', rowName: 'Cubes' },
  { symbol: 'pyramid', color: 'blue', fill: 'outlined', label: '3D Triangle', rowName: '3D Triangles' },
];
const keyOf = (s: { color: string; symbol: string; fill: string }): string => `${s.color}_${s.symbol}_${s.fill}`;
const uid = (p: string): string => `${p}_${Math.random().toString(36).slice(2, 13)}`;
const TRIPLE_POINTS = 1;

/** The set row for three identical copies of one new special (built like the Clovers row). */
function tripleRow(s: (typeof NEW_SPECIALS)[number]): { row: Any; setRule: Any; claimRule: Any } {
  const id = `row_${s.symbol}3_ex`;
  const slot = {
    size: 3,
    kinds: ['pure_triple', 'set_0same', 'set_1same', 'set_2same'],
    specials: 'only',
    props: {
      color: { rel: 'same', values: [s.color] },
      count: { rel: 'any', values: [] },
      shape: { rel: 'same', values: [s.symbol] },
      fill: { rel: 'same', values: [s.fill] },
    },
    sequence: false,
    sharedCounts: [],
  };
  return {
    row: {
      id,
      name: s.rowName,
      kind: 'set',
      tiles: [0, 54, 108].map((x) => ({ uid: uid('t'), key: keyOf(s), x })),
      points: TRIPLE_POINTS,
      claim: 'any',
      description: `3 ${s.label} Tiles`,
      userDescription: `3 identical ${s.label} tiles: one more point, on top of the triple itself. One each of the three new tiles together is worth nothing.`,
    },
    setRule: { id: `row:${id}`, name: s.rowName, points: TRIPLE_POINTS, slot, makesSet: false, rowId: id },
    claimRule: { id: `claim:${id}`, name: s.rowName, slot, scope: 'any', rowId: id },
  };
}

const slot = (size: number, kinds: string[], specials: 'allow' | 'exclude' | 'only', props: Any): Any => ({ size, kinds, specials, props, sequence: false, sharedCounts: [] });
const anyProps = (): Any => ({ color: { rel: 'any', values: [] }, count: { rel: 'any', values: [] }, shape: { rel: 'any', values: [] }, fill: { rel: 'any', values: [] } });
const diffProps = (): Any => ({ ...anyProps(), color: { rel: 'diff', values: [] }, shape: { rel: 'diff', values: [] }, fill: { rel: 'diff', values: [] } });

/**
 * JP7 and JP7 Color (Leis, 12-26 voice; names are our picks): 14 tiles, nothing exposed = the Specials set of the four original specials + the three new specials together
 * (one of each) + two all-different (P0) sets with no repeated tile + one loose tile, a second copy of any of the seven specials (JP7) or of a special in the player's
 * identity color (JP7 Color). Only a winning tile may be claimed, one that finishes either specials set (JP's rule; `claimAny` in the type's jackpot setting changes that).
 * The rule lives in shared/jackpot.ts (kind 'jp7'). Added switched off, points blank (Leis sets them).
 */
export function jp7HandTypes(suffix: string): Any[] {
  const set4 = slot(4, ['pure_triple', 'set_2same', 'set_1same'], 'only', diffProps());
  const set3 = slot(3, ['set_0same'], 'only', diffProps());
  const p0 = (): Any => slot(3, ['set_0same'], 'exclude', diffProps());
  const second = NEW_SPECIALS.map((x) => x.symbol);
  const V = [
    { key: 'jp7', name: 'JP7', pair: 'special' as const, text: 'a second copy of any of the seven specials', long: 'a second copy of any special tile (all seven count)' },
    { key: 'jp7c', name: 'JP7 Color', pair: 'color' as const, text: "a second copy of a special in your color", long: "a second copy of a special tile in your own color (the color of your player identity; red, blue and yellow have two such specials, green only the Clover)" },
  ];
  return V.map((v) => ({
    id: `c_${v.key}${suffix}`, name: v.name, kind: 'hand', migrated4: true,
    description: `Specials set + the three new specials + two all-different sets (no repeated tile) + ${v.text}; nothing claimed but the winning tile`,
    userDescription: `14 tiles, nothing laid down or claimed: the Specials set (one of each of the four original specials), one of each of the three new specials (Sphere, Cube, 3D Triangle), two all-different sets of regular tiles with no repeated tile, and one loose tile: ${v.long}. Only the winning tile may be claimed, and only if it finishes the Specials set or the set of the three new specials. Points are left blank for you to set.`,
    spec: {
      numSets: 5, uniform: false, slots: [set4, set3, p0(), p0(), slot(1, ['pure_triple', 'set_2same', 'set_1same'], 'only', anyProps())],
      hand: { props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, jackpot: { extra: 'special', kind: 'jp7', pair: v.pair, second, concealed: true } },
      bySize: true, sharedAll: false,
    },
  }));
}


/**
 * JJ7, JJ7 Color, JJ7 Any (Leis, 12-26 voice; names are our picks, after JJ): 15 tiles. The Specials set of the four flat specials is exposed (claimed or laid down, its replacement
 * tile makes the 15th); in hand: one of each 3D special, two all-different (P0) sets with no repeated tile, and a pair: any special (JJ7), a special in your identity color
 * (JJ7 Color), or any two identical tiles (JJ7 Any; the pair may repeat a tile of the sets). The 3D specials can NOT be claimed (Leis: "too easy"), so the win is always your own
 * draw, the replacement tile included. Rule in shared/jackpot.ts (kind 'jj7'). Switched off, points blank.
 */
export function jj7HandTypes(suffix: string): Any[] {
  const set4 = slot(4, ['pure_triple', 'set_2same', 'set_1same'], 'only', diffProps());
  const set3 = slot(3, ['set_0same'], 'only', diffProps());
  const p0 = (): Any => slot(3, ['set_0same'], 'exclude', diffProps());
  const second = NEW_SPECIALS.map((x) => x.symbol);
  const V = [
    { key: 'jj7', name: 'JJ7', pair: 'special' as const, text: 'a pair of any special', long: 'a pair of any special tile (all seven count)' },
    { key: 'jj7c', name: 'JJ7 Color', pair: 'color' as const, text: 'a pair of a special in your color', long: 'a pair of a special tile in your own color (the color of your player identity)' },
    { key: 'jj7a', name: 'JJ7 Any', pair: 'any' as const, text: 'any pair', long: 'any pair at all, regular tiles included (the pair may repeat a tile of the two sets)' },
  ];
  return V.map((v) => {
    const pair = slot(2, ['pure_triple', 'set_2same', 'set_1same'], 'allow', anyProps());
    pair.sharedCounts = [3];
    return {
      id: `c_${v.key}${suffix}`, name: v.name, kind: 'hand', migrated4: true,
      description: `The four flat specials exposed + the three 3D specials + two all-different sets (no repeated tile) + ${v.text}; the 3D specials cannot be claimed`,
      userDescription: `15 tiles: the Specials set of the four flat specials, laid down or claimed under the normal claim rules (its replacement tile is the 15th); in your hand one of each 3D special (Sphere, Cube, 3D Triangle), two all-different sets of regular tiles with no repeated tile, and ${v.long}. The 3D specials cannot be claimed (too easy), so you win on your own draw, the replacement tile included. Points are left blank for you to set.`,
      spec: {
        numSets: 5, uniform: false, slots: [set4, set3, p0(), p0(), pair],
        hand: { props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, jackpot: { extra: 'special', kind: 'jj7', pair: v.pair, second } },
        bySize: true, sharedAll: false,
      },
    };
  });
}

/** Copy a COLOR deck and add the three new specials with their rows. */
export function makeExpandedDeck(source: Any): Any {
  const ws: Any = withFreshIds(source.workspace ?? {}, SUF);
  const cfg: Any = (ws.config ??= {});
  const have: Any[] = Array.isArray(cfg.specials) ? cfg.specials : [];
  for (const s of NEW_SPECIALS) if (!have.some((x) => x.symbol === s.symbol)) have.push({ symbol: s.symbol, color: s.color, triple: true, tripleSeeded: true, fill: s.fill });
  // the two groups, named by Leis: the original four are "flat", the three new ones "3D" (shared/deckConfig.ts specialGroups)
  cfg.specials = have.map((x) => ({ ...x, dimension: NEW_SPECIALS.some((n) => n.symbol === x.symbol) ? '3d' : 'flat' }));
  // the full-deck display (ws.display; ws.deck holds the copies per tile, 4 and 4, untouched): the three new tiles join the specials' line
  const deck: Any[] = (ws.display = Array.isArray(ws.display) ? ws.display : []);
  const clover = deck.find((t) => String(t.key).startsWith('green_clover'));
  const y = clover?.y ?? 232;
  let x = (clover?.x ?? 166) + 54;
  for (const s of NEW_SPECIALS) if (!deck.some((t) => t.key === keyOf(s))) { deck.push({ uid: uid('d'), key: keyOf(s), x, y }); x += 54; }
  const rows: Any[] = (ws.rows = Array.isArray(ws.rows) ? ws.rows : []);
  const sc: Any = (ws.scoring ??= {});
  sc.customSetRules ??= [];
  sc.claimRules ??= [];
  for (const s of NEW_SPECIALS) {
    const t = tripleRow(s);
    if (rows.some((r) => r.id === t.row.id)) continue;
    rows.push(t.row);
    sc.customSetRules.push(t.setRule);
    sc.claimRules.push(t.claimRule);
  }
  // JP7 hand types, switched off like JP / JJ (an off type has no hand rule; switching it on in the sketcher builds it)
  const cons: Any[] = (ws.constructors ??= []);
  for (const c of jackpotThreeTypes()) if (!cons.some((x) => x.id === c.id)) cons.push({ ...c, off: true });
  // COLOR's older blank type "JP" (no real rules, on, 30 points) would pay almost any normal hand: switched off in this copy only (its hand rule is dropped, as for any off type)
  const blank = cons.find((c) => c.id === `c_gxzcpaipfsi${SUF}`);
  if (blank && !blank.off) {
    blank.off = true;
    if (Array.isArray(sc.customHandRules)) sc.customHandRules = sc.customHandRules.filter((r: Any) => r?.id !== `hcon:${blank.id}` && r?.conId !== blank.id);
  }
  return { id: EXPANDED_DECK_ID, name: EXPANDED_DECK_NAME, workspace: ws };
}

/**
 * The look of the three tiles, merged into every saved tile style (only these keys; nothing else of a style is touched):
 * solid object whatever the fill, a thick border in the tile's own color, then thin lines outside in: white, color, white, color, white (the Solid tile ends with one more color line) (look.borders subLines, Leis 12-26 11:24 UTC). Idempotent.
 */
export function withExpandedLook(look: Any): Any {
  if (look.expandedSeeded) return look; // done once for this style (the marker travels with the saves, so a merge or a second tab can never redo it over Leis's edits)
  const solid3d = { ...(look.solid3d ?? {}) };
  const borders = { ...(look.borders ?? {}) };
  const solidOut3d = { ...(look.solidOut3d ?? {}) };
  for (const s of NEW_SPECIALS) {
    if (solid3d[s.symbol] === undefined) solid3d[s.symbol] = true; // a value Leis already has stays
    const ok = `${s.symbol}|${s.color}`;
    if (!solidOut3d[ok]) solidOut3d[ok] = { w: 0.12, color: '#FFFFFF' }; // white shape outline (Leis, 6:32 AM EST); one already set in the saves stays
    // outside in: thick base color (the main border), then thin white, color, white, color, white; the Solid tile (white background) gets one more color line at the end
    const lines = ['#FFFFFF', 'self', '#FFFFFF', 'self', '#FFFFFF', ...(s.fill === 'filled' ? ['self'] : [])];
    const bk = `sp:${s.symbol}|${s.fill}`;
    if (!borders[bk]) borders[bk] = { color: 'self', mul: 1.4, sub: true, subColor: 'self', subMul: 0.8, subLines: lines }; // an existing border entry (Leis's edit) stays as it is
  }
  return { ...look, solid3d, solidOut3d, borders, expandedSeeded: true };
}
function patchTileStyles(): void {
  const raw = localStorage.getItem(STYLES_KEY);
  if (!raw) return;
  const st = JSON.parse(raw) as { styles?: Any[] };
  if (!Array.isArray(st.styles)) return;
  const styles = st.styles.map((s) => ({ ...s, look: withExpandedLook(s.look ?? { colors: {}, shapes: {}, fills: {} }) }));
  localStorage.setItem(STYLES_KEY, JSON.stringify({ ...st, styles }));
}

/**
 * Waits until COLOR is ready (its jackpot seed has run); the COLOR fixes and the P0 claim change are applied to the copy's source (applyColorDeckFixes, colorAsItWillBe),
 * so it does not matter whether they have been written back to COLOR itself yet. COLOR is never touched. Flag logic as in onePropertyDeck.ts.
 */
export function seedExpandedDeck(): void {
  void (async () => {
    try {
      if (localStorage.getItem(FLAG)) return;
      if (!(await whenSyncSettled())) return;
      if (localStorage.getItem(FLAG)) return;
      let st = readVariants();
      if (st?.variants?.some((v) => v.id === EXPANDED_DECK_ID)) { localStorage.setItem(FLAG, '1'); return; } // stored, seen: done
      for (let i = 0; i < 120 && !(jackpotSeeded() && readVariants()?.variants?.some((v) => v.id === REWORKED_DECK_ID)); i++) await sleep(500);
      if (localStorage.getItem(FLAG)) return;
      st = readVariants();
      const color = st?.variants?.find((v) => v.id === REWORKED_DECK_ID);
      if (!st || !color?.workspace || !jackpotSeeded()) return; // COLOR not ready (yet): try next start
      if (st.variants!.some((v) => v.id === EXPANDED_DECK_ID)) return;
      const source = structuredClone(applyColorDeckFixes(colorAsItWillBe(color) as { id: string; workspace: any })); // the JP / JJ hand types are in the copy even if COLOR has not been opened on the new build yet
      addJpTo(source, '_rw');
      const copy = makeExpandedDeck(source);
      patchTileStyles();
      localStorage.setItem(VARIANTS_KEY, JSON.stringify({ ...st, variants: [...st.variants!, copy] })); // activeId unchanged
      if (!readVariants()?.variants?.some((v) => v.id === EXPANDED_DECK_ID)) return; // not stored: try next start
      const n = Number(sessionStorage.getItem(RELOADS) ?? 0); // at most 3 reloads per session
      if (n >= 3) return;
      sessionStorage.setItem(RELOADS, String(n + 1));
      window.location.reload();
    } catch {
      /* tried again next start */
    }
  })();
}
