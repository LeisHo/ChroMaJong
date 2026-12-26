/**
 * Jackpot hand (Leis, 12-26 EST, voice): a way out of a badly dealt hand, nothing exposed, 14 tiles:
 *   - the Specials set: every special tile once (4 different specials)
 *   - one set of three in each regular color (red, blue, yellow); inside each set all shapes differ and all fills differ (a P1 set)
 *   - one 14th tile = the only repeat. Plain Jackpot: a second copy of any special. Jackpot+: a second copy of a special of the player's color.
 *     Jackpot any: a special or a regular tile that shares the player's color, shape or fill.
 * The 14th-tile rule is the one place to change: `extraOk` below. Points come from the hand type (HandRule.jackpot on a customHandRule).
 */
import { TILE_META, TYPES, PROPS } from './deckConfig.ts';
import type { ModelTile } from './deckConfig.ts';
import type { TileTypeKey } from './mauveTypes.ts';
import { identityValues, type IdentityState } from './identity.ts';
import { typeGroupOf } from './mauveProbability.ts';

/** 'special' = any special; 'color' = a special in the player's color; 'any' = special or regular tile sharing the player's color, shape or fill. */
export type JackpotExtra = 'special' | 'color' | 'any';
export interface JackpotSpec {
  extra: JackpotExtra;
  /** true: nothing may be exposed, not even the Specials set; only the winning tile may be claimed. (JP hands: 14 tiles, the Specials set stays in the hand and the 14th tile is a loose special.) */
  concealed?: boolean;
  /** 'jp' = the JP hands (Leis 12-26, 10:50 AM EST): 15 tiles = Specials set + three all-different (P0) sets with no repeated tile + a pair. */
  kind?: 'jp' | 'jp7' | 'jj7';
  /** JP7 hands (COLOR EXPANDED): the symbols of the second, three-tile specials set (the new specials). Every other special belongs to the Specials set of four. */
  second?: string[];
  /** Jackpot hands of COLOR EXPANDED: the second set is every special of this group (id, e.g. '3d') in the deck, read when the hand is judged; wins over `second`. */
  secondGroup?: string;
  /** JP7 hands: any winning tile may be claimed. Unset = only a winning tile that finishes one of the two specials sets (same rule as JP). The one place to change that rule. */
  claimAny?: boolean;
  /** JJ7 hands: the pair is 'special' (any of the seven), 'color' (a special in the player's color) or 'any' (any two identical tiles). */
  /** JP hands: the pair must be 'special' (any special), 'own' (the player's own special) or 'color' (any tile in the player's color, special or regular). */
  pair?: 'special' | 'own' | 'color' | 'any' | 'plain' | 'identity';
}
/** What a player's identity says about colors, shapes (special symbols or Dot/Line/Face values) and fills. Empty arrays = no identity. */
export interface PlayerLook {
  colors: string[];
  symbols: string[];
  shapes: string[];
  fills: string[];
}

/** Read what a player is from the game's identity (identityValues in shared/identity.ts is the one place that knows how identities are stored). */
export function playerLook(st: IdentityState | undefined, playerIndex: number | undefined): PlayerLook | null {
  if (!st || playerIndex === undefined) return null;
  const v = identityValues(st, playerIndex);
  const out: PlayerLook = { colors: [], symbols: [], shapes: [], fills: [] };
  if (v.color) out.colors.push(v.color);
  if (v.shape) {
    const sp = TYPES.find((t) => t.special === v.shape);
    if (sp) {
      out.symbols.push(v.shape);
      // The Clover has no fill of its own and counts as any fill.
      if (!v.fill && sp.fillWild) out.fills.push('*');
    } else out.shapes.push(v.shape);
  }
  if (v.fill) out.fills.push(v.fill);
  return out.colors.length + out.symbols.length + out.shapes.length + out.fills.length > 0 ? out : null;
}

/** May this tile be the 14th? */
function extraOk(m: ModelTile, spec: JackpotSpec, look: PlayerLook | null): boolean {
  if (spec.extra === 'special') return !!m.special;
  if (!look) return false; // the identity versions need a player identity
  const colorHit = look.colors.includes(m.color);
  if (spec.extra === 'color') return !!m.special && colorHit;
  const shapeHit = m.special ? look.symbols.includes(m.special) : look.shapes.includes(m.props.shape);
  // A Clover counts as any fill; a player whose fill is "any" matches every tile.
  const fillHit = m.special ? (!!m.fillWild && look.fills.length > 0) || (!!m.specialFill && look.fills.includes(m.specialFill)) : look.fills.includes('*') || look.fills.includes(m.props.fill);
  return colorHit || shapeHit || fillHit;
}

/** The nine regular tiles: one set of 3 in each regular color, all shapes different and all fills different inside every set. */
function nineOk(keys: TileTypeKey[]): TileTypeKey[][] | null {
  if (keys.length !== 9) return null;
  const metas = keys.map((k) => TILE_META[k]);
  if (metas.some((m) => !m || m.special)) return null;
  const colors = [...new Set(TYPES.filter((t) => !t.special).map((t) => t.color))];
  if (colors.length !== 3) return null;
  const sets: TileTypeKey[][] = [];
  for (const c of colors) {
    const g = keys.filter((k) => TILE_META[k].color === c);
    if (g.length !== 3) return null;
    for (const p of PROPS) {
      if (p === 'color' || p === 'count') continue;
      if (new Set(g.map((k) => TILE_META[k].props[p])).size !== 3) return null;
    }
    sets.push(g);
  }
  return sets;
}

/** Split exactly 14 tiles into the Jackpot groups (Specials set, three coloured sets, the 14th tile), or null. */
function groups14(keys: TileTypeKey[], spec: JackpotSpec, look: PlayerLook | null): TileTypeKey[][] | null {
  if (keys.length !== 14) return null;
  const specials = TYPES.filter((t) => t.special).map((t) => t.key);
  if (specials.length < 2) return null;
  const rest = [...keys].sort();
  // The Specials set: one of each special, taken out of the hand.
  const setTiles: TileTypeKey[] = [];
  for (const s of specials) {
    const i = rest.indexOf(s);
    if (i < 0) return null;
    setTiles.push(...rest.splice(i, 1));
  }
  // rest = the 14th tile plus the nine regular ones.
  const seen = new Set<string>();
  for (let idx = 0; idx < rest.length; idx++) {
    const extra = rest[idx];
    if (seen.has(extra)) continue;
    seen.add(extra);
    const m = TILE_META[extra];
    if (!m || !extraOk(m, spec, look)) continue;
    const sets = nineOk(rest.filter((_, i) => i !== idx));
    if (sets) return [setTiles, ...sets, [extra]];
  }
  return null;
}

const sig = (g: TileTypeKey[]): string => [...g].sort().join('+');

/**
 * Is this hand a Jackpot? `concealed` = the tiles in hand (with the winning tile), `exposed` = groups already laid down.
 * Tile count: the whole hand is 14 tiles. A Specials set (a group of 4) that was exposed drew a replacement tile, as everywhere in the game,
 * so then the hand holds one spare tile on top of the 14 (like the 15 tiles of any hand with a set of 4): the spare is left out.
 * Exposed groups must be the Specials set or one of the coloured sets. Concealed versions (spec.concealed) accept nothing exposed.
 * Returns the groups: exposed ones first, in order, then the rest.
 */
export function jackpotWin(concealed: TileTypeKey[], exposed: TileTypeKey[][], spec: JackpotSpec, look: PlayerLook | null, _handConcealed = false, claimKey?: TileTypeKey | null): TileTypeKey[][] | null {
  if (spec.kind === 'jp') return jpWin(concealed, exposed, spec, look, claimKey);
  if (spec.kind === 'jp7') return jp7Win(concealed, exposed, spec, look, claimKey);
  if (spec.kind === 'jj7') return jj7Win(concealed, exposed, spec, look, claimKey);
  if (spec.concealed && exposed.length > 0) return null;
  const expKeys = exposed.flat();
  const specialsExposed = exposed.some((g) => g.length >= 4);
  const total = concealed.length + expKeys.length;
  if (total !== 14 + (specialsExposed ? 1 : 0)) return null;
  const tryAll = (keys: TileTypeKey[]): TileTypeKey[][] | null => {
    const g = groups14(keys, spec, look);
    if (!g) return null;
    // every exposed group must be one of the groups found (each used once)
    const left = g.map(sig);
    const ordered: TileTypeKey[][] = [];
    for (const e of exposed) {
      const i = left.indexOf(sig(e));
      if (i < 0 || g[i].length === 1) return null;
      left.splice(i, 1);
      ordered.push(g.splice(i, 1)[0]);
    }
    return [...ordered, ...g];
  };
  if (!specialsExposed) return tryAll([...expKeys, ...concealed]);
  // One tile of the concealed hand is the spare (the replacement draw): try leaving each one out.
  const seen = new Set<string>();
  for (let i = 0; i < concealed.length; i++) {
    if (seen.has(concealed[i])) continue;
    seen.add(concealed[i]);
    const r = tryAll([...expKeys, ...concealed.filter((_, j) => j !== i)]);
    if (r) return r;
  }
  return null;
}

// ---------------------------------------------------------------- JP hands

/** Can these 9 regular tiles be split into three all-different sets (one tile of each color, all shapes and all fills different)? */
function threeP0(keys: TileTypeKey[]): TileTypeKey[][] | null {
  return p0Sets(keys, 9);
}
/** Can these regular tiles (3 per set, `n` in all) be split into all-different sets with no repeated tile? */
function p0Sets(keys: TileTypeKey[], n: number): TileTypeKey[][] | null {
  if (keys.length !== n || new Set(keys).size !== n) return null; // no repeated tile
  const ms = keys.map((k) => TILE_META[k]);
  if (ms.some((m) => !m || m.special)) return null;
  const isP0 = (a: ModelTile, b: ModelTile, c: ModelTile): boolean =>
    new Set([a.color, b.color, c.color]).size === 3 && new Set([a.props.shape, b.props.shape, c.props.shape]).size === 3 && new Set([a.props.fill, b.props.fill, c.props.fill]).size === 3;
  const rec = (left: number[]): TileTypeKey[][] | null => {
    if (left.length === 0) return [];
    const [f, ...rest] = left;
    for (let i = 0; i < rest.length; i++)
      for (let j = i + 1; j < rest.length; j++) {
        if (!isP0(ms[f], ms[rest[i]], ms[rest[j]])) continue;
        const r = rec(rest.filter((_, q) => q !== i && q !== j));
        if (r) return [[keys[f], keys[rest[i]], keys[rest[j]]], ...r];
      }
    return null;
  };
  return rec(keys.map((_, i) => i));
}


/**
 * The special symbols of the "second" set (the 3D specials): by group when the type names one (so a deck that swaps its 3D tiles keeps working), else the stored list.
 */
export function jackpotSecond(spec: JackpotSpec): Set<string> {
  if (spec.secondGroup) return new Set(TYPES.map((t, i) => (t.special && typeGroupOf(i) === spec.secondGroup ? t.special : '')).filter(Boolean));
  return new Set(spec.second ?? []);
}
/**
 * Special tiles that also count as a Dot / Line / Face shape for a player whose identity shape is one of those (symbol -> shape values). Empty on purpose: Leis has not
 * decided whether Sphere and Cube count for Dot and Face. The one place to add it, e.g. { sphere: ['Dot'], cube: ['Face'] }.
 */
export const SPECIAL_AS_SHAPE: Record<string, string[]> = {};
/** Does this special tile match the player's identity in color, shape or fill (one match is enough)? */
export function specialMatchesIdentity(m: ModelTile, look: PlayerLook | null): boolean {
  if (!look || !m.special) return false;
  if (look.colors.includes(m.color)) return true;
  if ((SPECIAL_AS_SHAPE[m.special] ?? []).some((v) => look.shapes.includes(v))) return true; // no special matches on shape unless listed above
  return look.fills.length > 0 && (!!m.fillWild || (!!m.specialFill && look.fills.includes(m.specialFill)));
}

function pairOk(m: ModelTile, spec: JackpotSpec, look: PlayerLook | null): boolean {
  if (spec.pair === 'special') return !!m.special;
  if (!look) return false; // the identity versions need a player identity
  if (spec.pair === 'own') return !!m.special && look.symbols.includes(m.special);
  return look.colors.includes(m.color); // 'color': any tile in the player's color, special or regular
}

/**
 * JP hands (Leis, voice, 12-26): the Specials set (one of each special), three all-different sets of regular tiles with no repeated tile, and
 * - "Concealed" versions (spec.concealed): 14 tiles, nothing exposed, the Specials set stays in the hand, plus ONE loose tile = a second copy of a special
 *   (pair 'special' = any special, 'own' = the player's own special). It is a copy of a special, so it is not a repeated tile.
 * - the other versions: 15 tiles, the Specials set laid down or claimed (it drew its replacement tile) and 11 tiles in hand = the three sets + a PAIR
 *   (any special / the player's own special / any tile in the player's color; a regular pair tile may not repeat a tile of the sets).
 * Returns the groups (exposed first), or null.
 */
function jpWin(concealed: TileTypeKey[], exposed: TileTypeKey[][], spec: JackpotSpec, look: PlayerLook | null, claimKey?: TileTypeKey | null): TileTypeKey[][] | null {
  const specials = TYPES.filter((t) => t.special).map((t) => t.key);
  const rest = [...concealed].sort();
  // Winning on a claimed discard: only a tile that finishes the Specials set may be claimed. So the claimed tile must be a special that
  // the hand held no other copy of. The JJ versions have the Specials set down already, so for them no claim can finish it: self-draw only.
  if (claimKey) {
    if (!spec.concealed) return null;
    if (!specials.includes(claimKey) || concealed.filter((k) => k === claimKey).length !== 1) return null;
  }
  if (spec.concealed) {
    if (exposed.length > 0 || rest.length !== 14) return null;
    const setTiles: TileTypeKey[] = [];
    for (const k of specials) {
      const i = rest.indexOf(k);
      if (i < 0) return null;
      setTiles.push(...rest.splice(i, 1));
    }
    // rest = the loose tile + nine regular tiles
    for (let i = 0; i < rest.length; i++) {
      const m = TILE_META[rest[i]];
      if (!m || !m.special || !pairOk(m, spec, look)) continue;
      const sets = threeP0(rest.filter((_, j) => j !== i));
      if (sets) return [setTiles, ...sets, [rest[i]]];
    }
    return null;
  }
  if (exposed.length !== 1 || rest.length !== 11) return null;
  const g = [...exposed[0]].sort();
  if (g.length !== specials.length || g.join('+') !== [...specials].sort().join('+')) return null;
  // rest = 9 regular tiles + the pair (two identical tiles)
  const tried = new Set<string>();
  for (const k of rest) {
    if (tried.has(k)) continue;
    tried.add(k);
    if (rest.filter((x) => x === k).length < 2) continue;
    const m = TILE_META[k];
    if (!m || !pairOk(m, spec, look)) continue;
    const left = [...rest];
    left.splice(left.indexOf(k), 1);
    left.splice(left.indexOf(k), 1);
    if (!m.special && left.includes(k)) continue; // a regular pair tile may not repeat one of the sets
    const sets = threeP0(left);
    if (sets) return [exposed[0], ...sets, [k, k]];
  }
  return null;
}

/**
 * JP7 hands (COLOR EXPANDED, Leis 12-26 voice): 14 tiles, nothing exposed: the Specials set of the four original specials, the second specials set of the three new
 * specials (spec.second), two all-different (P0) sets of regular tiles with no repeated tile, and ONE loose tile = a second copy of a special.
 * pair 'special' = any of the seven specials; 'color' = a special in the player's color (needs an identity). Only a winning tile may be claimed: by default one that
 * finishes either specials set (a special the hand held no other copy of, as for JP); spec.claimAny lets any winning tile be claimed.
 */
function jp7Win(concealed: TileTypeKey[], exposed: TileTypeKey[][], spec: JackpotSpec, look: PlayerLook | null, claimKey?: TileTypeKey | null): TileTypeKey[][] | null {
  if (exposed.length > 0 || concealed.length !== 14) return null;
  const second = jackpotSecond(spec);
  const all = TYPES.filter((t) => t.special);
  const four = all.filter((t) => !second.has(t.special!)).map((t) => t.key as TileTypeKey);
  const three = all.filter((t) => second.has(t.special!)).map((t) => t.key as TileTypeKey);
  if (four.length === 0 || three.length === 0) return null; // the deck lacks one of the two groups
  const rest = [...concealed].sort();
  if (claimKey && !spec.claimAny) {
    if (!all.some((t) => t.key === claimKey) || concealed.filter((k) => k === claimKey).length !== 1) return null;
  }
  const take = (keys: TileTypeKey[]): TileTypeKey[] | null => {
    const out: TileTypeKey[] = [];
    for (const k of keys) {
      const i = rest.indexOf(k);
      if (i < 0) return null;
      out.push(...rest.splice(i, 1));
    }
    return out;
  };
  const setA = take(four);
  const setB = setA && take(three);
  if (!setA || !setB) return null;
  // rest = the loose special + six regular tiles
  const loose = rest.filter((k) => TILE_META[k]?.special);
  if (loose.length !== 1) return null;
  const m = TILE_META[loose[0]];
  if (spec.pair === 'color' && !(look && look.colors.includes(m.color))) return null;
  const sets = p0Sets(rest.filter((k) => k !== loose[0]), 6);
  return sets ? [setA, setB, ...sets, [loose[0]]] : null;
}

/**
 * JJ7 hands (COLOR EXPANDED, Leis 12-26 voice; names are our picks): 15 tiles. The Specials set of the four original ("flat") specials is exposed (claimed or laid down; its
 * replacement tile makes the 15th); the 11 tiles in hand are one of each of the three new ("3D") specials, two all-different (P0) sets of regular tiles with no repeated tile
 * (the pair may repeat one of their tiles), and a PAIR: JJ7 any special (all seven), JJ7 Color a special in the player's color, JJ7 Any any two identical tiles.
 * The 3D specials cannot be claimed (Leis: too easy), so a win on a claimed discard is never a JJ7 win: always the player's own draw (the replacement tile counts).
 */
function jj7Win(concealed: TileTypeKey[], exposed: TileTypeKey[][], spec: JackpotSpec, look: PlayerLook | null, claimKey?: TileTypeKey | null): TileTypeKey[][] | null {
  if (claimKey) return null;
  const second = jackpotSecond(spec);
  const all = TYPES.filter((t) => t.special);
  const four = all.filter((t) => !second.has(t.special!)).map((t) => t.key as TileTypeKey);
  const three = all.filter((t) => second.has(t.special!)).map((t) => t.key as TileTypeKey);
  if (four.length === 0 || three.length === 0) return null;
  if (exposed.length !== 1 || concealed.length !== 3 + 6 + 2) return null;
  if ([...exposed[0]].sort().join('+') !== [...four].sort().join('+')) return null;
  const rest = [...concealed].sort();
  const setB: TileTypeKey[] = [];
  for (const k of three) {
    const i = rest.indexOf(k);
    if (i < 0) return null;
    setB.push(...rest.splice(i, 1));
  }
  // rest = 6 regular tiles + the pair
  const tried = new Set<string>();
  for (const k of rest) {
    if (tried.has(k)) continue;
    tried.add(k);
    if (rest.filter((x) => x === k).length < 2) continue;
    const m = TILE_META[k];
    if (!m) continue;
    if ((spec.pair === 'special' || spec.pair === 'identity') && !m.special) continue;
    if (spec.pair === 'color' && !(m.special && look && look.colors.includes(m.color))) continue;
    if (spec.pair === 'identity' && !specialMatchesIdentity(m, look)) continue;
    const left = [...rest];
    left.splice(left.indexOf(k), 1);
    left.splice(left.indexOf(k), 1);
    // 'plain' = Jackpot: any pair, but no tile is repeated anywhere in the hand (a special pair would repeat the special already held)
    if (spec.pair === 'plain' && (m.special || left.includes(k))) continue;
    const sets = p0Sets(left, 6);
    if (sets) return [exposed[0], setB, ...sets, [k, k]];
  }
  return null;
}

/**
 * Is this set of groups a hand of the jackpot type, by the real rule above (jackpotWin)? Used by every place that judges a jackpot hand without a game: example checks, the "does it fit"
 * check, the odds. Identity versions have no player here, so they are asked "is there SOME identity that makes it a win": a look is made from the pair (or loose) tile.
 * Exposed groups: none for the concealed kinds (JP, JP7 and the "Concealed" Jackpots); otherwise the one group of four (the Specials set).
 */
export function jackpotFits(spec: JackpotSpec, groups: string[][]): boolean {
  const keys = groups.flat() as TileTypeKey[];
  const noExpose = !!spec.concealed || spec.kind === 'jp7';
  const exposed = noExpose ? [] : groups.filter((g) => g.length >= 4);
  const inHandGroups = noExpose ? groups : groups.filter((g) => g.length < 4);
  const concealed = inHandGroups.flat() as TileTypeKey[];
  void keys;
  const looks: Array<PlayerLook | null> = [null];
  for (const g of groups) {
    if (g.length > 2) continue;
    for (const k of g) {
      const m = TILE_META[k];
      if (!m) continue;
      looks.push({ colors: [m.color], symbols: m.special ? [m.special] : [], shapes: m.special ? [] : [m.props.shape], fills: m.special ? (m.fillWild ? ['*'] : m.specialFill ? [m.specialFill] : []) : [m.props.fill] });
      looks.push({ colors: [], symbols: [], shapes: m.special ? [] : [m.props.shape], fills: m.special ? (m.specialFill ? [m.specialFill] : []) : [m.props.fill] });
    }
  }
  return looks.some((look) => !!jackpotWin(concealed, exposed as TileTypeKey[][], spec, look));
}
