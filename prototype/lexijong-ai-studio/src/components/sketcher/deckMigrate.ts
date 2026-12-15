import { BASE_VALUES, buildTypes, DEFAULT_CONFIG, PROP_NAME, type DeckConfig } from '../../../shared/deckConfig.ts';
import { defaultHandRule, defaultPropRule, type ConstructorSpec, type SlotRule } from '../../../shared/mauveProbability.ts';
import type { DeckScoring } from '../../../shared/deckScoring.ts';
import type { Workspace } from './sketcherStore.ts';

/** The tile type a key becomes when the deck changes from `oldCfg` to `newCfg` (null = the tile no longer exists). */
export function makeKeyMapper(oldCfg: DeckConfig, newCfg: DeckConfig): (key: string) => string | null {
  const oldTypes = new Map(buildTypes(oldCfg).map((t) => [t.key, t]));
  const newTypes = buildTypes(newCfg);
  const newKeys = new Set(newTypes.map((t) => t.key));
  return (key: string) => {
    if (newKeys.has(key) && oldCfg.props.join() === newCfg.props.join()) return key;
    const o = oldTypes.get(key);
    if (!o) return null;
    const vals: Record<string, string | undefined> = { ...o.props };
    if (!o.special) for (const p of newCfg.props) if (vals[p] === undefined) vals[p] = BASE_VALUES[p as 'fill'][0];
    const hit = newTypes.find((t) => t.special === o.special && newCfg.props.every((p) => t.props[p] === vals[p]) && (!o.special || t.color === o.color));
    return hit ? hit.key : null;
  };
}

export interface ChangeImpact {
  lostTiles: number;
  lostRules: number;
  details: string[];
}

const slotsOf = (spec: ConstructorSpec): SlotRule[] => spec.slots;

/** What a deck change would break in the workspace (tiles placed in rows, constructor rules). */
export function analyzeChange(ws: Workspace, oldCfg: DeckConfig, newCfg: DeckConfig): ChangeImpact {
  const map = makeKeyMapper(oldCfg, newCfg);
  let lostTiles = 0;
  for (const r of ws.rows) for (const t of r.tiles) if (map(t.key) === null) lostTiles++;
  const removed = oldCfg.props.filter((p) => !newCfg.props.includes(p));
  let lostRules = 0;
  const details: string[] = [];
  for (const c of ws.constructors) {
    let hit = false;
    for (const sl of slotsOf(c.spec)) {
      for (const p of removed) {
        const r = sl.props[p];
        if (r && (r.rel !== 'any' || r.values.length > 0)) hit = true;
      }
      if (sl.sequence && removed.includes('count')) hit = true;
    }
    for (const p of removed) if (c.spec.hand.props[p] && c.spec.hand.props[p] !== 'any') hit = true;
    if (hit) lostRules++;
  }
  for (const r of ws.scoring?.customSetRules ?? []) {
    for (const p of removed) {
      const pr = r.slot.props[p];
      if (pr && (pr.rel !== 'any' || pr.values.length > 0)) {
        lostRules++;
        break;
      }
    }
  }
  const removedProps = oldCfg.props.filter((p) => !newCfg.props.includes(p));
  let changedTiles = 0;
  if (removedProps.length > 0) for (const r of ws.rows) for (const t of r.tiles) if (map(t.key) !== null) changedTiles++;
  const removedExtras = Math.max(0, oldCfg.extra.length - newCfg.extra.length) + Math.max(0, oldCfg.specials.length - newCfg.specials.length);
  if (removedExtras > 0 && oldCfg.props.join() !== newCfg.props.join()) lostTiles += removedExtras;
  if (changedTiles) details.push(`${changedTiles} tile${changedTiles === 1 ? '' : 's'} in your rows would change`);
  if (lostTiles) details.push(`${lostTiles} tile${lostTiles === 1 ? '' : 's'} in your rows would be set aside (kept in the row, restored if the tile comes back)`);
  if (lostRules) details.push(`${lostRules} rule${lostRules === 1 ? '' : 's'} use ${removed.map((p) => PROP_NAME[p] ?? p).join(' / ')}, which would be ignored`);
  return { lostTiles: lostTiles + changedTiles, lostRules, details };
}

/** Rewrite every tile key of a workspace for the new deck (tiles that no longer exist are dropped). */
export function migrateWorkspace(ws: Workspace, oldCfg: DeckConfig, newCfg: DeckConfig): Workspace {
  const map = makeKeyMapper(oldCfg, newCfg);
  const perTile: Record<string, number> = {};
  for (const [k, n] of Object.entries(ws.deck.perTile ?? {})) {
    const nk = map(k);
    if (nk) perTile[nk] = n;
  }
  return {
    ...ws,
    config: newCfg,
    deck: { ...ws.deck, perTile: Object.keys(perTile).length ? perTile : undefined },
    // Manual examples are never lost: a tile with no place in the new deck is set aside in the row (and put back if its type returns).
    rows: ws.rows.map((r) => {
      const tiles: typeof r.tiles = [];
      const parked = [...(r.parked ?? [])];
      for (const t of r.tiles) {
        const nk = map(t.key);
        if (nk) tiles.push({ ...t, key: nk });
        else parked.push(t);
      }
      return { ...r, tiles, ...(parked.length ? { parked } : { parked: undefined }) };
    }),
    display: ws.display ? ws.display.flatMap((t) => { const nk = map(t.key); return nk ? [{ ...t, key: nk }] : []; }) : ws.display,
  };
}

/** Make sure a constructor spec has a rule for every active property. */
export function normalizeSpec(spec: ConstructorSpec, props: string[]): ConstructorSpec {
  const fixSlot = (s: SlotRule): SlotRule => {
    const out: SlotRule['props'] = { ...s.props };
    for (const p of props) if (!out[p]) out[p] = defaultPropRule();
    return { ...s, props: out };
  };
  const hp: ConstructorSpec['hand']['props'] = { ...spec.hand.props };
  for (const p of props) if (!hp[p]) hp[p] = defaultHandRule().props[p] ?? 'any';
  return { ...spec, slots: spec.slots.map(fixSlot), hand: { ...spec.hand, props: hp } };
}

export function scoringWithProps(s: DeckScoring, props: string[]): DeckScoring {
  const singleValue = { ...s.singleValue };
  for (const p of props) if (singleValue[p] === undefined) singleValue[p] = 7;
  return { ...s, singleValue };
}

export { DEFAULT_CONFIG };
