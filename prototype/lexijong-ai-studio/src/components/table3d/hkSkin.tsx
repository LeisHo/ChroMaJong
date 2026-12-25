import { hkAsset } from '../../../shared/hkMahjong.ts';
import type { TileSkin } from '../tileSkin.ts';

/** The 2D game's tiles (tile bag, hints, claim buttons) as the real Mahjong pictures. */
export const hkSkin: TileSkin = (tile) => (
  <img src={`${import.meta.env.BASE_URL}mahjong/${hkAsset(tile)}.svg`} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#FBF8EE', borderRadius: 'inherit' }} />
);
hkSkin.noBorder = () => false;
