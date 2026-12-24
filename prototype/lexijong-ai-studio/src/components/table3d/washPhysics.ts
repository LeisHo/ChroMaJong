import * as THREE from 'three';
import type * as Rapier from '@dimforge/rapier3d-compat';

/**
 * Washing the tiles: every tile is a solid block in a real 3D physics world, and several flat hands sweep over the heap in wide circles.
 * A hand drags the tiles under it along, each with its own grip, so tiles slip past, over and under each other; now and then one is tossed up and turns over.
 * The library is large, so it is loaded only when the 3D table page opens. Lengths in cm, seconds.
 */
type R = typeof Rapier;
let loading: Promise<R> | null = null;
export function loadPhysics(): Promise<R> {
  loading ??= import('@dimforge/rapier3d-compat').then(async (m) => { await m.init(); return m; });
  loading.catch(() => { loading = null; });
  return loading;
}

export interface WashRules {
  /** Seconds in all, the last part of it without hands, while the heap comes to rest. */
  time: number;
  hands: number;
  /** Radius of the circles, and of the area a hand covers. */
  circle: number; reach: number;
  speed: number;
  /** How far the middles of the circles wander over the heap, 0 to 1 and more. */
  wander: number;
  /** Tosses per second for a tile under a hand, how fast they go up, and how much they turn over (1 = about half a turn). */
  tosses: number; lift: number; flip: number;
  /** Radius the heap is kept in. */
  heap: number;
}
export interface TilePose { p: THREE.Vector3; q: THREE.Quaternion }
interface Hand { x: number; z: number; vx: number; vz: number; turn: number }

const RATE = 1 / 120;
const G = 981;
const between = (a: number, b: number) => a + Math.random() * (b - a);

export class Wash {
  private world: Rapier.World;
  private tiles: Rapier.RigidBody[] = [];
  private grips: Array<Array<{ now: number; next: number }>> = [];
  private paths: Array<{ phase: number; dir: number; pace: number; size: number; home: number; far: number; round: number; slow: number }>;
  private mass: number;
  private left = 0;
  t = 0;

  constructor(private lib: R, start: TilePose[], private size: { w: number; h: number; t: number }, public rules: WashRules, felt: number, gravity: number) {
    const world = this.world = new lib.World({ x: 0, y: -gravity, z: 0 });
    world.lengthUnit = size.h;
    world.timestep = RATE;
    const wide = Math.max(felt, ...start.map((s) => Math.max(Math.abs(s.p.x), Math.abs(s.p.z)) + size.h));
    world.createCollider(lib.ColliderDesc.cuboid(wide * 2, 5, wide * 2).setTranslation(0, -5, 0).setFriction(0.2));
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) world.createCollider(lib.ColliderDesc.cuboid(x ? 5 : wide * 2, 100, z ? 5 : wide * 2).setTranslation(x * (wide + 5), 0, z * (wide + 5)).setFriction(0.1));
    const round = Math.min(size.w, size.h, size.t) * 0.12;
    for (const { p, q } of start) {
      const b = world.createRigidBody(lib.RigidBodyDesc.dynamic().setTranslation(p.x, Math.max(p.y, size.t / 2), p.z).setRotation(q).setLinearDamping(0.4).setAngularDamping(1.2).setCanSleep(false));
      world.createCollider(lib.ColliderDesc.roundCuboid(size.w / 2 - round, size.h / 2 - round, size.t / 2 - round, round).setFriction(0.12).setRestitution(0.15).setDensity(1), b);
      this.tiles.push(b);
    }
    this.mass = this.tiles[0]?.mass() ?? 1;
    const n = Math.max(0, Math.round(rules.hands));
    // Neighbouring hands circle against each other, so the tiles between them are torn apart. No two shuffles are the same.
    this.paths = Array.from({ length: n }, (_x, i) => ({
      phase: between(0, 7), dir: i % 2 ? 1 : -1, pace: between(0.8, 1.2), size: between(0.75, 1.25), home: ((i + between(-0.3, 0.3)) / n) * Math.PI * 2, far: between(0.25, 1), round: between(0.25, 0.6) * (Math.random() < 0.5 ? -1 : 1), slow: between(0.7, 1.5),
    }));
    this.grips = start.map(() => Array.from({ length: n }, () => ({ now: between(0, 1), next: between(0, 0.5) })));
  }

  /** Seconds with hands on the table. */
  private get busy(): number { return Math.max(0, this.rules.time - Math.min(1.1, this.rules.time * 0.2)); }
  /** Seconds until the tiles lie still: a moment after the last hand lets go. */
  get moving(): number { return Math.min(this.rules.time, this.busy + 0.3); }
  get done(): boolean { return this.t >= this.rules.time; }

  private handAt(i: number, t: number): { x: number; z: number } {
    const m = this.paths[i], r = this.rules, size = r.circle * m.size, a = m.phase + (m.dir * m.pace * r.speed * t) / Math.max(1, size);
    const way = m.home + m.round * t, out = r.heap * 0.9 * r.wander * m.far * Math.sin(m.slow * t + m.phase);
    return { x: Math.cos(way) * out + Math.cos(a) * size, z: Math.sin(way) * out + Math.sin(a) * size };
  }

  private tick(): void {
    const r = this.rules, t = this.t, on = Math.min(1, t / 0.35) * Math.min(1, Math.max(0, (this.busy - t) / 0.3)), rest = t > this.busy;
    const hands: Hand[] = this.paths.map((m, i) => { const a = this.handAt(i, t), b = this.handAt(i, t + 0.01); return { ...a, vx: (b.x - a.x) / 0.01, vz: (b.z - a.z) / 0.01, turn: m.dir }; });
    for (let i = 0; i < this.tiles.length; i++) {
      const b = this.tiles[i], p = b.translation(), q = b.rotation(), v = b.linvel(), w = b.angvel();
      let dx = 0, dy = 0, dz = 0, wx = 0, wy = 0, wz = 0;
      // Only the nearest hand has hold of a tile; two at once would cancel each other out.
      let h = -1, d = r.reach;
      if (on > 0) for (let j = 0; j < hands.length; j++) { const e = Math.hypot(p.x - hands[j].x, p.z - hands[j].z); if (e < d) { d = e; h = j; } }
      if (h >= 0) {
        const m = hands[h], g = this.grips[i][h];
        // The grip of a hand on a tile changes all the time: held firmly now, slipping through under the fingers a moment later.
        if (t > g.next) { g.now = Math.random() < 0.3 ? 0.05 : between(0.3, 1); g.next = t + between(0.15, 0.5); }
        const k = Math.min(1, RATE * 70 * g.now) * (1 - 0.6 * (d / r.reach)) * on;
        dx += (m.vx - v.x) * k; dz += (m.vz - v.z) * k;
        wy += (-m.turn * 5 - w.y) * k * 0.15;
        if (p.y < this.size.t * 1.2 && Math.random() < r.tosses * RATE * on * (t < this.busy * 0.7 ? 1 : 0)) {
          const up = r.lift * between(0.5, 1.15), about = Math.random() * Math.PI * 2, spin = ((Math.PI * G) / (2 * Math.max(20, r.lift))) * r.flip * between(0.3, 1.2);
          dy += up; wx += Math.cos(about) * spin; wz += Math.sin(about) * spin;
        }
      }
      // Circling hands fling tiles outward; the arms keep sweeping them back in, all the more the farther out they are.
      const far = Math.hypot(p.x, p.z);
      if (far > 1 && !rest) {
        const out = far / r.heap, s = r.speed * Math.min(0.5, 0.42 * out * out) * (0.7 + 0.3 * Math.sin(i * 2.4 + t * 6)), k = Math.min(1, RATE * (h >= 0 ? 5 : 9)) * Math.min(1, out) * Math.min(1, t / 0.3);
        dx += ((-p.x / far) * s - v.x * 0.5) * k; dz += ((-p.z / far) * s - v.z * 0.5) * k;
      }
      // Fingers turn the tiles face down: now and then at first, every last one towards the end. The face looks along the tile's own +z.
      const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const late = Math.min(1, t / Math.max(0.1, this.busy));
      if (fy > -0.9 && t > 0.25 && t < r.time - 0.25 && v.y < 15 && Math.random() < RATE * (0.5 + 6 * late * late)) {
        // Up just high enough, and turning exactly as far as it still has to go before it lands again.
        const far2 = Math.acos(Math.max(-1, Math.min(1, -fy))), up = 40 + 38 * (far2 / Math.PI), spin = (far2 * G) / (2 * up), side = Math.hypot(fx, fz);
        const ax = side > 0.05 ? fz / side : 1 - 2 * (q.y * q.y + q.z * q.z), az = side > 0.05 ? -fx / side : 2 * (q.x * q.z - q.w * q.y);
        dy = up - v.y; wx = ax * spin * 1.1 - w.x; wy = -w.y; wz = az * spin * 1.1 - w.z;
      }
      if (dx || dy || dz) b.applyImpulse({ x: dx * this.mass, y: dy * this.mass, z: dz * this.mass }, true);
      if (wx || wy || wz) b.setAngvel({ x: w.x + wx, y: w.y + wy, z: w.z + wz }, true);
    }
    this.world.step();
    this.t += RATE;
  }

  step(dt: number): void {
    this.left += dt;
    for (let n = 0; this.left >= RATE && n < 40; n++) { this.left -= RATE; this.tick(); }
  }
  pose(i: number): TilePose {
    const p = this.tiles[i].translation(), q = this.tiles[i].rotation();
    return { p: new THREE.Vector3(p.x, p.y, p.z), q: new THREE.Quaternion(q.x, q.y, q.z, q.w) };
  }
  free(): void { this.world.free(); }
}
