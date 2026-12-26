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

/** 'special' = any special; 'color' = a special in the player's color; 'any' = special or regular tile sharing the player's color, shape or fill. */
export type JackpotExtra = 'special' | 'color' | 'any';
export interface JackpotSpec {
  extra: JackpotExtra;
  /** true: nothing may be exposed, not even the Specials set; only the winning tile may be claimed. */
  concealed?: boolean;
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
export function jackpotWin(concealed: TileTypeKey[], exposed: TileTypeKey[][], spec: JackpotSpec, look: PlayerLook | null): TileTypeKey[][] | null {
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
