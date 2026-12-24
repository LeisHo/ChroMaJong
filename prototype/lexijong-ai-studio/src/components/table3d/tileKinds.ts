import type { Part } from './tableScene.ts';

/** One size of tile from the model file. */
export interface TileKind { /** The layer's name in the file, for example "25X36 - Thin". */ name: string; /** Measured, in mm. */ w: number; h: number; t: number; /** Set when the shape is not the size its name says. */ off: boolean; parts: Part[] }

const SIZE = /^\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i;
const sizeIn = (name: string): [number, number] | null => { const m = SIZE.exec(name); return m ? [Number(m[1]), Number(m[2])] : null; };

/**
 * A file with several sizes has one layer per size, named after it. Fronts get the front material (ivory) and backs the back material (jade),
 * by their layer name, whatever each piece carries in the file. A shape whose layer has the name of another size is listed under the size it
 * really measures. A file without such layers is one single tile.
 */
export function tileKinds(parts: Part[], fileName: string): TileKind[] {
  const layers = new Map<string, Part[]>();
  for (const p of parts) {
    const name = p.path?.find((n) => sizeIn(n));
    if (name) layers.set(name, [...(layers.get(name) ?? []), p]);
  }
  const isBack = (p: Part) => Boolean(p.path?.some((n) => /^back/i.test(n)));
  const back = parts.find((p) => /back|jade/i.test(p.material.name))?.material, front = parts.find((p) => p.material !== back)?.material;
  const measure = (list: Part[]) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of list) {
      p.geometry.computeBoundingBox();
      const b = p.geometry.boundingBox!;
      b.min.toArray().forEach((v, i) => { lo[i] = Math.min(lo[i], v); });
      b.max.toArray().forEach((v, i) => { hi[i] = Math.max(hi[i], v); });
    }
    const [w, h, t] = hi.map((v, i) => Math.round((v - lo[i]) * 100) / 10);
    return { w, h, t };
  };
  if (!layers.size) return [{ name: fileName, ...measure(parts), off: false, parts }];
  const shapes = [...layers].map(([name, list]) => ({ name, ...measure(list), parts: list.map((p) => ({ ...p, material: (isBack(p) ? back : front) ?? p.material })) }));
  const miss = (name: string, q: { w: number; h: number }) => { const [w, h] = sizeIn(name)!; return Math.abs(w - q.w) + Math.abs(h - q.h); };
  // First every shape that is what its layer says, then the others by the size they come closest to.
  const names = shapes.map((q) => q.name), got = new Map<string, (typeof shapes)[number]>();
  const left = shapes.filter((q) => (miss(q.name, q) < 0.3 ? (got.set(q.name, q), false) : true));
  const pairs = names.filter((n) => !got.has(n)).flatMap((n) => left.map((q) => ({ n, q, d: miss(n, q) }))).sort((a, b) => a.d - b.d);
  const used = new Set<(typeof shapes)[number]>();
  for (const { n, q } of pairs) if (!got.has(n) && !used.has(q)) { got.set(n, q); used.add(q); }
  return names.map((name) => { const q = got.get(name)!; return { ...q, name, off: miss(name, q) >= 0.3 }; });
}
