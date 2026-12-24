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

/**
 * Volume of a sound as a multiplier (1 = 100%): the master slider times the sound's own slider
 * (dev panel Sounds group: sliderSndMaster, sliderSnd + key; up to 300%). The dice have their own "Dice volume"
 * in the Identity & Dealer panel, so they only follow the master.
 */
export function soundVolume(key?: SoundKey): number {
  const v = getDevValues();
  const num = (id: string) => (typeof v[id] === 'number' ? (v[id] as number) : 100);
  const own = key && key !== 'DiceRoll' ? num('sliderSnd' + key) : 100;
  return Math.max(0, (num('sliderSndMaster') / 100) * (own / 100));
}
