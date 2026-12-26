/**
 * Flat (toon) renderings of the 3D shapes at any angle. Same conventions as three.js: x right, y up, z toward the viewer,
 * Euler angles in degrees applied as M = Rx * Ry * Rz (turn about the local z axis first, then y, then x).
 * Light comes from the top right (and a little from the front); a face gets the lightest, middle or darkest shade by how much it faces the light.
 */
export type Rot3 = [number, number, number];
export const SOLIDS_3D = ['cube', 'sphere', 'pyramid'] as const;
export const isSolid3d = (id: string | undefined): boolean => id !== undefined && (SOLIDS_3D as readonly string[]).includes(id);
/** Home angles: the cube seen on its corner (three faces), the pyramid seen on a vertex (three faces). */
export const DEFAULT_ROT3: Record<string, Rot3> = { cube: [35.264, 45, 0], pyramid: [0, 0, 0], sphere: [0, 0, 0] };

const LIGHT = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];
/** 0 = lightest, 1 = middle, 2 = darkest. */
export function shadeOf(n: [number, number, number]): 0 | 1 | 2 {
  const d = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
  return d > 0.65 ? 0 : d > 0.1 ? 1 : 2;
}

type V = [number, number, number];
/**
 * Shades of a solid's faces from their outward normals (x right, y up, z toward the viewer). Each face gets shadeOf() by its light; when exactly three faces show and two of them
 * would fall in the same band (the pyramid at its home angle: both lower faces under the cutoff), the three are ranked by light instead: lightest, middle, darkest,
 * so three faces always show three shades. Every other case, the cube at its corner included, is exactly shadeOf().
 */
export function shadesOfFaces(ns: V[]): Array<0 | 1 | 2> {
  const base = ns.map((n) => shadeOf(n));
  const vis = ns.map((n, i) => (n[2] > 1e-4 ? i : -1)).filter((i) => i >= 0);
  if (vis.length !== 3 || new Set(vis.map((i) => base[i])).size === 3) return base;
  const d = (n: V) => n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
  const order = [...vis].sort((a, b) => d(ns[b]) - d(ns[a]));
  const out = [...base];
  order.forEach((i, rank) => { out[i] = rank as 0 | 1 | 2; });
  return out;
}
const rad = (d: number) => (d * Math.PI) / 180;
export function rotateWith(rot: Rot3): (v: V) => V {
  const [a, b, c] = rot.map(rad);
  const [sa, ca, sb, cb, sc, cc] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
  return ([x, y, z]) => {
    // Rz, then Ry, then Rx
    const x1 = x * cc - y * sc;
    const y1 = x * sc + y * cc;
    const z1 = z;
    const x2 = x1 * cb + z1 * sb;
    const z2 = -x1 * sb + z1 * cb;
    const y3 = y1 * ca - z2 * sa;
    const z3 = y1 * sa + z2 * ca;
    return [x2, y3, z3];
  };
}

interface Solid {
  verts: V[];
  faces: number[][];
}
const A = 0.55;
const CUBE: Solid = {
  verts: [[-A, -A, -A], [A, -A, -A], [A, A, -A], [-A, A, -A], [-A, -A, A], [A, -A, A], [A, A, A], [-A, A, A]],
  faces: [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]],
};
const T = 0.9;
const TETRA: Solid = {
  verts: [[0, 0, T], [0, 0.943 * T, -T / 3], [0.816 * T, -0.471 * T, -T / 3], [-0.816 * T, -0.471 * T, -T / 3]],
  faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]],
};

/** Corner points and faces (corner indexes) of a cube or pyramid, for the three.js preview. */
export const solidGeometry = (id: string): { verts: V[]; faces: number[][] } => (id === 'cube' ? CUBE : TETRA);

export interface SolidPart {
  /** Corner points in the tile's symbol units (y down). */
  pts: Array<[number, number]>;
  shade: 0 | 1 | 2;
}
/** The visible faces of a cube or pyramid at these angles. */
export function solidParts(id: string, rot: Rot3): SolidPart[] {
  const s = id === 'cube' ? CUBE : TETRA;
  const r = rotateWith(rot);
  const vs = s.verts.map(r);
  const out: SolidPart[] = [];
  const normals: V[] = [];
  for (const f of s.faces) {
    const p = f.map((i) => vs[i]);
    const u: V = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const w: V = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    let n: V = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n) || 1;
    n = [n[0] / len, n[1] / len, n[2] / len];
    const c = p.reduce((a, q) => [a[0] + q[0] / p.length, a[1] + q[1] / p.length, a[2] + q[2] / p.length] as V, [0, 0, 0] as V);
    if (n[0] * c[0] + n[1] * c[1] + n[2] * c[2] < 0) n = [-n[0], -n[1], -n[2]]; // outward
    if (n[2] <= 1e-4) continue; // facing away
    out.push({ pts: p.map((q) => [q[0], -q[1]] as [number, number]), shade: shadeOf(n) });
    normals.push(n);
  }
  const shades = shadesOfFaces(normals);
  return out.map((o, i) => ({ ...o, shade: shades[i] }));
}
export const polySymbol = (pts: Array<[number, number]>): string => 'poly:' + pts.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(' ');
