/**
 * Deck configuration for the Set Sketcher (the live game keeps its own fixed 3-property deck).
 *
 * A deck is described by: which base properties are active (color / number / shape / fill, in key order),
 * extra standard tile types added on top of the full product of base values, and the special tiles.
 * `applyConfig` fills the shared registries below (TYPES, TYPE_INDEX, TILE_META, PROPS) in place, so
 * every module that imports them always sees the active deck.
 */

export type BaseProp = 'color' | 'count' | 'shape' | 'fill';
export const ALL_BASE_PROPS: BaseProp[] = ['color', 'count', 'shape', 'fill'];
export const PROP_NAME: Record<string, string> = { color: 'Color', count: 'Number', shape: 'Shape', fill: 'Fill' };

export const COLORS = ['red', 'blue', 'yellow'];
/** Every color a tile can have. The first three are the deck's base colors; the others can be added as extra tiles. */
export const ALL_COLORS = [...COLORS, 'green', 'orange', 'indigo', 'black', 'white'];
export const COLOR_HEX: Record<string, string> = {
  red: '#DC2626',
  blue: '#2563EB',
  yellow: '#EAB308',
  green: '#00A86B', // jade
  orange: '#F97316',
  indigo: '#4B2DB0',
  black: '#1C1C1C',
  white: '#FFFFFF',
};
export const BASE_VALUES: Record<BaseProp, string[]> = {
  color: COLORS,
  count: ['1', '2', '3'],
  shape: ['circle', 'triangle', 'square'],
  fill: ['filled', 'outlined', 'hatched'],
};
export const FILL_LABEL: Record<string, string> = { filled: 'Solid', outlined: 'Fill', hatched: 'Hatch', hatchborder: 'Empty' };
/** Leis's own names for the plain shapes (fall back to the symbol label). */
export const SHAPE_NAME: Record<string, string> = { circle_small: 'Dot', square_large: 'Face', line_d1: 'Line', line_d1_long: 'Line' };
export const MAX_NUMBER = 9;

/** Canonical order of a property's values (color list, numbers ascending, base shapes first, fill list). */
function orderValues(p: BaseProp, vals: string[]): string[] {
  const uniq = [...new Set(vals)];
  if (p === 'count') return uniq.sort((a, b) => Number(a) - Number(b));
  const ref: string[] = p === 'color' ? ALL_COLORS : p === 'shape' ? [...BASE_VALUES.shape, ...SPECIAL_SYMBOLS.map((x) => x.id)] : BASE_VALUES.fill;
  return uniq.sort((a, b) => {
    const ia = ref.indexOf(a);
    const ib = ref.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
}
/** Values of property `p` in a deck. */
export function valuesOf(cfg: DeckConfig, p: BaseProp): string[] {
  const v = cfg.values?.[p];
  return v && v.length > 0 ? orderValues(p, v) : [...BASE_VALUES[p]];
}

/** Special symbols. The first three are the game's own specials; the rest have no rules until you give them some. */
export const SPECIAL_SYMBOLS: Array<{ id: string; label: string; classic: boolean }> = [
  { id: 'clover', label: '4-Leaf Clover', classic: true },
  { id: 'moon', label: 'Moon', classic: true },
  { id: 'sun', label: 'Sun', classic: true },
  { id: 'circle', label: 'Circle', classic: false },
  { id: 'triangle', label: 'Triangle', classic: false },
  { id: 'square', label: 'Square', classic: false },
  { id: 'star', label: 'Star', classic: false },
  { id: 'heart', label: 'Heart', classic: false },
  { id: 'swirl', label: 'Swirl', classic: false },
  { id: 'squiggle', label: 'Squiggle', classic: false },
  { id: 'plus', label: 'Plus', classic: false },
  { id: 'cross', label: 'Cross', classic: false },
  { id: 'semicircle', label: 'Semicircle', classic: false },
  { id: 'bolt', label: 'Lightning bolt', classic: false },
  { id: 'exclaim', label: 'Exclamation mark', classic: false },
  { id: 'jewel', label: 'Diamond (jewel)', classic: false },
  { id: 'check', label: 'Checkmark', classic: false },
  { id: 'dog', label: 'Dog', classic: false },
  { id: 'hexagon', label: 'Hexagon', classic: false },
  { id: 'pentagon', label: 'Pentagon', classic: false },
  { id: 'octagon', label: 'Octagon', classic: false },
  { id: 'line_h', label: 'Line, left to right', classic: false },
  { id: 'line_v', label: 'Line, top to bottom', classic: false },
  { id: 'line_v_long', label: 'Long vertical line', classic: false },
  { id: 'line_d1_long', label: 'Long diagonal line', classic: false },
  { id: 'circle_small', label: 'Small circle', classic: false },
  { id: 'cube', label: 'Cube (3D)', classic: false },
  { id: 'sphere', label: 'Sphere (3D)', classic: false },
  { id: 'pyramid', label: 'Pyramid (3D)', classic: false },
  { id: 'circle_quarter', label: 'Quarter circle', classic: false },
  { id: 'circle_half', label: 'Half circle', classic: false },
  { id: 'circle_three_quarter', label: '3/4 circle', classic: false },
  { id: 'square_large', label: 'Large square', classic: false },
  { id: 'line_d1', label: 'Line, bottom-left to top-right', classic: false },
  { id: 'line_d2', label: 'Line, top-left to bottom-right', classic: false },
  // whole-face patterns (no shape): the tile face in the tile's color and background (Leis, 12-26)
  { id: 'fullface', label: 'Full face', classic: false },
  { id: 'checker', label: 'Checkerboard', classic: false },
  { id: 'scribble', label: 'Scribbles', classic: false },
  { id: 'dots', label: 'Random dots', classic: false },
  { id: 'chevron', label: 'Zigzag chevrons', classic: false },
];
/** Pattern shapes no longer offered in any picker (old tiles that still use one keep drawing). */
export const RETIRED_SYMBOLS = ['scribble'];
export const FACE_PATTERNS = ['fullface', 'checker', 'scribble', 'dots', 'chevron'];
export const SYMBOL_LABEL: Record<string, string> = Object.fromEntries(SPECIAL_SYMBOLS.map((s) => [s.id, s.label]));
/** Shapes made only of curves; every other shape is made only of straight lines. */
export const CURVED_SHAPES = ['circle', 'clover', 'moon', 'heart', 'swirl', 'squiggle', 'semicircle', 'dog', 'circle_small', 'sphere', 'circle_quarter', 'circle_half', 'circle_three_quarter', 'dots'];
export const CLASSIC_SPECIALS = ['clover', 'moon', 'sun'];

export interface SpecialDef {
  symbol: string;
  color: string;
  /** Can three identical copies form a Triple (like the Clover, Moon and Sun)? */
  triple: boolean;
  /** One time (12-22): Triple was switched on for this special by the app, so a later choice is never overridden. */
  tripleSeeded?: boolean;
  /** Fill of the symbol (a value of the Fill property). Set: the special also counts toward fill patterns. Blank: color only. */
  fill?: string;
  /** Scored for all fill types: in whole-hand fill conditions (all filled, all outlined, ...) this special fits whatever the fill is, unless specials are excluded or not counted. */
  fillWild?: boolean;
  /** Which group of specials this one belongs to, for displays that list them apart (COLOR EXPANDED: the original four are "flat", the three new ones "3d"). Unset = flat. */
  dimension?: 'flat' | '3d';
  /** Group id (DeckConfig.groups) this special is shown in; unset = by `dimension`, else the first group. Display only: no rule reads it. */
  group?: string;
  /** Display order among all specials (lowest first; unset = its place in the list). Display only: the list order itself fixes tile numbers and is never changed. */
  order?: number;
}
export interface ExtraTile {
  /** Value of every active property, e.g. { color: 'red', count: '4', shape: 'circle' }. */
  values: Record<string, string>;
}
export interface DeckConfig {
  /** Active properties, in tile-key order. */
  props: string[];
  /** Values of each property in the deck (default: BASE_VALUES). Every combination of values is in the deck. */
  values?: Partial<Record<BaseProp, string[]>>;
  /** Single extra tiles (older decks; the panel now adds whole values instead). */
  extra: ExtraTile[];
  specials: SpecialDef[];
  /** NO MIXING (deck rule): properties ('color' | 'shape' | 'fill') that every set of 3 or 4 must keep to one value. Off / empty = today's rules. */
  noMix?: string[];
  /** Exceptions to noMix (Leis 12-26): 'p0' = the all-different set (P0) may still mix, 'specials' = the Specials set (4 different specials) may still mix. Every other set keeps the rule. Unset = no exception. */
  noMixAllow?: Array<'p0' | 'specials'>;
  /** ONE PROPERTY (deck rule, Leis 12-26): a winning hand's regular tiles (specials ignored, the pair included) all share one color, or all one shape, or all one fill. Off / unset = today's rules. */
  oneProperty?: boolean;
  /** Groups of special tiles for the displays (Leis 12-26): a list with ids, so groups added on two devices merge. Unset = the old Flat / 3D logic. Sorting only: no rules or points. */
  groups?: SpecialGroupDef[];
}
export interface SpecialGroupDef { id: string; name: string }

export const DEFAULT_CONFIG: DeckConfig = {
  props: ['color', 'count', 'shape'],
  extra: [],
  specials: [
    { symbol: 'clover', color: 'red', triple: true },
    { symbol: 'moon', color: 'blue', triple: true },
    { symbol: 'sun', color: 'yellow', triple: true },
  ],
};

export interface ModelTile {
  key: string;
  /** Value of each property (active ones; specials carry all four). */
  props: Record<string, string>;
  color: string;
  count: number;
  shape: string;
  fill: string;
  /** Symbol id when this is a special tile. */
  special?: string;
  /** Specials only: can form Triples. */
  triple: boolean;
  /** Specials only: the fill chosen for it (it counts toward fill patterns); undefined = color only. */
  specialFill?: string;
  /** Specials only: counts as any fill in whole-hand fill conditions. */
  fillWild?: boolean;
  label: string;
  shortCode: string;
}

export const TYPES: ModelTile[] = [];
export const TYPE_INDEX: Record<string, number> = {};
export const TILE_META: Record<string, ModelTile> = {};
export const PROPS: string[] = [];
export let ACTIVE_CONFIG: DeckConfig = DEFAULT_CONFIG;

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function stdKey(cfg: DeckConfig, vals: Record<string, string>): string {
  return cfg.props.map((p) => vals[p] ?? '').join('_');
}
function specialKey(cfg: DeckConfig, vals: Record<string, string>, specialFill?: string, wild?: boolean): string {
  let k = stdKey(cfg, vals);
  if (wild) k += '_wild';
  if (!cfg.props.includes('color')) k += `_${vals.color}`;
  if (!cfg.props.includes('shape')) k += `_${vals.shape}`;
  if (specialFill && !cfg.props.includes('fill')) k += `_${specialFill}`;
  return k;
}

export function buildTypes(cfg: DeckConfig): ModelTile[] {
  const out: ModelTile[] = [];
  const seen = new Set<string>();
  const add = (vals: Record<string, string>, special?: SpecialDef) => {
    let key = special ? specialKey(cfg, vals, special.fill, special.fillWild) : stdKey(cfg, vals);
    // A special that looks like a regular tile (e.g. a circle special when circle is also a shape value) keeps its own key.
    if (special && seen.has(key)) key += '_sp';
    if (seen.has(key)) return;
    seen.add(key);
    const countN = Number(vals.count ?? 1);
    const fill = vals.fill ?? 'filled';
    const shape = vals.shape ?? 'circle';
    const color = vals.color ?? 'red';
    const colorOnly = !!special && (special.group === '3d' || (!special.group && special.dimension === '3d'));
    let label: string;
    if (special) label = `${cap(color)} ${SYMBOL_LABEL[special.symbol] ?? special.symbol}${special.fillWild ? ' (wild)' : special.fill ? ` (${(FILL_LABEL[special.fill] ?? special.fill).toLowerCase()})` : ''}`;
    else {
      const parts: string[] = [];
      if (cfg.props.includes('fill')) parts.push(FILL_LABEL[fill] ?? fill);
      if (cfg.props.includes('count')) parts.push(String(countN));
      if (cfg.props.includes('color')) parts.push(cap(color));
      if (cfg.props.includes('shape')) parts.push((SHAPE_NAME[shape] ?? SYMBOL_LABEL[shape] ?? cap(shape)) + (cfg.props.includes('count') && countN > 1 ? 's' : ''));
      label = parts.join(' ');
    }
    out.push({
      key,
      // a color-only special has no fill value: its stored one (it is part of the key) must not make two of them "the same fill", so every one gets its own placeholder value
      props: colorOnly ? { ...vals, fill: `none:${special!.symbol}` } : vals,
      color,
      count: countN,
      shape,
      fill,
      special: special?.symbol,
      // 3D specials have a color only (Leis, 12-26): no shape and no fill value in any rule, whatever their look carries
      specialFill: colorOnly ? undefined : special?.fill,
      fillWild: colorOnly ? undefined : special?.fillWild || undefined,
      triple: special ? special.triple : true,
      label,
      shortCode: special ? `${color[0].toUpperCase()}${special.symbol.slice(0, 3).toUpperCase()}` : `${countN}${color[0].toUpperCase()}${shape[0].toUpperCase()}`,
    });
  };
  // full product of the base values of the active properties (in key order, first property slowest)
  const rec = (i: number, cur: Record<string, string>) => {
    if (i === cfg.props.length) {
      add({ ...cur });
      return;
    }
    const p = cfg.props[i] as BaseProp;
    for (const v of valuesOf(cfg, p)) rec(i + 1, { ...cur, [p]: v });
  };
  rec(0, {});
  for (const e of cfg.extra) {
    const vals: Record<string, string> = {};
    let ok = true;
    for (const p of cfg.props) {
      if (e.values[p] === undefined) ok = false;
      vals[p] = e.values[p];
    }
    if (ok) add(vals);
  }
  for (const s of cfg.specials) {
    add({ color: s.color, count: '1', shape: s.symbol, fill: s.fill ?? 'outlined' }, s);
  }
  return out;
}

/** Values of each property in the active deck, for rule pickers. */
export const VALUE_OPTIONS: Record<string, Array<{ value: string; label: string }>> = {};

export function applyConfig(cfg: DeckConfig): void {
  ACTIVE_CONFIG = cfg;
  const list = buildTypes(cfg);
  TYPES.length = 0;
  TYPES.push(...list);
  for (const k of Object.keys(TYPE_INDEX)) delete TYPE_INDEX[k];
  for (const k of Object.keys(TILE_META)) delete TILE_META[k];
  list.forEach((t, i) => {
    TYPE_INDEX[t.key] = i;
    TILE_META[t.key] = t;
  });
  PROPS.length = 0;
  PROPS.push(...cfg.props);
  for (const k of Object.keys(VALUE_OPTIONS)) delete VALUE_OPTIONS[k];
  for (const p of cfg.props) {
    const have = new Set<string>(valuesOf(cfg, p as BaseProp));
    for (const t of list) if (!t.special || p === 'color' || (p === 'fill' && t.specialFill)) have.add(t.props[p] ?? '');
    have.delete('');
    const vals = orderValues(p as BaseProp, [...have].filter((v) => !(p === 'shape' && cfg.specials.some((x) => x.symbol === v) && !valuesOf(cfg, 'shape').includes(v))));
    VALUE_OPTIONS[p] = vals.map((v) => ({ value: v, label: p === 'fill' ? FILL_LABEL[v] ?? v : p === 'shape' ? SHAPE_NAME[v] ?? SYMBOL_LABEL[v] ?? cap(v) : cap(v) }));
    if (p === 'shape') for (const s of cfg.specials) if (!VALUE_OPTIONS[p].some((o) => o.value === s.symbol)) VALUE_OPTIONS[p].push({ value: s.symbol, label: SYMBOL_LABEL[s.symbol] ?? s.symbol });
  }
}
applyConfig(DEFAULT_CONFIG);

export function configSignature(cfg: DeckConfig): string {
  return JSON.stringify(cfg);
}

/** A group of special tiles shown under its own subtitle. */
export interface SpecialGroup {
  /** 'flat' | '3d' | 'main' | 'all' (old, one unnamed group) or the id of a group the user added. */
  id: string;
  /** Subtitle under "Special Tiles"; empty when the deck has only one group (then nothing is added to the display). */
  label: string;
  specials: SpecialDef[];
}
const orderOf = (cfg: DeckConfig, s: SpecialDef) => s.order ?? cfg.specials.indexOf(s);
/** The groups a deck has now, as a stored list (the old Flat / 3D pair or one "Special tiles" group when none is stored yet). */
export function groupDefs(cfg: DeckConfig): SpecialGroupDef[] {
  if (cfg.groups?.length) return cfg.groups;
  const hasThree = cfg.specials.some((s) => s.dimension === '3d');
  const hasFlat = cfg.specials.some((s) => s.dimension !== '3d');
  return hasThree && hasFlat ? [{ id: 'flat', name: 'Flat' }, { id: '3d', name: '3D' }] : [{ id: 'main', name: 'Special tiles' }];
}
/** Id of the group a special is in. */
function groupIdOf(cfg: DeckConfig, s: SpecialDef, defs: SpecialGroupDef[]): string {
  const want = s.group ?? (s.dimension === '3d' ? '3d' : s.dimension === 'flat' ? 'flat' : undefined);
  return want && defs.some((g) => g.id === want) ? want : defs[0].id;
}
/**
 * The groups of special tiles of a deck, for every display that lists them (DECK EDIT, How to play, tile pickers, Sketchpad, the Full deck panel).
 * A deck with one group gives that group with no label, so its displays look as they do now; with two or more every group has its name as subtitle.
 * Specials inside a group are in display order. The count of a group's tiles in the deck is `specials.length * specialCopies`.
 */
export function specialGroups(cfg: DeckConfig): SpecialGroup[] {
  const defs = groupDefs(cfg);
  if (defs.length < 2) return [{ id: cfg.groups?.length ? defs[0].id : 'all', label: '', specials: [...cfg.specials].sort((a, b) => orderOf(cfg, a) - orderOf(cfg, b)) }];
  return defs.map((g) => ({ id: g.id, label: g.name, specials: cfg.specials.filter((s) => groupIdOf(cfg, s, defs) === g.id).sort((a, b) => orderOf(cfg, a) - orderOf(cfg, b)) }));
}
/** The special a tile type stands for (a tile's symbol, color, fill and wildness identify it). */
export function specialIndexOf(cfg: DeckConfig, symbol: string | undefined, color?: string, fill?: string, wild?: boolean): number {
  const exact = cfg.specials.findIndex((s) => s.symbol === symbol && (color === undefined || s.color === color) && (color === undefined || (s.fill ?? undefined) === (fill ?? undefined)) && (color === undefined || Boolean(s.fillWild) === Boolean(wild)));
  return exact >= 0 ? exact : cfg.specials.findIndex((s) => s.symbol === symbol);
}
/** The group id of a special tile in this deck. */
export function specialGroupOf(cfg: DeckConfig, symbol: string | undefined, color?: string, fill?: string, wild?: boolean): string {
  const i = specialIndexOf(cfg, symbol, color, fill, wild);
  const g = specialGroups(cfg);
  return i < 0 ? g[0].id : g.find((x) => x.specials.includes(cfg.specials[i]))?.id ?? g[0].id;
}
const newGroupId = (): string => `g_${Math.random().toString(36).slice(2, 8)}`;
/** Add a group (named by the user); the old Flat / 3D pair or "Special tiles" group is written out first so nothing moves. */
export function addSpecialGroup(cfg: DeckConfig, name: string): { cfg: DeckConfig; id: string } {
  const defs = groupDefs(cfg);
  const id = newGroupId();
  return { id, cfg: { ...cfg, groups: [...defs, { id, name: name.trim() || 'New group' }] } };
}
export function renameSpecialGroup(cfg: DeckConfig, id: string, name: string): DeckConfig {
  return { ...cfg, groups: groupDefs(cfg).map((g) => (g.id === id ? { ...g, name: name.trim() || g.name } : g)) };
}
/** A group can be deleted when it holds no special and is not the last one. */
export function deleteSpecialGroup(cfg: DeckConfig, id: string): DeckConfig {
  const defs = groupDefs(cfg);
  if (defs.length < 2 || specialGroups(cfg).find((g) => g.id === id)?.specials.length) return cfg;
  return { ...cfg, groups: defs.filter((g) => g.id !== id) };
}
/** Put the special at index `idx` of cfg.specials into group `groupId`, before the special `beforeIdx` of the same group (null = at the end). Display only. */
export function moveSpecial(cfg: DeckConfig, idx: number, groupId: string, beforeIdx: number | null): DeckConfig {
  const defs = groupDefs(cfg);
  if (!defs.some((g) => g.id === groupId) || !cfg.specials[idx]) return cfg;
  const moved = cfg.specials[idx];
  const withGroups: DeckConfig = { ...cfg, groups: defs };
  const lists = specialGroups(withGroups).map((g) => ({ id: g.id, list: g.specials.filter((s) => s !== moved) }));
  const dest = lists.find((g) => g.id === groupId)!;
  const at = beforeIdx === null ? -1 : dest.list.indexOf(cfg.specials[beforeIdx]);
  if (at < 0) dest.list.push(moved);
  else dest.list.splice(at, 0, moved);
  const order = new Map<SpecialDef, number>();
  let n = 0;
  for (const g of lists) for (const s of g.list) order.set(s, n++);
  return { ...withGroups, specials: cfg.specials.map((s) => (s === moved ? { ...s, group: groupId, order: order.get(s)! } : { ...s, order: order.get(s)! })) };
}
