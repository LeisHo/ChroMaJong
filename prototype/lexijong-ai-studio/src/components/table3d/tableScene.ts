import * as THREE from 'three';
import { identityDie, throwIdentity, type Sides, type Throw } from './identityDice.ts';
import { sweepStep, touches, type Block, type Hand } from './diceSweep.ts';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { intoPit, overlap, step, type Body, type SlideRules } from './slide.ts';
import type { Atlas } from './tileArt.tsx';
import { DIE_KINDS, dieMesh, dieValue, FACES, flatten, lying, paintPips, paintSides, plainDie, playThrow, sideOf, sideTexture, square, throwDice, topFace, valueOf, type DiceThrow, type Die, type DieKind } from './diceRoll.ts';
import { blankSide, DEALER_COLORS, dealerDie, dealerPose, seatSide } from './dealerDie.ts';
import { rollThree } from '../../../shared/identity.ts';
import { roomBeside, type Room } from './sideRoom.ts';
import { colorHex } from '../IdentityBadge.tsx';
import { planWin, splitHand, type SetCheck } from './tableHands.ts';
import { addAround, outlineMaterial, stepsTexture, toonOf } from './celLook.ts';
import { loadPhysics, Wash, type WashRules } from './washPhysics.ts';
import { DEFAULTS, type Settings } from './tableSettings.ts';

/**
 * The 3D table: Leis's table and tile models with the wall, the four hands, the exposed sets and the discards.
 * 1 unit = 1 cm. It draws only while something moves or changes. Seats: 0 = you (near side), 1 = right, 2 = across, 3 = left (turn order).
 */
export const SEATS = ['You', 'Right', 'Across', 'Left'];
/** As in the game: you, then counterclockwise. */
export const SEAT_COLORS = ['#fbbf24', '#34d399', '#fb7185', '#38bdf8'];
const CM = 100; // the models are in meters
const MAX = 512; // tiles the scene has room for
const GRAVITY = 981;
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2); // face up, top away from you
const FACE_DOWN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const UP = new THREE.Vector3(0, 1, 0);
/** The rim of the table is about this high; tiles that move over it stay above it, everything lower stays inside it. */
const RIM = 2.05;

/** A rectangle on the table: its two directions and its corners. */
interface Box { axes: number[][]; points: number[][] }
function boxAt(x: number, z: number, a: number, hx: number, hz: number): Box {
  const u = [Math.cos(a), -Math.sin(a)], v = [Math.sin(a), Math.cos(a)];
  return { axes: [u, v], points: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [x + p * hx * u[0] + q * hz * v[0], z + p * hx * u[1] + q * hz * v[1]]) };
}
/** `slack` = overlapping by this much still counts as apart; negative = that much room has to be between them. */
function boxesApart(A: Box, B: Box, slack = 0): boolean {
  return [...A.axes, ...B.axes].some(([x, z]) => {
    const p = A.points.map((o) => o[0] * x + o[1] * z), q = B.points.map((o) => o[0] * x + o[1] * z);
    return Math.min(...p) > Math.max(...q) - slack || Math.min(...q) > Math.max(...p) - slack;
  });
}

interface Pose { p: THREE.Vector3; q: THREE.Quaternion }
type Place =
  | { at: 'wall'; slot: number; /** Still lying in front of the wall, waiting to be lifted on top. */ low?: boolean }
  | { at: 'hand'; seat: number } | { at: 'set'; seat: number }
  /** The won hand, open in front of its owner (x from the middle of the row), then shown to you. */
  | { at: 'won'; seat: number; x: number } | { at: 'show'; x: number; raise: number; width: number }
  | { at: 'loose' } | { at: 'air' } | { at: 'discard' };
interface Tile3 {
  type: number;
  /** Which tile of the game it is, once the game has given it to somebody. */
  id?: string;
  /** You have seen its face. */
  seen?: boolean;
  /** Your own tile in gameplay mode: where the game's hand last showed it. */
  slot?: Slot;
  place: Place;
  /** Moving to its place: from this pose, with this duration (t below 0 = still waiting). `over`: it stays in front of the table (your own hand). */
  move?: { from: Pose; t: number; dur: number; arc: number; over?: boolean; /** Fast first, then slowing down, like something sliding. */ slide?: boolean; sound?: Sound };
  fly?: { from: Pose; t: number; tf: number; vy: number; to: Body; dirX: number; dirZ: number; hit: number };
  body?: Body;
  /** Loose on the table: how it lies there once the shuffle is over. */
  pose?: Pose;
  by?: number;
  tiltAxis?: THREE.Vector3;
  lift: number;
}
export type Sound = 'land' | 'hit' | 'draw' | 'place' | 'shuffle' | 'claim' | 'win' | 'dice' | 'count' | 'hush';
export type Step = 'round' | 'shuffle' | 'build' | 'dice' | 'deal' | 'draw' | 'discard' | 'claim' | 'expose' | 'winDraw' | 'winDiscard' | 'many' | 'think' | 'chips' | 'newGame' | 'idDice';
/** One place in the walls. Places count clockwise from the right end of the first wall on, the upper tile of each stack first. */
interface WallPart { seat: number; /** The stack within its wall, from that player's right, and how many that wall has. */ i: number; len: number; top: boolean; /** The stack among all. */ stack: number }

export interface Info { wall: number; discards: number; running: boolean; caption: string; canThrow: boolean; /** What does not fit on the table with these tiles, or empty. */ tight: string; /** The round of the game that is dealt on the table. */ round: string }
/** A place on the page, in pixels from the corner of the table picture. */
export interface Slot { x: number; y: number; w: number; h: number; /** Being dragged. */ held?: boolean }
/** A tile of the game; type -1 = you cannot know what it is. */
export interface GameTile {
  id: string; type: number;
  /** For a player who keeps the hand in groups: which one this tile belongs to, from that player's left. */
  group?: number;
}
/** What the table has to show of a game. Seats as everywhere here. */
export interface GameView {
  round: string;
  /** Every tile type of the game's deck, as often as it is in there. */
  bag: number[];
  /** Tiles dealt to each player, and who starts. */
  hand: number; starter: number;
  seats: Array<{ hand: GameTile[]; sets: GameTile[][] }>;
  discards: Array<GameTile & { by: number }>;
  win: { seat: number; groups: GameTile[][]; /** The tile it was won with. */ last: string } | null;
  /** Colors under the discards, one per seat. */
  colors: string[] | null;
  /** Rolled identities: which roll they come from, and per seat the value (see `faceKey`) and whether that player rolls a die for it. */
  ids?: IdPlan;
  /** Who deals, when that isn't simply who starts, and whether a die decided it for this round. */
  dealer?: { seat: number; rolled: boolean };
}
/** Red, Blue and Yellow as the tiles have them now. */
const dieColors = () => ['red', 'blue', 'yellow'].map((c) => colorHex(c));
const DIE_INK = '#000000';
/** From one hole to the next on the table with three per player, as in the model. */
const HOLES = 4;
/** Where the regular dice are among all dice: after the color, fill and shape dice and the dealer die. */
const WALL_DICE = [4, 5, 6];
/** The kinds of dice in the order of a player's holes. */
const SLOTS: DieKind[] = ['color', 'shape', 'fill'];
/** Tiles drawn for the first dealer, as far as the table may know: who took which (null = still free), whether you still have to choose, and what they are once all are turned over. */
export interface DealerTiles { by: Array<number | null>; yours: boolean; types: number[] | null; /** Who has the Clover, once all are turned over. */ dealer: number | null }
/** Whoever runs the drawing: `take` = you clicked a tile, `next` = the table is ready for the next step, `open` = the tiles are turned over, `done` = everyone has seen them. */
export interface DealerAsk { now: () => DealerTiles; take: (place: number) => void; next: () => void; open: () => void; done: () => void }
/** `three` = three dice each: every throw in order, with what the dice show (color, shape, fill; null = that one isn't thrown). `seats` is empty then. */
export interface IdPlan { roll: string; seats: Array<{ key: string; rolls: boolean } | null>; three?: Array<{ seat: number; keys: Array<string | null> }> }
/** What the identity dice look like: the value on every side, their pictures next to each other, and the picture of each value for the chips. Without pictures everyone rolls the three dice, and `keys` are the values there are. */
/** The picture on a chip, and the color of the chip itself. */
export interface ChipArt { cv: HTMLCanvasElement; ink: string }
interface ChipLook { face: THREE.Texture; body: THREE.Texture }
/** The name of a shape's or fill's chip in a color. */
export const tintKey = (key: string, color: string): string => `${key} ${color}`;
export interface IdLook { sides: Sides; keys: string[]; pictures: HTMLCanvasElement | null; chips: Map<string, ChipArt> }
/** A script pauses for a number of seconds, or until something is true. */
type Script = Generator<number | (() => boolean), void, void>;
export interface SceneEvents { onInfo: (i: Info) => void; /** `strength` 0 to 1; for the shuffle, how many seconds the tiles move. */ onSound: (kind: Sound, strength: number) => void; onCamera: (c: Partial<Settings>) => void; onRate?: (r: Rate) => void }
/** The drawing speed over the last half second; `own` = the page's own work per picture, in ms, `slowest` = the longest time between two pictures. */
export interface Rate { fps: number; slowest: number; own: number; pixels: string; card: string }

export interface Part { /** The object's name in the file. */ name?: string; /** Names of the layers it is in, from the inside out, as written in the file. */ path?: string[]; geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }

/** How far the walls stand from the middle of the table (cm) as long as the tiles need no more room. */
const WALL_DIST = 22.6;
/** The camera never comes closer to the felt than this (cm): higher than a standing tile that is raised. */
const LOW_CAMERA = 7;
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/**
 * The upper side of a chip (centered, round) as a surface of its own for the picture, a hair above it. It covers the flat top, or, on a rounded
 * chip, as much of it as a flat one of that size would show.
 */
function faceOver(g: THREE.BufferGeometry): { up: THREE.BufferGeometry; r: number } {
  const pos = g.getAttribute('position'), line = new Map<number, number>();
  let top = 0, wide = 0, flat = 0;
  for (let i = 0; i < pos.count; i++) { top = Math.max(top, pos.getY(i)); wide = Math.max(wide, Math.hypot(pos.getX(i), pos.getZ(i))); }
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), d = Math.round(Math.hypot(pos.getX(i), pos.getZ(i)) * 500) / 500;
    if (y > top - 0.002) flat = Math.max(flat, d);
    if (y >= 0) line.set(d, Math.max(line.get(d) ?? 0, y));
  }
  const round = flat < wide * 0.5, r = round ? wide * 0.94 : flat;
  const steps = round ? [...line].sort((a, b) => a[0] - b[0]) : [[0, top], [r, top]];
  const at = steps.filter(([d]) => d < r - 0.002), next = steps.find(([d]) => d >= r - 0.002) ?? steps[steps.length - 1], last = at[at.length - 1];
  at.push([r, last[1] + ((next[1] - last[1]) * (r - last[0])) / Math.max(1e-6, next[0] - last[0])]);
  const up = new THREE.LatheGeometry(at.map(([d, y]) => new THREE.Vector2(d, y + 0.004)).reverse(), 96);
  const p = up.getAttribute('position'), uv = up.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) / r + 1) / 2, (1 - p.getZ(i) / r) / 2);
  return { up, r };
}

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
      const path: string[] = [];
      for (let p = o.parent; p; p = p.parent) path.push(String(p.userData.name ?? p.name));
      parts.push({ path, name: `${o.name} ${o.parent?.name ?? ''}`, geometry: g, material: mat });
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
  /** How many tiles the walls were built of, and which part of the wall each of them is (see `ring`). */
  private wallTiles = 0;
  private parts: WallPart[] = [];
  private hover = -1;
  /** A tile of your hand that is being dragged (without a game), and where it is in the hand from left to right, in cm. */
  private held: { t: Tile3; x: number } | null = null;
  /** You put your tiles in an order of your own: they are not sorted any more until the next deal. */
  private ownOrder = false;
  /** The tile each of the other players has raised: about to throw it, or only considering it. */
  private raised: Array<Tile3 | null> = [];
  private bag: number[] = [];
  private check: SetCheck = () => -1;
  /** loose = shuffled on the table, walls = built, broken = the dice chose where to start, play = dealt, won = a hand is open. */
  private phase: 'none' | 'loose' | 'walls' | 'broken' | 'play' | 'won' = 'none';
  private script: Script | null = null;
  private wait: number | (() => boolean) = 0;
  /** Stopped in the middle of something: everything keeps still, as it is, until the next step. */
  private frozen = false;
  private caption = '';
  /** The shuffle that is going on, and which tile is which in it. */
  private wash: Wash | null = null;
  private washed = new Map<Tile3, number>();
  private feltHalf = 35;
  /** The place in the walls (see `ring`) that is dealt first, and the gap the break leaves next to it. */
  private breakAt = 0;
  /** What the regular dice showed when the wall was broken without showing it. */
  private broke = [1, 1, 1];
  private dice: Array<{ mesh: THREE.Group; die: Die; move?: { from: Pose; to: Pose; t: number; dur: number; /** Lifted this high on the way. */ high?: number; /** Taken off the table. */ gone?: boolean } }> = [];
  private rolling = false;
  /** The throw that is being shown. */
  private diceThrow: { which: number[]; path: DiceThrow; t: number } | null = null;
  /** The identity dice (if they are switched on), the throw that is being shown, and the values the players have: from the game, or rolled on this page. */
  private idLook: { three: boolean; sides: Sides; keys: string[]; chips: Map<string, ChipLook> } | null = null;
  private idDice: THREE.Group[] = [];
  private idRoll: { path: Throw; t: number; seats: number[]; gone: number } | null = null;
  private idPlan: IdPlan | null = null;
  /** The game's values, unless the way they are set was changed since: then the next round brings new ones. */
  private get planNow(): IdPlan | null { return this.idLook && this.idPlan && this.idLook.three === Boolean(this.idPlan.three) ? this.idPlan : null; }
  /** The roll whose values the chips show now; empty = they show the specials. */
  private idShown = '';
  private seatArt: ChipLook[] = [];
  /** Dice you sweep over the table: your hand, if it is on them, and where it goes; `on` = they still move, `moved` = they left the place where the break put them. */
  private sweep: { hand: Hand | null; to: { x: number; z: number }; on: boolean; moved: boolean; /** Seconds since you let go of them. */ t: number; /** Tiles moved: look once more when they lie still. */ look: boolean } = { hand: null, to: { x: 0, z: 0 }, on: false, moved: false, t: 0, look: false };
  /** What you hold to look at: a chip, a die or a whole exposed set. `u` = how far it has come toward you (0 = in its place), `turn` = how you turned it, `room` = where on screen it is shown, `shakes` = wobbles of a chip from clicks. */
  private fiddle: { what: 'chip' | 'die' | 'set'; i: number; tiles: Tile3[]; at: { x: number; z: number }; down: number; held: boolean; out: boolean; u: number; turn: THREE.Quaternion; room?: Room; shakes: Array<{ t: number; way: number; dir: number; twist: number; x: number; z: number }> } | null = null;
  /** Shows how far your hand reaches while you sweep. */
  private handRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthTest: false, depthWrite: false }));
  /** Identity chips: the first is the dealer's, the others follow clockwise. `on` = on the table (before a game the holes are empty). */
  private chips: Array<{ mesh: THREE.Group; face: THREE.MeshStandardMaterial; body: THREE.MeshStandardMaterial; on: boolean; seat: number; /** Which of the player's holes, from the corner on: 0 = color, 1 = shape, 2 = fill with three dice each, otherwise always 0. */ slot: number; /** The value rolled, while the chips show those. */ key?: string; move?: { from: Pose; t: number; dur: number; flips: number; grow: -1 | 0 | 1; heard?: boolean } }> = [];
  /** Middle of the hole at a corner of the table, as measured on the chips of the model. */
  private hole = { side: 0, y: 0 };
  /** The chip that comes with the table, and the one from its own file; which of the two is in use. */
  private tableChip: Part | null = null;
  private otherChip: Part | null = null;
  private chipModel = 0;
  /** Diameter of the picture on a chip. */
  chipFace = 0;
  private dealer = 0;
  private toons = new Map<THREE.MeshStandardMaterial, THREE.MeshToonMaterial>();
  private steps: THREE.DataTexture | null = null;
  private line = outlineMaterial();
  private lines: Array<{ mesh: THREE.Mesh; of: THREE.Mesh }> = [];
  private ambient = new THREE.AmbientLight('#ffffff', 0);
  private inRows = false;
  private raf = 0;
  private last = 0;
  private dirty = true;
  /** Something on the table changed since the last picture. Not set when only the camera moves: then the table is drawn as it is, from the new side. */
  private stale = true;
  private dead = false;
  private lastInfo = '';
  private ro: ResizeObserver;
  private unlisten: Array<() => void> = [];
  private hitClock = 0;
  /** The game being shown: what it looks like now, and what the table still has to play. */
  private game: { now: GameView; queue: GameView[]; round: string; dealing: boolean; paused: boolean; slots: () => Map<string, Slot>; /** The tile each player drew last, until it has found its place in the hand. */ drawn: Array<Tile3 | undefined> } | null = null;
  private slots = new Map<string, Slot>();
  private lively = 0;
  /** Tiles dealt to a player. */
  private handSize = 13;

  constructor(private host: HTMLElement, private s: Settings, private ev: SceneEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // drawn again only when something on the table changed, not when the camera moves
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
    this.scene.add(this.sun, this.sun.target, this.ambient, this.tableGroup);
    this.handScene.add(this.handSun, this.handSun.target, this.handFill);

    this.faceMat = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.4 });
    // Every tile shows its own cell of the picture that holds all faces.
    this.faceMat.onBeforeCompile = (sh) => {
      sh.uniforms.cellSize = this.faceUniform;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 cell;\nuniform vec2 cellSize;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = (cell + uv) * cellSize;\n#endif');
    };
    this.dice = DIE_KINDS.map((kind) => { const mesh = dieMesh(kind, dieColors(), s.dieBorder); mesh.visible = false; this.scene.add(mesh); return { mesh, die: throwDice(1, 1, 0)[0] }; });
    // The fourth is the dealer die.
    const four = dealerDie();
    four.visible = false; this.scene.add(four);
    this.dice.push({ mesh: four, die: throwDice(1, 1, 0)[0] });
    // And three regular ones for the wall.
    const pips = paintPips();
    for (const _ of WALL_DICE) { const mesh = plainDie(pips); mesh.visible = false; this.scene.add(mesh); this.dice.push({ mesh, die: throwDice(1, 1, 0)[0] }); }
    this.handRing.visible = false; this.handRing.renderOrder = 5;
    this.scene.add(this.handRing);
    this.marks = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false }), MAX);
    this.marks.frustumCulled = false;
    this.marks.count = 0;
    this.scene.add(this.marks);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.listen(el);
    this.resize();
    this.apply(s);
    void loadPhysics().catch(() => undefined); // ready before the first shuffle
  }

  // ----- models -----

  /** Puts a table model in place: centered, with its playing surface at height 0. */
  setTable(parts: Part[], rim?: Part): void {
    this.dropLooks();
    this.rim = null;
    this.tableGroup.clear();
    this.tableMats = [];
    const loose = parts.filter((p) => /\bIC ?\d/i.test(p.name ?? ''));
    parts = parts.filter((p) => !loose.includes(p));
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
      if (rim && p.name === rim.name) this.rim = { mesh, one: p.geometry, three: rim.geometry.translate(-cx, -top, -cz) };
      if (!this.tableMats.some((m) => m.mat === p.material)) this.tableMats.push({ mat: p.material, felt: p.material === feltMat, color: p.material.color.clone() });
    }
    this.setChips(loose, cx, top, cz);
    this.showRim();
    this.apply(this.s);
  }
  /** The table's edge: with one hole per player, and with three (Leis's TABLE-5). Everything else of the two tables is the same. */
  private rim: { mesh: THREE.Mesh; one: THREE.BufferGeometry; three: THREE.BufferGeometry } | null = null;
  private showRim(): void {
    const want = this.rim && (this.idLook?.three ? this.rim.three : this.rim.one);
    if (!this.rim || !want || this.rim.mesh.geometry === want) return;
    this.dropLooks();
    this.rim.mesh.geometry = want;
    this.apply(this.s);
  }
  /** The chips are taken out of the table model. They tell where the holes are, and they are the first of the chip models. */
  private setChips(parts: Part[], cx: number, top: number, cz: number): void {
    this.tableChip = parts[0] ?? null;
    if (parts.length) {
      const mid = boxOf([parts[0]]).getCenter(new THREE.Vector3());
      this.hole = { side: (Math.abs(mid.x - cx) + Math.abs(mid.z - cz)) / 2, y: mid.y - top };
      parts[0].geometry.translate(-mid.x, -mid.y, -mid.z);
    }
    this.makeChips();
  }
  /** Another chip model beside the one that comes with the table. */
  addChip(part: Part): void {
    const mid = boxOf([part]).getCenter(new THREE.Vector3());
    part.geometry.translate(-mid.x, -mid.y, -mid.z);
    this.otherChip = part;
    this.dropLooks();
    this.makeChips();
    this.apply(this.s);
  }
  /** Loose pieces of the chosen model, one per player, and with three dice each two more for everyone. They take over from the ones on the table, wherever those are. */
  private makeChips(): void {
    const was = this.chips, part = (Math.round(this.s.icModel) === 2 && this.otherChip) || this.tableChip;
    for (const c of was) { c.mesh.removeFromParent(); c.face.dispose(); c.body.dispose(); for (const m of c.mesh.children.slice(1)) (m as THREE.Mesh).geometry.dispose(); }
    this.chips = [];
    this.chipFace = 0;
    this.chipModel = this.s.icModel;
    if (!this.tableChip || !part) return; // a table without holes
    const mat = part.material, { up, r } = faceOver(part.geometry), down = up.clone().rotateX(Math.PI);
    this.chipFace = 2 * r;
    mat.side = THREE.FrontSide;
    for (let i = 0; i < 12; i++) {
      const face = new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const own = mat.clone(), mesh = new THREE.Group(), body = new THREE.Mesh(part.geometry, own), a = new THREE.Mesh(up, face), b = new THREE.Mesh(down, face);
      body.castShadow = true;
      for (const m of [body, a, b]) m.receiveShadow = true;
      mesh.add(body, a, b);
      mesh.visible = false;
      this.scene.add(mesh);
      this.chips.push({ mesh, face, body: own, on: was[i]?.on ?? false, slot: Math.floor(i / 4), seat: was[i]?.seat ?? (i < 4 ? (this.dealer + 3 * i) % 4 : i % 4), key: was[i]?.key, move: was[i]?.move });
    }
  }
  /** One picture per chip, the dealer's first. */
  setChipArt(art: ChipArt[]): void {
    this.seatArt.forEach((t) => { t.face.dispose(); t.body.dispose(); });
    this.seatArt = art.map((a) => this.chipLook(a));
    this.paintColorDie();
    this.dressChips();
  }
  /** The chip's own color is a picture too: that way it looks exactly like the same color in the picture on top, whatever the light and shading. */
  private chipLook(a: ChipArt): ChipLook {
    const cv = document.createElement('canvas'), c = cv.getContext('2d')!;
    cv.width = cv.height = 4;
    c.fillStyle = a.ink; c.fillRect(0, 0, 4, 4);
    return { face: this.picture(a.cv), body: this.picture(cv) };
  }
  private paintColorDie(): void {
    const pips = this.pipsOf(0);
    pips.map?.dispose();
    pips.map = paintSides('color', dieColors(), this.s.dieBorder);
    this.tintDice();
  }
  /** The sides of the dealer die next to each other. */
  setDealerArt(cv: HTMLCanvasElement): void {
    const m = this.pipsOf(3);
    m.map?.dispose();
    m.map = sideTexture(cv);
    m.needsUpdate = true;
    this.skin();
    this.wake();
  }
  private picture(cv: HTMLCanvasElement): THREE.Texture {
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }
  private pipsOf(i: number): THREE.MeshStandardMaterial { const m = this.dice[i].mesh.children[1] as THREE.Mesh; return (m.userData.own ?? m.material) as THREE.MeshStandardMaterial; }
  /** The fill and the shape die take the color that lies on top of the color die. While they roll, or without the setting, they are black. */
  private tintDice(): void {
    const color = this.s.diceColor && !this.rolling && this.dice[0].mesh.visible ? dieColors()[valueOf(this.dice[0].die.q)] : DIE_INK;
    for (const i of [1, 2]) this.pipsOf(i).color.set(color);
    this.skin();
    this.wake();
  }
  /** Every chip gets the picture it stands for now. */
  private dressChips(): void {
    this.chips.forEach((c, i) => {
      // A shape or a fill comes in the player's color: that of their color chip, or else that of their seat.
      const key = c.key ?? '', tint = (this.idLook?.three && this.chips[i % 4].key?.split(':')[1]) || DEALER_COLORS[i % 4];
      const look = (this.idShown && (this.idLook?.chips.get(key) ?? this.idLook?.chips.get(tintKey(key, tint)))) || this.seatArt[i % 4];
      if (!look || c.face.map === look.face) return;
      c.face.map = look.face; c.body.map = look.body;
      c.body.color.set('#ffffff');
      c.face.needsUpdate = c.body.needsUpdate = true;
    });
    this.skin();
    this.wake();
  }
  /** The identity dice, or null while they are switched off. The chips change with the next roll or round. */
  setIdentityDice(look: IdLook | null): void {
    this.idDice.forEach((d) => { d.removeFromParent(); d.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const own = (m.userData.own ?? m.material) as THREE.MeshStandardMaterial; own.map?.dispose(); own.dispose(); } }); });
    this.idDice = [];
    this.idRoll = null;
    const was = this.idLook;
    this.idLook = look && { three: !look.pictures, sides: look.sides, keys: look.keys, chips: new Map([...look.chips].map(([k, cv]) => [k, this.chipLook(cv)])) };
    const pictures = look?.pictures;
    if (look && pictures) this.idDice = [0, 1, 2, 3].map(() => { const d = identityDie(look.sides, this.picture(pictures)); d.visible = false; this.scene.add(d); return d; });
    if (!look && !this.game) this.idPlan = null;
    if (this.idShown && Boolean(this.idLook?.three) !== Boolean(was?.three)) { this.idShown = ''; if (!this.game) this.idPlan = null; }
    if (this.idShown === '' && this.chips.some((c, i) => i >= 4 && c.on)) this.chips.forEach((c, i) => { c.on = i < 4; c.move = undefined; c.key = undefined; c.seat = (this.dealer + 3 * i) % 4; });
    if (!look && this.idShown) {
      // Back to the specials, at the places they have for this dealer.
      this.idShown = '';
      const on = this.chips.some((c) => c.on);
      this.chips.forEach((c, i) => { c.on = on && i < 4; c.move = undefined; c.key = undefined; c.seat = (this.dealer + 3 * i) % 4; });
    }
    this.showRim();
    this.dressChips();
    was?.chips.forEach((t) => { t.face.dispose(); t.body.dispose(); });
  }
  /** All holes there are. */
  private get holes(): Pose[] { return (this.idLook?.three ? [0, 1, 2] : [0]).flatMap((slot) => [0, 1, 2, 3].map((seat) => this.holeOf(seat, slot))); }
  /** The hole on a player's left, seen from their seat; with three each the others follow to the right. */
  private holeOf(seat: number, slot = 0): Pose {
    const y = this.hole.y - this.s.icSink / 10;
    return { p: this.seatPoint(seat, -this.hole.side + slot * HOLES, y, this.hole.side), q: this.seatQuat(this.s.icFaceYou ? 0 : seat) };
  }
  private chipPose(c: TableScene['chips'][number]): Pose & { size: number } {
    const home = this.holeOf(c.seat, c.slot), m = c.move;
    if (!m) return { ...home, size: 1 };
    const part = Math.min(1, Math.max(0, m.t / m.dur)), s = this.s;
    // Up out of the hole, across, and down into the next one.
    const u = ease(Math.min(1, Math.max(0, (part - 0.12) / 0.76))), high = Math.sin(Math.PI * Math.min(1, Math.max(0, part))) ** 0.6 * s.icLift;
    const to = m.grow < 0 ? m.from.p : home.p, p = m.from.p.clone().lerp(to, u);
    p.y += high;
    const over = new THREE.Vector3().subVectors(to, m.from.p).setY(0), axis = over.lengthSq() > 0.01 ? new THREE.Vector3(over.z, 0, -over.x).normalize() : new THREE.Vector3(1, 0, 0);
    const q = m.from.q.clone().slerp(m.grow < 0 ? m.from.q : home.q, u).premultiply(new THREE.Quaternion().setFromAxisAngle(axis, m.flips * Math.PI * 2 * u));
    return { p, q, size: m.grow > 0 ? ease(part / 0.25) : m.grow < 0 ? 1 - ease((part - 0.4) / 0.6) : 1 };
  }
  private chipsStill = (): boolean => !this.chips.some((c) => c.move);
  /** After the first roll of a game the chips appear in the middle and go to their holes, the dealer's first and then clockwise. */
  private *chipsIn(): Script {
    const s = this.s;
    if (!this.chips.length || this.chips[0].on) return;
    const four = this.chips.slice(0, 4);
    this.caption = 'The identity chips take their places';
    four.forEach((c, i) => {
      c.on = true;
      c.seat = (this.dealer + 3 * i) % 4;
      c.move = { from: { p: this.seatPoint(c.seat, -6, 0.6, 6), q: this.seatQuat(c.seat) }, t: -i * s.icStagger, dur: Math.max(0.05, s.icTime), flips: Math.round(s.icFlips), grow: 1 };
    });
    yield this.chipsStill;
    this.caption = '';
    yield 0.25;
  }
  /** After a round every chip goes one hole on, clockwise, and with it the deal. */
  private *chipsOn(to = (this.dealer + 3) % 4, pass = false): Script {
    const s = this.s;
    if (!this.chips.length) return;
    if (!this.chips[0].on) { yield* this.identities(); return; }
    // Rolled values stay with their players; only the deal goes on.
    if (this.idShown && !pass) { this.dealer = to; return; }
    this.caption = 'The identity chips move on';
    const from = this.chips.map((c) => this.holeOf(c.seat, c.slot));
    this.dealer = to;
    this.chips.forEach((c, i) => {
      if (!c.on) return;
      c.seat = this.idShown ? (c.seat + 3) % 4 : (this.dealer + 3 * i) % 4;
      c.move = { from: from[i], t: -i * s.icStagger, dur: Math.max(0.05, s.icTime), flips: Math.round(s.icFlips), grow: 0 };
    });
    if (this.idShown && this.idPlan) { const was = this.idPlan; this.idPlan = { ...was, seats: was.seats.map((_x, seat) => was.seats[(seat + 1) % 4]), three: was.three?.map((t) => ({ ...t, seat: (t.seat + 3) % 4 })) }; }
    yield this.chipsStill;
    this.caption = '';
  }
  private *chipsAway(): Script {
    this.chips.forEach((c, i) => { if (c.on) c.move = { from: this.holeOf(c.seat, c.slot), t: -i * this.s.icStagger * 0.5, dur: Math.max(0.05, this.s.icTime * 0.6), flips: 0, grow: -1 }; });
    yield this.chipsStill;
    for (const c of this.chips) c.on = false;
  }
  /**
   * The chips take their places after the wall is broken. With the identity dice everyone throws one first, and their chip shows what it says;
   * it stays with them until the next roll. `again` = roll also if there are values already.
   */
  private *identities(again = false): Script {
    const look = this.idLook, plan = !look ? null : this.game && !this.game.paused ? this.planNow : !again && this.idShown && this.idPlan ? this.idPlan : look.three ? this.ownThree(look.keys)
      : { roll: `own ${Math.random()}`, seats: [0, 1, 2, 3].map(() => ({ key: look.keys[Math.floor(Math.random() * look.keys.length)], rolls: true })) };
    if (!look || !plan) {
      if (this.idShown) { yield* this.chipsAway(); this.idShown = ''; this.dressChips(); }
      yield* this.chipsIn();
      return;
    }
    if (!this.chips.length) return;
    if (this.idShown === plan.roll && this.chips[0].on) { yield* this.idMove(plan); return; }
    if (this.chips[0].on) yield* this.chipsAway();
    this.idPlan = plan;
    if (plan.three) { yield* this.rollThree(plan); return; }
    const seats = [0, 1, 2, 3].filter((x) => plan.seats[x]?.rolls), size = this.idSize;
    if (seats.length) {
      this.caption = 'Everyone rolls for their identity';
      const from = seats.map((seat) => { const sides = look.keys.flatMap((k, i) => (k === plan.seats[seat]!.key ? [i] : [])); return { seat, side: sides[Math.floor(Math.random() * sides.length)] ?? 0 }; });
      this.idRoll = { path: throwIdentity(look.sides, size, Math.max(5, this.s.idForce), this.pit(), from), t: 0, seats, gone: 0 };
      this.ev.onSound('dice', 1);
      yield () => !this.idRoll || this.idRoll.t >= this.idRoll.path.time;
      yield Math.max(0, this.s.idRead);
    }
    this.idShown = plan.roll;
    this.chips.forEach((c, i) => {
      const at = seats.indexOf(i), last = at >= 0 ? this.idRoll?.path.path[at].at(-1) : undefined;
      c.seat = i % 4; c.on = i < 4 && Boolean(plan.seats[i]); c.key = plan.seats[i]?.key;
      if (c.on) c.move = { from: last ? { p: last.p.clone().setY(size * 0.4), q: this.seatQuat(i) } : { p: this.seatPoint(i, -6, 0.6, 6), q: this.seatQuat(i) }, t: -i * this.s.icStagger, dur: Math.max(0.05, this.s.icTime), flips: Math.round(this.s.icFlips), grow: 1 };
    });
    this.dressChips();
    this.caption = 'Their chips show what they rolled';
    if (this.idRoll) this.idRoll.gone = 0.001;
    yield this.chipsStill;
    this.idRoll = null;
    this.caption = '';
    yield 0.25;
  }
  /** Three dice each on this page alone. */
  private ownThree(keys: string[]): IdPlan {
    const order = [0, 1, 2, 3].map((i) => (this.dealer + 3 * i) % 4), all = SLOTS.map((kind) => keys.filter((k) => k.startsWith(`${kind}:`)));
    return { roll: `own ${Math.random()}`, seats: [], three: rollThree(order, all).throws.map((t) => ({ seat: t.player, keys: t.shown })) };
  }
  /** What every player ends up with, by hole. */
  private threeKeys(plan: IdPlan): Array<Array<string | undefined>> {
    const out: Array<Array<string | undefined>> = [[], [], [], []];
    for (const t of plan.three ?? []) t.keys.forEach((k, slot) => { if (k) out[t.seat][slot] = k; });
    return out;
  }
  private setThree(plan: IdPlan, on: boolean): void {
    const keys = this.threeKeys(plan);
    this.chips.forEach((c, i) => { c.seat = i % 4; c.key = keys[c.seat][c.slot]; c.on = on && Boolean(c.key); c.move = undefined; });
    this.idShown = plan.roll;
    this.dressChips();
  }
  /** Everyone throws the three dice, the dealer first and then clockwise. What counts goes to their holes as a chip; a value somebody has already is thrown again. */
  private *rollThree(plan: IdPlan): Script {
    this.setThree(plan, false);
    const throws = plan.three!, size = this.dieSize, pit = this.pit(), places = this.places();
    this.parked = false;
    for (let n = 0; n < throws.length; n++) {
      const { seat, keys } = throws[n], more = throws[n + 1]?.seat === seat, again = throws[n - 1]?.seat === seat;
      const slots = SLOTS.flatMap((_k, slot) => (keys[slot] ? [slot] : [])), which = slots.map((slot) => DIE_KINDS.indexOf(SLOTS[slot]));
      this.caption = again ? 'Taken already: roll again' : `${seat ? `${SEATS[seat]} rolls` : 'You roll'} color, shape and fill`;
      const lay = which.map((i) => (this.dice[i].mesh.visible ? lying(this.dice[i].die, size / 2) : null));
      const thrown = throwDice(which.length, size, Math.max(5, this.s.diceForce), (seat * Math.PI) / 2);
      this.fromHand(thrown, pit);
      this.showDice(which, thrown, pit, slots.map((slot) => sideOf(dieValue(SLOTS[slot], keys[slot]!.slice(SLOTS[slot].length + 1)))));
      if (lay.some(Boolean)) { // picked up first
        which.forEach((i, k) => { const d = this.dice[i], from = lay[k]; if (from) d.move = { from, to: { p: d.die.p.clone(), q: d.die.q.clone() }, t: 0, dur: 0.35, high: size * 1.5 }; });
        yield () => !which.some((i) => this.dice[i].move);
      }
      this.rolling = true;
      this.tintDice();
      this.ev.onSound('dice', 1);
      yield () => !this.rolling;
      this.tintDice();
      for (const i of which) { const d = this.dice[i]; d.move = { from: { p: d.die.p.clone(), q: d.die.q.clone() }, to: lying(d.die, size / 2), t: 0, dur: 0.12 }; }
      yield () => !which.some((i) => this.dice[i].move);
      const kept = slots.filter((slot) => !more || !throws[n + 1].keys[slot]);
      yield Math.max(0, this.s.idRead) * (kept.length ? 0.6 : 0.3);
      kept.forEach((slot, k) => {
        const c = this.chips[slot * 4 + seat], i = DIE_KINDS.indexOf(SLOTS[slot]), d = this.dice[i];
        c.on = true;
        c.move = { from: { p: d.die.p.clone().setY(size + 0.4), q: this.seatQuat(seat) }, t: -k * this.s.icStagger, dur: Math.max(0.05, this.s.icTime), flips: Math.round(this.s.icFlips), grow: 1 };
        // Out of the way of the ones that are thrown again.
        if (more) d.move = { from: lying(d.die, size / 2), to: { p: places[i] ?? d.die.p.clone(), q: square(d.die.q) }, t: 0, dur: 0.6, high: 2 * this.size.t * this.k + size * 0.9 + 1.5, gone: !places[i] };
      });
      yield () => !this.dice.some((d) => d.move);
    }
    yield this.chipsStill;
    this.caption = '';
    this.parkDice(true, [0, 1, 2]);
    yield () => !this.dice.some((d) => d.move);
    yield 0.25;
  }
  /** The values were passed on around the table: every chip goes to the player who has its value now. */
  private *idMove(plan: IdPlan): Script {
    if (plan.three) { this.idPlan = plan; return; } // those stay with their players
    const free = [0, 1, 2, 3].filter((seat) => !this.chips.some((c) => c.on && c.seat === seat && c.key === plan.seats[seat]?.key));
    const loose = this.chips.filter((c) => c.on && c.key !== plan.seats[c.seat]?.key);
    this.idPlan = plan;
    for (const c of loose) {
      const n = free.findIndex((seat) => plan.seats[seat]?.key === c.key);
      if (n < 0) continue;
      const from = this.holeOf(c.seat, c.slot);
      c.seat = free.splice(n, 1)[0];
      c.move = { from, t: 0, dur: Math.max(0.05, this.s.icTime), flips: Math.round(this.s.icFlips), grow: 0 };
    }
    yield this.chipsStill;
  }
  /** From side to side, but never too large for the space between the walls. */
  private get idSize(): number { return Math.max(0.5, Math.min(this.s.idSize, Math.min(...this.pit().map((w) => w.d)) / 3)); }
  /** The identities are set from the start, in the way that is switched on: everyone's own die, three dice each, or the specials themselves with the Clover for the dealer. */
  private *idStep(ask: DealerAsk | null): Script {
    const each = this.idLook && !this.idLook.three;
    if (this.chips.some((c) => c.on)) yield* this.chipsAway();
    if (this.phase !== 'walls' && this.phase !== 'broken') { this.wallsNow(); yield 0.3; }
    if (each) { yield* this.identities(true); return; }
    // First somebody has to be the dealer: whoever draws the Clover, or whoever the dealer die picks.
    if (ask) { this.hideDice(); yield* this.drawDealer(ask, true); }
    this.decide = !ask;
    yield* this.rollDealer();
    yield* this.identities(true);
    this.decide = null;
  }
  private *newGame(): Script {
    yield* this.chipsAway();
    this.dealer = 0;
    this.idShown = ''; if (!this.game) this.idPlan = null;
    this.dressChips();
    this.dealNow();
  }

  setTile(model: Part[]): void {
    // The same model can come back later, so it is left as it is.
    const parts = model.map((p) => ({ ...p, geometry: p.geometry.clone(), material: p.material.clone() }));
    this.dropLooks();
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
    this.skin();
    this.wake();
  }

  // ----- settings -----

  /** New settings from the page. Where only the camera differs, nothing on the table has to be built again. */
  setSettings(s: Settings): void {
    const was = this.s, cam = (k: string) => k.startsWith('cam') || k === 'fps';
    if ((Object.keys(s) as Array<keyof Settings>).some((k) => !cam(k) && s[k] !== was[k])) { this.apply(s); return; }
    this.s = s;
    this.keepBehind(was);
    this.redraw();
  }
  apply(s: Settings): void {
    const was = this.s;
    this.s = s;
    if (s.icModel !== this.chipModel && this.tableChip) { this.dropLooks(); this.makeChips(); }
    this.refit();
    if (s.diceColor !== was.diceColor) this.tintDice();
    if (s.dieBorder !== was.dieBorder) this.paintColorDie();
    if (this.parked && !this.dice.some((d) => d.move)) { if (this.sweep.moved) this.sweep.on = true; else this.parkDice(false); }
    this.keepBehind(was);
    if (s.rows !== this.inRows) { this.resume(); this.sortDiscards(s.rows); }
    if (this.wash) this.wash.rules = { ...this.washRules(1), time: this.wash.rules.time };
    const shine = (v: number) => Math.min(1, Math.max(0.02, 1 - v / 100));
    this.sun.intensity = s.lightPower;
    const a = (s.lightTurn * Math.PI) / 180, e = (s.lightHeight * Math.PI) / 180;
    this.sun.position.set(Math.sin(a) * Math.cos(e) * 120, Math.sin(e) * 120, -Math.cos(a) * Math.cos(e) * 120);
    this.sun.castShadow = s.shadows;
    this.sun.shadow.intensity = Math.min(1, s.shadowDark);
    this.sun.shadow.radius = s.cel ? 0.4 : s.shadowSoft;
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
    for (const c of this.chips) c.face.roughness = c.body.roughness = shine(s.tileShine);
    this.skin();
    this.shapeMarks(true);
    this.wake();
  }
  private markEdge = 0;
  /**
   * The color under the discards. As wide as set, but never thinner than one point of the screen: from farther away the line would break up into specks.
   * The tiles are rounded at the bottom, so 0.083 cm of the color shows inside their outline already.
   */
  private shapeMarks(anew = false): void {
    const s = this.s, k = this.k, point = (2 * Math.tan((this.camera.fov * Math.PI) / 360) * s.camDist) / Math.max(1, this.renderer.domElement.height);
    const edge = (s.markEdge > 0 ? Math.max(s.markEdge, point) : -0.2) - 0.083;
    if (!anew && Math.abs(edge - this.markEdge) < 0.004) return;
    this.markEdge = edge;
    const w = (this.size.w * k) / 2 + edge, h = (this.size.h * k) / 2 + edge, r = Math.max(0.05, 0.35 * k + edge), sh = new THREE.Shape();
    sh.moveTo(-w + r, -h).lineTo(w - r, -h).absarc(w - r, -h + r, r, -Math.PI / 2, 0).lineTo(w, h - r).absarc(w - r, h - r, r, 0, Math.PI / 2).lineTo(-w + r, h).absarc(-w + r, h - r, r, Math.PI / 2, Math.PI).lineTo(-w, -h + r).absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
    this.marks.geometry.dispose();
    this.marks.geometry = new THREE.ShapeGeometry(sh, 6);
    this.wake();
  }

  // ----- the deal -----

  /** Normal or cel shaded: the same shapes, colors and pictures with other materials, so it can change at any moment. */
  private skin(): void {
    const s = this.s, on = s.cel;
    if (on) {
      const n = Math.max(1, Math.round(s.celSteps));
      if (this.steps?.image.width !== Math.min(64, n)) { this.steps?.dispose(); this.steps = stepsTexture(n); }
      // Lamp and darkest step add up to the full color; the light sliders still count, measured against where they start.
      const dark = Math.min(1, Math.max(0, s.celDark / 100)), sun = (s.lightPower / DEFAULTS.lightPower) * s.exposure, room = (s.roomLight / DEFAULTS.roomLight) * s.exposure;
      this.sun.intensity = Math.PI * dark * sun;
      this.ambient.intensity = Math.PI * (1 - dark) * room;
      this.handSun.intensity = Math.PI * dark * s.handLight;
      this.handFill.intensity = Math.PI * (1 - dark) * s.handLight;
      (this.line.uniforms.color.value as THREE.Color).set(s.colLine || '#0b0f0d');
    } else this.ambient.intensity = 0;
    const outline = on && s.celLine > 0;
    if (outline && !this.lines.length) this.drawLines();
    for (const l of this.lines) l.mesh.visible = outline;
    for (const sc of [this.scene, this.handScene]) sc.traverse((o) => {
      const mesh = o as THREE.Mesh, own = (mesh.userData.own ?? mesh.material) as THREE.MeshStandardMaterial | undefined;
      if (!mesh.isMesh || !own?.isMeshStandardMaterial) return;
      mesh.userData.own = own;
      if (!on) { mesh.material = own; return; }
      let toon = this.toons.get(own);
      if (!toon) { toon = toonOf(own); this.toons.set(own, toon); }
      if (toon.map !== own.map || !toon.gradientMap) toon.needsUpdate = true;
      toon.map = own.map; toon.gradientMap = this.steps;
      // In the normal look the lamp and the gloss lift every color a little: the same lift here, so nothing changes color when you switch.
      const light = own.color.r + own.color.g + own.color.b > 1.5;
      toon.color.copy(own.color).multiplyScalar(light ? 1.1 : 1.45);
      toon.emissive.setScalar(0.02 * (s.roomLight / DEFAULTS.roomLight) * s.exposure);
      mesh.material = toon;
    });
  }
  /** The outlines follow their shapes: a tile's line shares the places of all tiles, a die's line hangs on the die. */
  private drawLines(): void {
    const add = (of: THREE.Mesh, to: THREE.Object3D) => {
      addAround(of.geometry);
      let mesh: THREE.Mesh;
      if ((of as THREE.InstancedMesh).isInstancedMesh) { const i = new THREE.InstancedMesh(of.geometry, this.line, 1); i.instanceMatrix = (of as THREE.InstancedMesh).instanceMatrix; mesh = i; } else mesh = new THREE.Mesh(of.geometry, this.line);
      mesh.frustumCulled = false;
      to.add(mesh);
      this.lines.push({ mesh, of });
    };
    for (const m of [...this.tableGroup.children] as THREE.Mesh[]) add(m, this.tableGroup);
    this.sets.forEach((set, i) => set.meshes.forEach((m) => add(m, i ? this.handScene : this.scene)));
    for (const d of this.dice) add(d.mesh.children[0] as THREE.Mesh, d.mesh);
    for (const c of this.chips) add(c.mesh.children[0] as THREE.Mesh, c.mesh);
  }
  /** New models need new lines and materials. */
  private dropLooks(): void {
    for (const l of this.lines) l.mesh.removeFromParent();
    this.lines = [];
    for (const t of this.toons.values()) t.dispose();
    this.toons.clear();
  }

  private get k(): number { return Math.max(0.01, this.s.tileSize / 100); }
  /**
   * Where the walls and hands stand. The distances from the settings hold as long as the tiles fit; larger tiles need longer walls, which then
   * stand farther out, and the hands behind them move out too, up to the rim.
   */
  private get fit() { return this.fitAt(this.bend); }
  /** `bend` = how much of their angle and shift the walls have (see below). */
  private fitAt(bend: number): { wall: number; hand: number; gap: number; row: number; rowGap: number; low: boolean; over: number; small: boolean } {
    const s = this.s, k = this.k, W = this.size.w * k, H = this.size.h * k, T = this.size.t * k, R = this.feltHalf;
    const half = this.wallHalf;
    // The gap at the break is kept where there is room for it behind the wall.
    const auto = this.wallAuto, wall = auto + s.wallY * bend;
    const per = Math.max(1, Math.round(s.rowTiles)), rows = Math.max(1, Math.round(s.rowCount)), rowHalf = (per * (W + s.rowGap) - s.rowGap) / 2;
    // How far the walls reach in and out, turned as they are; the one that reaches farthest counts for all.
    let front = Infinity, outer = 0, back = 0, left = 0;
    for (let seat = 0; seat < 4; seat++) {
      const t = this.turnOfWall(seat, bend), sin = Math.sin(t.a), z = wall + t.z, deep = (H / 2) * Math.abs(Math.cos(t.a)), off = Math.abs(t.x - H / 2), all = half * Math.abs(sin);
      front = Math.min(front, z - deep - Math.min(half, rowHalf + off) * Math.abs(sin));
      outer = Math.max(outer, z + deep + all);
      back = Math.max(back, z + deep + Math.min(half, 6.5 * W + off) * Math.abs(sin));
      left = Math.max(left, z + deep + half * Math.max(0, sin));
    }
    // Rows of discards keep clear of the wall and of the rows of the neighbors.
    const most = front - H - (rows - 1) * (H + s.rowGap) - rowHalf - 0.05;
    const hand = Math.max(s.handDist, Math.min(back + T / 2 + 0.3, R - T / 2)), rowGap = Math.min(s.rowDist, Math.max(0.1, most));
    return {
      wall, hand, rowGap, row: front - H / 2 - rowGap,
      gap: Math.max(0, Math.min(s.breakGap, auto - half)),
      low: outer + H + 0.4 <= R,
      over: left - (R - s.setEdge - H), small: auto + H / 2 > R - s.setEdge - H + 0.005,
    };
  }
  /** Walls are built straight (0) and get their angle and shift (1) once they are complete, all four together. `bending`: on the way there. */
  private bend = 1;
  private bending: { t: number; dur: number } | null = null;
  /** A different little turn and shift for every wall, as parts (-1 to 1) of what the settings allow. Drawn anew when walls are built. */
  private jitter: Array<{ a: number; x: number; z: number }> = [];
  private newJitter(): void { const r = () => Math.random() * 2 - 1; this.jitter = SEATS.map(() => ({ a: r(), x: r(), z: r() })); }
  /** Half the length of a wall. */
  private get wallHalf(): number { return (Math.ceil(Math.ceil(this.wallTiles / 4) / 2) * (this.size.w * this.k + this.s.wallGap)) / 2 + 0.02; }
  /** How far from the middle the walls stand before they are shifted. The gap at the break is kept where there is room for it behind the wall. */
  private get wallAuto(): number {
    const s = this.s, half = this.wallHalf;
    return Math.max(WALL_DIST, half, Math.min(half + s.breakGap, this.feltHalf - s.setEdge - 1.5 * this.size.h * this.k));
  }
  /**
   * How a player's wall is turned (around its own middle) and shifted, seen by that player: x = to the right, z = toward them.
   * However large the settings are, a wall stops at the edge of the table.
   */
  private turnOfWall(seat: number, bend = this.bend): { a: number; x: number; z: number } {
    const s = this.s, j = this.jitter[seat] ?? { a: 0, x: 0, z: 0 }, H = this.size.h * this.k, long = this.wallHalf + s.breakGap / 2, wall = this.wallAuto + s.wallY * bend;
    const a = (bend * (s.wallAngle + j.a * s.wallAngleRandom) * Math.PI) / 180, sin = Math.abs(Math.sin(a)), cos = Math.abs(Math.cos(a));
    const side = Math.max(0, this.feltHalf - long * cos - (H / 2) * sin), out = this.feltHalf - long * sin - (H / 2) * cos - wall;
    const x = bend * (s.wallX + j.x * s.wallShiftRandom) - H / 2, z = bend * j.z * s.wallShiftRandom;
    return { a, x: Math.max(-side, Math.min(side, x)) + H / 2, z: Math.min(out, z) };
  }
  /** Whether complete walls would run into each other at the corners. */
  private wallsCross(): boolean {
    const H = this.size.h * this.k, wall = this.fitAt(1).wall, pitch = this.size.w * this.k + this.s.wallGap;
    const box = SEATS.map((_n, seat) => {
      const t = this.turnOfWall(seat, 1), c = this.seatPoint(seat, t.x - H / 2, 0, wall + t.z);
      return boxAt(c.x, c.z, t.a + (seat * Math.PI) / 2, ((this.ring.find((p) => p.seat === seat)?.len ?? 0) * pitch) / 2, H / 2);
    });
    return box.some((A, i) => box.some((B, n) => n > i && !boxesApart(A, B, 0.1)));
  }
  private fitted = { w: 0, h: 0, t: 0 };
  /** After a change of the tile size: what already lies loose on the table spreads out (or moves together) with it. */
  private refit(): void {
    const k = this.k, now = { w: this.size.w * k, h: this.size.h * k, t: this.size.t * k }, was = this.fitted;
    if (now.w === was.w && now.h === was.h && now.t === was.t) {
      // Walls moved or turned into the discards push them along.
      const r = this.rules, bodies = this.discards.filter((t) => t.body && !t.fly).map((t) => t.body!);
      const caught = this.inRows ? [] : bodies.filter((b) => intoPit(b, r));
      for (const b of caught) { b.awake = true; b.t = 0; }
      if (caught.length) for (let q = 0; q < 900 && step(bodies, r, 1 / 240); q++);
      return;
    }
    this.fitted = now;
    if (!was.w || !this.tiles.length) return;
    // In the middle of a shuffle or of showing a won hand there is no sensible in-between: a fresh table.
    if (this.script && (this.wash || this.phase === 'won')) { this.halt(); if (this.game && !this.game.paused) this.placeAll(this.lastView()); else this.dealNow(); return; }
    const f = Math.max(now.w / was.w, now.h / was.h), R = this.feltHalf - Math.hypot(now.w, now.h) / 2;
    const at = (v: number) => Math.max(-R, Math.min(R, v * f));
    for (const t of this.tiles) {
      if (t.pose) t.pose.p.set(at(t.pose.p.x), t.pose.p.y * (now.t / was.t), at(t.pose.p.z));
      if (t.place.at === 'won') t.place = { ...t.place, x: t.place.x * (now.w / was.w) };
      if (t.place.at === 'show') t.place = { ...t.place, x: t.place.x * (now.w / was.w), raise: t.place.raise * (now.w / was.w), width: t.place.width * (now.w / was.w) };
    }
    const bodies = this.discards.filter((t) => t.body && !t.fly).map((t) => t.body!), r = this.rules;
    for (const b of bodies) { b.x *= f; b.z *= f; intoPit(b, r); b.awake = true; b.t = 0; }
    if (!this.inRows) for (let q = 0; q < 900 && step(bodies, r, 1 / 240); q++);
  }
  private get rules(): SlideRules {
    const k = this.k;
    return {
      hw: (this.size.w * k) / 2, hd: (this.size.h * k) / 2, thick: this.size.t * k,
      pit: this.pit(),
      grip: Math.max(0.01, this.s.tableGrip), gravity: GRAVITY, bounce: Math.min(0.95, this.s.bounce), nudge: this.s.nudge / 100, hitBounce: this.s.hitBounce, scrape: this.s.scrape,
    };
  }

  setDeck(types: number[], check: SetCheck): void {
    this.check = check;
    if (this.game) return; // the game brings its own tiles
    this.bag = types.slice(0, MAX);
    this.handSize = 13;
    this.halt();
    this.tiles = [];
    this.dealNow();
  }

  /** Ends whatever is playing at once. */
  private halt(): void { this.script = null; this.trial = null; this.decide = null; this.raised = []; this.wait = 0; this.wash?.free(); this.wash = null; this.frozen = false; this.caption = ''; }

  /** The whole deck in walls, without showing how. */
  private wallsNow(): void {
    const order = [...this.bag];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    this.clearSeats();
    this.bend = 1;
    this.bending = null;
    this.newJitter();
    this.wallTiles = order.length;
    this.wall = order.map((type, slot) => ({ type, place: { at: 'wall', slot }, lift: 0 }));
    this.tiles = [...this.wall];
    this.breakAt = 0;
    this.phase = 'walls';
    this.hideDice();
  }
  private hideDice(): void { this.idRoll = null; this.diceThrow = null; this.rolling = false; this.parked = false; this.sweep = { ...this.sweep, hand: null, on: false, moved: false }; for (const d of this.dice) { d.mesh.visible = false; d.move = undefined; } }

  /**
   * The break, by the usual Hong Kong rule: count the players from the dealer (= 1) in turn order up to the total of the three dice;
   * then count that many stacks from the right end of that player's wall. The deal starts at the next stack and goes on clockwise.
   */
  private breakFor(total: number): { seat: number; first: number } {
    const seat = (this.dealer + total - 1) % 4;
    return { seat, first: this.ring.find((p) => p.seat === seat)?.stack ?? 0 };
  }
  /** Numbers the tiles of the wall from the break on; none of them moves. */
  private breakWall(total: number): void {
    const ring = this.ring, n = Math.max(1, ring.length), stack = (this.breakFor(total).first + total) % this.stacks;
    const at = Math.max(0, ring.findIndex((p) => p.stack === stack));
    for (const t of this.wall) t.place = { at: 'wall', slot: ((t.place as { slot: number }).slot + this.breakAt - at + n) % n };
    this.breakAt = at;
    this.wall.sort((a, b) => (a.place as { slot: number }).slot - (b.place as { slot: number }).slot);
    this.phase = 'broken';
  }
  private clearSeats(): void {
    this.held = null;
    this.ownOrder = false;
    this.hands = [[], [], [], []];
    this.melds = [[], [], [], []];
    this.discards = [];
    this.hover = -1;
    this.raised = [];
  }

  /** A dealt table without showing the deal, with the exposed sets and discards the settings ask for. */
  dealNow(): void {
    this.wallsNow();
    this.broke = [0, 0, 0].map(() => 1 + Math.floor(Math.random() * 6));
    this.breakWall(this.broke.reduce((n, v) => n + v, 0));
    this.arrange();
    for (let i = 0; i < this.handSize; i++) for (let seat = 0; seat < 4; seat++) { const t = this.wall.shift(); if (t) this.toHand(t, seat); }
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
      this.aim(t, seat, { p: this.seatPoint(seat, 0, 5, this.fit.hand), q: FLAT.clone() });
      this.touchDown(t, false);
      if (this.inRows) { t.move = undefined; continue; }
      const bodies = this.discards.map((d) => d.body!);
      for (let q = 0; q < 900 && step(bodies, this.rules, 1 / 240); q++);
    }
    const mine = this.wall.shift();
    if (mine) this.toHand(mine, 0);
    this.diceNow();
    this.wake();
  }

  /**
   * While the walls are still face down: trades tiles so that your hand will be worth looking at (two sets, a pair and two sets that
   * miss one tile). Everything else stays as shuffled.
   */
  private arrange(): void {
    // Your tiles: one block of four in each of the first three rounds, then the first single one.
    const mine = this.dealOrder().filter((d) => d.seat === 0).slice(0, 12).map((d) => this.wall[d.i]).filter(Boolean);
    if (mine.length < 12 || this.handSize < 13) return;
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

  /** The order tiles leave the wall in: four at a time three times around, one each, and one more for the dealer, who also starts. */
  private dealOrder(): Array<{ i: number; seat: number; block: number }> {
    const out: Array<{ i: number; seat: number; block: number }> = [];
    const fours = Math.floor(this.handSize / 4), rounds = fours + (this.handSize % 4);
    let block = 0;
    for (let r = 0; r < rounds; r++) for (let n = 0; n < 4; n++, block++) for (let q = 0; q < (r < fours ? 4 : 1); q++) out.push({ i: out.length, seat: (this.dealer + n) % 4, block });
    out.push({ i: out.length, seat: this.dealer, block });
    return out;
  }

  private toHand(t: Tile3, seat: number): void { t.place = { at: 'hand', seat }; t.body = undefined; t.fly = undefined; this.hands[seat].push(t); }
  private sortHand(): void { if (!this.ownOrder && (!this.game || this.game.paused)) this.hands[0].sort((a, b) => a.type - b.type); }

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

  /**
   * All places in the walls. Everyone's wall gets the same number of tiles, so the four look the same to their players: when a quarter of the deck
   * is an odd number, every wall ends with a single tile at its left end. Only a deck that cannot be divided by four has walls of different length.
   */
  private get ring(): WallPart[] {
    if (this.parts.length !== this.wallTiles) {
      this.parts = [];
      let stack = 0;
      for (let side = 0; side < 4; side++) {
        const n = Math.floor(this.wallTiles / 4) + (side < this.wallTiles % 4 ? 1 : 0), len = Math.ceil(n / 2);
        // The wall is taken clockwise, each side from that player's right.
        for (let x = 0; x < n; x++) this.parts.push({ seat: (4 - side) % 4, i: Math.floor(x / 2), len, top: x % 2 === 0 && x < n - 1, stack: stack + Math.floor(x / 2) });
        stack += len;
      }
    }
    return this.parts;
  }
  /** How many stacks the complete walls have. */
  private get stacks(): number { return (this.ring[this.ring.length - 1]?.stack ?? 0) + 1; }
  /** Which place in the walls a slot is, counted from the break. */
  private slotAt(slot: number): WallPart {
    const ring = this.ring;
    return ring[(slot + this.breakAt) % Math.max(1, ring.length)] ?? { seat: 0, i: 0, len: 1, top: false, stack: 0 };
  }

  private homeOf(t: Tile3): Pose {
    const k = this.k, W = this.size.w * k, H = this.size.h * k, T = this.size.t * k, s = this.s, fit = this.fit;
    const pl = t.place;
    if (pl.at === 'wall') {
      const { seat, i, len, top } = this.slotAt(pl.slot);
      // Without room for a second row in front of the wall, its tiles go on top right away.
      const low = pl.low && fit.low;
      // Each side is shifted a little so its end closes the corner, like a real wall.
      let x = ((len - 1) / 2 - i) * (W + s.wallGap);
      // Once broken, the end of the wall stands a little apart from where the deal starts.
      if (this.phase !== 'walls' && this.phase !== 'loose' && this.phase !== 'none') { const at = this.slotAt(0); if (at.seat === seat && i < at.i) x += fit.gap; }
      const turn = this.turnOfWall(seat), out = low ? H + 0.4 : 0, sin = Math.sin(turn.a), cos = Math.cos(turn.a);
      return {
        p: this.seatPoint(seat, turn.x - H / 2 + x * cos + out * sin, T * (top && !low ? 1.5 : 0.5), fit.wall + turn.z - x * sin + out * cos),
        q: new THREE.Quaternion().setFromAxisAngle(UP, (seat * Math.PI) / 2 + turn.a).multiply(FACE_DOWN),
      };
    }
    const slot = pl.at === 'hand' && pl.seat === 0 ? this.slotOf(t) : undefined;
    if (slot) return this.slotPose(slot, this.hands[0].indexOf(t));
    if (pl.at === 'hand' && pl.seat === 0) return this.handPose(this.hands[0].indexOf(t), t.lift);
    if (pl.at === 'hand' || pl.at === 'set') {
      const sets = this.melds[pl.seat], R = this.feltHalf - s.setEdge;
      // Exposed sets lie against the rim on their owner's side, from the owner's left corner on.
      const start = (g: number) => -R + sets.slice(0, g).reduce((n, x) => n + x.length * W + s.setGap, 0);
      if (pl.at === 'hand') {
        // The row keeps its place while tiles come and go: it is laid out for a full hand, and makes way when the exposed sets reach it.
        const full = this.handSize - sets.length * 3, hand = this.hands[pl.seat], i = hand.indexOf(t), drawn = hand.length % 3 === 2 && i === hand.length - 1 && i >= full;
        const apart = this.gapsBefore(pl.seat, t), wide = apart === null ? 0 : W * 0.6; // wide enough to be seen from the side
        const left = Math.max((-full * W - 3 * wide) / 2, sets.length ? start(sets.length) + 0.5 : -Infinity);
        return { p: this.seatPoint(pl.seat, left + (i + 0.5) * W + (apart ?? 0) * wide + (drawn && (apart === null || this.game?.drawn[pl.seat] === t) ? 0.6 : 0), H / 2 + t.lift * s.raiseUp, fit.hand), q: this.seatQuat(pl.seat) };
      }
      const g = sets.findIndex((x) => x.includes(t));
      return { p: this.seatPoint(pl.seat, start(g) + (sets[g].indexOf(t) + 0.5) * W, T / 2, R - H / 2), q: this.seatQuat(pl.seat).multiply(FLAT) };
    }
    if (pl.at === 'won') return { p: this.seatPoint(pl.seat, pl.x, T / 2, Math.min(fit.hand, this.feltHalf - H / 2)), q: this.seatQuat(pl.seat).multiply(FLAT) };
    if (pl.at === 'show') {
      const tan = Math.tan((this.camera.fov * Math.PI) / 360), d = pl.width / (Math.max(0.05, s.showSize / 100) * 2 * tan * this.camera.aspect);
      return { p: new THREE.Vector3(pl.x, 0.1 * d * tan + pl.raise, -d).applyMatrix4(this.camera.matrixWorld), q: this.camera.quaternion.clone() };
    }
    if (pl.at === 'loose') return this.wash ? this.wash.pose(this.washed.get(t)!) : { p: t.pose!.p.clone().setY(t.pose!.p.y + t.lift * 0.7), q: t.pose!.q.clone() };
    if (pl.at === 'discard' && this.inRows) return this.rowPose(t);
    const b = t.body!;
    const q = new THREE.Quaternion().setFromAxisAngle(UP, b.a).multiply(FLAT);
    if (b.h > 0 && t.tiltAxis) q.premultiply(new THREE.Quaternion().setFromAxisAngle(t.tiltAxis, Math.asin(Math.min(0.5, (b.h / (H / 2)) * 0.8))));
    return { p: new THREE.Vector3(b.x, T / 2 + b.h, b.z), q };
  }

  /**
   * Discards kept apart: each player's lie in rows in front of them, in the order thrown and the right way up for that player. The first row is the one
   * nearest to the middle; when all rows are full, the last one grows on to the right.
   */
  private rowPose(t: Tile3): Pose {
    const s = this.s, k = this.k, W = this.size.w * k, H = this.size.h * k, seat = t.by ?? 0;
    let nth = 0;
    for (const d of this.discards) { if (d === t) break; if ((d.by ?? 0) === seat) nth++; }
    const per = Math.max(1, Math.round(s.rowTiles)), rows = Math.max(1, Math.round(s.rowCount)), row = Math.min(rows - 1, Math.floor(nth / per)), i = nth - row * per;
    const fit = this.fit, z = fit.row - (rows - 1 - row) * (H + s.rowGap);
    return { p: this.seatPoint(seat, (i - (per - 1) / 2) * (W + s.rowGap), (this.size.t * k) / 2, z), q: this.seatQuat(seat).multiply(FLAT) };
  }

  /** The table as it is first seen. Your hand is fitted to this view, so it never changes while you look around. */
  private home = new THREE.PerspectiveCamera(36, 1, 1, 1000);
  /** Your hand hangs in front of the camera, so it always looks flat and sits at the bottom. */
  private handFrame() {
    this.home.aspect = this.camera.aspect;
    this.placeCamera({ ...this.s, camHeight: DEFAULTS.camHeight, camTurn: DEFAULTS.camTurn, camDist: DEFAULTS.camDist, camFov: DEFAULTS.camFov, camX: DEFAULTS.camX, camZ: DEFAULTS.camZ }, this.home);
    const s = this.s, k = this.k, W = this.size.w * k, H = this.size.h * k;
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const pitch = W + s.handGap, full = pitch * 14 + W * 0.5;
    // Far enough away that a full hand takes its share of the width, and never more than 40% of the height.
    const far = (part: number) => Math.max(full / (Math.max(0.05, part) * 2 * tan * this.camera.aspect), H / (0.4 * 2 * tan));
    const low = (dist: number) => -dist * tan + (s.handBottom / 100) * 2 * dist * tan + H / 2;
    let d = far(s.handWidth / 100), y = low(d), free = 1;
    // It also stays between the two identity chips nearest to you, where it would cover them.
    if (this.chips.length && s.icClear) {
      const seen = ({ p: at }: Pose) => {
        const x = at.clone().project(this.home), side = new THREE.Vector3(2.1, 0, 0).applyQuaternion(this.home.quaternion);
        return { y: x.y, x: Math.abs(at.addScaledVector(side, x.x > 0 ? -1 : 1).project(this.home).x) };
      };
      const near = [0, 1, 2, 3].map((seat) => seen(this.holeOf(seat))).sort((a, b) => a.y - b.y).slice(0, 2);
      // The second and third chip count only where they are level with the hand, not below it.
      if (this.idLook?.three) near.push(...this.holes.slice(4).map(seen).filter((n) => n.y * tan * d > y - H * 0.8 && n.y * tan * d < y + H * 0.6));
      if (near.some((n) => n.y * tan * d < y + H * 0.6)) {
        free = Math.max(0.2, Math.min(1, ...near.map((n) => n.x)));
        if (free < s.handWidth / 100) { d = far(free); y = low(d); }
      }
    }
    // Where your own exposed sets would be hidden behind it, the hand moves over to the right, as far as the window allows.
    let shift = 0;
    const sets = this.melds[0];
    if (sets.length) {
      const R = this.feltHalf - s.setEdge, half = tan * this.camera.aspect * d, w = (14 - sets.length * 3) * pitch + W * 0.5;
      const end = new THREE.Vector3(-R + sets.reduce((n, g) => n + g.length * W, 0) + (sets.length - 1) * s.setGap, this.size.t * k, R).project(this.home);
      if (end.x < 0 && end.x > -1 && end.y * tan * d < y + H / 2) shift = Math.max(0, Math.min(half * free - w / 2 - (free < 1 ? 0 : W * 0.1), end.x * half + W * 0.25 + w / 2));
    }
    return { d, tan, W, H, pitch, shift, y };
  }
  private handX(i: number, n: number, f: { pitch: number; W: number; shift: number }): number {
    const drawn = n % 3 === 2; // the tile just drawn stands a little apart
    const len = n * f.pitch + (drawn ? f.W * 0.5 : 0);
    return f.shift - len / 2 + (i + 0.5) * f.pitch + (drawn && i === n - 1 ? f.W * 0.5 : 0);
  }
  private handPose(i: number, lift: number): Pose {
    const f = this.handFrame();
    const held = this.held && this.hands[0][i] === this.held.t ? this.held : null;
    const p = new THREE.Vector3(held ? held.x : this.handX(i, this.hands[0].length, f), f.y + lift * this.s.handLift, -f.d);
    if (held) p.multiplyScalar(1 - (this.size.t * this.k * 1.05) / f.d); // it passes in front of the others
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (this.s.handTilt * Math.PI) / 180);
    return { p: p.applyMatrix4(this.camera.matrixWorld), q: q.premultiply(this.camera.quaternion) };
  }

  private poseOf(t: Tile3): Pose {
    const mine = (t.place.at === 'hand' && t.place.seat === 0) || t.place.at === 'show';
    if (t.fly) return this.overDice(this.keepClear(this.flyPose(t.fly), Math.min(1, (3 * t.fly.t) / t.fly.tf)), t.fly.t / t.fly.tf);
    const home = this.homeOf(t);
    const m = t.move;
    if (!m) return mine ? home : this.keepClear(home, 1);
    const part = Math.min(1, Math.max(0, m.t / Math.max(0.001, m.dur))), u = m.slide ? 1 - (1 - part) ** 2 : ease(part);
    const pose = { p: m.from.p.clone().lerp(home.p, u).add(new THREE.Vector3(0, Math.sin(Math.PI * u) * m.arc, 0)), q: m.from.q.clone().slerp(home.q, u) };
    if (m.over) return pose;
    // Tiles on their way from or to the front of the camera are not on the table yet, or not any more.
    const out = Math.max(Math.abs(m.from.p.x), Math.abs(m.from.p.z)) > this.feltHalf;
    return this.overDice(this.keepClear(pose, Math.min(1, out ? 3 * u : 1, mine ? 3 * (1 - u) : 1)), u);
  }
  /** A tile that passes the waiting dice (`u` = how far along it is) goes over them. */
  // ----- sweeping the dice -----

  /** The tiles the dice can run into, as they lie on the table now. `moving` = only those on their way, and where they go. */
  private tileBlocks(moving: boolean): Block[] {
    const k = this.k / 2, dims = [this.size.w * k, this.size.h * k, this.size.t * k], size = this.dieSize, out: Block[] = [];
    const add = (o: Pose, soft?: boolean) => {
      const m = new THREE.Matrix4().makeRotationFromQuaternion(o.q).elements;
      const low = o.p.y - dims[0] * Math.abs(m[1]) - dims[1] * Math.abs(m[5]) - dims[2] * Math.abs(m[9]);
      if (low > size * 1.05 || !this.dice.some((d) => Math.hypot(d.die.p.x - o.p.x, d.die.p.z - o.p.z) < 9 + size)) return;
      // The side that points up the most is the height; the other two are its outline.
      const up = [1, 5, 9].reduce((b, i, n) => (Math.abs(m[i]) > Math.abs(m[1 + 4 * b]) ? n : b), 0), [u, v] = [0, 1, 2].filter((i) => i !== up);
      out.push({ x: o.p.x, z: o.p.z, a: Math.atan2(-m[4 * u + 2], m[4 * u]), hx: dims[u], hz: dims[v], soft });
    };
    for (const t of this.tiles) {
      const goes = Boolean(t.move || t.fly || (t.body?.awake && !this.inRows));
      const mine = (t.place.at === 'hand' && t.place.seat === 0) || t.place.at === 'show';
      if (moving && !goes) continue;
      if (!mine || goes) add(this.poseOf(t));
      if (!goes || mine) continue;
      if (t.fly) add({ p: new THREE.Vector3(t.fly.to.x, dims[2], t.fly.to.z), q: new THREE.Quaternion().setFromAxisAngle(UP, t.fly.to.a).multiply(FLAT) }, true);
      else if (t.move) add(this.homeOf(t), true);
    }
    return out;
  }
  /** Returns whether a die moved. */
  private sweepTick(dt: number): boolean {
    const w = this.sweep, half = this.dieSize / 2;
    if (!this.parked || this.dice.some((d) => d.move && d.move.t < d.move.dur)) return false;
    const seen = this.dice.filter((d) => d.mesh.visible).map((d) => d.die);
    if (!seen.length) return false;
    if (!w.on && !w.hand) {
      // A tile comes along: the dice only care if it touches them.
      const goes = this.tiles.some((t) => t.move || t.fly || t.body?.awake);
      if (!goes && !w.look) return false;
      w.look = goes;
      const blocks = this.tileBlocks(goes);
      if (!blocks.length || !seen.some((d) => touches(d, half, blocks, goes ? 0 : 0.12))) return false;
      w.on = true;
    }
    w.moved ||= w.on || Boolean(w.hand?.under.size);
    w.t = w.hand ? 0 : w.t + dt;
    const blocks = this.tileBlocks(false), rim = this.feltHalf - 0.05, glide = Math.max(0.05, this.s.sweepGlide / 100), n = Math.max(1, Math.ceil(dt * 600)), from = w.hand && { x: w.hand.x, z: w.hand.z };
    // Wedged in between tiles with no way out: up over them, back to their place beside the walls.
    const back = () => { w.on = false; w.moved = false; w.t = 0; this.parkDice(true); return true; };
    if (w.t > 0.3 && seen.some((d) => touches(d, half, blocks.filter((b) => !b.soft), 0.12))) return back();
    let on = false;
    for (let i = 1; i <= n; i++) {
      if (w.hand && from) { w.hand.x = from.x + ((w.to.x - from.x) * i) / n; w.hand.z = from.z + ((w.to.z - from.z) * i) / n; }
      on = sweepStep(seen, half, rim, blocks, w.hand, dt / n, glide);
    }
    if (on && w.t < 6.5) { w.on = true; return true; }
    if (w.hand) return false;
    w.on = false; w.t = 0; w.look = true;
    // They lie still: flat on the side they came to rest on. Should one be wedged in between tiles, all go back to their place.
    const flat = seen.map((d) => ({ ...d, ...lying(d, half) }));
    if (flat.some((d) => touches(d, half, blocks, 0.12))) return back();
    for (const d of this.dice) {
      if (!d.mesh.visible) continue;
      const to = lying(d.die, half);
      if (this.frozen) { d.die.p.copy(to.p); d.die.q.copy(to.q); } // stopped: nothing else moves on the table
      else d.move = { from: { p: d.die.p.clone(), q: d.die.q.clone() }, to, t: 0, dur: 0.1 };
    }
    this.tintDice();
    return true;
  }
  /** Where the pointer is on the table, at this height. */
  private onTable(e: PointerEvent, y: number): THREE.Vector3 | null {
    const r = this.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    return ray.ray.intersectPlane(new THREE.Plane(UP, -y), new THREE.Vector3());
  }
  private dieUnder(e: PointerEvent): number {
    if (!this.diceRest) return -1;
    const size = this.dieSize, near = size * (e.pointerType === 'touch' ? 1 : 0.7), at = this.onTable(e, size * 0.6);
    const far = this.dice.map((d) => (at && d.mesh.visible ? Math.hypot(d.die.p.x - at.x, d.die.p.z - at.z) : Infinity)), least = Math.min(...far);
    return least < near ? far.indexOf(least) : -1;
  }
  /** The dice of the break lie on the table, and nothing but your hand moves them. */
  private get diceRest(): boolean { return this.parked && this.dice.some((d) => d.mesh.visible) && !this.dice.some((d) => d.move); }
  /** Your hand comes down on the empty table, ready to sweep. */
  private startSweep(e: PointerEvent): boolean {
    const at = this.diceRest ? this.onTable(e, 0) : null;
    if (!at || Math.max(Math.abs(at.x), Math.abs(at.z)) > this.feltHalf) return false;
    this.sweep.hand = { x: at.x, z: at.z, reach: Math.max(this.s.sweepHand, this.dieSize * 0.8), high: this.s.sweepRoll / 100, under: new Map() };
    this.sweepTo(e);
    return true;
  }
  /** A click on a die: it hops away from where you hit it. */
  private flickDie(i: number, at: { x: number; z: number }): void {
    const d = this.dice[i].die, speed = Math.max(0, this.s.dieFlick), some = () => Math.random() * 2 - 1;
    if (!this.diceRest || !speed) return;
    const x = d.p.x - at.x, z = d.p.z - at.z, way = Math.hypot(x, z) > this.dieSize * 0.12 ? Math.atan2(z, x) + some() * 0.5 : Math.random() * Math.PI * 2, spin = speed / this.dieSize;
    d.v.set(Math.cos(way) * speed * 0.7, speed * 1.3, Math.sin(way) * speed * 0.7);
    d.w.set(Math.sin(way) * spin * 0.9 + some() * 2, some() * 3, -Math.cos(way) * spin * 0.9 + some() * 2);
    d.asleep = false; d.still = 0; d.t = 0;
    this.sweep.on = true; this.sweep.t = 0;
    this.wake();
  }
  private sweepTo(e: PointerEvent): void {
    const at = this.onTable(e, 0), R = this.feltHalf - this.dieSize / 2;
    if (at) this.sweep.to = { x: Math.max(-R, Math.min(R, at.x)), z: Math.max(-R, Math.min(R, at.z)) };
    this.wake();
  }

  // ----- holding a chip, a die or an exposed set to look at it -----

  private chipUnder(e: PointerEvent): number {
    const at = this.onTable(e, this.holeOf(0).p.y);
    return at ? this.chips.findIndex((c, i) => { const home = this.holeOf(c.seat, c.slot).p; return c.on && !c.move && Math.hypot(at.x - home.x, at.z - home.z) < (this.chipWide(i) / 2) * (e.pointerType === 'touch' ? 1.6 : 1.1); }) : -1;
  }
  /** The exposed set the pointer is on. */
  private setUnder(e: PointerEvent): Tile3[] | null {
    const at = this.onTable(e, this.size.t * this.k), w = (this.size.w * this.k) / 2, h = (this.size.h * this.k) / 2;
    if (!at) return null;
    for (const sets of this.melds) for (const set of sets) {
      if (set.some((t) => t.move || t.fly)) continue;
      if (set.some((t) => { const o = this.homeOf(t), v = at.clone().sub(o.p).applyQuaternion(o.q.clone().invert()); return Math.abs(v.x) < w && Math.abs(v.y) < h; })) return set;
    }
    return null;
  }
  private chipWide(i: number): number {
    const g = (this.chips[i].mesh.children[0] as THREE.Mesh).geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox!.max.x - g.boundingBox!.min.x;
  }
  private take(what: 'chip' | 'die' | 'set', i: number, tiles: Tile3[] = [], at = { x: 0, z: 0 }): void {
    const was = this.fiddle, f = was && was.what === what && was.i === i && was.tiles[0] === tiles[0] ? was : null;
    this.fiddle = { what, i, tiles: tiles.slice(), at, down: performance.now(), held: true, out: what === 'set', u: f?.u ?? 0, room: f && f.u > 0 ? f.room : undefined, turn: f && f.u > 0 ? f.turn : new THREE.Quaternion(), shakes: f?.shakes ?? [] };
    this.wake();
  }
  private turnHeld(dx: number, dy: number): void {
    const f = this.fiddle, len = Math.hypot(dx, dy);
    if (!f || !len) return;
    f.out = true;
    f.turn.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dy / len, dx / len, 0), (len * 0.01 * this.s.icDrag) / 100)).normalize();
    this.wake();
  }
  private letGo(clicked: boolean): void {
    const f = this.fiddle;
    if (!f?.held) return;
    f.held = false;
    if (!f.out && clicked && f.what === 'die') { this.fiddle = null; this.flickDie(f.i, f.at); return; }
    if (!f.out && clicked) {
      const some = () => Math.random() * 2 - 1;
      f.shakes = [...f.shakes.slice(-3), { t: 0, way: Math.random() * Math.PI * 2, dir: Math.random() < 0.5 ? -1 : 1, twist: some(), x: some(), z: some() }];
    }
    f.out = false;
    this.wake();
  }
  private heldTick(dt: number): boolean {
    const f = this.fiddle;
    if (!f) return false;
    const c = f.what === 'chip' ? this.chips[f.i] : undefined;
    // Whatever the game does with it comes first.
    const gone = f.what === 'chip' ? !c?.on : f.what === 'die' ? !this.parked || !this.dice[f.i].mesh.visible || Boolean(this.dice[f.i].move) || this.sweep.on : !this.melds.some((sets) => sets.some((set) => set[0] === f.tiles[0])) || f.tiles.some((t) => t.place.at !== 'set' || t.move || t.fly);
    if (gone) { this.fiddle = null; return true; }
    if (c?.move) { f.held = f.out = false; }
    if (f.held && !f.out && performance.now() - f.down > this.s.holdTime * 1000) f.out = true;
    const to = f.out ? 1 : 0, was = f.u, s = this.s;
    f.u = s.icNearTime > 0 ? Math.max(0, Math.min(1, f.u + (Math.sign(to - f.u) * Math.min(Math.abs(to - f.u) * s.icNearTime, dt)) / s.icNearTime)) : to;
    for (const w of f.shakes) w.t += dt / Math.max(0.05, s.icWobbleTime);
    f.shakes = f.shakes.filter((w) => w.t < 1);
    if (!f.held && f.u === 0 && !f.shakes.length) { this.fiddle = null; return true; }
    return f.u !== was || f.shakes.length > 0 || (f.held && !f.out);
  }
  /** What you hold, on its way from its place to the free room beside the game. For a set: the tile `nth` of it. */
  private fiddled(home: Pose, nth = 0): Pose {
    const f = this.fiddle!, s = this.s, p = home.p.clone(), q = home.q.clone(), wide = f.what === 'chip' ? this.chipWide(f.i) : 0;
    for (const w of f.shakes) {
      // It rocks around its edge like a coin, slower and flatter until it lies still.
      const fade = Math.min(1, w.t / 0.08) * (1 - w.t) ** 2, tilt = ((s.icWobble * Math.PI) / 180) * fade, way = w.way + w.dir * 15 * (w.t + w.t * w.t * 0.8);
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, w.twist * 0.6 * Math.min(1, s.icWobble / 11) * fade));
      q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(way), 0, Math.sin(way)), tilt));
      p.y += (Math.sin(tilt) * wide) / 2; // the low side stays on the bottom of the hole
      p.x += w.x * 0.04 * fade; p.z += w.z * 0.04 * fade;
    }
    if (f.u <= 0) return { p, q };
    const W = this.size.w * this.k * 1.05, H = this.size.h * this.k, n = f.tiles.length;
    // How wide and high it is while you look at it, with a little room to turn.
    const [w, h] = f.what === 'chip' ? [wide * 1.12, wide * 1.12] : f.what === 'die' ? [this.dieSize * 1.75, this.dieSize * 1.75] : [n * W * 1.13, H * 1.2];
    f.room ??= this.roomFor(w, h, home.p);
    const cam = this.camera, tan = Math.tan((cam.fov * Math.PI) / 360), d = Math.max(cam.near * 1.5 + w, h / (f.room.h * 2 * tan)), u = ease(f.u);
    const near = new THREE.Vector3(f.room.x * d * tan * cam.aspect, f.room.y * d * tan, -d), lie = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    if (f.what === 'set') near.add(new THREE.Vector3((nth - (n - 1) / 2) * W, 0, 0).applyQuaternion(f.turn));
    // Its top side toward you; a die leans a little, so two more sides can be seen.
    const up = cam.quaternion.clone().multiply(f.turn);
    if (f.what === 'die') up.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, -0.5, 0)));
    up.multiply(lie);
    if (f.what === 'die') up.multiply(square(flatten(home.q)));
    if (f.what === 'set') up.multiply(this.seatQuat((f.tiles[0].place as { seat: number }).seat).invert()).multiply(home.q);
    p.lerp(near.applyMatrix4(cam.matrixWorld), u);
    p.y += Math.sin(Math.PI * Math.min(1, u * 2)) * (u < 0.5 ? Math.max(wide * 0.25, 0.6) : 0); // straight up out of its place first
    return { p, q: q.slerp(up, u) };
  }
  /** The free room on screen for something of this shape: never over the table's inside, a hand, a chip, a panel or a button. */
  private roomFor(w: number, h: number, from: THREE.Vector3): Room {
    const r = this.renderer.domElement.getBoundingClientRect(), cam = this.camera, ray = new THREE.Raycaster(), high = this.size.h * this.k, hit = new THREE.Vector3();
    const planes = [0, high].map((y) => new THREE.Plane(UP, -y)), rim = new THREE.Plane(UP, -this.hole.y), holes = this.holes.map((o) => o.p);
    // Your own tiles stand in front of the camera.
    const mine = this.hands[0].map((t) => this.homeOf(t)).map((o) => {
      const at = (x: number, y: number) => new THREE.Vector3((x * this.size.w * this.k) / 2, (y * high) / 2, 0).applyQuaternion(o.q).add(o.p).project(cam), a = at(-1, 1), b = at(1, -1);
      return [((a.x + 1) / 2) * r.width, ((1 - a.y) / 2) * r.height, ((b.x + 1) / 2) * r.width, ((1 - b.y) / 2) * r.height];
    });
    // Texts that let the pointer through, like the clock.
    for (const e of document.querySelectorAll('.t3-play *, [role=status]')) {
      if (e.children.length || !e.textContent?.trim() || getComputedStyle(e).visibility === 'hidden') continue;
      const b = e.getBoundingClientRect();
      if (b.width && b.height) mine.push([b.left - r.left, b.top - r.top, b.right - r.left, b.bottom - r.top]);
    }
    /** 0 = free, otherwise how close to the middle of the table: 1 = at the edge of the felt. */
    const busy = (x: number, y: number): number => {
      if (mine.some(([x0, y0, x1, y1]) => x > x0 - 8 && x < x1 + 8 && y > y0 - 8 && y < y1 + 8)) return 9;
      if (document.elementFromPoint(r.left + x, r.top + y) !== this.renderer.domElement) return 9;
      ray.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, 1 - (y / r.height) * 2), cam);
      let deep = 0;
      for (const plane of planes) if (ray.ray.intersectPlane(plane, hit)) deep = Math.max(deep, 2 - Math.max(Math.abs(hit.x), Math.abs(hit.z)) / this.feltHalf);
      if (deep > 1) return deep;
      return ray.ray.intersectPlane(rim, hit) && holes.some((o) => Math.hypot(o.x - hit.x, o.z - hit.z) < 2) ? 1 : 0;
    };
    const at = from.clone().project(cam);
    return roomBeside(r.width, r.height, w / h, Math.max(0.02, this.s.icNear / 100), { x: ((at.x + 1) / 2) * r.width, y: ((1 - at.y) / 2) * r.height }, busy);
  }

  private overDice(o: Pose, u: number): Pose {
    if (!this.parked || u <= 0 || u >= 1) return o;
    const size = this.dieSize, k = this.k / 2, half = Math.hypot(this.size.w, this.size.h, this.size.t) * k;
    let near = Infinity;
    for (const d of this.dice) if (d.mesh.visible) near = Math.min(near, Math.hypot(o.p.x - d.die.p.x, o.p.z - d.die.p.z) - half - size * 0.71);
    const up = size + 0.3 + half - o.p.y, part = Math.min(1, Math.max(0, 1 - near / 2.5), 60 * u, 30 * (1 - u));
    if (up > 0 && part > 0) o.p.y += up * part;
    return o;
  }
  /**
   * Keeps a tile out of the table: never below the felt, and never into the rim, however it is turned on its way. A tile coming over the rim from
   * outside is guided in while it is still above it, so nothing jumps.
   */
  private keepClear(o: Pose, part: number): Pose {
    const k = this.k / 2, w = this.size.w * k, h = this.size.h * k, d = this.size.t * k, R = this.feltHalf;
    const m = new THREE.Matrix4().makeRotationFromQuaternion(o.q).elements;
    const reach = (i: number) => Math.abs(m[i]) * w + Math.abs(m[i + 4]) * h + Math.abs(m[i + 8]) * d;
    const y = reach(1), p = o.p;
    if (p.y < y) p.y += (y - p.y) * part;
    const low = Math.min(1, Math.max(0, (RIM + 6 - (p.y - y)) / 6)) * part;
    if (low > 0) {
      const ex = Math.abs(p.x) + reach(0) - R, ez = Math.abs(p.z) + reach(2) - R;
      if (ex > 0) p.x -= Math.sign(p.x) * ex * low;
      if (ez > 0) p.z -= Math.sign(p.z) * ez * low;
    }
    return o;
  }

  /** Changes who holds what; every tile that has to make room glides there instead of jumping. */
  private relayout(change: () => void, dur = 0.22): void {
    const list = [...this.hands.flat(), ...this.melds.flat(2)];
    const was = new Map(list.map((t) => [t, this.poseOf(t)]));
    const mine = new Set(this.hands[0]);
    change();
    for (const [t, from] of was) {
      if (t.fly || t.move || (t.place.at !== 'hand' && t.place.at !== 'set')) continue;
      if (t.place.at === 'hand' && t.place.seat === 0 && this.slotOf(t)) continue; // the game's own hand moves these
      const home = this.homeOf(t);
      if (home.p.distanceTo(from.p) > 0.02) t.move = { from, t: 0, dur, arc: 0, over: mine.has(t) && t.place.at === 'hand' };
    }
  }
  private go(t: Tile3, place: () => void, dur: number, arc: number, delay = 0, sound?: Sound): void {
    const from = this.poseOf(t);
    this.relayout(place);
    t.move = { from, t: -delay, dur: Math.max(0.01, dur), arc, sound };
  }
  private settled = (): boolean => !this.tiles.some((t) => t.fly || t.move || (!this.inRows && t.body?.awake && t.place.at === 'discard'));

  // ----- the steps -----

  /** Your click on a tile of your hand. */
  throwMine(i: number): void {
    if (this.game || this.script || this.phase !== 'play' || this.hands[0].length % 3 !== 2 || !this.hands[0][i]) return;
    this.resume();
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

  private play(sc: Script): void { this.resume(); this.script = sc; this.wait = 0; this.wake(); }
  /** Goes on after a stop. Tiles that were still waiting for their turn go at once. */
  private resume(): void {
    if (!this.frozen) return;
    this.frozen = false;
    for (const t of [...this.tiles, ...this.chips]) if (t.move && t.move.t < 0) t.move.t = 0;
  }

  /** Plays one step for a seat. Whatever has to come before it (a dealt table, a drawn tile) is put in place first. */
  /** `ask` = who runs the drawing of tiles for the dealer, when that is how it is decided. */
  run(what: Step, seat: number, ask: DealerAsk | null = null): void {
    if (!this.tiles.length) return;
    if (this.game) this.game.paused = true; // the game waits until resumeGame
    if (this.script) this.stop(); // another step can start at any time
    if (what === 'chips') this.play(this.chipsOn(undefined, true));
    else if (what === 'idDice') this.play(this.idStep(ask));
    else if (what === 'newGame') this.play(this.newGame());
    else if (what === 'shuffle') this.play(this.shuffle());
    else if (what === 'build') this.play(this.build());
    else if (what === 'dice') this.play(this.rollDice());
    else if (what === 'deal') this.play(this.dealStep());
    else if (what === 'round') this.play(this.round(ask));
    else {
      if (this.phase !== 'play' || (what !== 'think' && (this.wall.length < 14 || this.melds[seat].length >= this.setsToWin))) this.dealNow();
      if (what === 'many') this.play(this.many(10));
      else if (what === 'think') this.play(this.think());
      else if (what === 'draw') this.play(this.drawStep(seat));
      else if (what === 'discard') this.play(this.discardStep(seat));
      else if (what === 'claim') this.play(this.claimStep(seat));
      else if (what === 'expose') this.play(this.exposeStep(seat));
      else this.play(this.win(seat, what === 'winDraw' ? null : this.discarderFor(seat)));
    }
  }
  /** Stops at once, whatever is playing. The next step goes on from there. */
  stop(): void {
    if (this.game) this.game.paused = true;
    const wash = this.wash;
    if (wash) { for (const [t, i] of this.washed) t.pose = wash.pose(i); this.ev.onSound('hush', 0); }
    this.halt();
    this.frozen = true;
    this.wake();
  }

  private washRules(time: number): WashRules {
    const s = this.s, n = this.tiles.length, area = this.size.w * this.size.h * this.k * this.k;
    return {
      time: Math.max(0.05, time), hands: s.shuffleHands, circle: s.shuffleCircle, reach: s.shuffleReach, speed: s.shuffleForce, wander: s.shuffleWander / 100,
      tosses: s.shuffleTosses, lift: s.shuffleLift, flip: s.shuffleFlip / 100, heap: 0.5 * Math.sqrt(n * area * 1.5) * (s.shuffleHeap / 100),
    };
  }
  /**
   * The shuffle starts from wherever every tile is at that moment; nothing is laid out first. From there it is all physics (washPhysics.ts):
   * walls and standing tiles topple as the hands reach them, and every tile gets turned face down along the way.
   */
  private *shuffle(time = this.s.shuffleTime): Script {
    const s = this.s, k = this.k, W = this.size.w * k, H = this.size.h * k, T = this.size.t * k;
    this.caption = 'Shuffling';
    let lib: Awaited<ReturnType<typeof loadPhysics>> | null = null, failed = false;
    loadPhysics().then((l) => { lib = l; }, () => { failed = true; });
    yield () => lib !== null || failed;
    if (!lib) { this.caption = 'The shuffle could not be loaded. Reload the page to try again.'; yield 4; return; }
    const from = this.tiles.map((t) => this.poseOf(t)), mine = this.hands[0];
    const start = this.tiles.map((t, i): Pose => {
      const pl = t.place;
      // Tiles held up to the camera come down to the table right below where they are seen, and join in.
      if (pl.at === 'hand' && pl.seat === 0) return { p: new THREE.Vector3((mine.indexOf(t) - (mine.length - 1) / 2) * W * 1.02, H / 2, this.fit.hand - H / 2 - T * 1.2), q: new THREE.Quaternion() };
      if (pl.at === 'show') return { p: new THREE.Vector3(pl.x, T * 3.5, this.fit.hand - H - 0.5), q: FLAT.clone() };
      return from[i];
    }).map((o) => this.keepClear({ p: o.p.clone(), q: o.q }, 1));
    this.tiles.forEach((t, i) => {
      const held = (t.place.at === 'hand' && t.place.seat === 0) || t.place.at === 'show';
      t.move = held ? { from: from[i], t: 0, dur: 0.45, arc: 0 } : undefined;
      t.place = { at: 'loose' };
      t.pose = undefined; t.body = undefined; t.fly = undefined; t.by = undefined; t.lift = 0; t.tiltAxis = undefined;
    });
    this.clearSeats();
    this.hideDice();
    this.wall = [];
    this.breakAt = 0;
    this.phase = 'loose';
    this.washed = new Map(this.tiles.map((t, i) => [t, i]));
    const wash = this.wash = new Wash(lib, start, { w: W, h: H, t: T }, this.washRules(time), this.feltHalf, GRAVITY);
    this.ev.onSound('shuffle', Math.max(0.3, wash.moving / Math.max(0.01, s.speed / 100)));
    yield () => wash.done;
    this.tiles.forEach((t, i) => { t.pose = wash.pose(i); });
    wash.free();
    this.wash = null;
    yield 0.2;
    this.caption = '';
  }

  private *build(): Script {
    // Built on its own, the walls still need mixed tiles: a short shuffle comes first.
    if (this.phase !== 'loose') yield* this.shuffle(Math.min(1.8, this.s.shuffleTime));
    const s = this.s;
    this.caption = 'Building the walls';
    this.newJitter();
    this.wallTiles = this.tiles.length;
    // Everyone takes the tiles nearest to their own side: a first row, a second row in front of it, and then the second row goes on top.
    const slots = this.tiles.map((_t, slot) => ({ slot, ...this.slotAt(slot) })).sort((a, b) => Number(a.top) - Number(b.top) || b.i - a.i || a.seat - b.seat);
    const free = new Set(this.tiles), longest = Math.max(...slots.map((q) => q.len)), gap = Math.max(0, s.buildTime) / Math.max(1, longest * 2);
    const from = new Map(this.tiles.map((t) => [t, this.poseOf(t)]));
    this.bend = 0;
    this.bending = null;
    const order: Tile3[] = [];
    for (const q of slots) {
      const probe: Tile3 = { type: 0, place: { at: 'wall', slot: q.slot, low: q.top }, lift: 0 };
      const home = this.homeOf(probe).p;
      let best: Tile3 | null = null, bd = Infinity;
      for (const t of free) { const d = home.distanceToSquared(from.get(t)!.p); if (d < bd) { bd = d; best = t; } }
      const t = best!;
      free.delete(t);
      t.place = probe.place;
      t.body = undefined; t.pose = undefined;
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
      t.move = { from: at, t: -this.slotAt(pl.slot).seat * 0.16, dur: Math.max(0.01, s.liftTime), arc: this.poseOf(t).p.distanceTo(at.p) > 0.01 ? 3.2 : 0 };
    }
    yield this.settled;
    this.ev.onSound('place', 1);
    this.phase = 'walls';
    this.bending = { t: 0, dur: 0 };
    if (s.wallAngle || s.wallX || s.wallY || s.wallAngleRandom || s.wallShiftRandom) { this.bending = { t: -0.15, dur: Math.max(0, s.wallTurnTime) }; yield () => !this.bending; }
    this.caption = '';
    yield 0.35;
  }
  /** Three dice are thrown for real; what they show decides where the wall breaks. */
  private *rollDice(): Script {
    if (this.phase !== 'walls') { this.wallsNow(); yield 0.3; }
    yield* this.rollDealer();
    yield* this.identities();
    this.caption = 'Rolling the dice';
    const size = this.dieSize;
    const pit = this.pit(), thrown = throwDice(3, size, Math.max(5, this.s.diceForce), (this.dealer * Math.PI) / 2);
    this.fromHand(thrown, pit);
    this.showDice(WALL_DICE, thrown, pit, []);
    this.rolling = true; this.parked = false;
    this.sweep = { ...this.sweep, hand: null, on: false, moved: false };
    this.ev.onSound('dice', 1);
    yield () => !this.rolling;
    const cubes = WALL_DICE.map((i) => this.dice[i]), total = cubes.reduce((n, d) => n + topFace(d.die.q).value, 0);
    for (const d of cubes) d.move = { from: { p: d.die.p.clone(), q: d.die.q.clone() }, to: lying(d.die, size / 2), t: 0, dur: 0.12 };
    const { seat, first } = this.breakFor(total);
    this.caption = `The dice pick ${seat === 0 ? 'your' : `${SEATS[seat]}’s`} wall`;
    yield Math.max(0, this.s.dicePause);
    // The stacks are counted off one by one, from the right end of that wall.
    this.caption = `${total} stacks from the right`;
    for (const t of this.wall) {
      const part = this.slotAt((t.place as { slot: number }).slot), nth = (part.stack - first + this.stacks) % this.stacks;
      if (nth < total) t.move = { from: this.poseOf(t), t: -nth * this.s.countTime, dur: 0.24, arc: 1.3, sound: part.top ? undefined : 'count' };
    }
    yield this.settled;
    const from = this.wall.map((t) => ({ t, pose: this.poseOf(t) }));
    this.breakWall(total);
    for (const { t, pose } of from) if (this.homeOf(t).p.distanceTo(pose.p) > 0.02) t.move = { from: pose, t: 0, dur: 0.3, arc: 0 };
    this.parkDice(true);
    yield this.settled;
    yield 0.4;
    this.caption = '';
  }
  /** They leave the hand above the pit, already inside the walls. */
  private fromHand(thrown: Die[], pit: Array<{ x: number; z: number; d: number }>): void {
    for (const d of thrown) {
      const part = Math.min(1, ...pit.map((w) => { const at = d.p.x * w.x + d.p.z * w.z; return at > 0 ? Math.max(0, w.d - this.dieSize * 0.9) / at : 1; }));
      d.p.x *= part; d.p.z *= part;
    }
  }
  private showDice(which: number[], thrown: Die[], pit: Array<{ x: number; z: number; d: number }>, tops: Array<THREE.Vector3 | undefined>): void {
    which.forEach((i, n) => { const d = this.dice[i], t = thrown[n]; d.die = { ...t, p: t.p.clone(), q: t.q.clone(), v: new THREE.Vector3(), w: new THREE.Vector3(), asleep: true }; d.move = undefined; d.mesh.visible = true; });
    this.diceThrow = { which, path: playThrow(thrown, this.dieSize / 2, pit, tops), t: 0 };
    this.showThrow(0);
  }
  /** The game's dealer in the round on the table. */
  private deals: GameView['dealer'];
  /** While the identities are set from an animation button: whether the die decides who deals. */
  private decide: boolean | null = null;
  private get dealerNow(): { seat: number; rolled: boolean } {
    const live = this.game && !this.game.paused ? this.deals : undefined;
    // On this page alone the die is thrown at the start of a game: before the chips are on the table.
    return live ?? { seat: this.dealer, rolled: this.decide ?? (!this.game && !this.chips.some((c) => c.on)) };
  }
  /** The dealer die says who deals; a blank side is thrown again. When nobody rolls for that, it is simply put on the table with the dealer's color on top. */
  private *rollDealer(): Script {
    if ((!this.game || this.game.paused) && this.dealerNow.rolled) this.dealer = Math.floor(Math.random() * 4);
    const d = this.dice[3], size = this.dieSize, { seat, rolled } = this.dealerNow, spot = this.places()[3];
    if (rolled) {
      this.caption = 'Rolling for the dealer';
      this.parked = false;
      // Two of its six sides are blank, and they come up as often as on a real die.
      for (let again = false, blank = true; blank; again = true) {
        blank = Math.random() < 1 / 3;
        const pit = this.pit(), thrown = throwDice(1, size, Math.max(5, this.s.diceForce)), lay = lying(d.die, size / 2);
        this.fromHand(thrown, pit);
        this.showDice([3], thrown, pit, [blank ? blankSide() : seatSide(seat)]);
        if (again) { // picked up first
          d.move = { from: lay, to: { p: d.die.p.clone(), q: d.die.q.clone() }, t: 0, dur: 0.4 };
          yield () => !d.move;
          this.caption = 'Rolling for the dealer';
        }
        this.rolling = true;
        this.ev.onSound('dice', 0.7);
        yield () => !this.rolling;
        d.move = { from: { p: d.die.p.clone(), q: d.die.q.clone() }, to: lying(d.die, size / 2), t: 0, dur: 0.12 };
        if (blank) { this.caption = 'Blank: roll again'; yield Math.max(0.3, this.s.dicePause); }
      }
      this.caption = `${seat ? `${SEATS[seat]} deals` : 'You deal'}`;
      yield Math.max(0, this.s.dicePause);
    }
    if (!spot) { d.mesh.visible = false; return; }
    const to = { p: spot, q: rolled ? square(flatten(d.die.q)) : dealerPose(seat) };
    d.move = rolled ? { from: lying(d.die, size / 2), to, t: 0, dur: 0.75, high: 2 * this.size.t * this.k + size * 0.9 + 1.5 } : { from: { p: spot.clone().setY(spot.y + 5), q: to.q }, to, t: 0, dur: 0.3 };
    if (!rolled) { d.die.p.copy(d.move.from.p); d.die.q.copy(to.q); d.mesh.visible = true; }
    yield () => !d.move;
  }
  /** After a deal that nobody watched: the dice lie where they would have been put. */
  private diceNow(): void {
    // The color, shape and fill dice show the last roll, the regular ones what the wall was broken at.
    const last = this.idShown && this.idPlan?.three ? this.threeKeys(this.idPlan)[this.idPlan.three.at(-1)!.seat] : [];
    DIE_KINDS.forEach((kind, i) => { const key = last[SLOTS.indexOf(kind)], v = key ? dieValue(kind, key.slice(kind.length + 1)) : Math.floor(Math.random() * 3); this.dice[i].die.q.setFromUnitVectors(sideOf(v), UP); this.dice[i].die.asleep = true; });
    WALL_DICE.forEach((i, k) => { this.dice[i].die.q.setFromUnitVectors(FACES.find(([, v]) => v === this.broke[k])![0], UP); this.dice[i].die.asleep = true; });
    this.dice[3].die.q.copy(dealerPose(this.dealerNow.seat)); this.dice[3].die.asleep = true;
    for (const d of this.dice) { d.move = undefined; d.die.p.setY(this.dieSize / 2); }
    this.parkDice(false);
  }
  private showThrow(t: number): void {
    const o = this.diceThrow;
    if (!o) return;
    o.t = t;
    o.path.path.forEach((path, i) => {
      const at = Math.min(path.length - 1, t / o.path.step), n = Math.floor(at), a = path[n], b = path[Math.min(path.length - 1, n + 1)], d = this.dice[o.which[i]].die;
      d.p.lerpVectors(a.p, b.p, at - n);
      d.q.slerpQuaternions(a.q, b.q, at - n);
    });
    if (t >= o.path.time) { this.diceThrow = null; this.rolling = false; }
  }
  /** The dice are only smaller than asked for when they would not fit between the walls. */
  private get dieSize(): number { return Math.max(0.2, Math.min(this.s.diceSize, Math.min(...this.pit().map((w) => w.d)) / 3)); }
  /** The space between the walls, as the walls really stand: along x and z it goes on up to d, on all four sides. */
  private pit(): Array<{ x: number; z: number; d: number }> {
    const H = this.size.h * this.k, wall = this.wallAuto + this.s.wallY * this.bend;
    const walls = SEATS.map((_n, seat) => {
      const t = this.turnOfWall(seat), a = t.a + (seat * Math.PI) / 2, c = this.seatPoint(seat, t.x - H / 2, 0, wall + t.z), x = Math.sin(a), z = Math.cos(a);
      return { x, z, d: Math.max(0.5, c.x * x + c.z * z - H / 2 - 0.3) };
    });
    // Between steeply turned walls the way is open up to the rim.
    return [...walls, ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => ({ x, z, d: this.feltHalf - 0.2 }))];
  }
  /**
   * After the roll the dice are lifted over the wall and wait on your right, where no wall, hand, exposed set or won hand ever reaches.
   * If the table has no such place left, they are taken away.
   */
  private places(): Array<THREE.Vector3 | null> {
    const k = this.k, W = this.size.w * k, H = this.size.h * k, T = this.size.t * k, s = this.s, R = this.feltHalf, fit = this.fit, size = this.dieSize;
    const taken: Box[] = [];
    for (let seat = 0; seat < 4; seat++) {
      const t = this.turnOfWall(seat), turn = (seat * Math.PI) / 2;
      const add = (x: number, z: number, a: number, hx: number, hz: number) => { const c = this.seatPoint(seat, x, 0, z); taken.push(boxAt(c.x, c.z, turn + a, hx, hz)); };
      add(t.x - H / 2, fit.wall + t.z, t.a, this.wallHalf + fit.gap, H / 2);
      if (seat) add(W / 2 + 0.3, fit.hand, 0, 7 * W + 0.3, T / 2);
      const sets = 16 * W + 3 * s.setGap;
      add(-R + s.setEdge + sets / 2, R - s.setEdge - H / 2, 0, sets / 2, H / 2);
      add(0, Math.min(fit.hand, R - H / 2), 0, 7 * W + 2, H / 2);
    }
    // The regular dice with the dealer die, and next to them, or in another corner, the color, shape and fill dice. What finds no room is taken off the table.
    const p = size * 1.3, row = (n: number) => Array.from({ length: n }, (_x, i) => i * p), out: Array<THREE.Vector3 | null> = this.dice.map(() => null);
    const three = [row(3).map((d) => [d, 0]), row(3).map((d) => [0, d]), [[0, 0], [p, 0], [0, p]]];
    const four = [[...row(3), 3.1 * p].map((d) => [d, 0]), [...row(3), 3.1 * p].map((d) => [0, d]), [[0, 0], [p, 0], [0, p], [p, p]], [[0, 0], [p, 0], [2 * p, 0], [0, p]]];
    const put = (which: number[], forms: number[][][], near: { x: number; z: number }, apart = 0): boolean => {
      let best: number[][] | null = null, cost = Infinity;
      for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) for (let x = 0; x < R; x += 0.5) for (let z = 0; z < R; z += 0.5) for (const f of forms) {
        const at = f.map(([dx, dz]) => [sx * (x - dx), sz * (z - dz)]), c = Math.hypot(sx * x - near.x, sz * z - near.z);
        if (c >= cost || at.some(([ax, az]) => Math.max(Math.abs(ax), Math.abs(az)) + size / 2 > R - 0.3)) continue;
        if (at.every(([ax, az]) => { const b = boxAt(ax, az, 0, size / 2, size / 2); return taken.every((o) => boxesApart(b, o, -0.2)); })) { cost = c; best = at; }
      }
      best?.forEach(([x, z], i) => { out[which[i]] = new THREE.Vector3(x, size / 2, z); taken.push(boxAt(x, z, 0, size * 0.5, size * (0.5 + apart))); });
      return Boolean(best);
    };
    const corner = { x: fit.wall - 3, z: (fit.wall + fit.hand) / 2 };
    // Some space behind them, so that they don't hide the others.
    if (!put([...WALL_DICE, 3], four, corner, 0.6)) put(WALL_DICE, three, corner, 0.6);
    put([0, 1, 2], three, corner);
    return out;
  }
  /** `which` = only these, while others are still to be thrown. */
  private parkDice(lift: boolean, which?: number[]): void {
    const size = this.dieSize, high = 2 * this.size.t * this.k + size * 0.9 + 1.5, places = this.places();
    this.dice.forEach((d, i) => {
      if (which && !which.includes(i)) return;
      const from = lying(d.die, size / 2), q = square(from.q), at = places[i];
      if (!lift) { d.mesh.visible = !!at; if (at) d.die.p.copy(at); d.die.q.copy(q); return; }
      // The ones that weren't thrown are simply put there.
      if (!d.mesh.visible) { if (at) { d.die.p.copy(at); d.die.q.copy(q); d.mesh.visible = true; d.move = { from: { p: at.clone().setY(at.y + 5), q }, to: { p: at, q }, t: 0, dur: 0.3 }; } return; }
      if (at && at.distanceTo(from.p) < 0.01) return; // lies there already
      d.move = { from, to: { p: at ?? from.p.clone(), q }, t: -i * 0.09, dur: 0.75, high: high + i * size * 1.2, gone: !at };
    });
    if (!which) this.parked = true;
    this.tintDice();
  }
  /** The dice lie in their waiting place (or are on the way there). */
  private parked = false;

  /** After a deal on its own, the others play until it is your turn. */
  private *dealStep(): Script {
    yield* this.deal();
    if (!this.dealer || !this.s.othersPlay) return;
    for (let seat = this.dealer; seat < 4; seat++) { yield this.s.turnGap; if (!(yield* this.turnOf(seat))) return; }
    yield this.s.turnGap;
    yield* this.draw(0);
  }
  private *deal(): Script {
    if (this.phase !== 'broken') yield* this.rollDice(); else yield* this.identities();
    this.caption = 'Dealing';
    // A deal that was stopped goes on with the next tile.
    const done = this.hands.flat().length;
    if (!done) this.arrange();
    let last = -1;
    for (const d of this.dealOrder().slice(done)) {
      const t = this.wall[0];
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

  private *draw(seat: number, fromEnd = false, as?: GameTile): Script {
    // An extra tile comes from the other end of the wall, the upper one of the last stack first.
    const n = this.wall.length, last = this.wall[n - 1];
    const part = (t?: Tile3) => (t?.place.at === 'wall' ? this.slotAt(t.place.slot) : null), low = part(last), up = part(this.wall[n - 2]);
    const at = !fromEnd ? 0 : low && up && !low.top && up.top && up.stack === low.stack ? n - 2 : n - 1;
    const t = this.wall.splice(Math.max(0, at), 1)[0];
    if (!t) return;
    if (as) { this.reveal(t, as.type); t.id = as.id; t.slot = undefined; if (this.game) this.game.drawn[seat] = t; }
    this.caption = seat === 0 ? 'You draw' : `${SEATS[seat]} draws`;
    this.ev.onSound('draw', 0.6);
    this.go(t, () => { if (seat === 0) this.sortHand(); this.toHand(t, seat); }, this.s.drawTime, 5);
    yield () => !t.move;
    this.caption = '';
  }
  private *discard(seat: number, i = this.spare(seat)): Script {
    this.caption = seat === 0 ? 'You discard' : `${SEATS[seat]} discards`;
    if (seat !== 0 && this.s.raiseTime > 0) {
      this.raised[seat] = this.hands[seat][i] ?? null;
      yield this.s.raiseTime;
    }
    this.throwTile(seat, i);
    this.raised[seat] = null;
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

  /**
   * The three others think about a discard, all at once but each at an own pace: they rearrange their hand, raise a tile, change their mind twice
   * and put the last one back. Nothing is discarded.
   */
  private *think(): Script {
    const s = this.s, pace = () => 0.65 + Math.random() * 0.7;
    const todo: Array<{ at: number; act: () => void }> = [];
    for (let seat = 1; seat < 4; seat++) {
      let at = Math.random() * 0.6;
      const add = (act: () => void, time: number) => { todo.push({ at, act }); at += time; };
      for (let i = 0; i < s.thinkMoves; i++) {
        add(() => { const hand = this.hands[seat]; this.putInHand(seat, hand[Math.floor(Math.random() * hand.length)]); }, s.arrangeTime + 0.3 * pace());
      }
      const tiles = [...this.hands[seat]];
      for (let i = 0; i < 3 && tiles.length; i++) {
        const [t] = tiles.splice(Math.floor(Math.random() * tiles.length), 1);
        add(() => { this.raised[seat] = t; }, s.thinkTime * pace());
      }
      add(() => { this.raised[seat] = null; }, 0);
    }
    this.caption = 'The others think';
    let now = 0;
    for (const { at, act } of todo.sort((a, b) => a.at - b.at)) { if (at > now) yield at - now; now = at; act(); }
    yield this.settled;
    this.caption = '';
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
    const plan = planWin(hand.map((t) => t.type), this.setsToWin - this.melds[seat].length, this.check, this.countOf(pool));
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
    yield* this.openHand(seat, [...this.melds[seat], ...plan.groups.map((g) => g.map((x) => (typeof x === 'number' ? hand[x] : x.need === plan.needed.length - 1 ? source : reserved[x.need])))], source);
    // The round is over: the chips move on. Before a game has started there are none on the table.
    if (this.chips[0]?.on) { yield 0.5; yield* this.chipsOn(); }
  }
  /** A won hand opens in front of its owner, set by set, and is then shown to you. */
  private *openHand(seat: number, groups: Tile3[][], source: Tile3 | undefined, now = false): Script {
    const all = groups.flat(), W = this.size.w * this.k, gap = 0.8, width = all.length * W + (groups.length - 1) * gap;
    const xs = new Map<Tile3, number>();
    let x = -width / 2;
    for (const g of groups) { for (const t of g) { xs.set(t, x + W / 2); x += W; } x += gap; }
    const go = (place: (t: Tile3) => Place, dur: number, arc: number, stagger: number) => {
      const from = all.map((t) => this.poseOf(t));
      all.forEach((t, i) => { t.place = place(t); t.body = undefined; t.fly = undefined; t.lift = 0; t.move = now ? undefined : { from: from[i], t: -i * stagger, dur: Math.max(0.01, dur), arc }; });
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
  private get setsToWin(): number { return Math.max(1, Math.floor(this.handSize / 3)); }

  // ----- gameplay mode: the table follows a real game -----

  /**
   * From here on the table shows a game. `slots` tells where the game's own hand has its tiles on the page right now: your tiles stand exactly there,
   * so clicks, drags and marks are the game's own. With `ask`, everyone first draws a tile for the first dealer; the round itself comes with `show`.
   */
  enterGame(v: GameView, slots: () => Map<string, Slot>, ask?: DealerAsk): void {
    this.halt();
    this.game = { now: v, queue: [], round: '', dealing: false, paused: false, slots, drawn: [] };
    this.handSize = v.hand;
    const same = [...v.bag].sort((a, b) => a - b).join() === this.tiles.map((t) => t.type).sort((a, b) => a - b).join();
    this.bag = v.bag.slice(0, MAX);
    if (!same) this.wallsNow();
    this.hideDice();
    for (const c of this.chips) { c.on = false; c.move = undefined; }
    this.dealer = v.starter;
    this.ask = ask ?? null;
    if (ask) this.play(this.drawDealer(ask)); else this.show(v);
  }
  private ask: DealerAsk | null = null;
  /** The same from the animation button, while a game may be waiting. */
  private trial: DealerAsk | null = null;
  private get asking(): DealerAsk | null { return this.trial ?? (this.game?.paused ? null : this.ask); }
  /** The tiles to choose from, by place; null = taken. Empty while nobody may choose. */
  private choice: Array<Tile3 | null> = [];
  /** One tile per player lies face down in the middle, is mixed, and everyone takes one. */
  private *drawDealer(ask: DealerAsk, trial = false): Script {
    if (trial) this.trial = ask;
    const W = this.size.w * this.k, H = this.size.h * this.k, T = this.size.t * this.k, n = ask.now().by.length;
    this.choice = [];
    if (!trial || this.phase !== 'walls') this.wallsNow();
    // The last tile of every wall: with those gone, the four walls still look the same.
    const ends = this.ring.map((o, slot) => ({ ...o, slot })).filter((o, i, all) => o.i === o.len - 1 && (i === 0 || all[i - 1].seat !== o.seat || all[i - 1].i !== o.i));
    const tiles = ends.slice(0, n).map((o) => this.wall.find((t) => t.place.at === 'wall' && t.place.slot === o.slot)!);
    this.wall = this.wall.filter((t) => !tiles.includes(t));
    const lay = (t: Tile3, x: number, z: number, q: THREE.Quaternion, dur: number, arc: number, delay = 0) => this.go(t, () => { t.place = { at: 'loose' }; t.pose = { p: new THREE.Vector3(x, T / 2, z), q }; t.lift = 0; }, dur, arc, delay);
    const askew = () => new THREE.Quaternion().setFromAxisAngle(UP, (Math.random() - 0.5) * 0.4).multiply(FACE_DOWN);
    const toSeat = (t: Tile3, seat: number, open: boolean, dur: number, arc: number) => { const p = this.seatPoint(seat, 0, 0, this.fit.wall - H * 1.7); lay(t, p.x, p.z, this.seatQuat(seat).multiply(open ? FLAT : FACE_DOWN), dur, arc); };
    const shown = ask.now().by.map(() => null as number | null);
    if (shown.every((_x, i) => ask.now().by[i] === null)) {
      this.caption = 'One of each special, face down';
      // Around the middle of the table; from place to place they never touch each other.
      const ring = tiles.map((_t, i): [number, number] => { const a = ((i + 0.5) / n) * Math.PI * 2; return [Math.cos(a) * W * 1.95, Math.sin(a) * H * 1.55]; }), at = tiles.map((_t, i) => i);
      tiles.forEach((t, i) => lay(t, ...ring[i], askew(), 0.6, 5, i * 0.12));
      yield this.settled;
      yield 0.3;
      const time = Math.max(0, this.s.drawMix), steps = Math.max(1, Math.round(time / 0.28));
      if (time > 0) this.ev.onSound('shuffle', time / Math.max(0.01, this.s.speed / 100));
      for (let q = 0; q < steps && time > 0; q++) {
        const way = Math.floor(Math.random() * 3), a = Math.floor(Math.random() * n), b = (a + Math.floor(n / 2)) % n;
        tiles.forEach((t, i) => {
          const from = at[i];
          if (way < 2) at[i] = (from + (way ? 1 : n - 1)) % n; else if (from === a) at[i] = b; else if (from === b) at[i] = a; else return;
          lay(t, ...ring[at[i]], askew(), time / steps, way === 2 && from === a ? 5 : 0); // two change places: one goes over the other
        });
        yield this.settled;
      }
      // In a row to choose from, in the order they lie there now.
      const row = [...tiles].sort((a, b) => a.pose!.p.x - b.pose!.p.x);
      row.forEach((t, i) => lay(t, (i - (n - 1) / 2) * W * 2, 0, FACE_DOWN.clone(), 0.45, 2.5));
      tiles.splice(0, n, ...row);
      yield this.settled;
    } else {
      tiles.forEach((t, i) => { const p = new THREE.Vector3((i - (n - 1) / 2) * W * 2, T / 2, 0); t.place = { at: 'loose' }; t.pose = { p, q: FACE_DOWN.clone() }; });
    }
    this.choice = [...tiles];
    for (;;) {
      const now = ask.now();
      now.by.forEach((seat, i) => {
        if (seat === null || shown[i] !== null) return;
        shown[i] = seat;
        this.choice[i] = null;
        toSeat(tiles[i], seat, false, Math.max(0.3, this.s.drawTime), 4);
        this.ev.onSound('draw', 0.7);
      });
      if (now.types) break;
      if (now.yours) { this.caption = 'Choose a tile'; yield () => ask.now().by.some((x, i) => x !== shown[i]); continue; }
      yield this.settled;
      yield 0.45;
      ask.next();
    }
    yield this.settled;
    yield 0.4;
    this.choice = [];
    // Everyone turns theirs over. Only now the table learns what they are: each trades its picture with a tile that has the right one.
    const types = ask.now().types!;
    this.give(tiles, types, this.wall);
    types.forEach((type, i) => { const j = tiles.findIndex((t, m) => m >= i && t.type === type); if (j > i) [tiles[i].type, tiles[j].type] = [tiles[j].type, tiles[i].type]; });
    tiles.forEach((t, i) => { t.seen = true; toSeat(t, shown[i]!, true, 0.5, H * 0.9); });
    this.ev.onSound('place', 0.8);
    yield this.settled;
    ask.open();
    yield Math.max(1.2, this.s.dicePause * 2);
    if (trial) {
      this.trial = null;
      this.dealer = ask.now().dealer!;
      this.caption = '';
      // Back to where they came from.
      ends.slice(0, n).forEach(({ slot }, i) => { this.go(tiles[i], () => { tiles[i].place = { at: 'wall', slot }; tiles[i].pose = undefined; tiles[i].seen = false; }, 0.5, 4, i * 0.06); this.wall.push(tiles[i]); });
      this.wall.sort((a, b) => (a.place as { slot: number }).slot - (b.place as { slot: number }).slot);
      yield this.settled;
      return;
    }
    const g = this.game!;
    ask.done();
    yield () => g.queue.length > 0;
    this.ask = null;
    yield* this.follow();
  }
  /** The free tile under the pointer while you may choose one. */
  private choiceUnder(e: PointerEvent): number {
    const ask = this.asking;
    if (!ask || !this.choice.some(Boolean) || !ask.now().yours) return -1;
    const at = this.onTable(e, (this.size.t * this.k) / 2), W = this.size.w * this.k, H = this.size.h * this.k;
    return at ? this.choice.findIndex((t) => t && Math.abs(at.x - t.pose!.p.x) < W && Math.abs(at.z - t.pose!.p.z) < H * 0.9) : -1;
  }
  /** Place of the tile under the mouse: it rises a little. */
  private over = -1;
  private liftChoice(i: number): void {
    if (i !== this.over) { this.over = i; this.wake(); }
  }
  leaveGame(): void {
    if (!this.game) return;
    this.halt();
    this.game = null;
    this.groups.clear();
    this.ask = null;
    this.slots.clear();
    this.ev.onSound('hush', 0);
  }
  /** The game went on: the table plays what changed, after whatever it is still playing. */
  show(v: GameView): void {
    const g = this.game;
    if (!g) return;
    g.queue.push(v);
    if (g.paused) { g.queue = [v]; return; }
    this.touch();
    if (!this.script) this.play(this.follow());
  }
  /** Back from the animation tests: the table is put as the game has it. */
  resumeGame(): void {
    if (!this.game?.paused) return;
    this.game.paused = false;
    this.halt();
    this.hideDice();
    this.ev.onSound('hush', 0);
    if (this.ask && !this.game.queue.length) { this.play(this.drawDealer(this.ask)); return; }
    this.ask = null;
    this.placeAll(this.lastView());
  }
  /** The shuffle, the walls and the deal are over at once. */
  skipDeal(): void {
    if (!this.game?.dealing || this.game.paused) return;
    this.halt();
    this.hideDice();
    this.ev.onSound('hush', 0);
    this.placeAll(this.lastView());
  }
  /** A button or finger is down over the hand: a dragged tile stays right under it. */
  private dragging = false;
  /** The game's hand moves on the page: keep drawing for a moment. */
  touch(ms = 700, dragging?: boolean): void { if (dragging !== undefined) this.dragging = dragging; this.lively = Math.max(this.lively, performance.now() + ms); this.redraw(); }
  /** Your hand as set on this page, in pixels: size of the tiles of a full hand, the space between them, how far it moves over for your exposed sets, and its distance from the bottom. */
  handSpace(): { w: number; h: number; gap: number; shift: number; low: number } {
    const f = this.handFrame(), px = this.host.clientHeight / (2 * f.tan * f.d);
    return { w: f.W * px, h: f.H * px, gap: this.s.handGap * px, shift: f.shift * px, low: (this.s.handBottom / 100) * this.host.clientHeight };
  }

  private lastView(): GameView { const g = this.game!; return g.queue.length ? g.queue[g.queue.length - 1] : g.now; }
  private slotOf(t: Tile3): Slot | undefined {
    if (!this.game || this.game.paused) return undefined;
    // While the tiles are dealt they fill the hand from the left; then everyone goes to its own place.
    if (this.game.dealing) return [...this.slots.values()].sort((a, b) => a.x - b.x)[this.hands[0].indexOf(t)] ?? t.slot;
    const at = this.slots.get(t.id ?? '');
    if (at) t.slot = at;
    return t.slot;
  }
  /** `i` = which of your tiles: each lies a hair's breadth nearer to you than the one before, so tiles that pass each other don't flicker. */
  private slotPose(r: Slot, i = 0): Pose {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const near = (this.size.w * this.k * h) / (Math.max(1, r.w) * 2 * tan), x = ((r.x + r.w / 2) / w) * 2 - 1, y = 1 - ((r.y + r.h / 2) / h) * 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (this.s.handTilt * Math.PI) / 180);
    const T = this.size.t * this.k, d = near + T / 2 - 0.01 * i - (r.held ? T * 1.05 : 0); // a tile you hold passes in front of the others
    const face = r.held ? near - T * 1.05 : near;
    return { p: new THREE.Vector3(x * tan * this.camera.aspect * face, y * tan * face, -d).applyMatrix4(this.camera.matrixWorld), q: q.premultiply(this.camera.quaternion) };
  }

  private *follow(): Script {
    const g = this.game;
    while (g && g === this.game && g.queue.length) {
      const v = g.queue[0];
      if (v.round !== g.round) {
        // Joining a round that is already going on.
        if (v.discards.length || v.seats.some((x) => x.sets.length)) { this.placeAll(v); return; }
        yield* this.openRound(v);
      }
      yield* this.catchUp(v);
      if (g.queue[0] === v) g.queue.shift();
      g.now = v;
    }
  }
  private find(x: GameTile): Tile3 | undefined { return this.tiles.find((t) => t.id === x.id); }
  /**
   * You get to see a tile. Until then the picture on every hidden tile is just any of those left in the deck, so nothing on the table can give away
   * more than the game does; now it trades pictures with another hidden tile.
   */
  private reveal(t: Tile3, type: number): void {
    if (type < 0) return;
    t.seen = true;
    if (t.type === type) return;
    const other = this.hidden().find((o) => !o.seen && o.type === type);
    if (other) other.type = t.type;
    t.type = type;
  }

  private *openRound(v: GameView): Script {
    const g = this.game!;
    g.dealing = true;
    this.groups.clear();
    this.readGroups(v);
    this.handSize = v.hand;
    this.idPlan = v.ids ?? null;
    this.deals = v.dealer;
    if (this.chips[0]?.on && this.dealer !== v.starter) yield* this.chipsOn(v.starter);
    this.dealer = v.starter;
    yield* this.shuffle();
    for (const t of this.tiles) { t.id = undefined; t.seen = undefined; t.slot = undefined; }
    yield* this.build();
    yield* this.rollDice();
    this.caption = 'Dealing';
    const nth = [0, 0, 0, 0];
    let last = -1;
    for (const d of this.dealOrder().slice(0, 4 * v.hand)) {
      const t = this.wall[0], x = v.seats[d.seat].hand[nth[d.seat]++];
      if (!t || !x) break;
      if (d.block !== last) { if (last >= 0) yield Math.max(0, this.s.dealGap); last = d.block; this.ev.onSound('draw', 0.5); }
      this.reveal(t, x.type);
      this.wall.shift();
      this.go(t, () => { t.id = x.id; this.toHand(t, d.seat); }, this.s.drawTime, 6, (d.i % 4) * 0.04);
    }
    yield this.settled;
    yield 0.15;
    this.caption = '';
    const from = this.hands[0].map((t) => this.poseOf(t));
    this.phase = 'play';
    g.dealing = false;
    this.hands[0].forEach((t, i) => { t.move = { from: from[i], t: 0, dur: 0.45, arc: 0, over: true }; });
    yield this.settled;
    g.round = v.round;
    // The others put their new hands in order.
    const sorter = [1, 2, 3].find((seat) => this.hands[seat].some((t) => this.groupOf(t) !== undefined));
    if (sorter && this.s.arrangeTime <= 0) this.hands[sorter] = this.byGroup(this.hands[sorter]);
    for (let n = 0; n < 4 && this.s.arrangeTime > 0; n++) {
      // Whoever keeps the hand in groups pulls out one group after the other.
      if (sorter && n < 3) this.orderHand(sorter, this.byGroup(this.hands[sorter], n + 1), sorter * 0.1);
      for (let seat = 1; seat < 4; seat++) if (seat !== sorter) { const hand = this.hands[seat]; this.putInHand(seat, hand[Math.floor(Math.random() * hand.length)], seat * 0.1); }
      yield this.settled;
    }
  }
  /**
   * Another player moves a tile of the hand to another place. The place is drawn at random: the game's bots have no order of their own, and like this
   * nobody can tell anything about a face-down tile from where it went.
   */
  private putInHand(seat: number, t: Tile3 | undefined, delay = 0): void {
    const rest = this.hands[seat].filter((x) => x !== t);
    if (!t || !rest.length || this.s.arrangeTime <= 0) return;
    rest.splice(Math.floor(Math.random() * rest.length), 0, t);
    this.orderHand(seat, this.byGroup(rest), delay); // a player with groups puts it in its own
  }
  /** The groups of a hand that is kept in groups, by tile of the game. */
  private groups = new Map<string, number>();
  private groupOf(t: Tile3): number | undefined { return this.groups.get(t.id ?? ''); }
  private readGroups(v: GameView): void { for (const x of v.seats) for (const t of x.hand) if (t.group !== undefined) this.groups.set(t.id, t.group); }
  /** The hand by group, tiles of one group in the order they had. Without groups it stays as it is. */
  private byGroup(hand: Tile3[], upTo = Infinity): Tile3[] {
    const at = (t: Tile3) => Math.min(upTo, this.groupOf(t) ?? 0);
    return hand.map((t, i) => ({ t, i })).sort((a, b) => at(a.t) - at(b.t) || a.i - b.i).map((x) => x.t);
  }
  /** How many gaps between groups there are before this tile. Null for a hand without groups, or one that isn't in order yet. */
  private gapsBefore(seat: number, t: Tile3): number | null {
    if (!this.groups.size || this.phase === 'won' || this.game?.dealing) return null;
    const drawn = this.game?.drawn[seat];
    let gaps = 0, found = 0, last: number | undefined;
    for (const x of this.hands[seat]) {
      const g = this.groupOf(x);
      if (g === undefined) return null;
      if (x !== drawn) {
        if (last !== undefined && g < last) return null;
        if (last !== undefined && g > last) gaps++;
        last = g;
      }
      if (x === t) found = gaps;
    }
    return found;
  }
  /** Puts a hand in this order: the tiles that change places are lifted over the others, which close up. */
  private orderHand(seat: number, order: Tile3[], delay = 0): void {
    const was = this.hands[seat], dur = Math.max(0.01, this.s.arrangeTime);
    // The longest run that stays in order only moves up; everything else is lifted.
    const at = order.map((t) => was.indexOf(t)), best = at.map(() => 1), prev = at.map(() => -1);
    at.forEach((v, i) => { for (let q = 0; q < i; q++) if (at[q] < v && best[q] + 1 > best[i]) { best[i] = best[q] + 1; prev[i] = q; } });
    const stay = new Set<Tile3>();
    for (let i = best.indexOf(Math.max(...best)); i >= 0; i = prev[i]) stay.add(order[i]);
    const lifted = order.filter((t) => !stay.has(t)), from = lifted.map((t) => this.poseOf(t));
    this.relayout(() => { this.hands[seat] = order; }, dur);
    lifted.forEach((t, i) => { t.move = { from: from[i], t: -delay, dur, arc: this.size.h * this.k * 1.15, sound: 'place' }; });
  }
  /**
   * Your tiles follow the ones on the page, which glide by themselves when the hand is sorted or a tile is dragged. Where one of those jumps instead,
   * like a tile you let go of, the tile on the table glides there.
   */
  private smoothMine(was: Map<string, Slot>): void {
    const g = this.game;
    if (!g || g.dealing || this.dragging || this.s.arrangeTime <= 0) return;
    const now = this.slots, jumped = this.hands[0].filter((t) => {
      const a = was.get(t.id ?? ''), b = now.get(t.id ?? '');
      return a && b && !t.move && !t.fly && a.w === b.w && Math.abs(a.x - b.x) > b.w * 0.6;
    });
    if (!jumped.length) return;
    this.slots = was;
    const from = jumped.map((t) => this.poseOf(t));
    this.slots = now;
    jumped.forEach((t, i) => { t.move = { from: from[i], t: 0, dur: Math.max(0.01, this.s.arrangeTime), arc: 0, over: true }; });
  }

  /** Plays what is different in `v` from what lies on the table. */
  private *catchUp(v: GameView): Script {
    const lost = () => { this.placeAll(v); };
    this.readGroups(v);
    for (let seat = 0; seat < 4 && this.phase !== 'won'; seat++) {
      const want = v.seats[seat];
      let extra = false;
      for (const set of want.sets) {
        const tiles = set.map((x) => this.find(x));
        if (tiles.some((t) => !t)) { lost(); return; }
        const own = tiles as Tile3[], at = this.melds[seat].findIndex((m) => m.some((t) => own.includes(t)));
        own.forEach((t, i) => this.reveal(t, set[i].type));
        if (at < 0) {
          const taken = own.find((t) => this.discards.includes(t));
          if (taken) {
            yield this.settled;
            this.discards.splice(this.discards.indexOf(taken), 1);
            // The claimed tile lies between the others.
            own.splice(own.indexOf(taken), 1);
            own.splice(1, 0, taken);
          }
          yield* this.layDown(seat, own);
          extra ||= own.length > 3;
        } else if (own.length > this.melds[seat][at].length) {
          const add = own.filter((t) => !this.melds[seat][at].includes(t)), from = add.map((t) => this.poseOf(t));
          this.relayout(() => {
            this.hands[seat] = this.hands[seat].filter((t) => !add.includes(t));
            this.melds[seat][at].push(...add);
            for (const t of add) t.place = { at: 'set', seat };
          }, 0.35);
          add.forEach((t, i) => { t.move = { from: from[i], t: 0, dur: Math.max(0.01, this.s.claimTime), arc: 3, sound: 'place' }; });
          yield this.settled;
          extra = true;
        }
      }
      for (const x of want.hand) {
        const t = this.find(x);
        if (t && !this.hands[seat].includes(t)) { lost(); return; }
        // A replacement for a set of four comes from the other end of the wall.
        if (!t) yield* this.draw(seat, extra, x);
      }
    }
    for (const x of v.discards) {
      const t = this.find(x);
      if (t && this.discards.includes(t)) continue;
      const at = t ? this.hands[x.by].indexOf(t) : -1;
      if (!t || at < 0) { lost(); return; }
      this.reveal(t, x.type);
      yield* this.discard(x.by, at);
    }
    if (v.win) {
      if (this.phase === 'won') return;
      const groups = this.groupsOf(v.win);
      if (!groups) { lost(); return; }
      yield this.settled;
      yield Math.max(0, this.s.claimPause);
      const source = this.find({ id: v.win.last, type: -1 }), at = source ? this.discards.indexOf(source) : -1;
      if (at >= 0) this.discards.splice(at, 1);
      yield* this.openHand(v.win.seat, groups, source);
      return;
    }
    if (this.phase === 'won') { lost(); return; }
    // A claimed or taken back tile the table missed, or a tile too many: put right at once.
    if (this.discards.length !== v.discards.length || v.seats.some((x, i) => x.hand.length !== this.hands[i].length || x.sets.length !== this.melds[i].length)) lost();
    else {
      this.hands[0] = v.seats[0].hand.map((x) => this.find(x)!);
      for (let seat = 1; seat < 4; seat++) {
        const hand = this.hands[seat], order = v.seats[seat].hand.map((x) => this.find(x)!), drawn = this.game?.drawn[seat];
        const before = (this.game?.now.seats[seat].hand ?? []).map((x) => x.id), common = order.filter((t) => before.includes(t.id!)).map((t) => t.id).join();
        if (common !== before.filter((id) => order.some((t) => t.id === id)).join()) this.orderHand(seat, this.byGroup(order)); // rearranged in the game itself
        else if (drawn && hand.length % 3 === 1 && hand.includes(drawn)) this.putInHand(seat, drawn, 0.15);
        else continue;
        this.game!.drawn[seat] = undefined;
      }
    }
  }
  /** The tiles of a won hand by set, their faces up; tiles that belong to none come last. */
  private groupsOf(win: NonNullable<GameView['win']>): Tile3[][] | null {
    const groups = win.groups.map((g) => g.map((x) => { const t = this.find(x); if (t) this.reveal(t, x.type); return t; }));
    if (groups.some((g) => g.some((t) => !t))) return null;
    return groups as Tile3[][];
  }

  /** The table as the game has it, without showing how it got there. */
  private placeAll(v: GameView): void {
    const g = this.game!;
    g.queue = [];
    g.now = v; g.round = v.round; g.dealing = false; g.drawn = [];
    this.groups.clear();
    this.readGroups(v);
    this.handSize = v.hand;
    this.caption = '';
    this.wallsNow();
    this.broke = [0, 0, 0].map(() => 1 + Math.floor(Math.random() * 6));
    this.breakWall(this.broke.reduce((n, v) => n + v, 0));
    this.phase = 'play';
    this.dealer = v.starter;
    this.idPlan = v.ids ?? null;
    this.deals = v.dealer;
    const ids = this.planNow;
    this.idShown = ids?.roll ?? '';
    if (ids?.three) this.setThree(ids, true);
    else this.chips.forEach((c, i) => { c.on = i < 4 && (!ids || Boolean(ids.seats[i])); c.move = undefined; c.key = ids?.seats[i]?.key; c.seat = ids ? i : (this.dealer + 3 * i) % 4; });
    this.dressChips();
    const won = v.win, shown = new Set(won?.groups.flat().map((x) => x.id));
    // What you can see is picked out first, while everything else is still in the wall.
    const taken = new Map<string, Tile3>();
    const take = (x: GameTile) => {
      const had = taken.get(x.id);
      if (had) return had;
      const t = this.wall[0];
      if (!t) return undefined;
      this.reveal(t, x.type);
      this.wall.shift();
      t.id = x.id;
      t.place = { at: 'air' };
      taken.set(x.id, t);
      return t;
    };
    const all = [...(won?.groups.flat() ?? []), ...v.seats.flatMap((x) => [...x.sets.flat(), ...x.hand]), ...v.discards];
    for (const x of all) if (x.type >= 0) take(x);
    for (const x of all) take(x);
    v.seats.forEach((x, seat) => {
      this.melds[seat] = x.sets.map((set) => set.map((y) => { const t = taken.get(y.id)!; t.place = { at: 'set', seat }; return t; }));
      for (const y of x.hand) if (!(won && won.seat === seat && shown.has(y.id))) this.toHand(taken.get(y.id)!, seat);
      if (seat) this.hands[seat] = this.byGroup(this.hands[seat]);
    });
    for (const x of v.discards) {
      const t = taken.get(x.id)!;
      this.aim(t, x.by, { p: this.seatPoint(x.by, 0, 5, this.fit.hand), q: FLAT.clone() });
      this.touchDown(t, false);
      if (this.inRows) { t.move = undefined; continue; }
      const bodies = this.discards.map((d) => d.body!);
      for (let q = 0; q < 900 && step(bodies, this.rules, 1 / 240); q++);
    }
    if (won) for (const _ of this.openHand(won.seat, won.groups.map((x) => x.map((y) => taken.get(y.id)!)), taken.get(won.last), true)) void _;
    this.diceNow();
    this.touch();
  }

  /** One whole round, from the shuffle to a won hand, played by itself. */
  private *round(ask: DealerAsk | null): Script {
    const s = this.s, turns = Math.max(1, Math.round(s.roundTurns));
    if (this.chips.some((c) => c.on)) yield* this.chipsAway();
    this.idShown = '';
    yield* this.shuffle();
    yield* this.build();
    // The identities are set as at the start of a game, in the way that is switched on.
    if (ask) { this.hideDice(); yield* this.drawDealer(ask, true); }
    this.decide = !ask;
    yield* this.rollDice();
    this.decide = null;
    yield* this.deal();
    yield 0.5;
    let seat = this.dealer, claimed = false, exposed = false, mine = false;
    for (let i = 0; i < turns && this.wall.length > 12; i++) {
      if (this.hands[seat].length % 3 === 1) { yield* this.draw(seat); yield s.turnGap * 0.5; }
      if (!exposed && seat !== 0 && i >= turns * 0.45) { exposed = true; yield* this.expose(seat); yield s.turnGap; }
      const next = (seat + 1) % 4;
      if (!claimed && i >= 1 && next !== 0) { claimed = true; yield* this.claimed(next, seat); yield s.turnGap; if (this.hands[next].length % 3 === 2) yield* this.discard(next); seat = (next + 1) % 4; }
      else if (!mine && seat === 3 && i >= turns * 0.5) { mine = true; yield* this.claimed(0, 3); yield s.turnGap; if (this.hands[0].length % 3 === 2) yield* this.discard(0); seat = 1; }
      else { yield* this.discard(seat); seat = next; }
      yield s.turnGap;
    }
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
    const reach = Math.max(1, Math.min(...r.pit.map((w) => w.d)) - r.hd);
    const slide = (s.strength * s.strength) / (2 * r.grip * r.gravity);
    const others = this.discards.map((d) => d.fly?.to ?? d.body!);
    let best = Infinity, bx = 0, bz = 0, ba = 0, tx = 0, tz = 0;
    const deg = Math.PI / 180;
    for (let c = 0; c < 70 && !this.inRows; c++) {
      const a = (s.faceYou ? 0 : (seat * Math.PI) / 2) + (Math.random() * 2 - 1) * s.messy * deg;
      const spot = { x: (Math.random() * 2 - 1) * reach * 1.15, z: (Math.random() * 2 - 1) * reach * 1.15, a };
      intoPit(spot, r);
      const { x, z } = spot;
      let dx = x - from.p.x, dz = z - from.p.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const back = Math.min(slide, len * 0.8);
      const first = { x: x - dx * back, z: z - dz * back, a };
      intoPit(first, r);
      const lx = first.x, lz = first.z;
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
    if (this.inRows) {
      this.discards.push(t);
      const end = this.rowPose(t).p;
      this.discards.pop();
      // From the thrower's side straight into the row.
      const back = Math.min(slide, Math.max(0, this.fit.rowGap) + 0.6, 4);
      bx = end.x; bz = end.z; ba = (seat * Math.PI) / 2; tx = bx + away.x * back; tz = bz + away.y * back;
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

  /** Kept apart or loosely in the middle: the tiles already on the table glide to their new places. */
  private sortDiscards(rows: boolean): void {
    const list = this.discards.filter((t) => t.place.at === 'discard'), from = list.map((t) => this.poseOf(t));
    this.inRows = rows;
    if (!rows) {
      // Everybody's tiles go back to a loose heap, each to a spot a throw could have reached.
      const all = this.discards;
      this.discards = [];
      for (const t of all) {
        if (t.fly) { this.discards.push(t); continue; }
        this.aim(t, t.by ?? 0, { p: this.seatPoint(t.by ?? 0, 0, 5, this.fit.hand), q: FLAT.clone() });
        this.touchDown(t, false);
        const bodies = this.discards.filter((d) => !d.fly).map((d) => d.body!);
        for (let q = 0; q < 900 && step(bodies, this.rules, 1 / 240); q++);
      }
    }
    list.forEach((t, i) => { t.move = { from: from[i], t: -i * 0.012, dur: 0.5, arc: 2.5 }; });
  }

  private touchDown(t: Tile3, loud: boolean): void {
    const f = t.fly!;
    f.t = f.tf;
    const at = this.flyPose(f);
    t.fly = undefined;
    t.place = { at: 'discard' };
    t.body = { ...f.to, vh: f.hit * this.rules.bounce };
    if (this.inRows) {
      // It lands a little short and slides into its place in the row.
      const len = this.rowPose(t).p.distanceTo(at.p), v = Math.max(20, this.s.strength);
      Object.assign(t.body, { vx: 0, vz: 0, w: 0, h: 0, vh: 0, awake: false });
      t.move = { from: at, t: 0, dur: Math.max(0.08, (2 * len) / v), arc: 0, slide: true };
    }
    if (loud) this.ev.onSound('land', Math.min(1, f.hit / 260));
  }

  // ----- drawing -----

  private tick(dt: number): boolean {
    let busy = false;
    for (const t of this.tiles) {
      if (t.move && !this.frozen) {
        t.move.t += dt;
        busy = true;
        if (t.move.t >= t.move.dur) { if (t.move.sound) this.ev.onSound(t.move.sound, 0.5); t.move = undefined; }
      }
      if (t.fly && !this.frozen) {
        busy = true;
        t.fly.t += dt;
        if (t.fly.t >= t.fly.tf) this.touchDown(t, true);
      }
      const want = t.place.at === 'hand' && (this.raised.includes(t) || (t.place.seat === 0 && this.hands[0].indexOf(t) === this.hover)) || (this.over >= 0 && this.choice[this.over] === t) ? 1 : 0;
      if (Math.abs(t.lift - want) > 0.01) { t.lift += (want - t.lift) * Math.min(1, dt * 18); busy = true; } else t.lift = want;
    }
    if (this.frozen) return busy;
    const bodies = (this.inRows ? [] : this.discards).filter((d) => d.body && !d.fly).map((d) => d.body!);
    if (bodies.some((b) => b.awake)) {
      const r = this.rules, n = Math.max(1, Math.ceil(dt * 300));
      let hit = 0;
      for (let i = 0; i < n; i++) step(bodies, r, dt / n, (v) => { hit = Math.max(hit, v); }, (v) => { if (v > 40) this.ev.onSound('land', Math.min(0.5, v / 500)); });
      this.hitClock -= dt;
      if (hit > 12 && this.hitClock <= 0) { this.hitClock = 0.05; this.ev.onSound('hit', Math.min(1, hit / 80)); }
      busy = true;
    }
    if (this.bending) {
      busy = true;
      this.bending.t += dt;
      this.bend = this.bending.t >= this.bending.dur ? 1 : ease(this.bending.t / this.bending.dur);
      if (this.bend === 1) this.bending = null;
    }
    if (this.wash) { busy = true; this.wash.step(dt); }
    if (this.rolling) {
      busy = true;
      if (this.diceThrow) this.showThrow(this.diceThrow.t + dt); else this.rolling = false;
    }
    if (this.idRoll) { busy = true; this.idRoll.t += dt; if (this.idRoll.gone) this.idRoll.gone += dt; }
    for (const c of this.chips) if (c.move) {
      busy = true;
      c.move.t += dt;
      if (!c.move.heard && c.move.grow >= 0 && c.move.t > c.move.dur * 0.93) { c.move.heard = true; this.ev.onSound('place', 0.6); }
      if (c.move.t >= c.move.dur) { if (c.move.grow < 0) c.on = false; c.move = undefined; }
    }
    for (const d of this.dice) if (d.move) { busy = true; d.move.t += dt; if (d.move.t >= d.move.dur) { d.die.p.copy(d.move.to.p); d.die.q.copy(d.move.to.q); if (d.move.gone) d.mesh.visible = false; d.move = undefined; } }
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

  private frame = (now: number) => {
    this.raf = 0;
    if (this.dead) return;
    const began = this.s.fps ? performance.now() : 0, gap = this.last ? now - this.last : 0;
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 1 / 60) * Math.max(0.01, this.s.speed / 100);
    this.last = now;
    this.dirty = false;
    const lively = performance.now() < this.lively, changed = this.stale;
    this.stale = false;
    // Reading the page's own hand is slow, so not while only the camera moves.
    if (this.game && !this.game.paused && (changed || lively)) { const was = this.slots; this.slots = this.game.slots(); this.smoothMine(was); }
    const swept = this.sweepTick(dt), chip = this.heldTick(dt), moving = this.tick(dt) || swept || chip, full = moving || changed || this.stale;
    if (moving) this.stale = true; // one more after the last movement
    this.render(full);
    if (full) this.info();
    if (began) this.measure(gap, performance.now() - began);
    if (moving || lively || this.dirty) this.raf = requestAnimationFrame(this.frame); else this.last = 0;
  };
  private rate = { n: 0, time: 0, slowest: 0, own: 0, card: '' };
  private measure(gap: number, own: number): void {
    const r = this.rate;
    if (gap <= 0 || gap > 1000) return; // the first picture after a rest
    r.n++; r.time += gap; r.own += own; r.slowest = Math.max(r.slowest, gap);
    if (r.time < 500) return;
    if (!r.card) {
      const gl = this.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'), name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      r.card = name.replace(/^ANGLE \((?:[^,]*, )?/, '').replace(/ \(0x.*| Direct3D.*|, .*|\)$/g, '') || 'unknown graphics card';
    }
    const c = this.renderer.domElement;
    this.ev.onRate?.({ fps: Math.round((1000 * r.n) / r.time), slowest: Math.round(r.slowest), own: Math.round((10 * r.own) / r.n) / 10, pixels: `${c.width} × ${c.height}`, card: r.card });
    this.rate = { n: 0, time: 0, slowest: 0, own: 0, card: r.card };
  }
  private wake(): void {
    this.stale = true;
    this.redraw();
  }
  /** The table stays as it is: only the camera or your own hand on the page moved. */
  private redraw(): void {
    this.dirty = true;
    if (!this.raf && !this.dead) this.raf = requestAnimationFrame(this.frame);
  }

  private misfit(): string {
    if (!this.sets.length) return '';
    const { over, small } = this.fitAt(1), out: string[] = [];
    if (over > 0.005) out.push(`Exposed sets and an opened hand can overlap the wall by ${(over * 10).toFixed(0)} mm${small ? ': the table is too small for these tiles' : ''}.`);
    if (this.wallsCross()) out.push('Full walls overlap at the corners.');
    return out.join(' ');
  }
  private info(): void {
    const i: Info = { wall: this.wall.length, discards: this.discards.length, running: Boolean(this.script) || Boolean(this.game?.queue.length), caption: this.caption, canThrow: !this.script && this.phase === 'play' && this.hands[0].length % 3 === 2, tight: this.misfit(), round: this.game?.round ?? '' };
    const sig = JSON.stringify(i);
    if (sig !== this.lastInfo) { this.lastInfo = sig; this.ev.onInfo(i); }
  }

  /** `full` = something on the table moved. Otherwise only the camera did: the table's tiles, chips, dice and shadows are still right, and only your own hand, which stays in front of the camera, is placed again. */
  private render(full = true): void {
    this.placeCamera();
    if (full) this.renderer.shadowMap.needsUpdate = true;
    if (this.sets.length) {
      const k = this.k, art = this.s.artSize / 100, m = new THREE.Matrix4(), one = new THREE.Vector3(k, k, k);
      const none = new THREE.Vector3(0, 0, 0), faceScale = new THREE.Vector3(k * this.size.fw * art, k * this.size.fh * art, k);
      const n = [0, 0], cols = this.atlas?.cols ?? 1, rows = this.atlas?.rows ?? 1;
      let marks = 0;
      const color = new THREE.Color();
      for (const t of this.tiles) {
        // Your own tiles are drawn over the table; a tile you draw joins them halfway. So is a won hand while it is shown.
        const front = (t.place.at === 'hand' && t.place.seat === 0) || t.place.at === 'show';
        if (!full && !front) continue;
        const nth = this.fiddle?.what === 'set' ? this.fiddle.tiles.indexOf(t) : -1, { p, q } = nth < 0 ? this.poseOf(t) : this.fiddled(this.homeOf(t), nth);
        const which = front && !(t.move && !t.move.over && t.move.t < t.move.dur * 0.45) ? 1 : 0;
        const set = this.sets[which], i = n[which]++;
        m.compose(p, q, one);
        for (const mesh of set.meshes) mesh.setMatrixAt(i, m);
        // In a game nobody gets to see what the others hold, wherever the camera is: their tiles have blank fronts.
        const secret = t.place.at === 'hand' && t.place.seat !== 0 && this.game && !this.game.paused;
        set.face.setMatrixAt(i, m.compose(p, q, secret ? none : faceScale));
        set.cell.setXY(i, t.type % cols, rows - 1 - Math.floor(t.type / cols));
        const colors = this.game && !this.game.paused ? this.game.now.colors : this.s.marks ? SEAT_COLORS : null;
        const newest = Boolean(this.game && !this.game.paused) && t === this.discards[this.discards.length - 1];
        if ((colors || newest) && t.place.at === 'discard' && t.body && t.by !== undefined) {
          const turn = new THREE.Quaternion().setFromAxisAngle(UP, this.inRows ? (t.by * Math.PI) / 2 : t.body.a).multiply(FLAT);
          // The latest discard of a game stands out with a white rim.
          // The white edge of the newest discard keeps its size, however thin the color is.
          const white = (side: number, part: number) => (part * ((side * this.k) / 2 + 0.07)) / ((side * this.k) / 2 + this.markEdge);
          if (newest) { this.marks.setMatrixAt(marks, m.compose(new THREE.Vector3(p.x, 0.02, p.z), turn, new THREE.Vector3(white(this.size.w, 1.16), white(this.size.h, 1.11), 1))); this.marks.setColorAt(marks++, color.set('#ffffff')); }
          if (colors) { this.marks.setMatrixAt(marks, m.compose(new THREE.Vector3(p.x, 0.03, p.z), turn, new THREE.Vector3(1, 1, 1))); this.marks.setColorAt(marks++, color.set(colors[t.by])); }
        }
      }
      this.sets.forEach((set, w) => {
        if (!full && !w) return;
        for (const mesh of [...set.meshes, set.face]) { mesh.count = n[w]; mesh.instanceMatrix.needsUpdate = true; }
        set.face.visible = Boolean(this.faceMat.map);
        set.cell.needsUpdate = true;
      });
      for (const l of this.lines) if ((l.of as THREE.InstancedMesh).isInstancedMesh) (l.mesh as THREE.InstancedMesh).count = (l.of as THREE.InstancedMesh).count;
      if (full) {
        this.marks.count = marks;
        this.marks.instanceMatrix.needsUpdate = true;
        if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
      }
    }
    if (full) for (const c of this.chips) {
      c.mesh.visible = c.on && !(c.move && c.move.grow > 0 && c.move.t <= 0);
      if (!c.mesh.visible) continue;
      const { size: grown, ...at } = this.chipPose(c), { p, q } = this.fiddle?.what === 'chip' && this.chips[this.fiddle.i] === c ? this.fiddled(at) : at;
      c.mesh.position.copy(p);
      c.mesh.quaternion.copy(q);
      c.mesh.scale.setScalar(Math.max(0.001, grown));
    }
    if (full) this.idDice.forEach((d, i) => {
      const r = this.idRoll, path = r?.path.path[i];
      const left = r ? 1 - ease(Math.min(1, r.gone / 0.3)) : 0;
      d.visible = Boolean(path) && left > 0.01;
      if (!r || !path || !d.visible) return;
      const at = Math.min(path.length - 1, r.t / r.path.step), n = Math.floor(at), a = path[n], b = path[Math.min(path.length - 1, n + 1)];
      d.position.lerpVectors(a.p, b.p, at - n);
      d.quaternion.slerpQuaternions(a.q, b.q, at - n);
      d.scale.setScalar(this.idSize * left);
      if (left < 1) d.position.y *= left;
    });
    this.handRing.visible = Boolean(this.sweep.hand);
    if (this.sweep.hand) { this.handRing.position.set(this.sweep.hand.x, 0.05, this.sweep.hand.z); this.handRing.scale.setScalar(this.sweep.hand.reach); }
    const size = this.dieSize;
    if (full) for (const d of this.dice) {
      if (!d.mesh.visible) continue;
      const m = d.move, part = m ? Math.min(1, Math.max(0, m.t / m.dur)) : 0, u = m?.high ? ease(Math.min(1, Math.max(0, (part - 0.3) / 0.4))) : ease(part);
      d.mesh.position.copy(m ? m.from.p.clone().lerp(m.to.p, u) : d.die.p);
      // Straight up, across above everything, straight down.
      if (m?.high) d.mesh.position.y += m.high * ease(Math.min(1, part / 0.3, (1 - part) / 0.3));
      d.mesh.quaternion.copy(d.move ? d.move.from.q.clone().slerp(d.move.to.q, u) : d.die.q);
      d.mesh.scale.setScalar(m?.gone ? size * (1 - u) || 0.001 : size);
      if (this.fiddle?.what === 'die' && this.dice[this.fiddle.i] === d) { const { p, q } = this.fiddled(d.die); d.mesh.position.copy(p); d.mesh.quaternion.copy(q); }
    }
    if (this.s.cel) {
      const px = this.renderer.getSize(new THREE.Vector2());
      (this.line.uniforms.grow.value as THREE.Vector2).set((2 * this.s.celLine) / px.x, (2 * this.s.celLine) / px.y);
    }
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.handScene, this.camera);
  }

  // ----- camera and mouse -----

  /** A narrow window needs more distance to show the same table. */
  private camAway(s: Settings): number { return Math.max(5, s.camDist) * Math.max(1, 1.45 / this.camera.aspect); }
  /**
   * How far the camera may go around the table: never past the row of an opponent's tiles, where their faces would show.
   * `at` is where it stands (0 = right behind you), `most` how far to either side it may stand at this height, distance and shift.
   */
  private orbit(s: Settings): { at: number; most: number; off: number } {
    const flat = this.camAway(s) * Math.cos((Math.min(89.9, s.camHeight) * Math.PI) / 180) + s.camZ, line = this.fitAt(1).hand, deg = 180 / Math.PI;
    const far = Math.hypot(flat, s.camX), off = Math.atan2(s.camX, flat) * deg;
    return { at: ((((s.camTurn + off + 180) % 360) + 360) % 360) - 180, most: far <= line ? 180 : Math.asin(line / far) * deg, off };
  }
  /** Brings the camera back behind that limit. Going lower or farther away slides it around toward your side; shifting the view just stops. */
  private keepBehind(was: Settings): void {
    this.keepAbove();
    if (!this.s.camLimit) return;
    const { at, most, off } = this.orbit(this.s);
    if (Math.abs(at) <= most) return;
    const s = this.s, before = this.orbit(was), ok = Math.abs(before.at) <= before.most + 0.2, cam = (c: Partial<Settings>) => { this.s = { ...s, ...c }; this.ev.onCamera(c); };
    const slid = s.camX !== was.camX || s.camZ !== was.camZ, turned = s.camTurn !== was.camTurn;
    if (ok && !turned && (slid || Math.abs(at) > 100)) { cam({ camX: was.camX, camZ: was.camZ, camHeight: was.camHeight, camDist: was.camDist }); if (Math.abs(this.orbit(this.s).at) <= this.orbit(this.s).most) return; }
    const now = this.orbit(this.s), to = Math.sign(now.at) * Math.max(0, now.most - 0.1) - now.off;
    cam({ camX: this.s.camX, camZ: this.s.camZ, camHeight: this.s.camHeight, camDist: this.s.camDist, camTurn: Math.trunc((((((to + 180) % 360) + 360) % 360) - 180) * 100) / 100 });
  }
  /** The camera always stays above everything that lies or stands on the table, also without the limit. */
  private keepAbove(): void {
    const least = (Math.asin(Math.min(1, LOW_CAMERA / this.camAway(this.s))) * 180) / Math.PI;
    if (this.s.camHeight >= least) return;
    const c = { camHeight: Math.ceil(least * 10) / 10 };
    this.s = { ...this.s, ...c };
    this.ev.onCamera(c);
  }
  private placeCamera(s = this.s, c = this.camera): void {
    c.fov = Math.min(150, Math.max(2, s.camFov));
    const d = this.camAway(s);
    const e = (Math.min(89.9, s.camHeight) * Math.PI) / 180, a = (s.camTurn * Math.PI) / 180;
    const look = new THREE.Vector3(s.camX, 0, s.camZ).applyAxisAngle(UP, a);
    c.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(d).add(look);
    c.lookAt(look);
    c.far = d + 400;
    c.near = Math.min(1, d / 50);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    // The light on your hand comes from over your left shoulder, wherever the camera is.
    if (c === this.camera) this.handSun.position.set(-0.5, 0.9, 1.4).applyQuaternion(c.quaternion);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.shapeMarks();
    this.camera.aspect = w / h;
    this.keepBehind(this.s);
    if (this.game) this.touch();
    this.wake();
  }

  private handAt(e: PointerEvent | MouseEvent): number {
    if (this.game && !this.game.paused) return -1;
    const r = this.renderer.domElement.getBoundingClientRect(), f = this.handFrame();
    const x = (((e.clientX - r.left) / r.width) * 2 - 1) * f.tan * this.camera.aspect * f.d, y = (1 - ((e.clientY - r.top) / r.height) * 2) * f.tan * f.d;
    if (y > f.y + f.H / 2 || y < f.y - f.H / 2 - this.s.handLift) return -1;
    return this.hands[0].findIndex((_t, i) => Math.abs(x - this.handX(i, this.hands[0].length, f)) <= f.W / 2);
  }

  /** Where a point on screen is in your hand, from left to right, in cm. */
  private handAcross(clientX: number): number {
    const r = this.renderer.domElement.getBoundingClientRect(), f = this.handFrame();
    return (((clientX - r.left) / r.width) * 2 - 1) * f.tan * this.camera.aspect * f.d;
  }
  /** The dragged tile follows the pointer; the others make room as soon as it covers most of them. */
  private dragHeld(x: number): void {
    const held = this.held, hand = this.hands[0], f = this.handFrame();
    if (!held) return;
    const at = hand.indexOf(held.t);
    if (at < 0) { this.held = null; return; }
    held.x = x;
    let to = at;
    while (to < hand.length - 1 && x > this.handX(to + 1, hand.length, f) - f.pitch * 0.25) to++;
    if (to === at) while (to > 0 && x < this.handX(to - 1, hand.length, f) + f.pitch * 0.25) to--;
    if (to !== at) {
      this.ownOrder = true;
      const from = hand.map((t) => ({ t, pose: this.poseOf(t) }));
      hand.splice(to, 0, ...hand.splice(at, 1));
      for (const { t, pose } of from) if (t !== held.t && this.homeOf(t).p.distanceTo(pose.p) > 0.02) t.move = { from: pose, t: 0, dur: 0.16, arc: 0, over: true };
      this.ev.onSound('place', 0.4);
    }
    this.wake();
  }
  private dropHeld(): void {
    const held = this.held;
    if (!held) return;
    const from = this.poseOf(held.t);
    this.held = null;
    if (held.t.place.at === 'hand' && !held.t.move && !held.t.fly) held.t.move = { from, t: 0, dur: 0.16, arc: 0, over: true };
    this.wake();
  }

  private listen(el: HTMLCanvasElement): void {
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { el.addEventListener(k, f, o); this.unlisten.push(() => el.removeEventListener(k, f, o)); };
    const down = new Map<number, { x: number; y: number }>();
    let onTile = -1, onChoice = -1, moved = false, pan = false, grip = 0, on3d: '' | 'held' | 'sweep' = '', wait = 0;
    const press = () => { window.clearTimeout(wait); wait = 0; };
    this.unlisten.push(() => window.clearTimeout(wait));
    on('pointerdown', (e) => {
      press();
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      if (down.size === 1) { onTile = e.button === 0 ? this.handAt(e) : -1; moved = false; pan = e.button === 2 || e.shiftKey; }
      if (down.size > 1 || e.button !== 0 || onTile >= 0 || e.shiftKey) return;
      onChoice = this.choiceUnder(e);
      if (onChoice >= 0) return;
      const chip = this.chipUnder(e), die = chip < 0 ? this.dieUnder(e) : -1;
      if (chip >= 0) { on3d = 'held'; this.take('chip', chip); return; }
      if (die >= 0) { on3d = 'held'; this.take('die', die, [], this.onTable(e, this.dieSize)!); return; }
      // Dragging right away turns the camera. Holding still first picks up the set there, or puts your hand on the table to sweep the dice.
      wait = window.setTimeout(() => {
        wait = 0;
        if (moved || on3d || down.size !== 1) return;
        const set = this.setUnder(e);
        if (set) { on3d = 'held'; this.take('set', 0, set); }
        else if (this.startSweep(e)) { on3d = 'sweep'; el.style.cursor = 'grabbing'; }
      }, Math.max(0, this.s.holdTime * 1000));
    });
    on('pointermove', (e) => {
      const was = down.get(e.pointerId);
      if (!was) {
        const h = e.pointerType === 'mouse' ? this.handAt(e) : -1, pick = e.pointerType === 'mouse' ? this.choiceUnder(e) : -1;
        this.liftChoice(pick);
        el.style.cursor = h >= 0 || pick >= 0 || (e.pointerType === 'mouse' && (this.chipUnder(e) >= 0 || this.dieUnder(e) >= 0 || this.setUnder(e))) ? 'pointer' : 'grab';
        if (h !== this.hover) { this.hover = h; this.wake(); }
        return;
      }
      const dx = e.clientX - was.x, dy = e.clientY - was.y;
      if (on3d) {
        // Something is in your hand: the camera stays where it is.
        if ([...down.keys()][0] !== e.pointerId) return;
        if (on3d === 'sweep') this.sweepTo(e);
        if (on3d === 'held' && !moved && Math.hypot(dx, dy) < 5) return;
        if (on3d === 'held') this.turnHeld(dx, dy);
        moved = true;
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        return;
      }
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved && onTile >= 0 && down.size === 1 && this.hands[0][onTile]) {
        const t = this.hands[0][onTile];
        grip = this.handAcross(was.x) - this.handX(onTile, this.hands[0].length, this.handFrame());
        t.move = undefined;
        this.held = { t, x: this.handAcross(was.x) - grip };
        this.hover = -1;
      }
      moved = true;
      if (this.held) this.dragHeld(this.handAcross(e.clientX) - grip);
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
      press();
      const first = [...down.keys()][0] === e.pointerId;
      if (!down.delete(e.pointerId)) return;
      if (on3d && first) {
        if (on3d === 'held') this.letGo(e.type === 'pointerup' && !moved);
        this.sweep.hand = null;
        on3d = '';
        onTile = -1;
        moved = true;
        down.clear();
        this.wake();
        return;
      }
      if (e.type === 'pointerup' && !moved && onTile >= 0 && this.handAt(e) === onTile) this.throwMine(onTile);
      if (e.type === 'pointerup' && !moved && onChoice >= 0 && this.choiceUnder(e) === onChoice) this.asking!.take(onChoice);
      onChoice = -1;
      this.dropHeld();
      if (!down.size) onTile = -1;
    };
    on('pointerup', up);
    on('pointercancel', up);
    on('pointerleave', () => { this.liftChoice(-1); if (this.hover >= 0) { this.hover = -1; this.wake(); } });
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => { e.preventDefault(); this.camTo({ camDist: Math.max(10, this.s.camDist * Math.exp(Math.max(-100, Math.min(100, e.deltaY)) * 0.0012)) }); }, { passive: false });
  }
  private camTo(c: Partial<Settings>): void {
    const round = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round((v as number) * 10) / 10]));
    const was = this.s;
    this.s = { ...was, ...round };
    this.ev.onCamera(round);
    this.keepBehind(was);
    if (c.camDist !== undefined) this.shapeMarks();
    if (this.fiddle) this.wake(); else this.redraw();
  }

  dispose(): void {
    this.dead = true;
    this.wash?.free();
    this.wash = null;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.unlisten.forEach((f) => f());
    for (const sc of [this.scene, this.handScene]) sc.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); (m.userData.own as THREE.Material | undefined)?.dispose(); } });
    for (const t of this.toons.values()) t.dispose();
    this.steps?.dispose();
    this.line.dispose();
    this.faceMat.map?.dispose();
    this.env.dispose();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
