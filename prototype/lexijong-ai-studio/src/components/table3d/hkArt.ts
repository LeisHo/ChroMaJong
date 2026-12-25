import type { ModelTile } from '../../../shared/deckConfig.ts';
import { hkAsset } from '../../../shared/hkMahjong.ts';
import type { Atlas } from './tileArt.tsx';

/** The real tile pictures (public/mahjong, public domain) as the 3D tiles' atlas: same layout as the game's own tile atlas (tileArt.tsx). */
const CELL_W = 256;
const loaded = new Map<string, Promise<HTMLImageElement>>();
function picture(name: string): Promise<HTMLImageElement> {
  let p = loaded.get(name);
  if (!p) {
    const img = new Image();
    img.src = `${import.meta.env.BASE_URL}mahjong/${name}.svg`;
    p = img.decode().then(() => img);
    loaded.set(name, p);
  }
  return p;
}

/** `aspect` = height / width of the flat part of the tile's face. */
export async function buildHkAtlas(tiles: ModelTile[], aspect: number): Promise<Atlas> {
  const cols = 8, rows = Math.max(1, Math.ceil(tiles.length / cols));
  const cw = CELL_W, ch = Math.round(CELL_W * aspect);
  const canvas = document.createElement('canvas');
  canvas.width = cols * cw;
  canvas.height = rows * ch;
  const out = canvas.getContext('2d')!;
  const index = new Map<string, number>();
  await Promise.all(tiles.map(async (t, i) => {
    index.set(t.key, i);
    const img = await picture(hkAsset(t));
    const pad = 3, w = cw - pad * 2, h = ch - pad * 2, x = (i % cols) * cw + pad, y = Math.floor(i / cols) * ch + pad;
    out.save();
    out.beginPath();
    out.roundRect(x, y, w, h, w * 0.09);
    out.clip();
    out.fillStyle = '#FBF8EE';
    out.fillRect(x, y, w, h);
    // The pictures are 3 x 4 with the tile's own margin: shown as large as fits.
    const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    out.drawImage(img, x + (w - img.naturalWidth * s) / 2, y + (h - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
    out.restore();
  }));
  return { canvas, cols, rows, index };
}
