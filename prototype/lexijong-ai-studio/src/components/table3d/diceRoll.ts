import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Real dice: cubes that fall, bounce, tumble and slide on their corners until they lie still. Nothing decides the roll beforehand:
 * the number is whichever face ends on top. Lengths in cm, seconds.
 */
export interface Die { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; still: number; asleep: boolean; /** Seconds since the throw. */ t: number; }

/** Value of the face in each direction; opposite faces add up to 7. */
export const FACES: Array<[THREE.Vector3, number]> = [
  [new THREE.Vector3(0, 1, 0), 1], [new THREE.Vector3(0, -1, 0), 6], [new THREE.Vector3(1, 0, 0), 2],
  [new THREE.Vector3(-1, 0, 0), 5], [new THREE.Vector3(0, 0, 1), 3], [new THREE.Vector3(0, 0, -1), 4],
];
const UP = new THREE.Vector3(0, 1, 0);

/** The side on top: its value, its direction on the die, and how straight up it points (1 = lies flat). */
export function topFace(q: THREE.Quaternion): { value: number; dir: THREE.Vector3; y: number } {
  let best = -2, value = 1, dir = FACES[0][0];
  for (const [d, v] of FACES) { const y = d.clone().applyQuaternion(q).y; if (y > best) { best = y; value = v; dir = d; } }
  return { value, dir, y: best };
}

export const CUBE = Array.from({ length: 8 }, (_x, i) => new THREE.Vector3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1));
/** The die where it is, lying flat on the side it leans to. */
export function lying(d: Die, half: number): { p: THREE.Vector3; q: THREE.Quaternion } {
  return { p: d.p.clone().setY(half), q: new THREE.Quaternion().setFromUnitVectors(topFace(d.q).dir.clone().applyQuaternion(d.q).normalize(), UP).multiply(d.q) };
}

const spread = (n: number) => (Math.random() * 2 - 1) * n;
/** `turn` = from which side of the table (around the vertical axis, 0 = the near side). */
export function throwDice(count: number, size: number, force: number, turn = 0): Die[] {
  const side = new THREE.Quaternion().setFromAxisAngle(UP, turn);
  const dice: Die[] = Array.from({ length: count }, (_x, i) => ({
    p: new THREE.Vector3((i - (count - 1) / 2) * size * 1.5 + 4 + spread(0.5), 7 + spread(1.5), 15 + spread(1)),
    v: new THREE.Vector3(-force * 0.22 + spread(force * 0.22), spread(12), -force * (0.85 + Math.random() * 0.3)),
    q: new THREE.Quaternion().random(),
    w: new THREE.Vector3(-force / size + spread(8), spread(14), spread(14)),
    still: 0, asleep: false, t: 0,
  }));
  for (const d of dice) { d.p.applyQuaternion(side); d.v.applyQuaternion(side); d.w.applyQuaternion(side); }
  return dice;
}

const vel = new THREE.Vector3(), along = new THREE.Vector3(), arm = new THREE.Vector3(), push = new THREE.Vector3();
/** A die hits something that doesn't give way, at the point `r` from its middle: it bounces, and rubs along it. */
export function bump(d: Die, r: THREE.Vector3, normal: THREE.Vector3, depth: number, inertia: number, bounce = 0.38, grip = 0.32): void {
  vel.crossVectors(d.w, r).add(d.v);
  const vn = vel.dot(normal);
  if (vn < 0) {
    const eff = (dir: THREE.Vector3) => 1 + arm.crossVectors(r, dir).lengthSq() / inertia;
    const jn = (-(1 + (vn < -14 ? bounce : 0)) * vn) / eff(normal);
    along.copy(vel).addScaledVector(normal, -vn);
    const vt = along.length();
    push.copy(normal).multiplyScalar(jn);
    if (vt > 0.001) { along.multiplyScalar(1 / vt); push.addScaledVector(along, -Math.min(grip * jn, vt / eff(along))); }
    d.v.add(push);
    d.w.addScaledVector(arm.crossVectors(r, push), 1 / inertia);
  }
  d.p.addScaledVector(normal, Math.max(0, depth - 0.005) * 0.3);
}

/** `half` = half size of a die, `pit` = the walls around the middle: how far a die may go in each direction. Returns whether a die still moves. */
export function stepDice(dice: Die[], half: number, pit: Array<{ x: number; z: number; d: number }>, dt: number): boolean {
  const G = 981, inertia = (2 / 3) * half * half;
  const r = new THREE.Vector3(), n = new THREE.Vector3(), rn = new THREE.Vector3();
  const hit = (d: Die, normal: THREE.Vector3, depth: number) => bump(d, r, normal, depth, inertia);
  let moving = false;
  for (const d of dice) {
    if (d.asleep) continue;
    moving = true;
    d.t += dt;
    d.v.y -= G * dt;
    d.p.addScaledVector(d.v, dt);
    const spin = d.w.length();
    if (spin > 0) d.q.premultiply(new THREE.Quaternion().setFromAxisAngle(rn.copy(d.w).multiplyScalar(1 / spin), spin * dt)).normalize();
    for (const at of CUBE) {
      r.copy(at).multiplyScalar(half).applyQuaternion(d.q);
      if (d.p.y + r.y < 0) hit(d, n.copy(UP), -(d.p.y + r.y));
      // The walls of tiles around the middle keep the dice in.
      for (const w of pit) { const over = (d.p.x + r.x) * w.x + (d.p.z + r.z) * w.z - w.d; if (over > 0) hit(d, n.set(-w.x, 0, -w.z), over); }
    }
    // A die that wobbles on for seconds is calmed down, and in the end laid on the face it leans to.
    d.w.multiplyScalar(1 - (d.t > 2 ? 6 : 0.6) * dt);
    const calm = d.v.lengthSq() < 9 && d.w.lengthSq() < 9 && topFace(d.q).y > 0.985;
    d.still = calm ? d.still + dt : 0;
    if (d.still > 0.12 || d.t > 4.5) d.asleep = true;
  }
  for (let i = 0; i < dice.length; i++) for (let j = i + 1; j < dice.length; j++) {
    const a = dice[i], b = dice[j], gap = half * 2.9;
    n.copy(b.p).sub(a.p);
    const dist = n.length();
    if (dist >= gap || dist === 0) continue;
    n.multiplyScalar(1 / dist);
    const vn = b.v.dot(n) - a.v.dot(n), push = (gap - dist) * 0.3;
    if ((a.asleep && b.asleep) || Math.max(a.t, b.t) > 5) continue;
    a.asleep = b.asleep = false; a.still = b.still = 0;
    a.p.addScaledVector(n, -push / 2); b.p.addScaledVector(n, push / 2);
    if (vn < 0) { a.v.addScaledVector(n, vn * 0.7); b.v.addScaledVector(n, -vn * 0.7); }
  }
  return moving;
}

/** The same roll lying perfectly flat. */
export function flatten(q: THREE.Quaternion): THREE.Quaternion {
  const { dir } = topFace(q);
  return new THREE.Quaternion().setFromUnitVectors(dir.clone().applyQuaternion(q).normalize(), UP).multiply(q);
}

/** A flat die turned so that its sides run along the edges of the table. */
export function square(q: THREE.Quaternion): THREE.Quaternion {
  const side = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)].map((v) => v.applyQuaternion(q)).find((v) => Math.abs(v.y) < 0.5)!;
  const turn = Math.atan2(-side.z, side.x), step = Math.PI / 2;
  return new THREE.Quaternion().setFromAxisAngle(UP, Math.round(turn / step) * step - turn).multiply(q);
}

/** The dice for the identities: one for the color, one for the fill, one for the shape. Every value is on two opposite sides. */
export type DieKind = 'color' | 'fill' | 'shape';
export const DIE_KINDS: DieKind[] = ['color', 'fill', 'shape'];
/** Which of its three values the die shows on top: 0 = Red, Hatch, Dot; 1 = Blue, Solid, Face; 2 = Yellow, Fill, Line. */
export const valueOf = (q: THREE.Quaternion): number => { const v = topFace(q).value; return Math.min(v, 7 - v) - 1; };
/** Where a value of the deck is on these dice (see `valueOf`), or -1 if they don't have it. */
export function dieValue(kind: DieKind, value: string): number {
  if (kind === 'color') return ['red', 'blue', 'yellow'].indexOf(value);
  if (kind === 'fill') return ['hatched', 'filled', 'outlined'].indexOf(value);
  return ['circle', 'square', 'line'].findIndex((x) => value.startsWith(x));
}
/** One of the two sides of a cube that show this value. */
export const sideOf = (value: number): THREE.Vector3 => { const n = Math.random() < 0.5 ? value + 1 : 6 - value; return FACES.find(([, v]) => v === n)![0]; };
/** A whole throw, worked out in advance: where every die is and how it lies at every step. */
export interface DiceThrow { step: number; path: Array<Array<{ p: THREE.Vector3; q: THREE.Quaternion }>>; time: number }
/**
 * Lets the dice fall until they lie still. `tops` = the side a die has to end with on top (undefined = whatever comes up): such a die is turned in the hand
 * before the throw. A cube looks the same from every side, so the throw itself stays exactly as it was.
 */
export function playThrow(dice: Die[], half: number, pit: Array<{ x: number; z: number; d: number }>, tops: Array<THREE.Vector3 | undefined>): DiceThrow {
  const dt = 1 / 900, each = 8, at = (d: Die) => ({ p: d.p.clone(), q: d.q.clone() }), path = dice.map((d) => [at(d)]);
  for (let k = 1, on = true; on && k < 900 * 7; k++) {
    on = stepDice(dice, half, pit, dt);
    if (!on || k % each === 0) dice.forEach((d, i) => path[i].push(at(d)));
  }
  dice.forEach((_d, i) => {
    const want = tops[i];
    if (!want) return;
    const same = new THREE.Quaternion().setFromUnitVectors(want, topFace(path[i][path[i].length - 1].q).dir);
    for (const o of path[i]) o.q.multiply(same);
  });
  return { step: each * dt, path, time: (path[0].length - 1) * each * dt };
}
/** Share of a side's picture that lies around it on the texture, so that from afar the sides next to it never shine through at the edges. */
const PAD = 1 / 8;
/** Six pictures next to each other as the texture of a die, see `plainDie`. */
export function sideTexture(sides: HTMLCanvasElement): THREE.CanvasTexture {
  const n = sides.height, room = n * (1 + 2 * PAD), cv = document.createElement('canvas');
  cv.width = 6 * room; cv.height = room;
  const c = cv.getContext('2d')!;
  for (let i = 0; i < 6; i++) {
    c.drawImage(sides, i * n, 0, n, n, i * room, 0, room, room);
    c.clearRect(i * room + n * PAD, n * PAD, n, n);
    c.drawImage(sides, i * n, 0, n, n, i * room + n * PAD, n * PAD, n, n);
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
/** The colored part of a side of `cell` points, inside a white border of `border` percent. */
export function sidePanel(c: CanvasRenderingContext2D, cell: number, border: number): void {
  const b = Math.min(0.49, Math.max(0, border / 100));
  c.beginPath();
  c.roundRect(b * cell, b * cell, (1 - 2 * b) * cell, (1 - 2 * b) * cell, Math.min(0.09, b) * cell);
}
/** The pictures of the six sides next to each other. Fills and shapes are white here and get their color from the material. `border` = of the colored sides, in percent. */
export function paintSides(kind: DieKind, colors: string[], border: number): THREE.CanvasTexture {
  const cell = 256, cv = document.createElement('canvas');
  cv.width = cell * 6; cv.height = cell;
  const c = cv.getContext('2d')!, M = cell / 2;
  for (let value = 1; value <= 6; value++) {
    const n = Math.min(value, 7 - value) - 1;
    c.save();
    c.translate((value - 1) * cell, 0);
    c.fillStyle = c.strokeStyle = '#fff';
    const disc = (r: number) => { c.beginPath(); c.arc(M, M, r * cell, 0, Math.PI * 2); c.fill(); };
    const box = (from: number, round: number) => { c.beginPath(); c.roundRect(from * cell, from * cell, (1 - 2 * from) * cell, (1 - 2 * from) * cell, round * cell); };
    if (kind === 'color') { c.fillStyle = colors[n]; sidePanel(c, cell, border); c.fill(); }
    if (kind === 'fill') {
      // The whole side: striped, solid, or empty with a border.
      box(0.15, 0.05);
      if (n === 1) c.fill();
      c.lineWidth = 0.07 * cell;
      c.stroke();
      if (n === 0) { c.clip(); c.lineWidth = 0.075 * cell; for (let o = -1; o < 1.01; o += 0.2) { c.beginPath(); c.moveTo(o * cell, cell); c.lineTo((o + 1) * cell, 0); c.stroke(); } }
    }
    if (kind === 'shape') {
      if (n === 0) disc(0.17);
      if (n === 1) { box(0.25, 0.02); c.fill(); }
      if (n === 2) { c.lineWidth = 0.17 * cell; c.lineCap = 'round'; c.beginPath(); c.moveTo(0.27 * cell, 0.73 * cell); c.lineTo(0.73 * cell, 0.27 * cell); c.stroke(); }
    }
    c.restore();
  }
  return sideTexture(cv);
}
export const dieMesh = (kind: DieKind, colors: string[], border: number): THREE.Group => plainDie(paintSides(kind, colors, border));
/** The sides of a regular die, 1 to 6 dots; as on Chinese dice the 1 is large, and the 1 and the 4 are red. */
export function paintPips(): THREE.CanvasTexture {
  const cell = 256, cv = document.createElement('canvas');
  cv.width = cell * 6; cv.height = cell;
  const c = cv.getContext('2d')!, near = 0.27, far = 0.73;
  const spots = [[], [[0.5, 0.5]], [[near, near], [far, far]], [[near, near], [0.5, 0.5], [far, far]], [[near, near], [far, near], [near, far], [far, far]], [[near, near], [far, near], [0.5, 0.5], [near, far], [far, far]], [[near, near], [near, 0.5], [near, far], [far, near], [far, 0.5], [far, far]]];
  for (let n = 1; n <= 6; n++) {
    c.fillStyle = n === 1 || n === 4 ? '#c8102e' : '#111111';
    for (const [x, y] of spots[n]) { c.beginPath(); c.arc((n - 1 + x) * cell, y * cell, (n === 1 ? 0.17 : 0.095) * cell, 0, Math.PI * 2); c.fill(); }
  }
  return sideTexture(cv);
}
/** How far the edges of a die of size 1 are rounded. */
const ROUND = 0.13;
/** A white cube with a picture on every side: `map` holds sides 1 to 6 next to each other. Size 1. */
export function plainDie(map: THREE.Texture | null): THREE.Group {
  const pos: number[] = [], uv: number[] = [], normal: number[] = [];
  for (const [dir, value] of FACES) {
    // The picture reaches over the rounded edges, halfway to the next side.
    const side = new THREE.PlaneGeometry(1, 1, 24, 24).translate(0, 0, 0.5), at = side.getAttribute('position'), flat = 0.5 - ROUND;
    for (let i = 0; i < at.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(at, i), core = p.clone().clampScalar(-flat, flat), out = p.clone().sub(core).normalize();
      side.getAttribute('normal').setXYZ(i, out.x, out.y, out.z);
      at.setXYZ(i, ...core.addScaledVector(out, ROUND + 0.004).toArray());
    }
    const g = side.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir)).toNonIndexed();
    pos.push(...g.getAttribute('position').array); normal.push(...g.getAttribute('normal').array);
    const u = g.getAttribute('uv');
    for (let i = 0; i < u.count; i++) uv.push((value - 1 + (u.getX(i) + PAD) / (1 + 2 * PAD)) / 6, (u.getY(i) + PAD) / (1 + 2 * PAD));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const body = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 8, ROUND), new THREE.MeshStandardMaterial({ color: '#fbfaf5', roughness: 0.3 }));
  body.castShadow = body.receiveShadow = true;
  const pips = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.4 }));
  pips.renderOrder = 2;
  return new THREE.Group().add(body, pips);
}
