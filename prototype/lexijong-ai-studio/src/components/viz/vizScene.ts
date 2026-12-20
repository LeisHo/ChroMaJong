import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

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
  z: number;
  selected: boolean;
  /** Hue of the first hand type it pays (null = none): the unit is colored by it. */
  hue: number | null;
}
export interface SceneLink {
  handId: string;
  typeId: string;
  /** 'grey' = lost with specials off, 'faint' = met but replaced by a stricter type. */
  style: 'normal' | 'grey' | 'faint';
}
export interface SceneModel {
  types: SceneType[];
  hands: SceneHand[];
  links: SceneLink[];
}
export interface SceneCallbacks {
  onMarkerMoved: (id: string, x: number, y: number) => void;
  onHandPicked: (id: string) => void;
  /** The unit under the mouse (null = none) and where the mouse is on the screen. */
  onHover: (id: string | null, x: number, y: number) => void;
}

const MARKER_R = 0.4;
const UNIT = 0.9;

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
  private hoverId: string | null = null;
  private markers = new Map<string, { mesh: THREE.Mesh; label: THREE.Sprite; pos: THREE.Vector3 }>();
  private handNodes = new Map<string, THREE.Vector3>();
  private links: Array<{ link: SceneLink; mesh: THREE.Mesh }> = [];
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
    el.addEventListener('pointerleave', this.onLeave);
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
  update(m: SceneModel) {
    this.model = m;
    {
      this.buildTypes(m);
      this.buildHands(m);
      this.buildLinks(m);
    }
    this.requestRender();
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
      const color = h.selected ? new THREE.Color('#F4B942') : h.hue === null ? new THREE.Color('#8b9892') : new THREE.Color().setHSL(h.hue / 360, 0.65, 0.6);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(UNIT, UNIT, UNIT), this.toon(color));
      mesh.position.set(h.x, h.y, h.z);
      mesh.userData = { kind: 'hand', id: h.id };
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: '#06120c' }));
      mesh.add(edges);
      this.handGroup.add(mesh);
      this.handNodes.set(h.id, new THREE.Vector3(h.x, h.y, h.z));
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
    if (!this.drag) {
      this.ray.setFromCamera(this.ndc(e), this.camera);
      const hit = this.ray.intersectObjects(this.handGroup.children.filter((o) => (o as THREE.Mesh).isMesh), false)[0];
      const id = (hit?.object.userData as { id?: string } | undefined)?.id ?? null;
      this.hoverId = id;
      this.cb.onHover(id, e.clientX, e.clientY);
      return;
    }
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
  private onLeave = () => {
    if (this.hoverId) {
      this.hoverId = null;
      this.cb.onHover(null, 0, 0);
    }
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
    el.removeEventListener('pointerleave', this.onLeave);
    el.removeEventListener('pointercancel', this.onUp);
    this.controls.dispose();
    [this.deckGroup, this.typeGroup, this.handGroup, this.linkGroup, this.pickGroup].forEach((g) => this.clear(g));
    this.gradient.dispose();
    this.renderer.dispose();
    el.remove();
  }
}
