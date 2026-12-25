import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { tetrahedron } from '../dice3d.ts';
import type { Body } from './diceRoll.ts';

/**
 * The four sided die that decides who deals first. Each corner is painted in the color of a player:
 * the one on top is the dealer. Corner n = seat n (0 = you, then counterclockwise).
 */
const FAR = 1.65; // from the middle to a corner, in halves of a cube
const solid = tetrahedron(FAR), vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2]);
// Side n lies opposite corner n.
const corners = solid.faces.map((f) => vec(f.n).multiplyScalar(-FAR));
export const DEALER_BODY: Body = { points: corners, tops: corners.map((c) => c.clone().normalize()), low: FAR / 3 };

/** Lying flat with this seat's color on top, one side toward you. */
export function dealerPose(seat: number): THREE.Quaternion {
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion().setFromUnitVectors(DEALER_BODY.tops[seat], up);
  const side = vec(solid.faces[(seat + 1) % 4].n).applyQuaternion(q);
  return new THREE.Quaternion().setFromAxisAngle(up, -Math.atan2(side.x, side.z)).multiply(q);
}

/** Size 1 = as large as a cube of size 1 looks. */
export function dealerDie(colors: string[]): THREE.Group {
  const cell = 256, cv = document.createElement('canvas'), pos: number[] = [], normal: number[] = [], uv: number[] = [];
  cv.width = 4 * cell; cv.height = cell;
  const c = cv.getContext('2d')!, inset: THREE.Vector3[] = [];
  solid.faces.forEach((f, i) => {
    const wide = Math.max(...f.poly.map(([x, y]) => Math.hypot(x, y))), on = (x: number, y: number) => vec(f.c).addScaledVector(vec(f.x), x).addScaledVector(vec(f.y), y);
    for (const [x, y] of f.poly) {
      inset.push(on(x * 0.88, y * 0.88).multiplyScalar(0.5));
      const corner = corners.findIndex((v) => v.distanceTo(on(x, y)) < 0.01);
      // The tip in the player's color: from the corner to a bit less than halfway along both edges.
      const tip = [[x, y], ...f.poly.filter((o) => o[0] !== x || o[1] !== y).map(([a, b]) => [x + (a - x) * 0.44, y + (b - y) * 0.44])];
      c.beginPath();
      for (const [a, b] of tip) c.lineTo((i + 0.5 + (a * 0.8) / wide / 2) * cell, (0.5 + (b * 0.8) / wide / 2) * cell);
      c.closePath();
      c.lineJoin = 'round';
      c.strokeStyle = '#1f2937'; c.lineWidth = 0.05 * cell; c.stroke();
      c.fillStyle = c.strokeStyle = colors[corner]; c.lineWidth = 0.02 * cell; c.stroke(); c.fill();
    }
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      pos.push(...on(x * wide, y * wide).addScaledVector(vec(f.n), 0.008).multiplyScalar(0.5).toArray());
      normal.push(...f.n);
      uv.push((i + (x + 1) / 2) / 4, (1 - y) / 2);
    }
  });
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const body = new THREE.Mesh(new ConvexGeometry(inset), new THREE.MeshStandardMaterial({ color: '#fbfaf5', roughness: 0.3 }));
  body.castShadow = body.receiveShadow = true;
  const art = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.4 }));
  art.renderOrder = 2;
  return new THREE.Group().add(body, art);
}
