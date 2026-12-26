import { TYPES, TYPE_INDEX, PROPS, PROP_NAME, FILL_LABEL, SHAPE_NAME, SYMBOL_LABEL } from '../../shared/deckConfig.ts';
import type { HandRule } from '../../shared/mauveProbability.ts';

const capFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * For a hand type about which property values the whole hand shares (W1P1, W1P2, W2P2) or which property types its sets match on (WS=P1, WS=P2), the
 * sentence that says what the example on screen shows: "In the following example, all sets are Red and either Solid or Fill." or "...every set is a
 * Color matched set." Worked out from the example itself, never from the type's name. Special tiles count (with their color, and their fill unless it is
 * Wild) only for a type that scores them; for the others the standard tiles decide. Empty when the type is not of that kind or the example does not show it.
 * The deck whose tiles the example uses must be the active one (activateDeck).
 */
export function sharedValuesSentence(hand: HandRule | undefined, groups: string[][] | null): string {
  if (!hand || !groups) return '';
  // Set-matching types (WS=P1, WS=P2): the property types that every set of the example matches on, in every set alike.
  if (hand.sameProp || hand.sharedProps || hand.matchTypes) {
    // Sets of special tiles (the Specials set, a Clover triple) have no property to match on: only sets with at least two standard tiles are looked at.
    const std = (g: string[]) => g.filter((k) => TYPE_INDEX[k] !== undefined && !TYPES[TYPE_INDEX[k]].special).length;
    const sets = groups.filter((g) => g.length >= 3 && std(g) >= 2);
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
  const scored = hand.specialsFree !== true;
  const label = (p: string, v: string) => (p === 'fill' ? FILL_LABEL[v] ?? capFirst(v) : p === 'shape' ? SHAPE_NAME[v] ?? SYMBOL_LABEL[v] ?? capFirst(v) : capFirst(v));
  // The Specials set (4 different special tiles) is ignored by whole-hand conditions; special triples (Clovers) count with their color and fill.
  const isSp = (k: string) => TYPE_INDEX[k] !== undefined && TYPES[TYPE_INDEX[k]].special;
  const flat = groups.filter((g) => !(g.length === 4 && g.every(isSp) && new Set(g).size === 4)).flat();
  const hasSpecial = flat.some((k) => TYPE_INDEX[k] !== undefined && TYPES[TYPE_INDEX[k]].special);
  const clauses: string[] = [];
  for (const p of props) {
    // A special tile has its own shape: with specials in a scoring type no shape value can be named.
    if (scored && hasSpecial && p === 'shape') continue;
    const vals: string[] = [];
    for (const k of flat) {
      const i = TYPE_INDEX[k];
      if (i === undefined) continue;
      const t = TYPES[i] as typeof TYPES[number] & { color?: string; specialFill?: string; fillWild?: boolean };
      let v: string | undefined;
      if (!t.special) v = String(t.props[p]);
      else if (scored && p === 'color') v = t.color;
      else if (scored && p === 'fill' && !t.fillWild) v = t.specialFill;
      if (v && !vals.includes(v)) vals.push(v);
    }
    const m = hand.props[p];
    const ok = m === 'single' ? vals.length === 1 : m === 'two' ? vals.length === 2 : m === 'max_two' ? vals.length >= 1 && vals.length <= 2 : m === 'three' ? vals.length === 3 : vals.length >= 2;
    if (!ok || !vals.length) continue;
    const names = vals.map((v) => label(p, v));
    clauses.push(names.length === 1 ? names[0] : names.length === 2 ? `either ${names[0]} or ${names[1]}` : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);
  }
  return clauses.length ? `In the following example, all sets are ${clauses.length === 1 ? clauses[0] : `${clauses.slice(0, -1).join(', ')} and ${clauses[clauses.length - 1]}`}.` : '';
}
