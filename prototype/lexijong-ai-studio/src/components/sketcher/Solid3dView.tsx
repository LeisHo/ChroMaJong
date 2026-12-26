import { useEffect, useRef } from 'react';
import { shadesOfFaces, solidGeometry, type Rot3 } from './solid3d.ts';

/**
 * A three.js view of a cube or pyramid, drawn flat with the same three shades as the tile. Drag it to turn it:
 * the new angles are reported as x, y, z (degrees, applied as three.js Euler XYZ, the same as the tile and the sliders).
 */
interface Api {
  update: (rot: Rot3, colors: [string, string, string]) => void;
}

export function Solid3dView({ id, rot, colors, onChange }: { id: string; rot: Rot3; colors: [string, string, string]; onChange: (r: Rot3) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const latest = useRef({ rot, colors, onChange });
  latest.current = { rot, colors, onChange };

  useEffect(() => {
    let dead = false;
    let cleanup = () => {};
    api.current = null;
    void import('three').then((THREE) => {
      if (dead || !host.current) return;
      const W = 170;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(W, W);
      renderer.domElement.style.touchAction = 'none';
      renderer.domElement.style.cursor = 'grab';
      renderer.domElement.setAttribute('aria-label', '3D view: drag to turn the shape');
      host.current.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      const cam = new THREE.OrthographicCamera(-1.1, 1.1, 1.1, -1.1, 0.1, 10);
      cam.position.z = 4;
      const group = new THREE.Group();
      scene.add(group);
      const { verts, faces } = solidGeometry(id);
      const meshes = faces.map((f) => {
        const pts = f.map((i) => new THREE.Vector3(...verts[i]));
        const g = new THREE.BufferGeometry();
        const pos: number[] = [];
        for (let k = 1; k < pts.length - 1; k++) pos.push(pts[0].x, pts[0].y, pts[0].z, pts[k].x, pts[k].y, pts[k].z, pts[k + 1].x, pts[k + 1].y, pts[k + 1].z);
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        group.add(m);
        const c = pts.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / pts.length);
        const n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0])).normalize();
        if (n.dot(c) < 0) n.negate();
        return { m, n };
      });
      let cols = latest.current.colors;
      const draw = () => {
        const q = group.quaternion;
        const ws = meshes.map(({ n }) => n.clone().applyQuaternion(q));
        const shades = shadesOfFaces(ws.map((w) => [w.x, w.y, w.z] as [number, number, number]));
        meshes.forEach(({ m }, i) => (m.material as import('three').MeshBasicMaterial).color.set(cols[shades[i]]));
        renderer.render(scene, cam);
      };
      const e = new THREE.Euler();
      api.current = {
        update: (r, c) => {
          cols = c;
          const cur = e.setFromQuaternion(group.quaternion, 'XYZ');
          const want = r.map((d) => (d * Math.PI) / 180);
          // Only set when it differs (a drag reports its own angles back, which would otherwise fight it).
          const q2 = new THREE.Quaternion().setFromEuler(new THREE.Euler(want[0], want[1], want[2], 'XYZ'));
          if (Math.abs(group.quaternion.dot(q2)) < 0.99999 || cur.x === undefined) group.quaternion.copy(q2);
          draw();
        },
      };
      api.current.update(latest.current.rot, latest.current.colors);

      let last: { x: number; y: number } | null = null;
      const down = (ev: PointerEvent) => {
        last = { x: ev.clientX, y: ev.clientY };
        renderer.domElement.setPointerCapture(ev.pointerId);
        renderer.domElement.style.cursor = 'grabbing';
      };
      const move = (ev: PointerEvent) => {
        if (!last) return;
        const dx = ev.clientX - last.x;
        const dy = ev.clientY - last.y;
        last = { x: ev.clientX, y: ev.clientY };
        group.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(dy * 0.012, dx * 0.012, 0)));
        const eu = new THREE.Euler().setFromQuaternion(group.quaternion, 'XYZ');
        const deg = (v: number) => Math.round(((v * 180) / Math.PI) * 10) / 10;
        draw();
        latest.current.onChange([deg(eu.x), deg(eu.y), deg(eu.z)]);
      };
      const up = (ev: PointerEvent) => {
        last = null;
        renderer.domElement.releasePointerCapture(ev.pointerId);
        renderer.domElement.style.cursor = 'grab';
      };
      renderer.domElement.addEventListener('pointerdown', down);
      renderer.domElement.addEventListener('pointermove', move);
      renderer.domElement.addEventListener('pointerup', up);
      cleanup = () => {
        renderer.domElement.removeEventListener('pointerdown', down);
        renderer.domElement.removeEventListener('pointermove', move);
        renderer.domElement.removeEventListener('pointerup', up);
        meshes.forEach(({ m }) => {
          m.geometry.dispose();
          (m.material as import('three').Material).dispose();
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    });
    return () => {
      dead = true;
      api.current = null;
      cleanup();
    };
  }, [id]);

  useEffect(() => {
    api.current?.update(rot, colors);
  }, [rot[0], rot[1], rot[2], colors[0], colors[1], colors[2]]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={host} className="rounded-lg border border-white/15 bg-[#12392A]" style={{ width: 170, height: 170 }} />;
}
