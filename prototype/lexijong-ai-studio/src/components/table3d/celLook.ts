import * as THREE from 'three';

/**
 * The cel shaded look: flat steps of light and drawn outlines. The colors and pictures are the ones of the normal look:
 * where the lamp shines fully, a surface shows exactly its own color.
 */
export function stepsTexture(steps: number): THREE.DataTexture {
  const n = Math.max(1, Math.min(64, Math.round(steps)));
  const t = new THREE.DataTexture(new Uint8Array(Array.from({ length: n }, (_x, i) => (n === 1 ? 255 : Math.round((255 * i) / (n - 1))))), n, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

export function toonOf(m: THREE.MeshStandardMaterial): THREE.MeshToonMaterial {
  const t = new THREE.MeshToonMaterial({
    transparent: m.transparent, depthWrite: m.depthWrite, side: m.side, toneMapped: false,
    polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits,
  });
  t.onBeforeCompile = m.onBeforeCompile;
  return t;
}

/** One line around everything, equally thick near and far (in screen pixels): the shape again, a little larger, seen from inside. */
export function outlineMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    toneMapped: false,
    uniforms: { color: { value: new THREE.Color() }, grow: { value: new THREE.Vector2() } },
    vertexShader: `
      attribute vec3 around;
      uniform vec2 grow;
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = around;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          n = mat3(instanceMatrix) * n;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
        vec2 d = (projectionMatrix * vec4(normalMatrix * n, 0.0)).xy;
        float len = length(d);
        if (len > 0.00001) gl_Position.xy += (d / len) * grow * gl_Position.w;
      }`,
    fragmentShader: `
      uniform vec3 color;
      void main() {
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Adds one direction per corner of the shape, shared by all faces that meet there, so the outline has no gaps at sharp edges. */
export function addAround(g: THREE.BufferGeometry): void {
  if (g.getAttribute('around')) return;
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i), v = sum.get(k) ?? new THREE.Vector3();
    v.x += n.getX(i); v.y += n.getY(i); v.z += n.getZ(i);
    sum.set(k, v);
  }
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const v = sum.get(key(i))!.clone().normalize(); out.set([v.x, v.y, v.z], i * 3); }
  g.setAttribute('around', new THREE.BufferAttribute(out, 3));
}
