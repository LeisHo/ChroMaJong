import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { overlap, step, type Body, type SlideRules } from './slide.ts';
import type { Atlas } from './tileArt.tsx';
import { dieMesh, flatten, stepDice, throwDice, topFace, type Die } from './diceRoll.ts';
import { planWin, splitHand, type SetCheck } from './tableHands.ts';
import type { Settings } from './tableSettings.ts';

/**
 * The 3D table: Leis's table and tile models with the wall, the four hands, the exposed sets and the discards.
 * 1 unit = 1 cm. It draws only while something moves or changes. Seats: 0 = you (near side), 1 = right, 2 = across, 3 = left (turn order).
 */
export const SEATS = ['You', 'Right', 'Across', 'Left'];
export const SEAT_COLORS = ['#fbbf24', '#38bdf8', '#fb7185', '#34d399'];
const CM = 100; // the models are in meters
const MAX = 512; // tiles the scene has room for
const GRAVITY = 981;
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2); // face up, top away from you
const FACE_DOWN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const UP = new THREE.Vector3(0, 1, 0);

interface Pose { p: THREE.Vector3; q: THREE.Quaternion }
type Place =
  | { at: 'wall'; slot: number; /** Still lying in front of the wall, waiting to be lifted on top. */ low?: boolean }
  | { at: 'hand'; seat: number } | { at: 'set'; seat: number }
  /** The won hand, open in front of its owner (x from the middle of the row), then shown to you. */
  | { at: 'won'; seat: number; x: number } | { at: 'show'; x: number; raise: number; width: number }
  | { at: 'loose' } | { at: 'air' } | { at: 'discard' };
interface Tile3 {
  type: number;
  place: Place;
  /** Moving to its place: from this pose, with this duration (t below 0 = still waiting). `over`: it stays in front of the table (your own hand). */
  move?: { from: Pose; t: number; dur: number; arc: number; over?: boolean; sound?: Sound };
  fly?: { from: Pose; t: number; tf: number; vy: number; to: Body; dirX: number; dirZ: number; hit: number };
  body?: Body;
  by?: number;
  tiltAxis?: THREE.Vector3;
  lift: number;
}
export type Sound = 'land' | 'hit' | 'draw' | 'place' | 'shuffle' | 'claim' | 'win' | 'dice' | 'count';
export type Step = 'round' | 'shuffle' | 'build' | 'dice' | 'deal' | 'draw' | 'discard' | 'claim' | 'expose' | 'winDraw' | 'winDiscard' | 'many';
export interface Info { wall: number; discards: number; running: boolean; caption: string; canThrow: boolean }
/** A script pauses for a number of seconds, or until something is true. */
type Script = Generator<number | (() => boolean), void, void>;
export interface SceneEvents { onInfo: (i: Info) => void; onSound: (kind: Sound, strength: number) => void; onCamera: (c: Partial<Settings>) => void; onSize: (text: string) => void }

export interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

export async function readModel(src: string | ArrayBuffer): Promise<Part[]> {
  const draco = new DRACOLoader();
  const loader = new GLTFLoader().setDRACOLoader(draco);
  try {
    const gltf = typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, '');
    gltf.scene.updateMatrixWorld(true);
    const parts: Part[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      // Blender exports compressed (integer) positions sometimes: plain numbers are needed to move and scale them.
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'normal']) {
        const a = m.geometry.getAttribute(name);
        if (!a) continue;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
        g.setAttribute(name, new THREE.BufferAttribute(f, 3));
      }
      if (m.geometry.index) g.setIndex(m.geometry.index.clone());
      g.applyMatrix4(m.matrixWorld);
      g.scale(CM, CM, CM);
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      parts.push({ geometry: g, material: mat });
    });
    if (!parts.length) throw new Error('there is no mesh in this file');
    return parts;
  } finally {
    draco.dispose();
  }
}

const boxOf = (parts: Part[]) => {
  const b = new THREE.Box3();
  for (const p of parts) { p.geometry.computeBoundingBox(); b.union(p.geometry.boundingBox!); }
  return b;
};

export class TableScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private handScene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 1, 1000);
  private sun = new THREE.DirectionalLight('#fff4e2', 2);
  private handSun = new THREE.DirectionalLight('#ffffff', 1.4);
  private handFill = new THREE.AmbientLight('#ffffff', 1);
  private env: THREE.Texture;
  private tableGroup = new THREE.Group();
  private tableMats: Array<{ mat: THREE.MeshStandardMaterial; felt: boolean; color: THREE.Color }> = [];
  private tileParts: Array<{ mat: THREE.MeshStandardMaterial; front: boolean; color: THREE.Color }> = [];
  private sets: Array<{ meshes: THREE.InstancedMesh[]; face: THREE.InstancedMesh; cell: THREE.InstancedBufferAttribute }> = [];
  private marks: THREE.InstancedMesh;
  private faceMat: THREE.MeshStandardMaterial;
  private faceUniform = { value: new THREE.Vector2(1, 1) };
  private atlas: Atlas | null = null;
  /** Tile size in cm as modelled: width, height, thickness; and the flat part of its face. */
  private size = { w: 2.5, h: 3.6, t: 1.8, fw: 1.9, fh: 3 };
  private tiles: Tile3[] = [];
  private wall: Tile3[] = [];
  private hands: Tile3[][] = [[], [], [], []];
  /** Exposed sets of each seat. */
  private melds: Tile3[][][] = [[], [], [], []];
  private discards: Tile3[] = [];
  private wallStacks = 0;
  private hover = -1;
  private bag: number[] = [];
  private check: SetCheck = () => -1;
  /** loose = shuffled on the table, walls = built, broken = the dice chose where to start, play = dealt, won = a hand is open. */
  private phase: 'none' | 'loose' | 'walls' | 'broken' | 'play' | 'won' = 'none';
  private script: Script | null = null;
  private wait: number | (() => boolean) = 0;
  private stopping = false;
  private caption = '';
  /** Seconds the shuffle still goes on, and how long it has been going. */
  private wash = 0;
  private washT = 0;
  private feltHalf = 35;
  /** The stack (counted clockwise from your right end) that is dealt first, and the gap the break leaves next to it. */
  private breakAt = 0;
  private dice: Array<{ mesh: THREE.Group; die: Die; move?: { from: Pose; to: Pose; t: number; dur: number } }> = [];
  private rolling = false;
  /** How the eight hands move in this shuffle: different every time. */
  private washers: Array<{ phase: number; dir: number; pace: number; x: number; z: number; circle: number; drift: number }> = [];
  private raf = 0;
  private last = 0;
  private dirty = true;
  private dead = false;
  private lastInfo = '';
  private ro: ResizeObserver;
  private unlisten: Array<() => void> = [];
  private hitClock = 0;

  constructor(private host: HTMLElement, private s: Settings, private ev: SceneEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    const el = this.renderer.domElement;
    el.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
    el.setAttribute('aria-label', '3D table. Click a tile of your hand to throw it, drag to turn the camera, scroll to zoom, right drag to move.');
    host.appendChild(el);

    const pm = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pm.fromScene(room, 0.04).texture;
    room.dispose();
    pm.dispose();
    this.scene.environment = this.env;
    this.handScene.environment = this.env;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 10, far: 260 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target, this.tableGroup);
    this.handScene.add(this.handSun, this.handSun.target, this.handFill);

    this.faceMat = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.4 });
    // Every tile shows its own cell of the picture that holds all faces.
    this.faceMat.onBeforeCompile = (sh) => {
      sh.uniforms.cellSize = this.faceUniform;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 cell;\nuniform vec2 cellSize;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = (cell + uv) * cellSize;\n#endif');
    };
    this.dice = [0, 1, 2].map(() => { const mesh = dieMesh(); mesh.visible = false; this.scene.add(mesh); return { mesh, die: throwDice(1, 1, 0)[0] }; });
    this.marks = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false }), MAX);
    this.marks.frustumCulled = false;
    this.marks.count = 0;
    this.scene.add(this.marks);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.listen(el);
    this.resize();
    this.apply(s);
  }

  // ----- models -----

  /** Puts a table model in place: centered, with its playing surface at height 0. */
  setTable(parts: Part[]): void {
    this.tableGroup.clear();
    this.tableMats = [];
    const box = boxOf(parts);
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const group = new THREE.Group();
    for (const p of parts) group.add(new THREE.Mesh(p.geometry, p.material));
    group.updateMatrixWorld(true);
    // The playing surface is whatever is on top in the middle of the table.
    const hit = new THREE.Raycaster(new THREE.Vector3(cx + 0.123, box.max.y + 10, cz + 0.077), new THREE.Vector3(0, -1, 0)).intersectObject(group)[0];
    const top = hit ? hit.point.y : box.max.y;
    const feltMat = hit ? (hit.object as THREE.Mesh).material : null;
    if (hit) { const f = new THREE.Box3().setFromObject(hit.object).getSize(new THREE.Vector3()); this.feltHalf = Math.min(f.x, f.z) / 2; }
    for (const p of parts) {
      p.geometry.translate(-cx, -top, -cz);
      const mesh = new THREE.Mesh(p.geometry, p.material);
      mesh.receiveShadow = true;
      mesh.castShadow = p.material !== feltMat;
      this.tableGroup.add(mesh);
      if (!this.tableMats.some((m) => m.mat === p.material)) this.tableMats.push({ mat: p.material, felt: p.material === feltMat, color: p.material.color.clone() });
    }
    this.apply(this.s);
  }

  setTile(parts: Part[]): void {
    const box = boxOf(parts);
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    for (const p of parts) p.geometry.translate(-c.x, -c.y, -c.z);
    const T = size.z;
    // The flat part of the front: the triangles facing straight forward at the very front.
    const flat = new THREE.Box2();
    let front: Part | null = null;
    const v = new THREE.Vector3();
    for (const p of parts) {
      const pos = p.geometry.getAttribute('position'), idx = p.geometry.index, count = idx ? idx.count : pos.count;
      for (let i = 0; i < count; i += 3) {
        const tri = [0, 1, 2].map((k) => v.fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).clone());
        if (tri.every((q) => q.z > T / 2 - 0.004)) { front = p; tri.forEach((q) => flat.expandByPoint(new THREE.Vector2(q.x, q.y))); }
      }
    }
    const fs = flat.isEmpty() ? new THREE.Vector2(size.x * 0.8, size.y * 0.85) : flat.getSize(new THREE.Vector2());
    this.size = { w: size.x, h: size.y, t: T, fw: fs.x, fh: fs.y };
    for (const set of this.sets) for (const m of [...set.meshes, set.face]) { m.removeFromParent(); m.dispose(); }
    this.tileParts = parts.map((p) => {
      p.material.transparent = false; // 96% opaque in the model: see-through tiles would need sorting and show nothing
      p.material.depthWrite = true; // the loader turns this off for see-through materials
      p.material.opacity = 1;
      p.material.side = THREE.FrontSide;
      return { mat: p.material, front: p === front, color: p.material.color.clone() };
    });
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.translate(0, 0, T / 2 + 0.004);
    this.sets = [this.scene, this.handScene].map((sc, i) => {
      const meshes = parts.map((p) => new THREE.InstancedMesh(p.geometry, p.material, MAX));
      const g = plane.clone();
      const cell = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
      g.setAttribute('cell', cell);
      const face = new THREE.InstancedMesh(g, this.faceMat, MAX);
      face.renderOrder = 2;
      for (const m of [...meshes, face]) { m.frustumCulled = false; m.count = 0; m.castShadow = i === 0 && m !== face; m.receiveShadow = i === 0; sc.add(m); }
      return { meshes, face, cell };
    });
    this.marks.geometry.dispose();
    this.ev.onSize(`${(size.x * 10).toFixed(0)} × ${(size.y * 10).toFixed(0)} × ${(T * 10).toFixed(0)} mm`);
    this.apply(this.s);
  }

  get faceAspect(): number { return this.size.fh / this.size.fw; }

  setAtlas(a: Atlas): void {
    this.atlas = a;
    this.faceMat.map?.dispose();
    const tex = new THREE.CanvasTexture(a.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.faceMat.map = tex;
    this.faceMat.needsUpdate = true;
    this.faceUniform.value.set(1 / a.cols, 1 / a.rows);
    this.wake();
  }

  // ----- settings -----

  apply(s: Settings): void {
    this.s = s;
    const shine = (v: number) => Math.min(1, Math.max(0.02, 1 - v / 100));
    this.sun.intensity = s.lightPower;
    const a = (s.lightTurn * Math.PI) / 180, e = (s.lightHeight * Math.PI) / 180;
    this.sun.position.set(Math.sin(a) * Math.cos(e) * 120, Math.sin(e) * 120, -Math.cos(a) * Math.cos(e) * 120);
    this.sun.castShadow = s.shadows;
    this.sun.shadow.intensity = Math.min(1, s.shadowDark);
    this.sun.shadow.radius = s.shadowSoft;
    this.scene.environmentIntensity = s.roomLight;
    this.handScene.environmentIntensity = 0.45 * s.handLight;
    this.handSun.intensity = 1.5 * s.handLight;
    this.handFill.intensity = 0.9 * s.handLight;
    this.renderer.toneMappingExposure = s.exposure;
    this.scene.background = new THREE.Color(s.colRoom || '#13211b');
    for (const m of this.tableMats) {
      m.mat.color.copy(m.color);
      const own = m.felt ? s.colFelt : s.colEdge;
      if (own) m.mat.color.set(own);
      m.mat.roughness = shine(m.felt ? s.tableShine : s.tableShine + 25);
    }
    for (const p of this.tileParts) {
      p.mat.color.copy(p.color);
      const own = p.front ? s.colFront : s.colBack;
      if (own) p.mat.color.set(own);
      p.mat.roughness = shine(s.tileShine);
    }
    this.faceMat.roughness = shine(s.tileShine);
    const k = this.k, w = (this.size.w * k) / 2 + s.markWidth, h = (this.size.h * k) / 2 + s.markWidth, r = 0.35 * k + s.markWidth;
    const sh = new THREE.Shape();
    sh.moveTo(-w + r, -h).lineTo(w - r, -h).absarc(w - r, -h + r, r, -Math.PI / 2, 0).lineTo(w, h - r).absarc(w - r, h - r, r, 0, Math.PI / 2).lineTo(-w + r, h).absarc(-w + r, h - r, r, Math.PI / 2, Math.PI).lineTo(-w, -h + r).absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
    this.marks.geometry.dispose();
    this.marks.geometry = new THREE.ShapeGeometry(sh, 6);
    this.wake();
  }

  // ----- the deal -----

  private get k(): number { return Math.max(0.01, this.s.tileSize / 100); }
  private get rules(): SlideRules {
    const k = this.k;
    return {
      hw: (this.size.w * k) / 2, hd: (this.size.h * k) / 2, thick: this.size.t * k,
      room: Math.max(this.size.h * k, this.s.wallDist - (this.size.h * k) / 2 - 0.3),
      grip: Math.max(0.01, this.s.tableGrip), gravity: GRAVITY, bounce: Math.min(0.95, this.s.bounce), nudge: this.s.nudge / 100, hitBounce: this.s.hitBounce, scrape: this.s.scrape,
    };
  }

  setDeck(types: number[], check: SetCheck): void {
    this.bag = types.slice(0, MAX);
    this.check = check;
    this.halt();
    this.tiles = [];
    this.dealNow();
  }

  /** Ends whatever is playing at once. */
  private halt(): void { this.script = null; this.wait = 0; this.wash = 0; this.stopping = false; this.caption = ''; }

  /** The whole deck in walls, without showing how. */
  private wallsNow(): void {
    const order = [...this.bag];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    this.clearSeats();
    this.wallStacks = Math.ceil(order.length / 2);
    this.wall = order.map((type, slot) => ({ type, place: { at: 'wall', slot }, lift: 0 }));
    this.tiles = [...this.wall];
    this.breakAt = 0;
    this.phase = 'walls';
    this.hideDice();
  }
  private hideDice(): void { this.rolling = false; for (const d of this.dice) { d.mesh.visible = false; d.move = undefined; } }

  /**
   * The break, by the usual Hong Kong rule: count the players from the dealer (you = 1) in turn order up to the total of the three dice;
   * then count that many stacks from the right end of that player's wall. The deal starts at the next stack and goes on clockwise.
   */
  private breakFor(total: number): { seat: number; first: number } {
    const seat = (total - 1) % 4, side = (4 - seat) % 4;
    const base = Math.floor(this.wallStacks / 4), extra = this.wallStacks % 4;
    let first = 0;
    for (let q = 0; q < side; q++) first += base + (q < extra ? 1 : 0);
    return { seat, first };
  }
  /** Numbers the tiles of the wall from the break on; none of them moves. */
  private breakWall(total: number): void {
    const stacks = Math.max(1, this.wallStacks), at = (this.breakFor(total).first + total) % stacks;
    for (const t of this.wall) {
      const pl = t.place as { at: 'wall'; slot: number };
      const stack = (Math.floor(pl.slot / 2) + this.breakAt) % stacks;
      t.place = { at: 'wall', slot: ((stack - at + stacks) % stacks) * 2 + (pl.slot % 2) };
    }
    this.breakAt = at;
    this.wall.sort((a, b) => (a.place as { slot: number }).slot - (b.place as { slot: number }).slot);
    this.phase = 'broken';
  }
  private clearSeats(): void {
    this.hands = [[], [], [], []];
    this.melds = [[], [], [], []];
    this.discards = [];
    this.hover = -1;
  }

  /** A dealt table without showing the deal, with the exposed sets and discards the settings ask for. */
  dealNow(): void {
    this.wallsNow();
    this.breakWall(3 + [0, 0, 0].reduce((n) => n + Math.floor(Math.random() * 6), 0));
    this.arrange();
    for (let i = 0; i < 13; i++) for (let seat = 0; seat < 4; seat++) { const t = this.wall.shift(); if (t) this.toHand(t, seat); }
    this.phase = 'play';
    for (let r = 0; r < Math.min(4, Math.round(this.s.exposed)); r++) for (let seat = 0; seat < 4; seat++) {
      const set = this.findOwnSet(seat);
      if (!set) continue;
      this.hands[seat] = this.hands[seat].filter((t) => !set.includes(t));
      this.melds[seat].push(set);
      set.forEach((t) => { t.place = { at: 'set', seat }; });
    }
    this.sortHand();
    // Discards already on the table are thrown for real, only without showing it.
    const n = Math.min(Math.round(this.s.discards), Math.max(0, this.wall.length - 1));
    for (let i = 0; i < n; i++) {
      const t = this.wall.shift()!, seat = i % 4;
      this.aim(t, seat, { p: this.seatPoint(seat, 0, 5, this.s.handDist), q: FLAT.clone() });
      this.touchDown(t, false);
      const bodies = this.discards.map((d) => d.body!);
      for (let q = 0; q < 900 && step(bodies, this.rules, 1 / 240); q++);
    }
    const mine = this.wall.shift();
    if (mine) this.toHand(mine, 0);
    this.wake();
  }

  /**
   * While the walls are still face down: trades tiles so that your hand will be worth looking at (two sets, a pair and two sets that
   * miss one tile). Everything else stays as shuffled.
   */
  private arrange(): void {
    // Your tiles: one block of four in each of the first three rounds, then the first single one.
    const mine = this.dealOrder().filter((d) => d.seat === 0).slice(0, 12).map((d) => this.wall[d.i]).filter(Boolean);
    if (mine.length < 12) return;
    const want: number[] = [];
    const pool = this.countOf(this.wall);
    const take = (t: number) => { pool.set(t, pool.get(t)! - 1); want.push(t); };
    const kinds = [...pool.keys()];
    const pick = () => kinds[Math.floor(Math.random() * kinds.length)];
    for (let set = 0; set < 4; set++) {
      for (let tries = 0; tries < 4000; tries++) {
        const t = [pick(), pick(), pick()];
        if (this.check(t[0], t[1], t[2]) < 1 || t.some((x) => (pool.get(x) ?? 0) < t.filter((y) => y === x).length)) continue;
        t.slice(0, set < 2 ? 3 : 2).forEach(take);
        break;
      }
    }
    const pair = kinds.filter((t) => (pool.get(t) ?? 0) >= 2);
    if (pair.length) { const t = pair[Math.floor(Math.random() * pair.length)]; take(t); take(t); }
    this.give(mine, want.slice(0, 12), this.wall);
  }

  /** The order tiles leave the wall in: four at a time three times around, one each, and one more for you, the dealer. */
  private dealOrder(): Array<{ i: number; seat: number; block: number }> {
    const out: Array<{ i: number; seat: number; block: number }> = [];
    let block = 0;
    for (let r = 0; r < 4; r++) for (let seat = 0; seat < 4; seat++, block++) for (let q = 0; q < (r < 3 ? 4 : 1); q++) out.push({ i: out.length, seat, block });
    out.push({ i: out.length, seat: 0, block });
    return out;
  }

  private toHand(t: Tile3, seat: number): void { t.place = { at: 'hand', seat }; t.body = undefined; t.fly = undefined; this.hands[seat].push(t); }
  private sortHand(): void { this.hands[0].sort((a, b) => a.type - b.type); }

  // ----- hidden tiles that fit the scene -----

  private countOf(list: Tile3[]): Map<number, number> {
    const m = new Map<number, number>();
    for (const t of list) m.set(t.type, (m.get(t.type) ?? 0) + 1);
    return m;
  }
  /** Tiles nobody can see: the wall and the other three hands. */
  private hidden(): Tile3[] { return [...this.wall, ...this.hands[1], ...this.hands[2], ...this.hands[3]]; }
  /** Makes `holders` hold the wanted tiles by trading faces with other hidden tiles, so the deck stays exactly the same. */
  private give(holders: Tile3[], want: number[], from: Tile3[]): boolean {
    const free = [...holders], missing: number[] = [];
    for (const w of want) { const i = free.findIndex((t) => t.type === w); if (i >= 0) free.splice(i, 1); else missing.push(w); }
    for (const w of missing) {
      const other = from.find((t) => t.type === w && !holders.includes(t)), own = free.pop();
      if (!other || !own) return false;
      [own.type, other.type] = [other.type, own.type];
    }
    return true;
  }

  private findOwnSet(seat: number): Tile3[] | null {
    const hand = this.hands[seat];
    const has = splitHand(hand.map((t) => t.type), this.check, 1).sets[0];
    if (has) return has.map((i) => hand[i]);
    if (seat === 0) return null;
    const same = [...this.countOf([...this.wall, ...hand])].find(([, n]) => n >= 3);
    if (!same || !this.give(hand, [same[0], same[0], same[0]], this.wall)) return null;
    return hand.filter((t) => t.type === same[0]).slice(0, 3);
  }

  /** The tile a seat throws when nobody chose one: something that fits nothing, for you; any tile for the others. */
  private spare(seat: number): number {
    const hand = this.hands[seat];
    if (seat !== 0) return Math.floor(Math.random() * hand.length);
    const types = hand.map((t) => t.type), { rest } = splitHand(types, this.check, 4);
    const lonely = (i: number) => rest.reduce((n, j) => n + (j === i ? 0 : types[j] === types[i] ? 3 : 0), 0);
    return rest.length ? rest.reduce((a, b) => (lonely(b) <= lonely(a) ? b : a)) : hand.length - 1;
  }

  // ----- where everything goes -----

  private seatQuat(seat: number): THREE.Quaternion { return new THREE.Quaternion().setFromAxisAngle(UP, (seat * Math.PI) / 2); }
  private seatPoint(seat: number, x: number, y: number, z: number): THREE.Vector3 { return new THREE.Vector3(x, y, z).applyQuaternion(this.seatQuat(seat)); }

  /** Which side of the wall a slot is on, how far along, and whether it is the upper tile. */
  private slotAt(slot: number): { seat: number; i: number; len: number; top: boolean } {
    const stack = (Math.floor(slot / 2) + this.breakAt) % Math.max(1, this.wallStacks);
    const base = Math.floor(this.wallStacks / 4), extra = this.wallStacks % 4;
    let side = 0, i = stack, len = base + (0 < extra ? 1 : 0);
    while (i >= len && side < 3) { i -= len; side++; len = base + (side < extra ? 1 : 0); }
    return { seat: (4 - side) % 4, i, len, top: slot % 2 === 0 }; // the wall is taken clockwise, each side from that player's right
  }

  private homeOf(t: Tile3): Pose {
    const k = this.k, W = this.size.w * k, H = this.size.h * k, T = this.size.t * k, s = this.s;
    const pl = t.place;
    if (pl.at === 'wall') {
      const { seat, i, len, top } = this.slotAt(pl.slot);
      // Each side is shifted a little so its end closes the corner, like a real wall.
      let x = ((len - 1) / 2 - i) * (W + s.wallGap) - H / 2;
      // Once broken, the end of the wall stands a little apart from where the deal starts.
      if (this.phase !== 'walls' && this.phase !== 'loose' && this.phase !== 'none') { const at = this.slotAt(0); if (at.seat === seat && i < at.i) x += s.breakGap; }
      return { p: this.seatPoint(seat, x, T * (top && !pl.low ? 1.5 : 0.5), s.wallDist + (pl.low ? H + 0.4 : 0)), q: this.seatQuat(seat).multiply(FACE_DOWN) };
    }
    if (pl.at === 'hand' && pl.seat === 0) return this.handPose(this.hands[0].indexOf(t), t.lift);
    if (pl.at === 'hand' || pl.at === 'set') {
      const sets = this.melds[pl.seat], tiles = sets.reduce((n, g) => n + g.length, 0);
      // The row keeps its place while tiles come and go: it is laid out for a full hand.
      const full = pl.seat === 0 ? 0 : 13 - sets.length * 3;
      const setsW = tiles * W + Math.max(0, sets.length - 1) * 0.6, all = full * W + (full && tiles ? W + 1.2 : 0) + setsW;
      if (pl.at === 'hand') {
        const hand = this.hands[pl.seat], i = hand.indexOf(t), drawn = hand.length % 3 === 2 && i === hand.length - 1 && i >= full;
        return { p: this.seatPoint(pl.seat, -all / 2 + (i + 0.5) * W + (drawn ? 0.6 : 0), H / 2, s.handDist), q: this.seatQuat(pl.seat) };
      }
      const g = sets.findIndex((x) => x.includes(t));
      const i = sets.slice(0, g).reduce((n, x) => n + x.length, 0) + sets[g].indexOf(t);
      return { p: this.seatPoint(pl.seat, all / 2 - setsW + (i + 0.5) * W + g * 0.6, T / 2, s.handDist), q: this.seatQuat(pl.seat).multiply(FLAT) };
    }
    if (pl.at === 'won') return { p: this.seatPoint(pl.seat, pl.x, T / 2, s.handDist), q: this.seatQuat(pl.seat).multiply(FLAT) };
    if (pl.at === 'show') {
      const tan = Math.tan((this.camera.fov * Math.PI) / 360), d = pl.width / (Math.max(0.05, s.showSize / 100) * 2 * tan * this.camera.aspect);
      return { p: new THREE.Vector3(pl.x, 0.1 * d * tan + pl.raise, -d).applyMatrix4(this.camera.matrixWorld), q: this.camera.quaternion.clone() };
    }
    const b = t.body!;
    const q = new THREE.Quaternion().setFromAxisAngle(UP, b.a).multiply(pl.at === 'loose' ? FACE_DOWN : FLAT);
    if (b.h > 0 && t.tiltAxis) q.premultiply(new THREE.Quaternion().setFromAxisAngle(t.tiltAxis, Math.asin(Math.min(0.5, (b.h / (H / 2)) * 0.8))));
    return { p: new THREE.Vector3(b.x, T / 2 + b.h, b.z), q };
  }

  /** Your hand hangs in front of the camera, so it always looks flat and sits at the bottom. */
  private handFrame() {
    const s = this.s, k = this.k, W = this.size.w * k, H = this.size.h * k;
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const pitch = W + s.handGap, full = pitch * 14 + W * 0.5;
    // Far enough away that a full hand takes its share of the width, and never more than 40% of the height.
    const d = Math.max(full / (Math.max(0.05, s.handWidth / 100) * 2 * tan * this.camera.aspect), H / (0.4 * 2 * tan));
    return { d, tan, W, H, pitch, y: -d * tan + (s.handBottom / 100) * 2 * d * tan + H / 2 };
  }
  private handX(i: number, n: number, f: { pitch: number; W: number }): number {
    const drawn = n % 3 === 2; // the tile just drawn stands a little apart
    const len = n * f.pitch + (drawn ? f.W * 0.5 : 0);
    return -len / 2 + (i + 0.5) * f.pitch + (drawn && i === n - 1 ? f.W * 0.5 : 0);
  }
  private handPose(i: number, lift: number): Pose {
    const f = this.handFrame();
    const p = new THREE.Vector3(this.handX(i, this.hands[0].length, f), f.y + lift * this.s.handLift, -f.d);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (this.s.handTilt * Math.PI) / 180);
    return { p: p.applyMatrix4(this.camera.matrixWorld), q: q.premultiply(this.camera.quaternion) };
  }

  private poseOf(t: Tile3): Pose {
    if (t.fly) return this.flyPose(t.fly);
    const home = this.homeOf(t);
    const m = t.move;
    if (!m) return home;
    const u = ease(m.t / Math.max(0.001, m.dur));
    return { p: m.from.p.clone().lerp(home.p, u).add(new THREE.Vector3(0, Math.sin(Math.PI * u) * m.arc, 0)), q: m.from.q.clone().slerp(home.q, u) };
  }

  /** Changes who holds what; every tile that has to make room glides there instead of jumping. */
  private relayout(change: () => void, dur = 0.22): void {
    const list = [...this.hands.flat(), ...this.melds.flat(2)];
    const was = new Map(list.map((t) => [t, this.poseOf(t)]));
    const mine = new Set(this.hands[0]);
    change();
    for (const [t, from] of was) {
      if (t.fly || t.move || (t.place.at !== 'hand' && t.place.at !== 'set')) continue;
      const home = this.homeOf(t);
      if (home.p.distanceTo(from.p) > 0.02) t.move = { from, t: 0, dur, arc: 0, over: mine.has(t) && t.place.at === 'hand' };
    }
  }
  private go(t: Tile3, place: () => void, dur: number, arc: number, delay = 0, sound?: Sound): void {
    const from = this.poseOf(t);
    this.relayout(place);
    t.move = { from, t: -delay, dur: Math.max(0.01, dur), arc, sound };
  }
  private settled = (): boolean => !this.tiles.some((t) => t.fly || t.move || (t.body?.awake && t.place.at === 'discard'));

  // ----- the steps -----

  /** Your click on a tile of your hand. */
  throwMine(i: number): void {
    if (this.script || this.phase !== 'play' || this.hands[0].length % 3 !== 2 || !this.hands[0][i]) return;
    this.play(this.s.othersPlay ? this.aroundTheTable(i) : this.justMine(i));
  }
  private *justMine(i: number): Script { yield* this.discard(0, i); if (this.hands[0].length % 3 === 1) yield* this.draw(0); }
  private *aroundTheTable(i: number): Script {
    yield* this.discard(0, i);
    for (let seat = 1; seat < 4; seat++) { yield this.s.turnGap; if (!(yield* this.turnOf(seat))) return; }
    yield this.s.turnGap;
    yield* this.draw(0);
  }
  private *turnOf(seat: number): Generator<number | (() => boolean), boolean, void> {
    if (this.hands[seat].length % 3 === 1) { if (!this.wall.length) return false; yield* this.draw(seat); yield this.s.turnGap * 0.5; }
    yield* this.discard(seat);
    return true;
  }

  private play(sc: Script): void { this.stopping = false; this.script = sc; this.wait = 0; this.wake(); }

  /** Plays one step for a seat. Whatever has to come before it (a dealt table, a drawn tile) is put in place first. */
  run(what: Step, seat: number): void {
    if (this.script || !this.tiles.length) return;
    if (what === 'shuffle') this.play(this.shuffle());
    else if (what === 'build') this.play(this.build());
    else if (what === 'dice') this.play(this.rollDice());
    else if (what === 'deal') this.play(this.deal());
    else if (what === 'round') this.play(this.round());
    else {
      if (this.phase !== 'play' || this.wall.length < 14 || this.melds[seat].length >= 4) this.dealNow();
      if (what === 'many') this.play(this.many(10));
      else if (what === 'draw') this.play(this.drawStep(seat));
      else if (what === 'discard') this.play(this.discardStep(seat));
      else if (what === 'claim') this.play(this.claimStep(seat));
      else if (what === 'expose') this.play(this.exposeStep(seat));
      else this.play(this.win(seat, what === 'winDraw' ? null : this.discarderFor(seat)));
    }
  }
  /** Stops the round after the step that is playing now. */
  stop(): void { this.stopping = true; this.wake(); }

  private *shuffle(): Script {
    const s = this.s;
    this.caption = 'Shuffling';
    const from = new Map(this.tiles.map((t) => [t, this.poseOf(t)]));
    // Everything is pushed to the middle, face down, on a loose grid.
    const n = this.tiles.length, cols = Math.ceil(Math.sqrt(n * 1.35)), k = this.k, px = this.size.w * k * 1.35, pz = this.size.h * k * 1.25;
    this.clearSeats();
    this.hideDice();
    this.wall = [];
    this.breakAt = 0;
    this.phase = 'loose';
    const spots = this.tiles.map((_t, i) => i).sort(() => Math.random() - 0.5);
    this.tiles.forEach((t, i) => {
      const c = spots[i] % cols, r = Math.floor(spots[i] / cols), rows = Math.ceil(n / cols);
      t.place = { at: 'loose' };
      t.fly = undefined; t.by = undefined; t.lift = 0; t.tiltAxis = undefined;
      t.body = { x: (c - (cols - 1) / 2) * px + (Math.random() - 0.5), z: (r - (rows - 1) / 2) * pz + (Math.random() - 0.5), a: (Math.random() - 0.5) * 0.9, vx: 0, vz: 0, w: 0, h: 0, vh: 0, thrown: true, awake: false, t: 0 };
      t.move = { from: from.get(t)!, t: -Math.random() * 0.25, dur: Math.max(0.01, s.gatherTime), arc: 4 };
    });
    yield this.settled;
    this.ev.onSound('shuffle', 1);
    this.newWashers();
    this.washT = 0;
    this.wash = Math.max(0.01, s.shuffleTime);
    yield () => this.wash <= 0;
    yield 0.45;
    this.caption = '';
  }

  private *build(): Script {
    if (this.phase !== 'loose') { this.scatter(); yield 0.25; }
    const s = this.s;
    this.caption = 'Building the walls';
    this.wallStacks = Math.ceil(this.tiles.length / 2);
    // Everyone takes the tiles nearest to their own side: a first row, a second row in front of it, and then the second row goes on top.
    const slots = this.tiles.map((_t, slot) => ({ slot, ...this.slotAt(slot) })).sort((a, b) => Number(a.top) - Number(b.top) || b.i - a.i || a.seat - b.seat);
    const free = new Set(this.tiles), longest = Math.max(...slots.map((q) => q.len)), gap = Math.max(0, s.buildTime) / Math.max(1, longest * 2);
    const from = new Map(this.tiles.map((t) => [t, this.poseOf(t)]));
    const order: Tile3[] = [];
    for (const q of slots) {
      const probe: Tile3 = { type: 0, place: { at: 'wall', slot: q.slot, low: q.top }, lift: 0 };
      const home = this.homeOf(probe).p;
      let best: Tile3 | null = null, bd = Infinity;
      for (const t of free) { const d = home.distanceToSquared(from.get(t)!.p); if (d < bd) { bd = d; best = t; } }
      const t = best!;
      free.delete(t);
      t.place = probe.place;
      t.body = undefined;
      const nth = q.len - 1 - q.i + (q.top ? longest : 0);
      t.move = { from: from.get(t)!, t: -nth * gap, dur: 0.38, arc: 1.6, sound: q.seat === 0 ? 'place' : undefined };
      order[q.slot] = t;
    }
    this.wall = order;
    yield this.settled;
    yield 0.12;
    const tops = this.wall.filter((t) => t.place.at === 'wall' && t.place.low);
    for (const t of tops) {
      const at = this.poseOf(t), pl = t.place as { at: 'wall'; slot: number };
      t.place = { at: 'wall', slot: pl.slot };
      t.move = { from: at, t: -this.slotAt(pl.slot).seat * 0.16, dur: Math.max(0.01, s.liftTime), arc: 3.2 };
    }
    yield this.settled;
    this.ev.onSound('place', 1);
    this.phase = 'walls';
    this.caption = '';
    yield 0.35;
  }
  /** Loose tiles without the shuffle, for building the walls on their own. */
  private scatter(): void {
    const sh = this.shuffle();
    sh.next();
    this.tiles.forEach((t) => { t.move = undefined; t.body!.awake = true; });
    this.wash = 0;
    this.newWashers();
    const bodies = this.tiles.map((t) => t.body!), r = { ...this.rules, room: this.feltHalf - 2, nudge: 1 };
    for (let i = 0; i < 40; i++) { this.push(bodies, 1 / 60, i / 60); for (let q = 0; q < 3; q++) step(bodies, r, 1 / 180); }
    bodies.forEach((b) => { b.awake = false; });
  }

  /** Three dice are thrown for real; what they show decides where the wall breaks. */
  private *rollDice(): Script {
    if (this.phase !== 'walls') { this.wallsNow(); yield 0.3; }
    this.caption = 'Rolling the dice';
    const size = this.dieSize;
    const thrown = throwDice(3, size, Math.max(5, this.s.diceForce));
    this.dice.forEach((d, i) => { d.die = thrown[i]; d.move = undefined; d.mesh.visible = true; });
    this.rolling = true;
    this.ev.onSound('dice', 1);
    yield () => !this.rolling;
    const total = this.dice.reduce((n, d) => n + topFace(d.die.q).value, 0);
    for (const d of this.dice) d.move = { from: { p: d.die.p.clone(), q: d.die.q.clone() }, to: { p: d.die.p.clone().setY(size / 2), q: flatten(d.die.q) }, t: 0, dur: 0.12 };
    const { seat, first } = this.breakFor(total);
    this.caption = `Rolled ${total}: ${seat === 0 ? 'your' : `${SEATS[seat]}’s`} wall`;
    yield Math.max(0, this.s.dicePause);
    // The stacks are counted off one by one, from the right end of that wall.
    this.caption = `${total} stacks from the right`;
    for (const t of this.wall) {
      const nth = (Math.floor((t.place as { slot: number }).slot / 2) - first + this.wallStacks) % this.wallStacks;
      if (nth < total) t.move = { from: this.poseOf(t), t: -nth * this.s.countTime, dur: 0.24, arc: 1.3, sound: (t.place as { slot: number }).slot % 2 ? 'count' : undefined };
    }
    yield this.settled;
    const from = this.wall.map((t) => ({ t, pose: this.poseOf(t) }));
    this.breakWall(total);
    for (const { t, pose } of from) if (this.homeOf(t).p.distanceTo(pose.p) > 0.02) t.move = { from: pose, t: 0, dur: 0.3, arc: 0 };
    // The dice make room for the discards: they wait in the corner on your right.
    this.dice.forEach((d, i) => { const c = this.feltHalf - 3 - size / 2; d.move = { from: { p: d.die.p.clone().setY(size / 2), q: flatten(d.die.q) }, to: { p: new THREE.Vector3(c - (i === 1 ? size * 1.3 : 0), size / 2, c - (i === 2 ? size * 1.3 : 0)), q: flatten(d.die.q) }, t: 0, dur: 0.55 }; });
    yield this.settled;
    yield 0.4;
    this.caption = '';
  }
  private get dieSize(): number { return Math.max(0.2, this.s.diceSize); }

  private *deal(): Script {
    if (this.phase !== 'broken') yield* this.rollDice();
    this.caption = 'Dealing';
    this.arrange();
    const plan = this.dealOrder(), wall = [...this.wall];
    let last = -1;
    for (const d of plan) {
      const t = wall[d.i];
      if (!t) break;
      if (d.block !== last) { if (last >= 0) yield Math.max(0, this.s.dealGap); last = d.block; this.ev.onSound('draw', 0.5); }
      this.wall.shift();
      this.go(t, () => this.toHand(t, d.seat), this.s.drawTime, 6, (d.i % 4) * 0.04);
    }
    yield this.settled;
    this.phase = 'play';
    yield 0.15;
    this.relayout(() => this.sortHand(), 0.45);
    this.caption = '';
    yield this.settled;
  }

  private *draw(seat: number, fromEnd = false): Script {
    // An extra tile comes from the other end of the wall, the upper one of the last stack first.
    const n = this.wall.length, last = this.wall[n - 1];
    const at = fromEnd && n > 1 ? (last.place.at === 'wall' && last.place.slot % 2 === 1 && this.wall[n - 2].place.at === 'wall' && (this.wall[n - 2].place as { slot: number }).slot === last.place.slot - 1 ? n - 2 : n - 1) : 0;
    const t = this.wall.splice(at, 1)[0];
    if (!t) return;
    this.caption = seat === 0 ? 'You draw' : `${SEATS[seat]} draws`;
    this.ev.onSound('draw', 0.6);
    this.go(t, () => { if (seat === 0) this.sortHand(); this.toHand(t, seat); }, this.s.drawTime, 5);
    yield () => !t.move;
    this.caption = '';
  }
  private *discard(seat: number, i = this.spare(seat)): Script {
    this.caption = seat === 0 ? 'You discard' : `${SEATS[seat]} discards`;
    this.throwTile(seat, i);
    const t = this.discards[this.discards.length - 1];
    yield () => !t.fly;
    yield 0.25;
    this.caption = '';
  }
  private *drawStep(seat: number): Script {
    if (this.hands[seat].length % 3 === 2) { yield* this.discard(seat); yield this.s.turnGap; }
    yield* this.draw(seat);
  }
  private *discardStep(seat: number): Script {
    if (this.hands[seat].length % 3 === 1) { yield* this.draw(seat); yield this.s.turnGap * 0.5; }
    yield* this.discard(seat);
    if (seat === 0) { yield this.s.turnGap; yield* this.draw(0); }
  }
  private *many(n: number): Script {
    for (let i = 0; i < n && this.wall.length; i++) {
      const seat = 1 + (i % 3);
      if (this.hands[seat].length % 3 === 1) { const t = this.wall.shift()!; this.go(t, () => this.toHand(t, seat), 0.1, 3); }
      this.throwTile(seat, this.spare(seat));
      yield 0.12;
    }
    yield this.settled;
  }

  /** Who discards for this seat to claim or win from: the player before it, but never you (your tiles are yours to pick). */
  private discarderFor(seat: number): number { const d = (seat + 3) % 4; return d === 0 ? (seat === 1 ? 2 : 3) : d; }

  private *claimStep(seat: number): Script {
    yield* this.claim(seat, this.discarderFor(seat));
    if (seat !== 0 && this.hands[seat].length % 3 === 2) { yield this.s.turnGap; yield* this.discard(seat); }
  }

  /** `by` discards a tile that `seat` can use, and `seat` takes it and exposes the set. */
  private *claim(seat: number, by: number): Script {
    if (this.hands[seat].length % 3 === 2) { yield* this.discard(seat); yield this.s.turnGap; }
    if (this.hands[by].length % 3 === 1) { yield* this.draw(by); yield this.s.turnGap * 0.5; }
    // Sets that share fewer than two properties can only be claimed from the player right before you.
    const least = (by + 1) % 4 === seat ? 0 : 2;
    const hand = this.hands[seat];
    let tile = -1, pair: Tile3[] = [], most = least - 1;
    if (seat === 0) {
      const free = this.countOf(this.hidden());
      // Sets you already hold stay whole when the loose tiles offer something.
      const loose = new Set(splitHand(hand.map((t) => t.type), this.check, 4).rest);
      for (let i = 0; i < hand.length; i++) for (let j = i + 1; j < hand.length; j++) for (const z of free.keys()) {
        const v = this.check(hand[i].type, hand[j].type, z);
        const worth = v + (loose.has(i) ? 4 : 0) + (loose.has(j) ? 4 : 0);
        if (v >= least && worth > most) { most = worth; tile = z; pair = [hand[i], hand[j]]; }
      }
      if (tile < 0 || !this.give(this.hands[by], [tile], this.hidden())) return;
    } else {
      // The first tile of the discarder (in random order) that two tiles out of the claimer's hand or the wall make a set with.
      const free = this.countOf(this.wall.concat(hand));
      const kinds = [...free.keys()].sort(() => Math.random() - 0.5);
      let types: number[] = [];
      for (const out of [...this.hands[by]].sort(() => Math.random() - 0.5)) {
        for (const a of kinds) for (const b of kinds) {
          if ((free.get(a) ?? 0) < (a === b ? 2 : 1)) continue;
          const v = this.check(out.type, a, b);
          if (v > most) { most = v; types = [a, b]; tile = out.type; }
        }
        if (types.length) break;
      }
      if (!types.length || !this.give(hand, types, this.wall)) return;
      const first = hand.find((t) => t.type === types[0])!;
      pair = [first, hand.find((t) => t !== first && t.type === types[1])!];
    }
    yield* this.discard(by, this.hands[by].findIndex((t) => t.type === tile));
    yield this.settled;
    yield Math.max(0, this.s.claimPause);
    const d = this.discards[this.discards.length - 1];
    this.caption = seat === 0 ? 'You claim it' : `${SEATS[seat]} claims it`;
    this.ev.onSound('claim', 1);
    this.discards.pop();
    yield* this.layDown(seat, [pair[0], d, pair[1]]);
    this.caption = '';
  }

  /** Puts three tiles down as an exposed set. */
  private *layDown(seat: number, set: Tile3[]): Script {
    const from = set.map((t) => this.poseOf(t)), was = set.map((t) => t.place.at);
    this.relayout(() => {
      this.hands[seat] = this.hands[seat].filter((t) => !set.includes(t));
      this.melds[seat].push(set);
      for (const t of set) { t.place = { at: 'set', seat }; t.body = undefined; t.fly = undefined; t.lift = 0; }
    }, 0.35);
    this.hover = -1;
    const dur = Math.max(0.01, this.s.claimTime);
    // The tiles from the hand open first; the claimed one slides in between them.
    set.forEach((t, i) => { t.move = { from: from[i], t: was[i] === 'hand' ? -i * 0.05 : -dur * 0.35, dur, arc: was[i] === 'hand' ? 2.5 : 5, sound: i === 1 ? 'place' : undefined }; });
    yield this.settled;
  }

  private *exposeStep(seat: number): Script {
    if (this.hands[seat].length % 3 === 1) { yield* this.draw(seat); yield this.s.turnGap * 0.5; }
    yield* this.expose(seat);
    if (seat !== 0 && this.hands[seat].length % 3 === 2) { yield this.s.turnGap; yield* this.discard(seat); }
  }
  private *expose(seat: number): Script {
    const set = this.findOwnSet(seat);
    if (!set) return;
    this.caption = seat === 0 ? 'You expose a set' : `${SEATS[seat]} exposes a set`;
    this.ev.onSound('claim', 0.7);
    yield* this.layDown(seat, set);
    this.caption = '';
  }

  /** A seat wins, by its own draw (`by` null) or on somebody's discard. The hand opens on the table and is then shown to you. */
  private *win(seat: number, by: number | null): Script {
    if (this.hands[seat].length % 3 === 2) { yield* this.discard(seat); yield this.s.turnGap; }
    if (by !== null && this.hands[by].length % 3 === 1) { yield* this.draw(by); yield this.s.turnGap * 0.5; }
    const hand = [...this.hands[seat]], pool = this.hidden().filter((t) => !hand.includes(t));
    const plan = planWin(hand.map((t) => t.type), 4 - this.melds[seat].length, this.check, this.countOf(pool));
    if (!plan) return;
    const need = plan.needed[plan.needed.length - 1];
    const swap = (own: Tile3, type: number) => { const o = pool.find((t) => t.type === type && t !== own)!; if (own.type !== type) [own.type, o.type] = [o.type, own.type]; return own; };
    const reserved: Tile3[] = [];
    // The winning tile lies on top of the wall, or in the discarder's hand.
    const source = by === null ? this.wall[0] : this.hands[by][0];
    if (!source || (by !== null && this.hands[by].length % 3 !== 2)) return;
    swap(source, need);
    pool.splice(pool.indexOf(source), 1);
    plan.extra.forEach((i, n) => { reserved[n] = swap(hand[i], plan.needed[n]); });
    if (by === null) yield* this.draw(seat); else { yield* this.discard(by, this.hands[by].indexOf(source)); yield this.settled; }
    yield Math.max(0, this.s.claimPause);
    this.caption = `${seat === 0 ? 'You win' : `${SEATS[seat]} wins`} ${by === null ? 'by self-draw' : `on ${SEATS[by]}’s discard`}`;
    this.ev.onSound('win', 1);
    if (by !== null) this.discards.splice(this.discards.indexOf(source), 1);
    const groups = [...this.melds[seat], ...plan.groups.map((g) => g.map((x) => (typeof x === 'number' ? hand[x] : x.need === plan.needed.length - 1 ? source : reserved[x.need])))];
    const all = groups.flat(), W = this.size.w * this.k, gap = 0.8, width = all.length * W + (groups.length - 1) * gap;
    const xs = new Map<Tile3, number>();
    let x = -width / 2;
    for (const g of groups) { for (const t of g) { xs.set(t, x + W / 2); x += W; } x += gap; }
    const go = (place: (t: Tile3) => Place, dur: number, arc: number, stagger: number) => {
      const from = all.map((t) => this.poseOf(t));
      all.forEach((t, i) => { t.place = place(t); t.body = undefined; t.fly = undefined; t.lift = 0; t.move = { from: from[i], t: -i * stagger, dur: Math.max(0.01, dur), arc }; });
    };
    this.phase = 'won';
    go((t) => ({ at: 'won', seat, x: xs.get(t)! }), this.s.openTime, 2.5, 0.035);
    this.hands[seat] = [];
    this.melds[seat] = [];
    yield this.settled;
    if (this.s.showWin) {
      yield 0.5;
      go((t) => ({ at: 'show', x: xs.get(t)!, raise: t === source ? W * 0.3 : 0, width }), 0.7, 3, 0.02);
      yield this.settled;
      // A little wave through the hand.
      const from = all.map((t) => this.poseOf(t));
      all.forEach((t, i) => { t.move = { from: from[i], t: -i * 0.045, dur: 0.32, arc: W * 0.45, over: true }; });
      yield this.settled;
    }
  }

  /** One whole round, from the shuffle to a won hand, played by itself. */
  private *round(): Script {
    const s = this.s, turns = Math.max(1, Math.round(s.roundTurns));
    yield* this.shuffle();
    yield* this.build();
    yield* this.rollDice();
    yield* this.deal();
    yield 0.5;
    let seat = 0, claimed = false, exposed = false, mine = false;
    for (let i = 0; i < turns && this.wall.length > 12; i++) {
      if (this.stopping) break;
      if (this.hands[seat].length % 3 === 1) { yield* this.draw(seat); yield s.turnGap * 0.5; }
      if (!exposed && seat !== 0 && i >= turns * 0.45) { exposed = true; yield* this.expose(seat); yield s.turnGap; }
      const next = (seat + 1) % 4;
      if (!claimed && i >= 1 && next !== 0) { claimed = true; yield* this.claimed(next, seat); yield s.turnGap; if (this.hands[next].length % 3 === 2) yield* this.discard(next); seat = (next + 1) % 4; }
      else if (!mine && seat === 3 && i >= turns * 0.5) { mine = true; yield* this.claimed(0, 3); yield s.turnGap; if (this.hands[0].length % 3 === 2) yield* this.discard(0); seat = 1; }
      else { yield* this.discard(seat); seat = next; }
      yield s.turnGap;
    }
    if (this.stopping) { if (this.hands[0].length % 3 === 1 && this.wall.length) yield* this.draw(0); return; }
    const w = Math.round(s.winner), who = w >= 0 && w < 4 ? w : Math.floor(Math.random() * 4);
    const by = this.discarderFor(who);
    yield* this.win(who, Math.random() < 0.5 ? null : by);
  }
  /** A claim that is sure to leave the claimer with a tile to throw. */
  private *claimed(seat: number, by: number): Script {
    yield* this.claim(seat, by);
    if (this.hands[seat].length % 3 === 1 && this.wall.length) yield* this.draw(seat);
  }

  private throwTile(seat: number, i: number): void {
    const t = this.hands[seat][i];
    const from = this.poseOf(t);
    this.relayout(() => {
      this.hands[seat].splice(i, 1);
      if (seat === 0) { this.sortHand(); this.hover = -1; }
      t.place = { at: 'air' };
    });
    this.aim(t, seat, from);
  }

  /** Picks where the tile ends up, and from there where and how it has to come down. */
  private aim(t: Tile3, seat: number, from: Pose): void {
    const s = this.s, r = this.rules;
    const away = new THREE.Vector2(...[[0, 1], [1, 0], [0, -1], [-1, 0]][seat] as [number, number]);
    const lean = s.lean / 100;
    const reach = Math.max(1, r.room - r.hd);
    const slide = (s.strength * s.strength) / (2 * r.grip * r.gravity);
    const others = this.discards.map((d) => d.fly?.to ?? d.body!);
    let best = Infinity, bx = 0, bz = 0, ba = 0, tx = 0, tz = 0;
    const deg = Math.PI / 180;
    for (let c = 0; c < 70; c++) {
      const x = (Math.random() * 2 - 1) * reach, z = (Math.random() * 2 - 1) * reach;
      const a = (s.faceYou ? 0 : (seat * Math.PI) / 2) + (Math.random() * 2 - 1) * s.messy * deg;
      let dx = x - from.p.x, dz = z - from.p.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const back = Math.min(slide, len * 0.8);
      const lx = Math.max(-reach, Math.min(reach, x - dx * back)), lz = Math.max(-reach, Math.min(reach, z - dz * back));
      // Near the middle first; your own side when asked; not on top of others.
      const side = x * away.x + z * away.y;
      let cost = Math.hypot(x, z) / reach * 0.9 + lean * Math.max(0, 0.35 * reach - side) / reach * 5 + Math.random() * 0.35;
      const land = { x: lx, z: lz, a } as Body, end = { x, z, a } as Body;
      for (const o of others) {
        const hit = overlap(land, o, r.hw + 0.1, r.hd + 0.1);
        if (hit) cost += 2.5 + hit.depth * 4;
        const e = overlap(end, o, r.hw + s.landGap / 2, r.hd + s.landGap / 2);
        if (e) cost += 0.25 + e.depth * 0.9;
      }
      if (cost < best) { best = cost; bx = x; bz = z; ba = a; tx = lx; tz = lz; }
    }
    const dx = bx - tx, dz = bz - tz, dl = Math.hypot(dx, dz);
    const travel = Math.hypot(bx - from.p.x, bz - from.p.z) || 1;
    const ux = dl > 0.01 ? dx / dl : (bx - from.p.x) / travel, uz = dl > 0.01 ? dz / dl : (bz - from.p.z) / travel;
    const floor = r.thick / 2;
    // From your hand the tile starts high up, so "throw height" is counted from the start or from the top of the walls, whichever is higher.
    const peak = Math.max(from.p.y + s.arc * 0.12, r.thick * 2 + s.arc);
    const up = Math.sqrt((2 * Math.max(0.01, peak - from.p.y)) / GRAVITY), down = Math.sqrt((2 * (peak - floor)) / GRAVITY);
    const spin = s.spin * (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.6);
    // The grip slows a slide by a fixed amount per second, so this speed stops it right at the chosen spot when nothing is in the way.
    const v = Math.min(s.strength, Math.sqrt(2 * r.grip * r.gravity * Math.max(dl, 0)) + s.strength * 0.15);
    t.place = { at: 'air' };
    t.move = undefined;
    t.lift = 0;
    t.fly = { from, t: 0, tf: up + down, vy: GRAVITY * up, dirX: ux, dirZ: uz, hit: GRAVITY * down, to: { x: tx, z: tz, a: ba, vx: ux * v, vz: uz * v, w: spin * 0.35, h: 0, vh: 0, thrown: true, awake: true, t: 0 } };
    t.by = seat;
    t.tiltAxis = new THREE.Vector3(uz + (Math.random() - 0.5), 0, -ux + (Math.random() - 0.5)).normalize();
    this.discards.push(t);
  }

  private flyPose(f: NonNullable<Tile3['fly']>): Pose {
    const u = Math.min(1, f.t / f.tf), left = f.tf - Math.min(f.t, f.tf);
    const p = new THREE.Vector3(f.from.p.x + (f.to.x - f.from.p.x) * u, f.from.p.y + f.vy * f.t - (GRAVITY * f.t * f.t) / 2, f.from.p.z + (f.to.z - f.from.p.z) * u);
    p.y = Math.max(p.y, this.rules.thick / 2);
    const tumble = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(f.dirZ, 0, -f.dirX).normalize(), -this.s.flips * Math.PI * 2 * (1 - u));
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, f.to.a - f.to.w * 2.8 * left);
    const q = tumble.multiply(turn.multiply(FLAT));
    return { p, q: f.from.q.clone().slerp(q, ease(u / 0.4)) };
  }

  private touchDown(t: Tile3, loud: boolean): void {
    const f = t.fly!;
    t.fly = undefined;
    t.place = { at: 'discard' };
    t.body = { ...f.to, vh: f.hit * this.rules.bounce };
    if (loud) this.ev.onSound('land', Math.min(1, f.hit / 260));
  }

  // ----- drawing -----

  private tick(dt: number): boolean {
    let busy = false;
    for (const t of this.tiles) {
      if (t.move) {
        t.move.t += dt;
        busy = true;
        if (t.move.t >= t.move.dur) { if (t.move.sound) this.ev.onSound(t.move.sound, 0.5); t.move = undefined; }
      }
      if (t.fly) {
        busy = true;
        t.fly.t += dt;
        if (t.fly.t >= t.fly.tf) this.touchDown(t, true);
      }
      const want = t.place.at === 'hand' && t.place.seat === 0 && this.hands[0].indexOf(t) === this.hover ? 1 : 0;
      if (Math.abs(t.lift - want) > 0.01) { t.lift += (want - t.lift) * Math.min(1, dt * 18); busy = true; } else t.lift = want;
    }
    const bodies = this.discards.filter((d) => d.body && !d.fly).map((d) => d.body!);
    if (bodies.some((b) => b.awake)) {
      const r = this.rules, n = Math.max(1, Math.ceil(dt * 300));
      let hit = 0;
      for (let i = 0; i < n; i++) step(bodies, r, dt / n, (v) => { hit = Math.max(hit, v); }, (v) => { if (v > 40) this.ev.onSound('land', Math.min(0.5, v / 500)); });
      this.hitClock -= dt;
      if (hit > 12 && this.hitClock <= 0) { this.hitClock = 0.05; this.ev.onSound('hit', Math.min(1, hit / 80)); }
      busy = true;
    }
    if (this.wash > 0) {
      busy = true;
      this.wash -= dt;
      this.washT += dt;
    }
    if (this.rolling) {
      busy = true;
      const size = this.dieSize, n = Math.max(1, Math.ceil(dt * 900));
      for (let i = 0; i < n && this.rolling; i++) this.rolling = stepDice(this.dice.map((d) => d.die), size / 2, Math.max(size * 2, this.s.wallDist - (this.size.h * this.k) / 2 - 0.4), dt / n);
    }
    for (const d of this.dice) if (d.move) { busy = true; d.move.t += dt; if (d.move.t >= d.move.dur) { d.die.p.copy(d.move.to.p); d.die.q.copy(d.move.to.q); d.move = undefined; } }
    if (this.phase === 'loose') {
      const loose = this.tiles.filter((t) => t.place.at === 'loose' && !t.move).map((t) => t.body!);
      if (this.wash > 0) this.push(loose, dt, this.washT);
      if (loose.some((b) => b.awake)) {
        const r = { ...this.rules, room: this.feltHalf - 2, nudge: 1 }, n = Math.max(1, Math.ceil(dt * 180));
        for (let i = 0; i < n; i++) step(loose, r, dt / n);
        busy = true;
      }
    }
    if (this.script) {
      busy = true;
      if (typeof this.wait === 'number') this.wait -= dt;
      for (let i = 0; i < 20 && this.script && (typeof this.wait === 'number' ? this.wait <= 0 : this.wait()); i++) {
        const next = this.script.next();
        if (next.done) this.halt(); else this.wait = next.value;
      }
    }
    return busy;
  }

  private newWashers(): void {
    const about = (v: number, by: number) => v + (Math.random() * 2 - 1) * by;
    this.washers = Array.from({ length: 8 }, (_x, h) => ({ phase: Math.random() * 7, dir: (h % 2 ? 1 : -1) * (Math.random() < 0.8 ? 1 : -1), pace: about(1, 0.3), x: about(h % 2 ? 9 : -9, 3), z: about(15, 4), circle: about(8, 2), drift: about(1.4, 0.6) }));
  }
  /** Shuffling: eight hands, two per player, move in circles and drag the tiles near them along. */
  private push(bodies: Body[], dt: number, t: number): void {
    const speed = this.s.shuffleForce, reach = 8;
    for (let h = 0; h < this.washers.length; h++) {
      const m = this.washers[h], seat = Math.floor(h / 2), turn = (speed / m.circle) * m.dir * m.pace, a = turn * t + m.phase;
      const at = this.seatPoint(seat, m.x + Math.cos(a) * m.circle, 0, m.z + 5 * Math.sin(t * m.drift + m.phase) + Math.sin(a) * m.circle);
      const v = this.seatPoint(seat, -Math.sin(a) * m.circle * turn, 0, Math.cos(a) * m.circle * turn);
      for (const b of bodies) {
        const d = Math.hypot(b.x - at.x, b.z - at.z);
        if (d > reach) continue;
        const k = Math.min(1, dt * 14) * (1 - (d / reach) * 0.6);
        b.vx += (v.x - b.vx) * k; b.vz += (v.z - b.vz) * k;
        b.w += (turn * 0.5 - b.w) * k * 0.4;
        b.awake = true; b.thrown = true; b.t = 0;
      }
    }
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (this.dead) return;
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 1 / 60) * Math.max(0.01, this.s.speed / 100);
    this.last = now;
    this.dirty = false;
    const busy = this.tick(dt);
    this.render();
    this.info();
    if (busy || this.dirty) this.raf = requestAnimationFrame(this.frame); else this.last = 0;
  };
  private wake(): void {
    this.dirty = true;
    if (!this.raf && !this.dead) this.raf = requestAnimationFrame(this.frame);
  }

  private info(): void {
    const i: Info = { wall: this.wall.length, discards: this.discards.length, running: Boolean(this.script), caption: this.caption, canThrow: !this.script && this.phase === 'play' && this.hands[0].length % 3 === 2 };
    const sig = JSON.stringify(i);
    if (sig !== this.lastInfo) { this.lastInfo = sig; this.ev.onInfo(i); }
  }

  private render(): void {
    this.placeCamera();
    if (this.sets.length) {
      const k = this.k, art = this.s.artSize / 100, m = new THREE.Matrix4(), one = new THREE.Vector3(k, k, k);
      const faceScale = new THREE.Vector3(k * this.size.fw * art, k * this.size.fh * art, k);
      const n = [0, 0], cols = this.atlas?.cols ?? 1, rows = this.atlas?.rows ?? 1;
      let marks = 0;
      const color = new THREE.Color();
      for (const t of this.tiles) {
        const { p, q } = this.poseOf(t);
        // Your own tiles are drawn over the table; a tile you draw joins them halfway. So is a won hand while it is shown.
        const front = (t.place.at === 'hand' && t.place.seat === 0) || t.place.at === 'show';
        const which = front && !(t.move && !t.move.over && t.move.t < t.move.dur * 0.45) ? 1 : 0;
        const set = this.sets[which], i = n[which]++;
        m.compose(p, q, one);
        for (const mesh of set.meshes) mesh.setMatrixAt(i, m);
        set.face.setMatrixAt(i, m.compose(p, q, faceScale));
        set.cell.setXY(i, t.type % cols, rows - 1 - Math.floor(t.type / cols));
        if (this.s.marks && t.place.at === 'discard' && t.body && t.by !== undefined) {
          const flat = new THREE.Vector3(t.body.x, 0.03, t.body.z);
          this.marks.setMatrixAt(marks, m.compose(flat, new THREE.Quaternion().setFromAxisAngle(UP, t.body.a).multiply(FLAT), new THREE.Vector3(1, 1, 1)));
          this.marks.setColorAt(marks++, color.set(SEAT_COLORS[t.by]));
        }
      }
      this.sets.forEach((set, w) => {
        for (const mesh of [...set.meshes, set.face]) { mesh.count = n[w]; mesh.instanceMatrix.needsUpdate = true; }
        set.face.visible = Boolean(this.faceMat.map);
        set.cell.needsUpdate = true;
      });
      this.marks.count = marks;
      this.marks.instanceMatrix.needsUpdate = true;
      if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
    }
    const size = this.dieSize;
    for (const d of this.dice) {
      if (!d.mesh.visible) continue;
      const u = d.move ? ease(d.move.t / d.move.dur) : 0;
      d.mesh.position.copy(d.move ? d.move.from.p.clone().lerp(d.move.to.p, u) : d.die.p);
      d.mesh.quaternion.copy(d.move ? d.move.from.q.clone().slerp(d.move.to.q, u) : d.die.q);
      d.mesh.scale.setScalar(size);
    }
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.handScene, this.camera);
  }

  // ----- camera and mouse -----

  private placeCamera(): void {
    const s = this.s, c = this.camera;
    c.fov = Math.min(150, Math.max(2, s.camFov));
    // A narrow window needs more distance to show the same table.
    const d = Math.max(5, s.camDist) * Math.max(1, 1.45 / c.aspect);
    const e = (Math.min(89.9, s.camHeight) * Math.PI) / 180, a = (s.camTurn * Math.PI) / 180;
    const look = new THREE.Vector3(s.camX, 0, s.camZ).applyAxisAngle(UP, a);
    c.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(d).add(look);
    c.lookAt(look);
    c.far = d + 400;
    c.near = Math.min(1, d / 50);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    // The light on your hand comes from over your left shoulder, wherever the camera is.
    this.handSun.position.set(-0.5, 0.9, 1.4).applyQuaternion(c.quaternion);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.wake();
  }

  private handAt(e: PointerEvent | MouseEvent): number {
    const r = this.renderer.domElement.getBoundingClientRect(), f = this.handFrame();
    const x = (((e.clientX - r.left) / r.width) * 2 - 1) * f.tan * this.camera.aspect * f.d, y = (1 - ((e.clientY - r.top) / r.height) * 2) * f.tan * f.d;
    if (y > f.y + f.H / 2 || y < f.y - f.H / 2 - this.s.handLift) return -1;
    return this.hands[0].findIndex((_t, i) => Math.abs(x - this.handX(i, this.hands[0].length, f)) <= f.W / 2);
  }

  private listen(el: HTMLCanvasElement): void {
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { el.addEventListener(k, f, o); this.unlisten.push(() => el.removeEventListener(k, f, o)); };
    const down = new Map<number, { x: number; y: number }>();
    let onTile = -1, moved = false, pan = false;
    on('pointerdown', (e) => {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      if (down.size === 1) { onTile = e.button === 0 ? this.handAt(e) : -1; moved = false; pan = e.button === 2 || e.shiftKey; }
    });
    on('pointermove', (e) => {
      const was = down.get(e.pointerId);
      if (!was) {
        const h = e.pointerType === 'mouse' ? this.handAt(e) : -1;
        el.style.cursor = h >= 0 ? 'pointer' : 'grab';
        if (h !== this.hover) { this.hover = h; this.wake(); }
        return;
      }
      const dx = e.clientX - was.x, dy = e.clientY - was.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      const s = this.s;
      if (down.size === 2) {
        const o = [...down].find(([id]) => id !== e.pointerId)![1];
        const before = Math.hypot(was.x - o.x, was.y - o.y), after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
        if (after > 1) this.camTo({ camDist: (s.camDist * before) / after });
      } else if (onTile < 0) {
        if (pan) {
          const per = (2 * s.camDist * Math.tan((this.camera.fov * Math.PI) / 360)) / el.clientHeight;
          this.camTo({ camX: s.camX - dx * per, camZ: s.camZ - (dy * per) / Math.max(0.3, Math.sin((s.camHeight * Math.PI) / 180)) });
        } else this.camTo({ camTurn: ((s.camTurn - dx * 0.35 + 540) % 360) - 180, camHeight: Math.min(90, Math.max(3, s.camHeight + dy * 0.25)) });
      }
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    const up = (e: PointerEvent) => {
      if (!down.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && !moved && onTile >= 0 && this.handAt(e) === onTile) this.throwMine(onTile);
      if (!down.size) onTile = -1;
    };
    on('pointerup', up);
    on('pointercancel', up);
    on('pointerleave', () => { if (this.hover >= 0) { this.hover = -1; this.wake(); } });
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => { e.preventDefault(); this.camTo({ camDist: Math.max(10, this.s.camDist * Math.exp(Math.max(-100, Math.min(100, e.deltaY)) * 0.0012)) }); }, { passive: false });
  }
  private camTo(c: Partial<Settings>): void {
    const round = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round((v as number) * 10) / 10]));
    this.s = { ...this.s, ...round };
    this.ev.onCamera(round);
    this.wake();
  }

  dispose(): void {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.unlisten.forEach((f) => f());
    for (const sc of [this.scene, this.handScene]) sc.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    this.faceMat.map?.dispose();
    this.env.dispose();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
