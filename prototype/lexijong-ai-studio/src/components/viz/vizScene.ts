import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { COLOR_HEX, FILL_LABEL, SHAPE_NAME, type ModelTile } from '../../../shared/deckConfig.ts';

/**
 * The three.js side of the hand visualizer (toon shaded).
 * Left drag rotates, right drag pans, the wheel zooms. Hand-type markers are dragged with the left button; hands are placed automatically.
 */
export interface SceneType {
  id: string;
  name: string;
  points: number;
  hue: number;
  x: number;
  y: number;
  /** Hands linked right now (the marker grows with it). */
  count: number;
  /** Linked with specials, none left with specials off: greyed out. */
  greyed: boolean;
}
export interface SceneHand {
  id: string;
  label: string;
  x: number;
  y: number;
  selected: boolean;
  /** Tile keys, to light up their cells in the grid when the hand is selected. */
  tiles: string[];
}
export interface SceneLink {
  handId: string;
  typeId: string;
  /** 'grey' = lost with specials off, 'faint' = met but replaced by a stricter type. */
  style: 'normal' | 'grey' | 'faint';
}
export interface SceneModel {
  tiles: ModelTile[];
  axisOrder: string[];
  ext: number;
  colSp: number;
  rowSp: number;
  types: SceneType[];
  hands: SceneHand[];
  links: SceneLink[];
}
export interface SceneCallbacks {
  onMarkerMoved: (id: string, x: number, y: number) => void;
  onHandPicked: (id: string) => void;
}

/** Position of the deck grid in the scene. */
export const GRID_CENTER = { x: -9, y: 0 };
const TILE_W = 1;
const TILE_H = 1.3;
const THICK = 0.2;
const WALL = 0.14;
const MARKER_R = 0.4;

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

/** Long names break into lines of about 16 characters. */
function wrapName(name: string): string {
  const out: string[] = [];
  let cur = '';
  for (const w of name.split(' ')) {
    if (cur && (cur + ' ' + w).length > 16) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.join('\n');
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
  private typeGroup = new THREE.Group();
  private handGroup = new THREE.Group();
  private linkGroup = new THREE.Group();
  private pickGroup = new THREE.Group();
  private markers = new Map<string, { mesh: THREE.Mesh; label: THREE.Sprite; pos: THREE.Vector3 }>();
  private handNodes = new Map<string, THREE.Vector3>();
  private links: Array<{ link: SceneLink; mesh: THREE.Mesh }> = [];
  private cellMats = new Map<string, THREE.MeshToonMaterial[]>();
  private cellPos = new Map<string, THREE.Vector3>();
  private model: SceneModel | null = null;
  private raf = 0;
  private dirty = true;
  private disposed = false;
  private ray = new THREE.Raycaster();
  private drag: { id: string; plane: THREE.Plane; offset: THREE.Vector3 } | null = null;
  private ro: ResizeObserver;

  constructor(private host: HTMLElement, private cb: SceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.scene.background = new THREE.Color('#0d241b');
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
    this.camera.position.set(-7, -14, 26);
    this.camera.up.set(0, 1, 0);
    this.gradient = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.RedFormat);
    this.gradient.minFilter = THREE.NearestFilter;
    this.gradient.magFilter = THREE.NearestFilter;
    this.gradient.needsUpdate = true;
    this.scene.add(new THREE.AmbientLight('#ffffff', 1.1));
    const sun = new THREE.DirectionalLight('#ffffff', 2.4);
    sun.position.set(-6, 8, 14);
    this.scene.add(sun);
    this.scene.add(this.deckGroup, this.typeGroup, this.handGroup, this.linkGroup, this.pickGroup);

    // Our pointer handler is added before the controls', so it can stop them when a marker is grabbed.
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    this.controls = new OrbitControls(this.camera, el);
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.screenSpacePanning = true;
    this.controls.enableDamping = false;
    this.controls.zoomSpeed = 1.1;
    this.controls.target.set(2, 0, 0);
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
    this.requestRender();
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

  /** Pushes a whole new model in. The camera is left alone. */
  update(m: SceneModel, parts: { deck: boolean; rest: boolean } = { deck: true, rest: true }) {
    this.model = m;
    if (parts.deck) this.buildDeck(m);
    if (parts.rest) {
      this.buildTypes(m);
      this.buildHands(m);
      this.buildLinks(m);
      this.applySelection(m);
    }
    this.requestRender();
  }

  // ---- the 3D deck grid ----------------------------------------------------------------------------------------------
  private buildDeck(m: SceneModel) {
    this.clear(this.deckGroup);
    this.cellMats.clear();
    this.cellPos.clear();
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
    const seen = new Set<string>();
    for (const t of m.tiles) {
      if (t.special) continue;
      const ix = Math.max(0, vx.indexOf(String(t.props[px] ?? '')));
      const iy = Math.max(0, vy.indexOf(String(t.props[py] ?? '')));
      const iz = Math.max(0, vz.indexOf(String(t.props[pz] ?? '')));
      const cellId = `${ix}.${iy}.${iz}`;
      const wx = GRID_CENTER.x + (ix - (vx.length - 1) / 2) * m.colSp;
      const wy = GRID_CENTER.y + ((vy.length - 1) / 2 - iy) * m.rowSp;
      this.cellPos.set(t.key, new THREE.Vector3(wx, wy, 0));
      if (seen.has(cellId)) {
        const mats = this.cellMats.get(cellId);
        if (mats) this.cellMats.set(t.key, mats);
        continue;
      }
      seen.add(cellId);
      const hex = COLOR_HEX[t.color] ?? '#cccccc';
      const mats: THREE.MeshToonMaterial[] = [];
      const grp = new THREE.Group();
      grp.position.set(wx, wy, 0);
      const slabMat = this.toon(hex);
      mats.push(slabMat);
      const slab = new THREE.Mesh(slabGeo, slabMat);
      slab.position.z = THICK / 2;
      grp.add(slab, new THREE.LineSegments(slabEdges, edgeMat).translateZ(THICK / 2));
      if (iz > 0) {
        // Second value goes up from the slab, the third goes down: hollow tubes, open at the far end.
        const tubeMat = this.toon(hex, THREE.DoubleSide);
        mats.push(tubeMat);
        const tube = new THREE.Mesh(tubeGeo, tubeMat);
        const z0 = iz === 1 ? THICK : -ext;
        tube.position.z = z0;
        const edges = new THREE.LineSegments(tubeEdges, edgeMat);
        edges.position.z = z0;
        grp.add(tube, edges);
      }
      this.deckGroup.add(grp);
      this.cellMats.set(cellId, mats);
      this.cellMats.set(t.key, mats);
    }
    // Specials: a flat strip under the grid.
    const specials = m.tiles.filter((t) => t.special);
    const stripY = GRID_CENTER.y - ((vy.length - 1) / 2) * m.rowSp - TILE_H - 1.2;
    specials.forEach((t, i) => {
      const wx = GRID_CENTER.x + (i - (specials.length - 1) / 2) * 1.25;
      const mat = this.toon(COLOR_HEX[t.color] ?? '#bbbbbb');
      const slab = new THREE.Mesh(new THREE.BoxGeometry(TILE_W * 0.9, TILE_H * 0.9, THICK), mat);
      slab.position.set(wx, stripY, THICK / 2);
      this.deckGroup.add(slab);
      const s = labelSprite(t.label, { size: 0.3 });
      s.position.set(wx, stripY - 0.95 - (i % 2) * 0.45, 0.4);
      this.deckGroup.add(s);
      this.cellMats.set(t.key, [mat]);
      this.cellPos.set(t.key, new THREE.Vector3(wx, stripY, 0));
    });
    if (specials.length) {
      const s = labelSprite('Specials', { size: 0.36, color: '#F4B942' });
      s.position.set(GRID_CENTER.x, stripY + 1.05, 0.4);
      this.deckGroup.add(s);
    }
    // Axis labels.
    const top = GRID_CENTER.y + ((vy.length - 1) / 2) * m.rowSp + TILE_H / 2 + 0.7;
    vx.forEach((v, i) => {
      const s = labelSprite(valueName(px, v), { size: 0.34 });
      s.position.set(GRID_CENTER.x + (i - (vx.length - 1) / 2) * m.colSp, top, 0.3);
      this.deckGroup.add(s);
    });
    vy.forEach((v, i) => {
      const s = labelSprite(valueName(py, v), { size: 0.34 });
      s.position.set(GRID_CENTER.x - ((vx.length - 1) / 2) * m.colSp - TILE_W / 2 - 1.1, GRID_CENTER.y + ((vy.length - 1) / 2 - i) * m.rowSp, 0.3);
      this.deckGroup.add(s);
    });
    const title = labelSprite(`X ${px ? cap1(px) : ''} · Y ${py ? cap1(py) : ''} · Z ${pz ? cap1(pz) : ''}`, { size: 0.4, color: '#F4B942', sub: pz ? vz.map((v, i) => `${valueName(pz, v)} = ${i === 0 ? 'base' : i === 1 ? 'up' : 'down'}`).join(' · ') : undefined });
    title.position.set(GRID_CENTER.x, top + 1.1, 0.3);
    this.deckGroup.add(title);
  }

  // ---- hand-type markers -----------------------------------------------------------------------------------------------
  private buildTypes(m: SceneModel) {
    this.clear(this.typeGroup);
    this.markers.clear();
    for (const t of m.types) {
      const color = t.greyed ? new THREE.Color('#6d7a73') : new THREE.Color().setHSL(t.hue / 360, 0.72, 0.55);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(MARKER_R, 28, 18), this.toon(color));
      mesh.userData = { kind: 'type', id: t.id };
      const scale = 1 + 0.18 * t.count;
      mesh.scale.setScalar(scale);
      const pos = new THREE.Vector3(t.x, t.y, 0);
      mesh.position.copy(pos);
      const ol = new THREE.Mesh(new THREE.SphereGeometry(MARKER_R * 1.08, 28, 18), new THREE.MeshBasicMaterial({ color: '#06120c', side: THREE.BackSide }));
      mesh.add(ol);
      const label = labelSprite(wrapName(t.name), { size: 0.42, color: t.greyed ? '#98a49d' : '#ffffff', sub: `${t.points} pts${t.count ? ` · ${t.count} hand${t.count === 1 ? '' : 's'}` : ''}` });
      label.position.set(pos.x, pos.y + MARKER_R * scale + label.scale.y / 2 + 0.1, 0.3);
      this.typeGroup.add(mesh, label);
      this.markers.set(t.id, { mesh, label, pos });
    }
  }

  // ---- hands --------------------------------------------------------------------------------------------------------------
  private buildHands(m: SceneModel) {
    this.clear(this.handGroup);
    this.handNodes.clear();
    for (const h of m.hands) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 20), this.toon(h.selected ? '#F4B942' : '#e6eee9'));
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(h.x, h.y, 0);
      mesh.userData = { kind: 'hand', id: h.id };
      const ol = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.2, 20), new THREE.MeshBasicMaterial({ color: '#06120c', side: THREE.BackSide }));
      mesh.add(ol);
      const label = labelSprite(h.label, { size: 0.4, color: h.selected ? '#F4B942' : '#ffffff' });
      label.position.set(h.x, h.y - 0.7, 0.3);
      this.handGroup.add(mesh, label);
      this.handNodes.set(h.id, new THREE.Vector3(h.x, h.y, 0));
    }
  }

  // ---- curves from hands to the hand types they qualify for ----------------------------------------------------------
  private curveGeo(a: THREE.Vector3, b: THREE.Vector3): THREE.TubeGeometry {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.z += 0.18 * a.distanceTo(b);
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    return new THREE.TubeGeometry(curve, 18, 0.028, 4, false);
  }
  private buildLinks(m: SceneModel) {
    this.clear(this.linkGroup);
    this.links = [];
    const hueOf = new Map(m.types.map((t) => [t.id, t.hue]));
    for (const l of m.links) {
      const a = this.handNodes.get(l.handId);
      const b = this.markers.get(l.typeId)?.pos;
      const hue = hueOf.get(l.typeId);
      if (!a || !b || hue === undefined) continue;
      const color = l.style === 'grey' ? new THREE.Color('#6d7a73') : new THREE.Color().setHSL(hue / 360, 0.72, l.style === 'faint' ? 0.4 : 0.58);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: l.style !== 'normal', opacity: l.style === 'normal' ? 1 : 0.4 });
      const mesh = new THREE.Mesh(this.curveGeo(a, b), mat);
      this.linkGroup.add(mesh);
      this.links.push({ link: l, mesh });
    }
  }
  private relink(typeId: string) {
    const b = this.markers.get(typeId)?.pos;
    if (!b) return;
    for (const { link, mesh } of this.links) {
      if (link.typeId !== typeId) continue;
      const a = this.handNodes.get(link.handId);
      if (!a) continue;
      mesh.geometry.dispose();
      mesh.geometry = this.curveGeo(a, b);
    }
  }

  // ---- the selected hand lights up its tiles in the grid -----------------------------------------------------------
  private applySelection(m: SceneModel) {
    this.clear(this.pickGroup);
    const sel = m.hands.find((h) => h.selected);
    const lit = new Set<THREE.MeshToonMaterial>();
    const counts = new Map<string, number>();
    if (sel) for (const k of sel.tiles) counts.set(k, (counts.get(k) ?? 0) + 1);
    const handPos = sel ? this.handNodes.get(sel.id) : undefined;
    const drawn = new Set<string>();
    for (const [k, n] of counts) {
      const mats = this.cellMats.get(k);
      const p = this.cellPos.get(k);
      mats?.forEach((x) => lit.add(x));
      if (!p || !handPos) continue;
      const key = `${p.x},${p.y}`;
      const pts = [handPos.clone(), new THREE.Vector3(p.x, p.y, 1.2)];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      this.pickGroup.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#F4B942', transparent: true, opacity: 0.55 })));
      if (!drawn.has(key)) {
        drawn.add(key);
        const s = labelSprite(`×${n}`, { size: 0.36, color: '#F4B942' });
        s.position.set(p.x + 0.55, p.y + 0.62, 1.4);
        this.pickGroup.add(s);
      }
    }
    for (const mats of new Set(this.cellMats.values())) {
      for (const mat of mats) {
        const on = lit.has(mat);
        mat.emissive.set(on ? '#F4B942' : '#000000');
        mat.emissiveIntensity = on ? 0.45 : 0;
      }
    }
  }

  // ---- picking and dragging ----------------------------------------------------------------------------------------------
  private ndc(e: PointerEvent): THREE.Vector2 {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const targets = [...this.typeGroup.children, ...this.handGroup.children].filter((o) => (o as THREE.Mesh).isMesh);
    const hit = this.ray.intersectObjects(targets, false)[0];
    if (!hit) return;
    const u = hit.object.userData as { kind?: string; id?: string };
    if (!u.id) return;
    if (u.kind === 'hand') {
      this.cb.onHandPicked(u.id);
      return;
    }
    if (u.kind === 'type') {
      const mk = this.markers.get(u.id);
      if (!mk) return;
      this.controls.enabled = false;
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
      const p = new THREE.Vector3();
      this.ray.ray.intersectPlane(plane, p);
      this.drag = { id: u.id, plane, offset: mk.pos.clone().sub(p) };
      this.renderer.domElement.setPointerCapture(e.pointerId);
    }
  };
  private onMove = (e: PointerEvent) => {
    if (!this.drag) return;
    this.ray.setFromCamera(this.ndc(e), this.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.drag.plane, p)) return;
    p.add(this.drag.offset);
    const mk = this.markers.get(this.drag.id);
    if (!mk) return;
    mk.pos.set(p.x, p.y, 0);
    mk.mesh.position.copy(mk.pos);
    mk.label.position.set(p.x, p.y + MARKER_R * mk.mesh.scale.x + mk.label.scale.y / 2 + 0.1, 0.3);
    this.relink(this.drag.id);
    this.requestRender();
  };
  private onUp = (e: PointerEvent) => {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = null;
    this.controls.enabled = true;
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    const mk = this.markers.get(d.id);
    if (mk) this.cb.onMarkerMoved(d.id, mk.pos.x, mk.pos.y);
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
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onUp);
    this.controls.dispose();
    [this.deckGroup, this.typeGroup, this.handGroup, this.linkGroup, this.pickGroup].forEach((g) => this.clear(g));
    this.gradient.dispose();
    this.renderer.dispose();
    el.remove();
  }
}
