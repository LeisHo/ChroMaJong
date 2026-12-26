/**
 * The three Jackpot hand types of COLOR EXPANDED (Leis, 12-26 9:00 AM EST, voice), replacing every earlier jackpot there (Jackpot+, Jackpot any, JP, JJ, JP7, JJ7 ... by exact id).
 * 15 tiles, win by your own draw (the replacement tile counts): the Specials set of the four FLAT specials laid down or claimed under the normal claim rules (its replacement tile is the 15th),
 * in your hand one of each special of the deck's 3D group (read from the group, so swapping the 3D tiles keeps the rule), two All Different sets of regular tiles with no repeated tile, and a pair:
 *   Jackpot          any pair, but no tile repeated anywhere in the hand
 *   Jackpot Special  a pair of any special (it may repeat a special already in the hand); every other tile is unrepeated
 *   Jackpot Identity a pair of a special that matches your identity in color, shape or fill (one match is enough; 3D specials match by color only, no special matches on shape)
 * 3D specials can not be claimed. Points are blank: Leis sets them. The rule is in shared/jackpot.ts (kind 'jj7', secondGroup '3d').
 */
type Any = Record<string, any>;
const slot = (size: number, kinds: string[], specials: 'allow' | 'exclude' | 'only', props: Any): Any => ({ size, kinds, specials, props, sequence: false, sharedCounts: [] });
const anyProps = (): Any => ({ color: { rel: 'any', values: [] }, count: { rel: 'any', values: [] }, shape: { rel: 'any', values: [] }, fill: { rel: 'any', values: [] } });
const diffProps = (): Any => ({ ...anyProps(), color: { rel: 'diff', values: [] }, shape: { rel: 'diff', values: [] }, fill: { rel: 'diff', values: [] } });

/** Ids of every jackpot hand type that COLOR EXPANDED and its copy had before; removed once, by exact id. */
export const OLD_JACKPOT_IDS = [
  'c_jackpot_plusc_ex', 'c_jackpot_anyc_ex', 'c_jackpot_plus_ex', 'c_jackpot_any_ex', 'c_jp_ex', 'c_jps_ex', 'c_jj_ex', 'c_jjs_ex',
  'c_jp7_ex', 'c_jp7c_ex', 'c_jj7_ex', 'c_jj7c_ex', 'c_jj7a_ex',
];

export function jackpotThreeTypes(): Any[] {
  const set4 = () => slot(4, ['pure_triple', 'set_2same', 'set_1same'], 'only', diffProps());
  const set3 = () => ({ ...slot(3, ['set_0same'], 'only', diffProps()), specialGroups: ['3d'] });
  const p0 = () => slot(3, ['set_0same'], 'exclude', diffProps());
  const V = [
    { id: 'c_jackpot3_ex', name: 'Jackpot', pair: 'plain', text: 'a pair of any tile (no tile repeated)', long: 'a pair of any tile; no tile at all is repeated in the hand (so the pair is a regular tile that is not in the sets)' },
    { id: 'c_jackpot3s_ex', name: 'Jackpot Special', pair: 'special', text: 'a pair of any special', long: 'a pair of any special tile; the pair may repeat a special that is already in the hand, every other tile is unrepeated' },
    { id: 'c_jackpot3i_ex', name: 'Jackpot Identity', pair: 'identity', text: 'a special pair that matches your identity', long: 'a pair of a special tile that matches your player identity in color, shape or fill (one match is enough; the 3D specials have a color only, and no special matches on shape)' },
  ];
  return V.map((v) => {
    const pair = slot(2, ['pure_triple', 'set_2same', 'set_1same'], 'allow', anyProps());
    pair.sharedCounts = [3];
    return {
      id: v.id, name: v.name, kind: 'hand', migrated4: true,
      description: `The four flat specials exposed + one of each 3D special + two All Different sets (no repeated tile) + ${v.text}`,
      userDescription: `15 tiles: the Specials set of the four flat specials, laid down or claimed under the normal claim rules (its replacement tile is the 15th); in your hand one of each 3D special, two All Different sets of regular tiles with no repeated tile, and ${v.long}. The 3D specials cannot be claimed, so you win with your own draw.`,
      spec: {
        numSets: 5, uniform: false, slots: [set4(), set3(), p0(), p0(), pair],
        hand: { props: { color: 'any', count: 'any', shape: 'any', fill: 'any' }, pureMin: 0, pureMax: 6, specialTriplesMin: 0, distinctSets: false, jackpot: { extra: 'special', kind: 'jj7', pair: v.pair, secondGroup: '3d' } },
        bySize: true, sharedAll: false,
      },
    };
  });
}
