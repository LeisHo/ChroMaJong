import type { ModelTile } from '../../../shared/deckConfig.ts';
import { GameTileFace } from '../sketcher/SketchTile.tsx';
import { getTileLook, resolveBorder, concLines, resolveColor } from '../sketcher/tileLook.ts';
import { COLOR_HEX, FACE_PATTERNS } from '../../../shared/deckConfig.ts';

/**
 * The game's own tile drawings, painted into one picture (a grid of tile faces) for the 3D tiles.
 * The page keeps the drawings in a hidden element (ArtSource), so they follow the tile look settings like everywhere else.
 */
export function ArtSource({ tiles, hostRef }: { tiles: ModelTile[]; hostRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={hostRef} aria-hidden="true" data-no-apptext style={{ position: 'absolute', width: 58, height: 76, left: -9999, top: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      {tiles.map((t) => <div key={t.key} data-face={t.key}><GameTileFace tile={t} size="md" /></div>)}
    </div>
  );
}

export interface Atlas { canvas: HTMLCanvasElement; cols: number; rows: number; index: Map<string, number> }
const CELL_W = 256;
/** The tile's width in the 2D drawing the border sizes come from (px). */
const DRAWN_W = 58;
const VB_W = 51.06;

/** `box` = the part of the drawing to show, when it is not a tile face. */
export async function paintSvg(ctx: CanvasRenderingContext2D, svg: SVGSVGElement, w: number, h: number, scale = 1, box?: number[]): Promise<void> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  // The drawing is 48 x 64 around (24, 32) and is made to run past its edges, so it is simply shown up to the shape of this tile's face.
  const vw = VB_W / scale, vh = (vw * h) / w;
  copy.setAttribute('viewBox', box ? box.join(' ') : `${24 - vw / 2} ${32 - vh / 2} ${vw} ${vh}`);
  copy.setAttribute('width', String(w));
  copy.setAttribute('height', String(h));
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.removeAttribute('class');
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await img.decode();
  ctx.drawImage(img, 0, 0, w, h);
}

const rounded = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, r));
};

/** `aspect` = height / width of the flat part of the tile's face. */
export async function buildAtlas(host: HTMLElement, tiles: ModelTile[], aspect: number): Promise<Atlas> {
  const cols = 8, rows = Math.max(1, Math.ceil(tiles.length / cols));
  const cw = CELL_W, ch = Math.round(CELL_W * aspect);
  const canvas = document.createElement('canvas');
  canvas.width = cols * cw;
  canvas.height = rows * ch;
  const out = canvas.getContext('2d')!;
  const index = new Map<string, number>();
  await Promise.all(tiles.map(async (t, i) => {
    index.set(t.key, i);
    const face = host.querySelector(`[data-face="${CSS.escape(t.key)}"]`);
    const svgs = face ? [...face.querySelectorAll('svg')] : [];
    if (!svgs.length) return;
    const pad = 3, w = cw - pad * 2, h = ch - pad * 2, r = w * 0.09, px = w / DRAWN_W;
    const cell = document.createElement('canvas');
    cell.width = w; cell.height = h;
    const ctx = cell.getContext('2d')!;
    rounded(ctx, 0, 0, w, h, r);
    ctx.clip();
    await paintSvg(ctx, svgs[0], w, h);
    const look = getTileLook();
    const b = resolveBorder(look, t);
    const own = resolveColor(look, t.color, Boolean(t.special)) ?? COLOR_HEX[t.color] ?? t.color;
    const base = t.special ? 5.6 : t.fill === 'outlined' || t.fill === 'hatched' ? 4.2 : 2.5;
    const frame = (width: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * 2;
      rounded(ctx, 0, 0, w, h, r);
      ctx.stroke();
    };
    const ringW = base * (b.mul ?? 1) * px;
    const subW = Math.max(1, base * 0.4) * (b.subMul ?? 1) * px;
    const subC = b.subColor === 'self' ? own : b.subColor ?? '#E9C98F';
    const subRes = b.conc ? concLines(b.conc, Math.max(0, w / 2 - ringW), Math.max(1, base * 0.4) * px) : b.subRes;
    if (subRes.length) {
      // the added borders: each line's own thickness, every one inside the main border and the ones before it; the widest ring is drawn first so the thinner ones stay visible on top
      const t0 = Math.max(1, base * 0.4) * px;
      const cum: number[] = [];
      subRes.forEach((x, i) => cum.push((cum[i - 1] ?? 0) + t0 * x.m));
      for (let i = subRes.length - 1; i >= 0; i--) frame(ringW + cum[i], subRes[i].c === 'self' ? own : subRes[i].c);
    } else if (b.subLines?.length) {
      // several sublines (the 3D specials): thickness subW each, inside the main border; the widest ring is drawn first so the thinner ones stay visible on top
      const n = b.subLines.length;
      for (let i = n - 1; i >= 0; i--) frame(ringW + subW * (i + 1), b.subLines[i] === 'self' ? own : b.subLines[i]);
    } else if (b.sub) frame(subW, subC);
    if (svgs[1] && ringW > 0) {
      const ring = document.createElement('canvas');
      ring.width = w; ring.height = h;
      const rc = ring.getContext('2d')!;
      const tr = /scale\(([\d.]+)\)/.exec((svgs[1].parentElement as HTMLElement | null)?.style.transform ?? '');
      rc.fillStyle = '#ffffff';
      rc.fillRect(0, 0, w, h);
      await paintSvg(rc, svgs[1], w, h, tr ? Number(tr[1]) : 1);
      rc.globalCompositeOperation = 'destination-out';
      rounded(rc, ringW, ringW, w - 2 * ringW, h - 2 * ringW, r - ringW);
      rc.fill();
      ctx.drawImage(ring, 0, 0);
    } else if (b.color && !/^#f{3}(f{3})?$/i.test(b.color)) {
      frame(ringW, b.color === 'self' ? own : b.color);
    }
    if (!isFacePattern(t)) {
      // the shape is drawn on top of every border it overlaps (like the 2D tile): the face's own picture again, without its full-face background
      const top = svgs[0].cloneNode(true) as SVGSVGElement;
      top.querySelectorAll('rect').forEach((r) => { if (Number(r.getAttribute('width')) >= 90 && Number(r.getAttribute('height')) >= 100) r.remove(); });
      await paintSvg(ctx, top, w, h);
    }
    out.drawImage(cell, (i % cols) * cw + pad, Math.floor(i / cols) * ch + pad);
  }));
  return { canvas, cols, rows, index };
}

/** Whole-face patterns keep their borders on top (the exception to shape-on-top). */
function isFacePattern(t: ModelTile): boolean {
  return Boolean(t.special && FACE_PATTERNS.includes(t.special));
}
