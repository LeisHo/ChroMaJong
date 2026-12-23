import { getDevValues } from './devSettings.ts';

/** Every separate sound effect. Each has a checkbox in the dev panel group "Sounds" (control id chkSnd + key), on by default. */
export const SOUND_KEYS = [
  { key: 'Win', label: 'You win' },
  { key: 'OtherWin', label: 'Someone else wins' },
  { key: 'OtherWinMyDiscard', label: 'Someone else wins on your discard' },
  { key: 'Claim', label: 'Someone claims a discard' },
  { key: 'ClaimSet', label: 'Someone claims a discard to make a triple or quad' },
  { key: 'MyTileClaimed', label: 'Someone claims your discard' },
  { key: 'MyTileClaimedSet', label: 'Someone claims your discard to make a triple or quad' },
  { key: 'Countdown', label: 'Countdown warning (last 5 seconds)' },
  { key: 'AllSpecials', label: 'Any player makes the triples of all specials' },
  { key: 'Clover', label: 'Any player makes a triple or quad of clovers' },
  { key: 'RoundStart', label: 'Round start (tile shuffle)' },
  { key: 'Draw', label: 'Drawing a tile' },
  { key: 'Discard', label: 'Discarding a tile' },
  { key: 'ClaimChance', label: 'You can claim the discard' },
  { key: 'TileHandle', label: 'Selecting and rearranging your tiles' },
  { key: 'DiceRoll', label: 'Identity dice rolling' },
] as const;
export type SoundKey = (typeof SOUND_KEYS)[number]['key'];

export function isSoundOn(key: SoundKey): boolean {
  return getDevValues()['chkSnd' + key] !== false;
}
