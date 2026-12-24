import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Real dice: cubes that fall, bounce, tumble and slide on their corners until they lie still. Nothing decides the roll beforehand:
 * the number is whichever face ends on top. Lengths in cm, seconds.
 */
export interface Die { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; still: number; asleep: boolean; /** Seconds since the throw. */ t: number }

/** Value of the face in each direction; opposite faces add up to 7. */
const FACES: Array<[THREE.Vector3, number]> = [
  [new THREE.Vector3(0, 1, 0), 1], [new THREE.Vector3(0, -1, 0), 6], [new THREE.Vector3(1, 0, 0), 2],
  [new THREE.Vector3(-1, 0, 0), 5], [new THREE.Vector3(0, 0, 1), 3], [new THREE.Vector3(0, 0, -1), 4],
];
const UP = new THREE.Vector3(0, 1, 0);

export function topFace(q: THREE.Quaternion): { value: number; dir: THREE.Vector3 } {
  let best = -2, value = 1, dir = FACES[0][0];
  for (const [d, v] of FACES) { const y = d.clone().applyQuaternion(q).y; if (y > best) { best = y; value = v; dir = d; } }
  return { value, dir };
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
    for (let i = 0; i < 8; i++) {
      r.set(i & 1 ? half : -half, i & 2 ? half : -half, i & 4 ? half : -half).applyQuaternion(d.q);
      if (d.p.y + r.y < 0) hit(d, n.copy(UP), -(d.p.y + r.y));
      // The walls of tiles around the middle keep the dice in.
      for (const w of pit) { const over = (d.p.x + r.x) * w.x + (d.p.z + r.z) * w.z - w.d; if (over > 0) hit(d, n.set(-w.x, 0, -w.z), over); }
    }
    // A die that wobbles on for seconds is calmed down, and in the end laid on the face it leans to.
    d.w.multiplyScalar(1 - (d.t > 2 ? 6 : 0.6) * dt);
    const calm = d.v.lengthSq() < 9 && d.w.lengthSq() < 9 && topFace(d.q).dir.clone().applyQuaternion(d.q).y > 0.985;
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

/** A white cube with large dots, no numbers. One and four are red, as on mahjong dice. Size 1. */
export function dieMesh(): THREE.Group {
  const cell = 256, cv = document.createElement('canvas');
  cv.width = cell * 6; cv.height = cell;
  const c = cv.getContext('2d')!;
  const L = 0.25, M = 0.5, R = 0.75;
  const dots: Record<number, Array<[number, number]>> = {
    1: [[M, M]], 2: [[L, L], [R, R]], 3: [[L, L], [M, M], [R, R]], 4: [[L, L], [R, L], [L, R], [R, R]],
    5: [[L, L], [R, L], [M, M], [L, R], [R, R]], 6: [[L, L], [L, M], [L, R], [R, L], [R, M], [R, R]],
  };
  const pos: number[] = [], uv: number[] = [], normal: number[] = [];
  for (const [dir, value] of FACES) {
    c.fillStyle = value === 1 || value === 4 ? '#d3202a' : '#15181c';
    for (const [x, y] of dots[value]) { c.beginPath(); c.arc((value - 1 + x) * cell, y * cell, (value === 1 ? 0.19 : 0.115) * cell, 0, Math.PI * 2); c.fill(); }
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0, 0.503).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir)).toNonIndexed();
    pos.push(...g.getAttribute('position').array); normal.push(...g.getAttribute('normal').array);
    const u = g.getAttribute('uv');
    for (let i = 0; i < u.count; i++) uv.push((value - 1 + u.getX(i)) / 6, u.getY(i));
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const body = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 5, 0.13), new THREE.MeshStandardMaterial({ color: '#fbfaf5', roughness: 0.3 }));
  body.castShadow = body.receiveShadow = true;
  const pips = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.4 }));
  pips.renderOrder = 2;
  return new THREE.Group().add(body, pips);
}
