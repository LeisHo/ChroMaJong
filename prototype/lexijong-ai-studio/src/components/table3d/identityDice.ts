import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { dodecahedron, trapezohedron10, type Face3D } from '../dice3d.ts';
import { bump, type Die } from './diceRoll.ts';

/**
 * The 10 and 12 sided identity dice: one per player, with a picture on every side. They are thrown for real, all at once, from each player's side.
 * The throw is worked out in advance and then shown: the same throw can end on any side by turning the die in the hand before it is let go,
 * so the side the game has drawn ends on top without the die ever being pushed. Lengths in cm, seconds. A die of size 1 is 1 from side to side.
 */
export type Sides = 10 | 12;
const UP = new THREE.Vector3(0, 1, 0);
const vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2]);

interface Shape { faces: Face3D[]; points: THREE.Vector3[]; /** From the middle to a corner. */ far: number }
const shapes = new Map<Sides, Shape>();
export function shapeOf(sides: Sides): Shape {
  const had = shapes.get(sides);
  if (had) return had;
  const raw = (sides === 10 ? trapezohedron10 : dodecahedron)(1), k = 0.5 / vec(raw.faces[0].c).dot(vec(raw.faces[0].n));
  const faces = raw.faces.map((f) => ({ ...f, c: f.c.map((x) => x * k) as Face3D['c'], poly: f.poly.map(([x, y]) => [x * k, y * k] as [number, number]), inr: f.inr * k }));
  const points: THREE.Vector3[] = [];
  for (const f of faces) for (const p of corners(f)) if (!points.some((q) => q.distanceTo(p) < 1e-4)) points.push(p);
  const out = { faces, points, far: Math.max(...points.map((p) => p.length())) };
  shapes.set(sides, out);
  return out;
}
const corners = (f: Face3D, part = 1) => f.poly.map(([x, y]) => vec(f.c).addScaledVector(vec(f.x), x * part).addScaledVector(vec(f.y), y * part));
const frame = (f: Face3D) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(vec(f.x), vec(f.y), vec(f.n)));
/** Turns the die so that side `a` comes to where side `b` is; its outline stays exactly the same. */
export const swap = (sides: Sides, a: number, b: number): THREE.Quaternion => { const { faces } = shapeOf(sides); return frame(faces[b]).multiply(frame(faces[a]).invert()); };
export function topSide(sides: Sides, q: THREE.Quaternion): { i: number; y: number } {
  let i = 0, y = -2;
  shapeOf(sides).faces.forEach((f, n) => { const v = vec(f.n).applyQuaternion(q).y; if (v > y) { y = v; i = n; } });
  return { i, y };
}

/** `pictures` = one square per side, next to each other. Size 1. */
export function identityDie(sides: Sides, pictures: THREE.Texture): THREE.Group {
  const { faces } = shapeOf(sides), pos: number[] = [], uv: number[] = [], normal: number[] = [];
  faces.forEach((f, i) => {
    // The largest square the picture's circle fits in; its middle is where the side is widest.
    const h = f.inr * 0.86, at = (x: number, y: number) => vec(f.c).addScaledVector(vec(f.x), x * h).addScaledVector(vec(f.y), y * h).addScaledVector(vec(f.n), 0.004);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      pos.push(...at(x, y).toArray()); normal.push(...f.n); uv.push((i + (1 - x) / 2) / faces.length, (1 - y) / 2); // the top of the picture points to the tip of the side
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // Every side a little smaller than it could be: the space between them becomes the slanted edges.
  const body = new THREE.Mesh(new ConvexGeometry(faces.flatMap((f) => corners(f, 0.93))), new THREE.MeshStandardMaterial({ color: '#fbfaf5', roughness: 0.3 }));
  body.castShadow = body.receiveShadow = true;
  const art = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: pictures, transparent: true, depthWrite: false, roughness: 0.4 }));
  art.renderOrder = 2;
  return new THREE.Group().add(body, art);
}

export interface Throw { step: number; /** Per die: where it is and how it lies at every step. */ path: Array<Array<{ p: THREE.Vector3; q: THREE.Quaternion }>>; time: number }
/** `from` = who throws (0 to 3 around the table) and the side that has to end on top. */
export function throwIdentity(sides: Sides, size: number, force: number, pit: Array<{ x: number; z: number; d: number }>, from: Array<{ seat: number; side: number }>): Throw {
  for (let tries = 0; ; tries++) { const t = attempt(sides, size, force, pit, from); if (t || tries > 12) return t ?? attempt(sides, size, force, pit, from, true)!; }
}
function attempt(sides: Sides, size: number, force: number, pit: Array<{ x: number; z: number; d: number }>, from: Array<{ seat: number; side: number }>, any = false): Throw | null {
  const shape = shapeOf(sides), pts = shape.points.map((p) => p.clone().multiplyScalar(size)), far = shape.far * size, half = size / 2, inertia = 0.4 * (half * 1.1) ** 2;
  const some = (n: number) => (Math.random() * 2 - 1) * n;
  const dice: Die[] = from.map(({ seat }) => {
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, (seat * Math.PI) / 2), p = new THREE.Vector3(some(3), 8 + Math.random() * 9, 40).applyQuaternion(turn);
    // It leaves the hand above the table, already inside the walls.
    const part = Math.min(1, ...pit.map((w) => { const at = p.x * w.x + p.z * w.z; return at > 0 ? Math.max(0, w.d - far * 1.1) / at : 1; }));
    p.x *= part; p.z *= part;
    return {
      p, v: new THREE.Vector3(some(force * 0.3), some(10), -force * (0.7 + Math.random() * 0.35)).applyQuaternion(turn), q: new THREE.Quaternion().random(),
      w: new THREE.Vector3(-force / half / 2.2 + some(8), some(10), some(10)).applyQuaternion(turn), still: 0, asleep: false, t: 0,
    };
  });
  const dt = 1 / 900, each = 8, path: Throw['path'] = dice.map((d) => [{ p: d.p.clone(), q: d.q.clone() }]);
  const r = new THREE.Vector3(), n = new THREE.Vector3(), turn = new THREE.Quaternion();
  let k = 0;
  for (; k < 900 * 5 && dice.some((d) => !d.asleep); k++) {
    for (const d of dice) {
      if (d.asleep) continue;
      d.v.y -= 981 * dt;
      d.p.addScaledVector(d.v, dt);
      const spin = d.w.length();
      if (spin > 0) d.q.premultiply(turn.setFromAxisAngle(r.copy(d.w).multiplyScalar(1 / spin), spin * dt)).normalize();
      let on = false;
      for (const p of pts) {
        r.copy(p).applyQuaternion(d.q);
        if (d.p.y + r.y < 0) { on = true; bump(d, r, UP, -(d.p.y + r.y), inertia, 0.55, 0.2); }
        for (const w of pit) { const over = (d.p.x + r.x) * w.x + (d.p.z + r.z) * w.z - w.d; if (over > 0) bump(d, r, n.set(-w.x, 0, -w.z), over, inertia, 0.55, 0.2); }
      }
      // The felt gives a little under a rolling die and slows it down.
      d.w.multiplyScalar(1 - (on ? 1 + k / 500 : 0.2) * dt);
      const calm = d.v.lengthSq() < 9 && d.w.lengthSq() < 6 && topSide(sides, d.q).y > 0.996;
      d.still = calm ? d.still + dt : 0;
      if (d.still > 0.1) { d.asleep = true; d.v.set(0, 0, 0); d.w.set(0, 0, 0); }
    }
    for (let i = 0; i < dice.length; i++) for (let j = i + 1; j < dice.length; j++) {
      const a = dice[i], b = dice[j];
      n.copy(b.p).sub(a.p);
      const dist = n.length();
      if (dist >= 2 * far || !dist) continue;
      n.multiplyScalar(1 / dist);
      a.asleep = b.asleep = false; a.still = b.still = 0;
      a.p.addScaledVector(n, (dist - 2 * far) / 2); b.p.addScaledVector(n, (2 * far - dist) / 2);
      const vn = b.v.dot(n) - a.v.dot(n);
      if (vn < 0) { a.v.addScaledVector(n, vn * 0.7); b.v.addScaledVector(n, -vn * 0.7); }
    }
    if (k % each === each - 1) dice.forEach((d, i) => path[i].push({ p: d.p.clone(), q: d.q.clone() }));
  }
  if (!any && (k > 900 * 2.5 || dice.some((d) => !d.asleep))) return null;
  dice.forEach((d, i) => {
    // Perfectly flat at the end, and turned beforehand so that the right side is the one on top.
    const { i: top } = topSide(sides, d.q), flat = new THREE.Quaternion().setFromUnitVectors(vec(shape.faces[top].n).applyQuaternion(d.q).normalize(), UP).multiply(d.q);
    const last = path[i][path[i].length - 1], end = { p: d.p.clone().setY(half), q: flat };
    for (let m = 1; m <= 8; m++) path[i].push({ p: last.p.clone().lerp(end.p, m / 8), q: last.q.clone().slerp(end.q, m / 8) });
    const same = swap(sides, from[i].side, top);
    for (const at of path[i]) at.q.multiply(same);
  });
  return { step: each * dt, path, time: (path[0].length - 1) * each * dt };
}
