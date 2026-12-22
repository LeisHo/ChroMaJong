import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { FILL_LABEL, SHAPE_NAME, type ModelTile } from '../../../shared/deckConfig.ts';

/**
 * The three.js side of the hand visualizer (toon shaded): the property grid (X, Y = first two properties, Z = third as
 * solid extrusions) with every hand as one small unit inside the cell of the values it mostly uses.
 * Left drag rotates, right drag pans, the wheel zooms. The hand-type markers are not part of this scene.
 */
export interface SceneHand {
  id: string;
  /** The value of each axis property the hand mostly uses (axis order: X, Y, Z). */
  vals: string[];
  selected: boolean;
  /** Colors (hex) of the hand types it pays: the unit's outline. */
  outline: string[];
  /** Fill color of the unit. */
  color: string;
  /** Not part of the highlighted hand types: drawn faded. */
  dim?: boolean;
  /** Does not place in the property matrix (shown in a separate area of the same scene). */
  outside?: 'outside' | 'none' | null;
  /** Random sort key (0 = keep the usual order) used inside a block after the third property. */
  rnd?: number;
}
export interface SceneModel {
  tiles: ModelTile[];
  axisOrder: string[];
  /** Extrusion length multiplier (1 = 5x the tile thickness). */
  ext: number;
  colSp: number;
  rowSp: number;
  unitSp: number;
  groupSp: number;
  maxCols: number;
  maxRows: number;
  /** Unit size multiplier (the text labels keep their size). */
  unitSize: number;
  outlineW: number;
  hands: SceneHand[];
  /** Sideways offset of each block (matrix, outside, none), set by dragging. */
  blockX?: Record<string, number>;
  /** Pixels at the bottom of the canvas that are covered by the marker band (the scene is centred above it). */
  bottomInset?: number;
}
export interface SceneCallbacks {
  /** A block was dragged sideways and dropped. */
  onBlockMoved?: (block: string, x: number) => void;
  onHandPicked: (id: string) => void;
  /** Right click (no drag) on empty space. */
  onEmptyRightClick?: () => void;
  /** The unit under the mouse (null = none) and where the mouse is on the screen. */
  onHover: (id: string | null, x: number, y: number) => void;
  /** Called after every draw (the camera may have moved): the page redraws its lines to the units. */
  onFrame: () => void;
}

/** One unit (a hand): footprint, slab thickness and the distance between neighbours. */
const U_W0 = 0.62;
const U_H0 = 0.8;
const U_THICK0 = 0.12;
const PITCH_X0 = 0.78;
const PITCH_Y0 = 1.0;
const GAP0 = 0.9;

const cap1 = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
export function valueName(prop: string, v: string): string {
  if (prop === 'fill') return FILL_LABEL[v] ?? cap1(v);
  if (prop === 'shape') return SHAPE_NAME[v] ?? cap1(v);
  return cap1(v);
}

/** Values of a property across the deck, in the order they sit on its axis. Fill: Solid (base), Hatch (up), Fill (down). */
export function axisValues(tiles: ModelTile[], prop: string): string[] {
  const vals: string[] = [];
  for (const t of tiles) {
    if (t.special) continue;
    const v = String(t.props[prop] ?? '');
    if (v && !vals.includes(v)) vals.push(v);
  }
  if (prop === 'fill') {
    const order = ['filled', 'hatched', 'outlined'];
    vals.sort((a, b) => (order.indexOf(a) < 0 ? 9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 9 : order.indexOf(b)));
  }
  return vals;
}

/** Edge segments (x y z pairs) of a geometry, moved up by dz, without those lying flat in the plane z = zPlane (the joint of slab and extrusion). */
function edgeSegments(edges: THREE.BufferGeometry, dz: number, zPlane: number | null): number[] {
  const pos = edges.attributes.position;
  const out: number[] = [];
  for (let i = 0; i < pos.count; i += 2) {
    const z0 = pos.getZ(i) + dz;
    const z1 = pos.getZ(i + 1) + dz;
    if (zPlane !== null && Math.abs(z0 - zPlane) < 1e-5 && Math.abs(z1 - zPlane) < 1e-5) continue;
    out.push(pos.getX(i), pos.getY(i), z0, pos.getX(i + 1), pos.getY(i + 1), z1);
  }
  return out;
}

function labelSprite(text: string, opts: { size?: number; color?: string; sub?: string } = {}): THREE.Sprite {
  const mainLines = text.split('\n');
  const lines = [...mainLines, ...(opts.sub ? [opts.sub] : [])];
  const px = 56;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d')!;
  ctx.font = `600 ${px}px system-ui, sans-serif`;
  const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 24;
  cv.width = w;
  cv.height = lines.length * (px + 10) + 14;
  const c2 = cv.getContext('2d')!;
  c2.font = `600 ${px}px system-ui, sans-serif`;
  c2.textAlign = 'center';
  c2.textBaseline = 'middle';
  c2.lineJoin = 'round';
  lines.forEach((l, i) => {
    const y = 12 + px / 2 + i * (px + 10);
    c2.lineWidth = 12;
    c2.strokeStyle = '#08150f';
    c2.strokeText(l, w / 2, y);
    c2.fillStyle = i < mainLines.length ? (opts.color ?? '#ffffff') : '#bcd6c6';
    c2.fillText(l, w / 2, y);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const h = opts.size ?? 0.42;
  sp.scale.set((h * cv.width) / (px + 10), (h * cv.height) / (px + 10), 1);
  sp.renderOrder = 10;
  return sp;
}

export class VizScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private gradient: THREE.DataTexture;
  private deckGroup = new THREE.Group();
  private handGroup = new THREE.Group();
  private unitPos = new Map<string, THREE.Vector3>();
  private lineMats: LineMaterial[] = [];
  private raf = 0;
  private dirty = true;
  private disposed = false;
  private ray = new THREE.Raycaster();
  private hoverId: string | null = null;
  private ro: ResizeObserver;
  private downAt: { x: number; y: number } | null = null;
  private blockGroups = new Map<string, THREE.Group>();
  private unitBlock = new Map<string, string>();
  private inset = 0;
  private drag: { block: string; startX: number; startY: number; plane: THREE.Plane; startWorldX: number; startOffset: number; moved: boolean; pointerId: number } | null = null;

  constructor(private host: HTMLElement, private cb: SceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 5000);
    this.camera.position.set(-3, -9, 16);
    this.camera.up.set(0, 1, 0);
    this.gradient = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.RedFormat);
    this.gradient.minFilter = THREE.NearestFilter;
    this.gradient.magFilter = THREE.NearestFilter;
    this.gradient.needsUpdate = true;
    this.scene.add(new THREE.AmbientLight('#ffffff', 1.1));
    const sun = new THREE.DirectionalLight('#ffffff', 2.4);
    sun.position.set(-6, 8, 14);
    this.scene.add(sun);
    this.scene.add(this.deckGroup, this.handGroup);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerleave', this.onLeave);
    this.controls = new OrbitControls(this.camera, el);
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.screenSpacePanning = true;
    this.controls.enableDamping = false;
    this.controls.zoomSpeed = 1.1;
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.update();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const loop = () => {
      if (this.disposed) return;
      if (this.dirty) {
        this.dirty = false;
        this.renderer.render(this.scene, this.camera);
        this.cb.onFrame();
      }
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  requestRender() {
    this.dirty = true;
  }

  private lastSize = { w: 0, h: 0 };
  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    if (w === this.lastSize.w && h === this.lastSize.h) return;
    this.lastSize = { w, h };
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.applyView();
    for (const m of this.lineMats) m.resolution.set(w, h);
    this.requestRender();
  }

  private applyView() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    if (this.inset > 0) this.camera.setViewOffset(w, h, 0, this.inset / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** Where a unit is on the screen, in CSS pixels from the top left of the 3D area (null = unknown). */
  screenPos(id: string): { x: number; y: number } | null {
    const p = this.unitPos.get(id);
    if (!p) return null;
    const g = this.blockGroups.get(this.unitBlock.get(id) ?? '');
    const v = p.clone().add(new THREE.Vector3(g?.position.x ?? 0, 0, 0)).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight };
  }

  private toon(color: THREE.ColorRepresentation, side: THREE.Side = THREE.FrontSide): THREE.MeshToonMaterial {
    return new THREE.MeshToonMaterial({ color, gradientMap: this.gradient, side });
  }

  private clear(g: THREE.Group) {
    for (const o of [...g.children]) {
      g.remove(o);
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) {
          (mat as THREE.SpriteMaterial).map?.dispose?.();
          mat.dispose();
        }
      });
    }
  }

  update(m: SceneModel) {
    this.buildDeck(m);
    this.requestRender();
  }

  private buildDeck(m: SceneModel) {
    this.inset = m.bottomInset ?? 0;
    this.applyView();
    this.blockGroups.clear();
    this.unitBlock.clear();
    this.clear(this.deckGroup);
    this.clear(this.handGroup);
    this.unitPos.clear();
    this.lineMats = [];
    const [px, py, pz] = m.axisOrder;
    const vx = px ? axisValues(m.tiles, px) : [''];
    const vy = py ? axisValues(m.tiles, py) : [''];
    const vz = pz ? axisValues(m.tiles, pz) : [''];
    const K = m.unitSize || 1;
    const U_W = U_W0 * K;
    const U_H = U_H0 * K;
    const U_THICK = U_THICK0 * K;
    const ext = U_THICK * 5 * m.ext;
    const PITCH_X = PITCH_X0 * m.unitSp * K;
    const PITCH_Y = PITCH_Y0 * m.unitSp * K;
    const GAP = GAP0 * m.groupSp * K;
    // Every hand is its own unit: a slab (base) with a solid block up or down by its value of the third property.
    const outer = new THREE.Shape();
    outer.moveTo(-U_W / 2, -U_H / 2);
    outer.lineTo(U_W / 2, -U_H / 2);
    outer.lineTo(U_W / 2, U_H / 2);
    outer.lineTo(-U_W / 2, U_H / 2);
    outer.closePath();
    const slabGeo = new THREE.BoxGeometry(U_W, U_H, U_THICK);
    const tubeGeo = new THREE.ExtrudeGeometry(outer, { depth: ext, bevelEnabled: false });
    const slabEdges = new THREE.EdgesGeometry(slabGeo);
    const tubeEdges = new THREE.EdgesGeometry(tubeGeo, 20);
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;

    // Group the hands by the values of the first two properties; each group is a block of units. Blocks differ in size, so the
    // layout is ragged: a column of blocks is as wide as its widest block, a row of blocks as tall as its tallest.
    type Item = { hand: SceneHand; ix: number; iy: number; iz: number };
    const mkItems = (g: string): Item[] => m.hands.filter((hd) => hd.outside === g).map((hand) => ({ hand, ix: 0, iy: 0, iz: Math.max(0, vz.indexOf(hand.vals[2] ?? '')) }));
    const sideGroups = [{ id: 'outside', label: 'Quads', items: mkItems('outside') }, { id: 'none', label: 'No hand type', items: mkItems('none') }].filter((g) => g.items.length);
    const items: Item[] = m.hands.filter((hd) => !hd.outside).map((hand) => ({
      hand,
      ix: Math.max(0, vx.indexOf(hand.vals[0] ?? '')),
      iy: Math.max(0, vy.indexOf(hand.vals[1] ?? '')),
      iz: Math.max(0, vz.indexOf(hand.vals[2] ?? '')),
    }));
    const blocks = new Map<string, Item[]>();
    for (const it of items) {
      const k = `${it.ix}.${it.iy}`;
      if (!blocks.has(k)) blocks.set(k, []);
      blocks.get(k)!.push(it);
    }
    // One shared column count for every block, so rows line up across blocks; only a block's last row can be short.
    const maxN = Math.max(1, ...[...blocks.values()].map((b) => b.length));
    let C = Math.max(1, Math.ceil(Math.sqrt(maxN)));
    if (m.maxCols > 0 && m.maxRows <= 0) C = m.maxCols;
    else if (m.maxRows > 0 && m.maxCols <= 0) C = Math.ceil(maxN / m.maxRows);
    else if (m.maxRows > 0 && m.maxCols > 0) C = Math.max(m.maxCols, Math.ceil(maxN / m.maxRows));
    C = Math.max(1, Math.min(C, maxN));
    const bw = (n: number) => Math.max(1, Math.min(C, n));
    const colW = vx.map((_v, i) => Math.max(1, ...vy.map((_w, j) => bw(blocks.get(`${i}.${j}`)?.length ?? 0))));
    const rowH = vy.map((_v, j) => Math.max(1, ...vx.map((_w, i) => Math.ceil((blocks.get(`${i}.${j}`)?.length ?? 0) / bw(blocks.get(`${i}.${j}`)?.length ?? 1)))));
    const colX: number[] = [];
    let cx = 0;
    colW.forEach((cw) => {
      colX.push(cx);
      cx += cw * PITCH_X + GAP;
    });
    const rowY: number[] = [];
    let cy = 0;
    rowH.forEach((rh) => {
      rowY.push(cy);
      cy += rh * PITCH_Y + GAP;
    });
    const totalW = cx - GAP;
    const totalH = cy - GAP;
    const ox = -totalW / 2;
    const oy = totalH / 2;

    const unitShapes = new Map<number, { geo: THREE.BufferGeometry; segs: number[] }>();
    // Shared by all units: one toon material per fill/faded look, and ONE merged outline for every unit (few draw calls).
    const matCache = new Map<string, THREE.MeshToonMaterial>();
    const unitMat = (fill: string, dim: boolean) => {
      const key = `${fill}|${dim ? 1 : 0}`;
      let mt = matCache.get(key);
      if (!mt) {
        // Faded units stay opaque (a see-through unit would show the connecting lines behind it): the color is mixed into the background.
        mt = this.toon(dim ? `#${new THREE.Color(fill).lerp(new THREE.Color('#0d241b'), 0.84).getHexString()}` : fill, THREE.DoubleSide);
        matCache.set(key, mt);
      }
      return mt;
    };
    const colorCache = new Map<string, THREE.Color>();
    const colorOf = (c: string) => {
      let v = colorCache.get(c);
      if (!v) {
        v = new THREE.Color(c);
        colorCache.set(c, v);
      }
      return v;
    };
    const blockGroup = (id: string): THREE.Group => {
      let g = this.blockGroups.get(id);
      if (!g) {
        g = new THREE.Group();
        g.position.x = m.blockX?.[id] ?? 0;
        this.blockGroups.set(id, g);
        this.handGroup.add(g);
      }
      return g;
    };
    const lines = new Map<string, { pos: number[]; col: number[] }>();
    const addUnit = (it: Item, x: number, y: number, block: string) => {
      const grp = new THREE.Group();
      const linePos: number[] = [];
      const lineCol: number[] = [];
      const bl = lines.get(block) ?? { pos: linePos, col: lineCol };
      lines.set(block, bl);
      const lp = bl.pos, lc = bl.col;
      grp.position.set(x, y, 0);
      const fill = it.hand.selected ? '#FFFFFF' : it.hand.color;
      // The whole unit (slab + extrusion) is ONE mesh and one outline: only the silhouette, no lines where slab and extrusion meet.
      let shape = unitShapes.get(it.iz);
      if (!shape) {
        const slabG = slabGeo.clone().toNonIndexed();
        slabG.translate(0, 0, U_THICK / 2);
        const parts = [slabG];
        let segs: number[];
        if (it.iz === 0) {
          segs = edgeSegments(slabEdges, U_THICK / 2, null);
        } else {
          const z0 = it.iz === 1 ? U_THICK : -ext;
          const tubeG = tubeGeo.clone();
          tubeG.translate(0, 0, z0);
          parts.push(tubeG);
          const joint = it.iz === 1 ? U_THICK : 0;
          segs = [...edgeSegments(slabEdges, U_THICK / 2, joint), ...edgeSegments(tubeEdges, z0, joint)];
        }
        shape = { geo: mergeGeometries(parts, false) ?? slabG, segs };
        unitShapes.set(it.iz, shape);
      }
      const mesh = new THREE.Mesh(shape.geo, unitMat(fill, !!it.hand.dim));
      mesh.userData = it.hand.dim ? { block } : { id: it.hand.id, block }; // faded units cannot be hovered or picked
      grp.add(mesh);
      // Outline in the colors of the hand types it pays (several types alternate along the edges). Faded units have none.
      if (!it.hand.dim) {
        const colors = it.hand.outline.length ? it.hand.outline : ['#7d8a83'];
        const n = shape.segs.length / 6;
        for (let s2 = 0; s2 < n; s2++) {
          const cc = colorOf(colors[s2 % colors.length]);
          for (let e = 0; e < 2; e++) {
            const o = s2 * 6 + e * 3;
            lp.push(shape.segs[o] + x, shape.segs[o + 1] + y, shape.segs[o + 2]);
            lc.push(cc.r, cc.g, cc.b);
          }
        }
      }
      blockGroup(block).add(grp);
      this.unitBlock.set(it.hand.id, block);
      this.unitPos.set(it.hand.id, new THREE.Vector3(x, y, U_THICK / 2));
    };
    for (const [key, list] of blocks) {
      const [ix, iy] = key.split('.').map(Number);
      const n = list.length;
      const cols = C;
      list.sort((a, b) => a.iz - b.iz || (a.hand.rnd ?? 0) - (b.hand.rnd ?? 0));
      // Blocks gather toward the centre cell of the grid: left columns right-aligned, right columns left-aligned,
      // top rows bottom-aligned, bottom rows top-aligned, the middle ones centred.
      const blockW = Math.min(cols, n) * PITCH_X;
      const blockH = Math.ceil(n / cols) * PITCH_Y;
      const cxm = (vx.length - 1) / 2;
      const cym = (vy.length - 1) / 2;
      const fx = ix < cxm ? 1 : ix > cxm ? 0 : 0.5;
      const fy = iy < cym ? 1 : iy > cym ? 0 : 0.5;
      const dx = (colW[ix] * PITCH_X - blockW) * fx;
      const dy = (rowH[iy] * PITCH_Y - blockH) * fy;
      list.forEach((it, j) => {
        // Units pack toward the centre too: a short row sits on the centre side, and the fill starts from the side facing the centre.
        const ec = Math.min(cols, n);
        const nR = Math.ceil(n / ec);
        const r = Math.floor(j / ec);
        const c = j % ec;
        const inRow = r < nR - 1 ? ec : n - (nR - 1) * ec;
        const cShift = fx === 1 ? ec - inRow : fx === 0 ? 0 : (ec - inRow) / 2;
        const rowVis = fy === 1 ? nR - 1 - r : r;
        const x = ox + colX[ix] + dx + (c + cShift) * PITCH_X + PITCH_X / 2;
        const y = oy - rowY[iy] - dy - rowVis * PITCH_Y - PITCH_Y / 2;
        addUnit(it, x, y, 'matrix');
      });
    }

    // Hands that do not place in the matrix, and hands with no hand type: separate blocks to the right, in the same scene.
    let rightEdge = ox + totalW;
    let sx = ox + totalW + GAP * 2.2;
    for (const g of sideGroups) {
      const list = g.items;
      const oc = Math.max(1, Math.min(list.length, Math.max(C, Math.ceil(Math.sqrt(list.length)))));
      list.sort((a, b) => a.iz - b.iz || (a.hand.rnd ?? 0) - (b.hand.rnd ?? 0));
      list.forEach((it, j) => addUnit(it, sx + (j % oc) * PITCH_X + PITCH_X / 2, oy - Math.floor(j / oc) * PITCH_Y - PITCH_Y / 2, g.id));
      const lab = labelSprite(g.label, { size: 0.4, color: '#F4B942' });
      lab.position.set(sx + (oc * PITCH_X) / 2, oy + 0.8, 0.3);
      blockGroup(g.id).add(lab);
      rightEdge = sx + oc * PITCH_X;
      sx = rightEdge + GAP * 2.2;
    }

    for (const [block, l] of lines) {
      if (!l.pos.length) continue;
      const eg = new LineSegmentsGeometry();
      eg.setPositions(l.pos);
      eg.setColors(l.col);
      const lm = new LineMaterial({ linewidth: m.outlineW || 2.4, vertexColors: true, resolution: new THREE.Vector2(w, h) });
      this.lineMats.push(lm);
      const ol = new LineSegments2(eg, lm);
      ol.frustumCulled = false;
      ol.raycast = () => {};
      blockGroup(block).add(ol);
    }

    // Axis labels.
    vx.forEach((v, i) => {
      const s2 = labelSprite(valueName(px, v), { size: 0.4 });
      s2.position.set(ox + colX[i] + (colW[i] * PITCH_X) / 2, oy + 0.8, 0.3);
      blockGroup('matrix').add(s2);
    });
    vy.forEach((v, j) => {
      const s2 = labelSprite(valueName(py, v), { size: 0.4 });
      s2.position.set(ox - 1.4, oy - rowY[j] - (rowH[j] * PITCH_Y) / 2, 0.3);
      blockGroup('matrix').add(s2);
    });
    this.bounds = { left: ox - 2.5, right: rightEdge + 1, bottom: oy - totalH - 1, top: oy + 1.6 };
  }

  private bounds = { left: -6, right: 6, bottom: -5, top: 6 };
  /** Frames the whole grid. */
  fit() {
    const b = this.bounds;
    this.frame(b.left, b.right, b.bottom, b.top);
  }

  // ---- picking ----------------------------------------------------------------------------------------------------------
  private ndc(e: PointerEvent): THREE.Vector2 {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private hit(e: PointerEvent): string | null {
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const h = this.ray.intersectObjects(this.handGroup.children, true).find((x) => (x.object as THREE.Mesh).isMesh && !!(x.object.userData as { id?: string }).id);
    return (h?.object.userData as { id?: string } | undefined)?.id ?? null;
  }
  /** The block (matrix / outside / none) of the unit under the pointer, faded units included. */
  private hitBlock(e: PointerEvent): { block: string; point: THREE.Vector3 } | null {
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const h = this.ray.intersectObjects(this.handGroup.children, true).find((x) => (x.object as THREE.Mesh).isMesh && !!(x.object.userData as { block?: string }).block);
    return h ? { block: (h.object.userData as { block: string }).block, point: h.point.clone() } : null;
  }
  private worldAt(e: PointerEvent, plane: THREE.Plane): THREE.Vector3 | null {
    this.ray.setFromCamera(this.ndc(e), this.camera);
    return this.ray.ray.intersectPlane(plane, new THREE.Vector3());
  }
  private onDown = (e: PointerEvent) => {
    this.downAt = { x: e.clientX, y: e.clientY };
    // Dragging a unit moves its whole block sideways (hold Shift to rotate instead); dragging empty space rotates as before.
    if (e.button !== 0 || e.shiftKey) return;
    const b = this.hitBlock(e);
    if (!b) return;
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(dir, b.point);
    const w0 = this.worldAt(e, plane);
    if (!w0) return;
    this.controls.enabled = false;
    this.drag = { block: b.block, startX: e.clientX, startY: e.clientY, plane, startWorldX: w0.x, startOffset: this.blockGroups.get(b.block)?.position.x ?? 0, moved: false, pointerId: e.pointerId };
    this.renderer.domElement.setPointerCapture(e.pointerId);
  };
  /** A click (no drag) on a unit selects it. */
  private onUp = (e: PointerEvent) => {
    const d = this.downAt;
    this.downAt = null;
    const dr = this.drag;
    if (dr) {
      this.drag = null;
      this.controls.enabled = true;
      try { this.renderer.domElement.releasePointerCapture(dr.pointerId); } catch { /* already released */ }
      if (dr.moved) {
        this.cb.onBlockMoved?.(dr.block, this.blockGroups.get(dr.block)?.position.x ?? 0);
        return;
      }
    }
    if (!d || (e.button !== 0 && e.button !== 2) || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    const id = this.hit(e);
    if (e.button === 2) {
      if (!id) this.cb.onEmptyRightClick?.();
      return;
    }
    if (id) this.cb.onHandPicked(id);
  };
  private onMove = (e: PointerEvent) => {
    const dr = this.drag;
    if (dr) {
      if (!dr.moved && Math.hypot(e.clientX - dr.startX, e.clientY - dr.startY) > 4) dr.moved = true;
      if (dr.moved) {
        const wp = this.worldAt(e, dr.plane);
        const g = this.blockGroups.get(dr.block);
        if (wp && g) {
          g.position.x = dr.startOffset + (wp.x - dr.startWorldX);
          this.requestRender();
        }
      }
      return;
    }
    if (e.buttons) return;
    const id = this.hit(e);
    this.hoverId = id;
    this.cb.onHover(id, e.clientX, e.clientY);
  };
  private onLeave = () => {
    if (this.hoverId) {
      this.hoverId = null;
      this.cb.onHover(null, 0, 0);
    }
  };

  /** Camera framing of a rectangle of the scene (called once, when the page opens). */
  frame(left: number, right: number, bottom: number, top: number) {
    const cx = (left + right) / 2;
    const cy = (bottom + top) / 2;
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const hh = Math.max(1, this.host.clientHeight);
    const visFrac = Math.max(0.2, (hh - this.inset) / hh);
    const dist = Math.max((right - left) / 2 / (tanV * this.camera.aspect), (top - bottom) / 2 / (tanV * visFrac)) * 0.95;
    this.controls.target.set(cx, cy, 0);
    this.camera.position.set(cx - dist * 0.12, cy - dist * 0.32, dist * 0.93);
    this.controls.update();
    this.requestRender();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerleave', this.onLeave);
    this.controls.dispose();
    [this.deckGroup, this.handGroup].forEach((g) => this.clear(g));
    this.gradient.dispose();
    this.renderer.dispose();
    el.remove();
  }
}
