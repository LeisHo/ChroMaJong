import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { COLOR_HEX, FILL_LABEL, SHAPE_NAME, type ModelTile } from '../../../shared/deckConfig.ts';

/**
 * The three.js side of the hand visualizer (toon shaded): the property grid (X, Y = first two properties, Z = third as
 * hollow extrusions) with every hand as one small unit inside the cell of the values it mostly uses.
 * Left drag rotates, right drag pans, the wheel zooms. The hand-type markers are not part of this scene.
 */
export interface SceneHand {
  id: string;
  /** The value of each axis property the hand mostly uses (axis order: X, Y, Z). */
  vals: string[];
  selected: boolean;
  /** Colors (hex) of the hand types it pays: the unit's outline. */
  outline: string[];
}
export interface SceneModel {
  tiles: ModelTile[];
  axisOrder: string[];
  /** Extrusion length multiplier (1 = 5x the tile thickness). */
  ext: number;
  colSp: number;
  rowSp: number;
  hands: SceneHand[];
}
export interface SceneCallbacks {
  onHandPicked: (id: string) => void;
  /** The unit under the mouse (null = none) and where the mouse is on the screen. */
  onHover: (id: string | null, x: number, y: number) => void;
  /** Called after every draw (the camera may have moved): the page redraws its lines to the units. */
  onFrame: () => void;
}

const TILE_W = 1;
const TILE_H = 1.3;
const THICK = 0.2;
const WALL = 0.14;
const UNIT = 0.2;
const PITCH = 0.23;
const COLS = 3;
const ROWS = 4;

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

  constructor(private host: HTMLElement, private cb: SceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.scene.background = new THREE.Color('#0d241b');
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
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

  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const m of this.lineMats) m.resolution.set(w, h);
    this.requestRender();
  }

  /** Where a unit is on the screen, in CSS pixels from the top left of the 3D area (null = unknown). */
  screenPos(id: string): { x: number; y: number } | null {
    const p = this.unitPos.get(id);
    if (!p) return null;
    const v = p.clone().project(this.camera);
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
    this.clear(this.deckGroup);
    this.clear(this.handGroup);
    this.unitPos.clear();
    this.lineMats = [];
    const [px, py, pz] = m.axisOrder;
    const vx = px ? axisValues(m.tiles, px) : [''];
    const vy = py ? axisValues(m.tiles, py) : [''];
    const vz = pz ? axisValues(m.tiles, pz) : [''];
    const ext = THICK * 5 * m.ext;
    const outer = new THREE.Shape();
    outer.moveTo(-TILE_W / 2, -TILE_H / 2);
    outer.lineTo(TILE_W / 2, -TILE_H / 2);
    outer.lineTo(TILE_W / 2, TILE_H / 2);
    outer.lineTo(-TILE_W / 2, TILE_H / 2);
    outer.closePath();
    const hole = new THREE.Path();
    const iw = TILE_W / 2 - WALL;
    const ih = TILE_H / 2 - WALL;
    hole.moveTo(-iw, -ih);
    hole.lineTo(-iw, ih);
    hole.lineTo(iw, ih);
    hole.lineTo(iw, -ih);
    hole.closePath();
    outer.holes.push(hole);
    const slabGeo = new THREE.BoxGeometry(TILE_W, TILE_H, THICK);
    const tubeGeo = new THREE.ExtrudeGeometry(outer, { depth: ext, bevelEnabled: false });
    const edgeMat = new THREE.LineBasicMaterial({ color: '#06120c' });
    const slabEdges = new THREE.EdgesGeometry(slabGeo);
    const tubeEdges = new THREE.EdgesGeometry(tubeGeo, 20);
    const cellAt = (ix: number, iy: number) => ({
      x: (ix - (vx.length - 1) / 2) * m.colSp,
      y: ((vy.length - 1) / 2 - iy) * m.rowSp,
    });
    const seen = new Set<string>();
    for (const t of m.tiles) {
      if (t.special) continue;
      const ix = Math.max(0, vx.indexOf(String(t.props[px] ?? '')));
      const iy = Math.max(0, vy.indexOf(String(t.props[py] ?? '')));
      const iz = Math.max(0, vz.indexOf(String(t.props[pz] ?? '')));
      const cellId = `${ix}.${iy}.${iz}`;
      if (seen.has(cellId)) continue;
      seen.add(cellId);
      const { x: wx, y: wy } = cellAt(ix, iy);
      const hex = COLOR_HEX[t.color] ?? '#cccccc';
      const grp = new THREE.Group();
      grp.position.set(wx, wy, 0);
      const slab = new THREE.Mesh(slabGeo, this.toon(hex));
      slab.position.z = THICK / 2;
      grp.add(slab, new THREE.LineSegments(slabEdges, edgeMat).translateZ(THICK / 2));
      if (iz > 0) {
        const tube = new THREE.Mesh(tubeGeo, this.toon(hex, THREE.DoubleSide));
        const z0 = iz === 1 ? THICK : -ext;
        tube.position.z = z0;
        const edges = new THREE.LineSegments(tubeEdges, edgeMat);
        edges.position.z = z0;
        grp.add(tube, edges);
      }
      this.deckGroup.add(grp);
    }
    // Axis labels.
    const top = ((vy.length - 1) / 2) * m.rowSp + TILE_H / 2 + 0.7;
    vx.forEach((v, i) => {
      const s = labelSprite(valueName(px, v), { size: 0.34 });
      s.position.set(cellAt(i, 0).x, top, 0.3);
      this.deckGroup.add(s);
    });
    vy.forEach((v, i) => {
      const s = labelSprite(valueName(py, v), { size: 0.34 });
      s.position.set(-((vx.length - 1) / 2) * m.colSp - TILE_W / 2 - 1.1, cellAt(0, i).y, 0.3);
      this.deckGroup.add(s);
    });
    const title = labelSprite(`X ${px ? cap1(px) : ''} · Y ${py ? cap1(py) : ''} · Z ${pz ? cap1(pz) : ''}`, { size: 0.4, color: '#F4B942', sub: pz ? vz.map((v, i) => `${valueName(pz, v)} = ${i === 0 ? 'base' : i === 1 ? 'up' : 'down'}`).join(' · ') : undefined });
    title.position.set(0, top + 1.1, 0.3);
    this.deckGroup.add(title);

    // Hands: one small unit each, in the cell of the values it mostly uses; a cell fills 3 x 4 per layer, layers grow along the extrusion.
    const counts = new Map<string, number>();
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const unitGeo = new THREE.BoxGeometry(UNIT, UNIT, UNIT);
    const unitEdges = new THREE.EdgesGeometry(unitGeo);
    for (const hand of m.hands) {
      const ix = Math.max(0, vx.indexOf(hand.vals[0] ?? ''));
      const iy = Math.max(0, vy.indexOf(hand.vals[1] ?? ''));
      const iz = Math.max(0, vz.indexOf(hand.vals[2] ?? ''));
      const key = `${ix}.${iy}.${iz}`;
      const j = counts.get(key) ?? 0;
      counts.set(key, j + 1);
      const c = cellAt(ix, iy);
      const col = j % COLS;
      const row = Math.floor(j / COLS) % ROWS;
      const layer = Math.floor(j / (COLS * ROWS));
      const x = c.x + (col - (COLS - 1) / 2) * PITCH;
      const y = c.y + (row - (ROWS - 1) / 2) * PITCH;
      const z = iz === 2 ? -(UNIT / 2 + 0.03 + layer * PITCH) : THICK + UNIT / 2 + 0.03 + layer * PITCH;
      const mesh = new THREE.Mesh(unitGeo, this.toon(hand.selected ? '#F4B942' : '#e6eee9'));
      mesh.position.set(x, y, z);
      mesh.userData = { id: hand.id };
      // Outline in the colors of the hand types it pays (several types alternate along the edges).
      const colors = hand.outline.length ? hand.outline : ['#7d8a83'];
      const eg = new LineSegmentsGeometry().fromEdgesGeometry(unitEdges);
      const arr: number[] = [];
      const segs = unitEdges.attributes.position.count / 2;
      for (let s = 0; s < segs; s++) {
        const cc = new THREE.Color(colors[s % colors.length]);
        arr.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b);
      }
      eg.setColors(arr);
      const lm = new LineMaterial({ linewidth: 2.4, vertexColors: true, resolution: new THREE.Vector2(w, h) });
      this.lineMats.push(lm);
      mesh.add(new LineSegments2(eg, lm));
      this.handGroup.add(mesh);
      this.unitPos.set(hand.id, new THREE.Vector3(x, y, z));
    }
  }

  // ---- picking ----------------------------------------------------------------------------------------------------------
  private ndc(e: PointerEvent): THREE.Vector2 {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private hit(e: PointerEvent): string | null {
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const h = this.ray.intersectObjects(this.handGroup.children.filter((o) => (o as THREE.Mesh).isMesh), false)[0];
    return (h?.object.userData as { id?: string } | undefined)?.id ?? null;
  }
  private onDown = (e: PointerEvent) => {
    this.downAt = { x: e.clientX, y: e.clientY };
  };
  /** A click (no drag) on a unit selects it. */
  private onUp = (e: PointerEvent) => {
    const d = this.downAt;
    this.downAt = null;
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    const id = this.hit(e);
    if (id) this.cb.onHandPicked(id);
  };
  private onMove = (e: PointerEvent) => {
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
    const dist = Math.max((right - left) / 2 / (tanV * this.camera.aspect), (top - bottom) / 2 / tanV) * 0.95;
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
