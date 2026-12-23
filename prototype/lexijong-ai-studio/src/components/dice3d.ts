/**
 * Geometry and rotation math for the 3D dice of the identity roll (no library: the faces are CSS 3D planes).
 * A solid is a list of faces; each face knows its outline in its own plane and where that plane sits in space.
 */

export type V3 = [number, number, number];
export type M3 = [V3, V3, V3]; // rows

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));

export interface Face3D {
  /** Outward unit normal. */
  n: V3;
  /** Face plane axes (X right, Y down in the face's own picture); n = X × Y. */
  x: V3;
  y: V3;
  /** Center of the face (area-less centroid of its corners) in die space, px. */
  c: V3;
  /** Outline in the face plane, px, relative to c. */
  poly: Array<[number, number]>;
  /** Radius of the largest circle around c that fits in the outline (for the picture size). */
  inr: number;
}

export interface Solid {
  name: string;
  faces: Face3D[];
  /** Circumscribed radius, px. */
  radius: number;
}

const PHI = (1 + Math.sqrt(5)) / 2;

/** Builds the faces from vertex lists. `scale` maps the model so that its farthest vertex is `radius` px away. */
function build(name: string, verts: V3[], faceIdx: number[][], radius: number): Solid {
  const far = Math.max(...verts.map(len));
  const k = radius / far;
  const V = verts.map((v) => mul(v, k));
  const faces: Face3D[] = faceIdx.map((idx) => {
    const pts = idx.map((i) => V[i]);
    const c = mul(pts.reduce((a, p) => add(a, p), [0, 0, 0] as V3), 1 / pts.length);
    // normal from the first three corners, flipped to point away from the solid's center
    let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    if (dot(n, c) < 0) n = mul(n, -1);
    // put the corners in order around the face, to find which way is "up" in its picture
    const ax: V3 = Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    const e1 = norm(cross(n, ax));
    const e2 = cross(n, e1);
    const ring = [...pts].sort((p, q) => Math.atan2(dot(sub(p, c), e2), dot(sub(p, c), e1)) - Math.atan2(dot(sub(q, c), e2), dot(sub(q, c), e1)));
    const rad = ring.map((p) => len(sub(p, c)));
    // start at the corner farthest from the center (the apex of a kite); a rectangle stands on its shorter edge
    let s0 = rad.indexOf(Math.max(...rad));
    const rect = ring.length === 4 && Math.max(...rad) - Math.min(...rad) < 1e-6;
    let up = norm(sub(ring[s0], c));
    if (rect) {
      const e = (i: number) => len(sub(ring[(i + 1) % 4], ring[i]));
      s0 = e(0) <= e(1) ? 0 : 1;
      up = norm(sub(mul(add(ring[s0], ring[(s0 + 1) % 4]), 0.5), c));
    }
    const y = mul(up, -1); // CSS y points down
    const x = norm(cross(y, n));
    const poly = pts.map((p) => [dot(sub(p, c), x), dot(sub(p, c), y)] as [number, number]);
    // order the outline around the center so it draws as a simple polygon
    poly.sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    let inr = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const d = Math.abs(ex * a[1] - ey * a[0]) / (Math.hypot(ex, ey) || 1);
      inr = Math.min(inr, d);
    }
    return { n, x, y, c, poly, inr };
  });
  return { name, faces, radius };
}

/** Faces of a convex solid given its face normals: each face is the set of vertices lying farthest along its normal. */
function fromNormals(name: string, verts: V3[], normals: V3[], radius: number): Solid {
  const idx = normals.map((nn) => {
    const n = norm(nn);
    const best = Math.max(...verts.map((v) => dot(v, n)));
    return verts.map((v, i) => [i, dot(v, n)] as const).filter(([, d]) => d > best - 1e-6).map(([i]) => i);
  });
  return build(name, verts, idx, radius);
}

export function cube(radius: number): Solid {
  const v: V3[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) v.push([a, b, c]);
  const nrm: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  return fromNormals('d6', v, nrm, radius);
}

export function tetrahedron(radius: number): Solid {
  const v: V3[] = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
  return fromNormals('d4', v, v.map((p) => mul(p, -1)), radius);
}

export function octahedron(radius: number): Solid {
  const v: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const nrm: V3[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) nrm.push([a, b, c]);
  return fromNormals('d8', v, nrm, radius);
}

export function dodecahedron(radius: number): Solid {
  const v: V3[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) v.push([a, b, c]);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    v.push([0, a / PHI, b * PHI]);
    v.push([a / PHI, b * PHI, 0]);
    v.push([a * PHI, 0, b / PHI]);
  }
  const nrm: V3[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    nrm.push([a, 0, b * PHI]);
    nrm.push([0, a * PHI, b]);
    nrm.push([a * PHI, b, 0]);
  }
  return fromNormals('d12', v, nrm, radius);
}

/** Pentagonal trapezohedron: ten kite faces. */
export function trapezohedron10(radius: number): Solid {
  const h = 1;
  // planarity of the kites: the lower ring point must lie on the plane through the apex and the two upper ring neighbours
  const c36 = Math.cos(Math.PI / 5);
  const zr = (h * (1 / c36 - 1)) / (1 / c36 + 1);
  const v: V3[] = [[0, 0, h], [0, 0, -h]];
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    v.push([Math.cos(a), Math.sin(a), zr]); // 2 + i: upper ring
  }
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5 + Math.PI / 5;
    v.push([Math.cos(a), Math.sin(a), -zr]); // 7 + i: lower ring
  }
  const U = (i: number) => 2 + (i % 5);
  const L = (i: number) => 7 + (i % 5);
  const faces: number[][] = [];
  for (let i = 0; i < 5; i++) faces.push([0, U(i), L(i), U(i + 1)]);
  for (let i = 0; i < 5; i++) faces.push([1, L(i), U(i + 1), L(i + 1)]);
  return build('d10', v, faces, radius);
}

/** A prism with `sides` rectangles and two caps: sides + 2 faces (the 9-sided solid is the heptagonal prism). */
export function prism(sides: number, radius: number, heightRatio = 1.15): Solid {
  const v: V3[] = [];
  for (const z of [1, -1]) for (let i = 0; i < sides; i++) {
    const a = (i * 2 * Math.PI) / sides + Math.PI / 2;
    v.push([Math.cos(a), Math.sin(a), z * heightRatio * 0.6]);
  }
  const faces: number[][] = [];
  for (let i = 0; i < sides; i++) faces.push([i, (i + 1) % sides, sides + ((i + 1) % sides), sides + i]);
  faces.push(Array.from({ length: sides }, (_x, i) => i));
  faces.push(Array.from({ length: sides }, (_x, i) => sides + i));
  return build(`prism${sides}`, v, faces, radius);
}

/** The solid that stands in for a die with `n` faces, and how many of its faces carry each of the n values. */
export function solidFor(n: number, radius: number): { solid: Solid; physical: number } {
  if (n === 4) return { solid: tetrahedron(radius), physical: 4 };
  if (n === 6) return { solid: cube(radius), physical: 6 };
  if (n === 8) return { solid: octahedron(radius), physical: 8 };
  if (n === 10) return { solid: trapezohedron10(radius), physical: 10 };
  if (n === 12) return { solid: dodecahedron(radius), physical: 12 };
  if (n >= 5) return { solid: prism(n - 2, radius), physical: n }; // 9 -> heptagonal prism
  // 1..3 faces: a cube or d10 whose faces repeat the values evenly
  if (n === 5) return { solid: trapezohedron10(radius), physical: 10 };
  return { solid: cube(radius), physical: 6 };
}

// ------------------------------------------------------------------ rotation

export const I3: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export function mm(a: M3, b: M3): M3 {
  const r: M3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
  return r;
}
export const mv = (m: M3, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
export const rotX = (t: number): M3 => [[1, 0, 0], [0, Math.cos(t), -Math.sin(t)], [0, Math.sin(t), Math.cos(t)]];
export const rotY = (t: number): M3 => [[Math.cos(t), 0, Math.sin(t)], [0, 1, 0], [-Math.sin(t), 0, Math.cos(t)]];
export const rotZ = (t: number): M3 => [[Math.cos(t), -Math.sin(t), 0], [Math.sin(t), Math.cos(t), 0], [0, 0, 1]];

/** Rotation that turns face `f` toward the viewer (+z) with its picture upright. */
export function landingRotation(f: Face3D): M3 {
  return [f.x, f.y, f.n];
}

/** CSS matrix3d (column-major) of a rotation plus translation. */
export function cssMatrix(r: M3, t: V3 = [0, 0, 0]): string {
  const f = (n: number) => (Math.abs(n) < 1e-9 ? 0 : +n.toFixed(5));
  return `matrix3d(${f(r[0][0])},${f(r[1][0])},${f(r[2][0])},0,${f(r[0][1])},${f(r[1][1])},${f(r[2][1])},0,${f(r[0][2])},${f(r[1][2])},${f(r[2][2])},0,${f(t[0])},${f(t[1])},${f(t[2])},1)`;
}

/** Matrix that places a face (own plane axes x, y, normal n) at its spot on the solid. `off` shifts the plane origin inside the face. */
export function faceMatrix(f: Face3D, off: [number, number]): string {
  const t = add(f.c, add(mul(f.x, off[0]), mul(f.y, off[1])));
  const r: M3 = [[f.x[0], f.y[0], f.n[0]], [f.x[1], f.y[1], f.n[1]], [f.x[2], f.y[2], f.n[2]]];
  return cssMatrix(r, t);
}

/** Where a die comes to rest with face `f` up: that face to the viewer, upright, seen from a little above so a few neighbours show. */
export function restRotation(f: Face3D): M3 {
  return mm(mm(rotX(-0.2), rotY(0.16)), landingRotation(f));
}

/** The face that points most at the viewer in a given pose (the one a person reads as "up"). */
export function faceUp(faces: Face3D[], R: M3): number {
  let best = 0;
  let bz = -Infinity;
  faces.forEach((f, i) => {
    const z = mv(R, f.n)[2];
    if (z > bz) {
      bz = z;
      best = i;
    }
  });
  return best;
}
