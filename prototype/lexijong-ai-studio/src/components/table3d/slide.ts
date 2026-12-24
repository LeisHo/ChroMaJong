/**
 * Tiles sliding flat on the table: rectangles that push each other, with friction against the table.
 * Only two dimensions plus a small bounce height, so a tile can never end face down, on its side or on top of another.
 * x = right, z = towards you, `a` = turn around the vertical axis (same direction as three.js rotation.y).
 */
export interface Body {
  x: number; z: number; a: number;
  vx: number; vz: number; w: number;
  /** Height above the table, and its speed (the bounces after landing). */
  h: number; vh: number;
  /** 1 for the thrown tile; the others weigh in by the nudge setting. */
  thrown: boolean;
  awake: boolean;
  /** Seconds it has been moving. */
  t: number;
}
export interface SlideRules {
  /** Half width and half height of a tile lying on the table. */
  hw: number; hd: number;
  /** Tiles higher than this pass over the others. */
  thick: number;
  /** The walls around the discards: how far a tile may reach in each direction. */
  pit: Array<{ x: number; z: number; d: number }>;
  grip: number; gravity: number; bounce: number; nudge: number; hitBounce: number; scrape: number;
}

type Corner = [number, number];
export function corners(b: Pick<Body, 'x' | 'z' | 'a'>, hw: number, hd: number): Corner[] {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as Corner[]).map(([u, v]) => [b.x + u * c + v * s, b.z - u * s + v * c]);
}
const inside = (p: Corner, b: Body, hw: number, hd: number) => {
  const c = Math.cos(b.a), s = Math.sin(b.a), dx = p[0] - b.x, dz = p[1] - b.z;
  return Math.abs(dx * c - dz * s) <= hw + 0.02 && Math.abs(dx * s + dz * c) <= hd + 0.02;
};

/** Moves a tile back between the walls. Returns whether it stuck out by more than a hair. */
export function intoPit(b: Pick<Body, 'x' | 'z' | 'a'> & Partial<Body>, r: SlideRules): boolean {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  let out = false;
  for (const w of r.pit) {
    const over = b.x * w.x + b.z * w.z + r.hw * Math.abs(c * w.x - s * w.z) + r.hd * Math.abs(s * w.x + c * w.z) - w.d;
    if (over <= 0) continue;
    if (over > 0.01) out = true;
    b.x -= w.x * over; b.z -= w.z * over;
    const v = (b.vx ?? 0) * w.x + (b.vz ?? 0) * w.z;
    if (v > 0) { b.vx! -= 1.3 * v * w.x; b.vz! -= 1.3 * v * w.z; }
  }
  return out;
}

/** How far two tiles overlap (0 = apart), the direction from A to B, and where they touch. */
export function overlap(A: Body, B: Body, hw: number, hd: number): { depth: number; nx: number; nz: number; px: number; pz: number } | null {
  const dx = B.x - A.x, dz = B.z - A.z;
  const reach = 2 * Math.hypot(hw, hd);
  if (dx * dx + dz * dz > reach * reach) return null;
  let depth = Infinity, nx = 0, nz = 0;
  for (const q of [A, B]) {
    for (const [ux, uz] of [[Math.cos(q.a), -Math.sin(q.a)], [Math.sin(q.a), Math.cos(q.a)]]) {
      const half = (o: Body) => hw * Math.abs(Math.cos(o.a) * ux - Math.sin(o.a) * uz) + hd * Math.abs(Math.sin(o.a) * ux + Math.cos(o.a) * uz);
      const d = dx * ux + dz * uz;
      const o = half(A) + half(B) - Math.abs(d);
      if (o <= 0) return null;
      if (o < depth) { depth = o; const sg = d < 0 ? -1 : 1; nx = ux * sg; nz = uz * sg; }
    }
  }
  const touch = [...corners(B, hw, hd).filter((p) => inside(p, A, hw, hd)), ...corners(A, hw, hd).filter((p) => inside(p, B, hw, hd))];
  if (!touch.length) return { depth, nx, nz, px: (A.x + B.x) / 2, pz: (A.z + B.z) / 2 };
  return { depth, nx, nz, px: touch.reduce((s, p) => s + p[0], 0) / touch.length, pz: touch.reduce((s, p) => s + p[1], 0) / touch.length };
}

/** One small time step. Reports each hit (its speed) and each time a tile touches down. Returns whether anything still moves. */
export function step(bodies: Body[], r: SlideRules, dt: number, onHit?: (speed: number) => void, onLand?: (speed: number) => void): boolean {
  const spinInertia = (r.hw * r.hw + r.hd * r.hd) / 3;
  const inv = (b: Body) => (b.thrown ? 1 : r.nudge);
  for (const b of bodies) {
    if (!b.awake) continue;
    b.t += dt;
    b.x += b.vx * dt; b.z += b.vz * dt; b.a += b.w * dt;
    if (b.h > 0 || b.vh > 0) {
      b.vh -= r.gravity * dt;
      b.h += b.vh * dt;
      if (b.h <= 0) {
        b.h = 0;
        const v = -b.vh;
        b.vh = v * r.bounce > 6 ? v * r.bounce : 0;
        if (v > 12) onLand?.(v);
      }
    }
    if (b.h < 0.05) {
      const v = Math.hypot(b.vx, b.vz), lose = r.grip * r.gravity * dt;
      const k = v > lose ? (v - lose) / v : 0;
      b.vx *= k; b.vz *= k;
      const lw = (lose * 0.75 * Math.hypot(r.hw, r.hd) * 0.6) / spinInertia;
      b.w = Math.abs(b.w) > lw ? b.w - Math.sign(b.w) * lw : 0;
    }
  }
  const pressed = new Set<Body>();
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const A = bodies[i], B = bodies[j];
      if (!A.awake && !B.awake) continue;
      if (Math.abs(A.h - B.h) > r.thick * 0.85) continue;
      const o = overlap(A, B, r.hw, r.hd);
      if (!o) continue;
      const ia = inv(A), ib = inv(B), sum = ia + ib;
      if (sum <= 0) continue;
      const { nx, nz } = o;
      const rax = o.px - A.x, raz = o.pz - A.z, rbx = o.px - B.x, rbz = o.pz - B.z;
      const rel = () => ({ x: B.vx + B.w * rbz - A.vx - A.w * raz, z: B.vz - B.w * rbx - A.vz + A.w * rax });
      const push = (jx: number, jz: number) => {
        A.vx -= jx * ia; A.vz -= jz * ia; A.w -= ((raz * jx - rax * jz) * ia) / spinInertia;
        B.vx += jx * ib; B.vz += jz * ib; B.w += ((rbz * jx - rbx * jz) * ib) / spinInertia;
      };
      const eff = (ux: number, uz: number) => { const ca = raz * ux - rax * uz, cb = rbz * ux - rbx * uz; return sum + (ca * ca * ia + cb * cb * ib) / spinInertia; };
      const v = rel(), vn = v.x * nx + v.z * nz;
      if (vn < 0) {
        const jn = (-(1 + (vn < -8 ? r.hitBounce : 0)) * vn) / eff(nx, nz);
        push(jn * nx, jn * nz);
        const v2 = rel(), tx = -nz, tz = nx, vt = v2.x * tx + v2.z * tz;
        const jt = Math.max(-r.scrape * jn, Math.min(r.scrape * jn, -vt / eff(tx, tz)));
        push(jt * tx, jt * tz);
        if (vn < -8) onHit?.(-vn);
      }
      // Ease overlapping tiles apart, a little each step, so nothing jumps.
      const move = Math.min(Math.max(0, o.depth - 0.01) * 0.25, 45 * dt) / sum;
      A.x -= nx * move * ia; A.z -= nz * move * ia; B.x += nx * move * ib; B.z += nz * move * ib;
      if (o.depth > 0.03 || vn < -1) {
        for (const q of [A, B]) if (inv(q) > 0) { pressed.add(q); if (!q.awake && (vn < -1 || q.t <= 4)) { q.awake = true; if (vn < -1) q.t = 0; } }
      }
    }
  }
  let moving = false;
  for (const b of bodies) {
    if (!b.awake) continue;
    intoPit(b, r);
    const still = Math.hypot(b.vx, b.vz) < 0.6 && Math.abs(b.w) < 0.08 && b.h <= 0 && b.vh <= 0;
    // A crammed table may never find room for everyone: after a while a tile simply stays where it is.
    if ((still && !pressed.has(b)) || b.t > 4) { b.awake = false; b.thrown = false; b.vx = b.vz = b.w = b.h = b.vh = 0; } else moving = true;
  }
  return moving;
}
