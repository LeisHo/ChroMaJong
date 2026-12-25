import * as THREE from 'three';
import { bump, pointsOf, topOf, type Die } from './diceRoll.ts';

/**
 * Dice swept over the table by a hand, like tiles in a shuffle: the hand presses on them and drags them along, they slide, tip over and
 * push each other. Tiles stand firm. Seen from above no die ever overlaps a tile, so none can go through or over one. Lengths in cm, seconds.
 */
export interface Block { x: number; z: number; /** Turned around the vertical axis. */ a: number; hx: number; hz: number; /** Something is about to be put here: the dice make way slowly instead of being hit. */ soft?: boolean }
export interface Hand { x: number; z: number; /** Dice within this distance are taken along. */ reach: number; /** How far above its middle a die is pushed, 0 to 1: the higher, the more it tumbles. */ high: number; /** The dice under the hand, and where under it. */ under: Map<Die, { x: number; z: number }> }

/** No die goes faster than this, in cm/s: at this speed it still can't skip over a tile. */
const FASTEST = 420;
const UP = new THREE.Vector3(0, 1, 0);
type Shape = { points: Array<[number, number]>; axes: Array<[number, number]> };

/** The outline of a die from above: its corners, and the directions in which it can touch something. */
function outline(d: Die, half: number): Shape {
  const points = pointsOf(d).map((v): [number, number] => { const p = v.clone().multiplyScalar(half).applyQuaternion(d.q); return [d.p.x + p.x, d.p.z + p.z]; }), axes: Shape['axes'] = [];
  const add = (x: number, z: number) => { const len = Math.hypot(x, z); if (len > 0.05) axes.push([z / len, -x / len]); };
  if (d.body) { points.forEach((a, i) => points.slice(i + 1).forEach((b) => add(a[0] - b[0], a[1] - b[1]))); return { points, axes }; }
  const m = new THREE.Matrix4().makeRotationFromQuaternion(d.q).elements;
  for (const i of [0, 4, 8]) add(m[i], m[i + 2]);
  return { points, axes };
}
function shapeOf(b: Block): Shape {
  const c = Math.cos(b.a), s = Math.sin(b.a), at = (u: number, v: number): [number, number] => [b.x + u * c + v * s, b.z - u * s + v * c];
  return { points: [at(b.hx, b.hz), at(-b.hx, b.hz), at(-b.hx, -b.hz), at(b.hx, -b.hz)], axes: [[c, -s], [s, c]] };
}
/** The shortest way out: the direction in which A has to move and how far, or null if they don't overlap. */
function overlap(A: Shape, B: Shape): { x: number; z: number; depth: number } | null {
  let best: { x: number; z: number; depth: number } | null = null;
  for (const [x, z] of [...A.axes, ...B.axes]) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [px, pz] of A.points) { const v = px * x + pz * z; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const [px, pz] of B.points) { const v = px * x + pz * z; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    const plus = b1 - a0, minus = a1 - b0;
    if (plus <= 0 || minus <= 0) return null;
    const depth = Math.min(plus, minus), way = plus < minus ? 1 : -1;
    if (!best || depth < best.depth) best = { x: x * way, z: z * way, depth };
  }
  return best;
}

export function touches(d: Die, half: number, blocks: Block[], slack = 0): boolean {
  const o = outline(d, half - slack);
  return blocks.some((b) => overlap(o, shapeOf(b)));
}

/** One small step. `rim` = how far from the middle of the table a die may reach. `glide` = how far they go on by themselves (2 = twice as far). Returns whether a die still moves. */
export function sweepStep(dice: Die[], half: number, rim: number, blocks: Block[], hand: Hand | null, dt: number, glide = 1): boolean {
  const inertia = (2 / 3) * half * half, r = new THREE.Vector3(), n = new THREE.Vector3(), f = new THREE.Vector3(), turn = new THREE.Quaternion();
  const near = blocks.map((b) => ({ b, shape: shapeOf(b), far: Math.hypot(b.hx, b.hz) + half * 1.75 }));
  if (hand) {
    for (const d of dice) {
      const x = d.p.x - hand.x, z = d.p.z - hand.z, dist = Math.hypot(x, z), at = hand.under.get(d);
      if (!at && dist < hand.reach) hand.under.set(d, { x, z });
      // Held back by a tile, it slips out from under the hand.
      else if (at && Math.hypot(x - at.x, z - at.z) > 2 * hand.reach + 4 * half) hand.under.delete(d);
    }
  }
  let moving = false;
  const was = dice.map((d) => ({ p: d.p.clone(), q: d.q.clone() }));
  for (const d of dice) {
    const at = hand?.under.get(d);
    if (at && hand && Math.hypot(hand.x + at.x - d.p.x, hand.z + at.z - d.p.z) > 0.03) { d.asleep = false; d.still = 0; }
    if (d.asleep) continue;
    moving = true;
    d.t = at ? 0 : d.t + dt;
    d.v.y -= 981 * dt;
    if (at && hand) {
      // The hand pulls it along, the harder the farther it lags behind.
      f.set((hand.x + at.x - d.p.x) * 1100 - d.v.x * 62, 0, (hand.z + at.z - d.p.z) * 1100 - d.v.z * 62).clampLength(0, 28000);
      d.v.addScaledVector(f, dt);
      d.w.addScaledVector(r.set(0, half * hand.high, 0).cross(f), dt / inertia);
      d.w.multiplyScalar(1 - 7 * dt);
    }
    d.v.x = Math.max(-FASTEST, Math.min(FASTEST, d.v.x)); d.v.z = Math.max(-FASTEST, Math.min(FASTEST, d.v.z));
    d.w.clampLength(0, 60);
    d.p.addScaledVector(d.v, dt);
    const spin = d.w.length();
    if (spin > 0) d.q.premultiply(turn.setFromAxisAngle(r.copy(d.w).multiplyScalar(1 / spin), spin * dt)).normalize();
    for (const at of pointsOf(d)) {
      r.copy(at).multiplyScalar(half).applyQuaternion(d.q);
      if (d.p.y + r.y < 0) bump(d, r, UP, -(d.p.y + r.y), inertia, 0.38, 0.32 / glide);
    }
    d.w.multiplyScalar(1 - (d.t > 2.5 ? 6 : 0.8 / glide) * dt);
    const calm = d.v.lengthSq() < 9 && d.w.lengthSq() < 9 && topOf(d).y > 0.985;
    d.still = calm ? d.still + dt : 0;
    if (d.still > 0.12 || d.t > 5) { d.asleep = true; d.v.set(0, 0, 0); d.w.set(0, 0, 0); }
  }
  // The dice among themselves.
  for (let i = 0; i < dice.length; i++) for (let j = i + 1; j < dice.length; j++) {
    const a = dice[i], b = dice[j];
    if ((a.asleep && b.asleep) || Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) > half * 4) continue;
    const o = overlap(outline(a, half), outline(b, half));
    if (!o) continue;
    a.asleep = b.asleep = false; a.still = b.still = 0;
    n.set(o.x, 0, o.z);
    a.p.addScaledVector(n, o.depth / 2); b.p.addScaledVector(n, -o.depth / 2);
    const vn = a.v.dot(n) - b.v.dot(n);
    if (vn < 0) { a.v.addScaledVector(n, -vn * 0.62); b.v.addScaledVector(n, vn * 0.62); }
  }
  // Tiles and the rim come last, so nothing pushes a die into them.
  for (const [i, d] of dice.entries()) for (let again = 0; again < 4; again++) {
    let hit = false, stuck = false;
    for (const { b, shape, far } of near) {
      if (Math.hypot(b.x - d.p.x, b.z - d.p.z) > far) continue;
      const mine = outline(d, half), o = overlap(mine, shape);
      if (!o) continue;
      hit = moving = true;
      if (d.asleep) { d.asleep = false; d.still = 0; d.t = Math.min(d.t, 4); }
      n.set(o.x, 0, o.z);
      if (b.soft) { if (!again) d.p.addScaledVector(n, Math.min(o.depth + 0.02, 45 * dt)); continue; }
      stuck = o.depth > 0.02;
      d.p.addScaledVector(n, o.depth);
      // Where it touches: the corners that reach in the farthest.
      let least = Infinity;
      for (const [x, z] of mine.points) least = Math.min(least, x * n.x + z * n.z);
      const c = mine.points.filter(([x, z]) => x * n.x + z * n.z < least + 0.05);
      r.set(c.reduce((v, q) => v + q[0], 0) / c.length - d.p.x + n.x * o.depth, 0, c.reduce((v, q) => v + q[1], 0) / c.length - d.p.z + n.z * o.depth);
      bump(d, r, n, 0, inertia);
    }
    const mine = outline(d, half).points;
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const over = Math.max(...mine.map((q) => q[0] * x + q[1] * z)) - rim;
      if (over <= 0) continue;
      hit = true;
      stuck ||= over > 0.02;
      n.set(-x, 0, -z);
      d.p.addScaledVector(n, over);
      bump(d, r.set(x * half, 0, z * half), n, 0, inertia);
    }
    // Squeezed in where it doesn't fit: it stays where it was before this step, if it was clear of everything there.
    if (stuck && again === 3 && !touches({ ...d, ...was[i] }, half, blocks.filter((b) => !b.soft), 0.03)) { d.p.copy(was[i].p); d.q.copy(was[i].q); d.v.multiplyScalar(0.2); d.w.set(0, 0, 0); }
    if (!hit) break;
  }
  // Pressed together between the hand and a tile, dice can still be in each other: they are eased apart, and the tiles have the last word again.
  for (let round = 0; round < 5; round++) {
    let tight = false;
    for (let i = 0; i < dice.length; i++) for (let j = i + 1; j < dice.length; j++) {
      const a = dice[i], b = dice[j];
      if (Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) > half * 4) continue;
      const o = overlap(outline(a, half), outline(b, half));
      if (!o || o.depth < 0.02) continue;
      tight = true;
      n.set(o.x, 0, o.z);
      a.p.addScaledVector(n, o.depth / 2); b.p.addScaledVector(n, -o.depth / 2);
    }
    if (!tight) break;
    for (const d of dice) {
      for (const { b, shape, far } of near) {
        if (b.soft || Math.hypot(b.x - d.p.x, b.z - d.p.z) > far) continue;
        const o = overlap(outline(d, half), shape);
        if (o) d.p.addScaledVector(n.set(o.x, 0, o.z), o.depth);
      }
      const mine = outline(d, half).points;
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) d.p.addScaledVector(n.set(-x, 0, -z), Math.max(0, Math.max(...mine.map((q) => q[0] * x + q[1] * z)) - rim));
    }
  }
  return moving;
}
