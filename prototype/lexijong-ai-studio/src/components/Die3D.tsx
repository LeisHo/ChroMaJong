import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { cssMatrix, dot, faceMatrix, mm, mv, restRotation, rotX, rotY, rotZ, solidFor, type M3, type V3 } from './dice3d.ts';

export interface DieMotion {
  /** Tumble time, ms (already scaled by the speed setting). */
  durationMs: number;
  /** How many times the die hits the table before it settles. */
  bounces: number;
  /** Bounce height, % of the default. */
  bounceHeight: number;
  /** Spin, % of the default. */
  spin: number;
}

interface Props {
  /** Number of distinct values on the die. */
  sides: number;
  /** Which value it lands on (0..sides-1). */
  face: number;
  /** Picture of one value, drawn in a square of `px`. */
  picture: (value: number, px: number) => ReactNode;
  /** Die size: diameter of the sphere that holds it, px. */
  size: number;
  motion: DieMotion;
  /** Called at each hit with a strength 0..1 (the first is 1). */
  onHit?: (index: number, strength: number) => void;
  onLanded?: () => void;
}

const LIGHT: V3 = (() => {
  const v: V3 = [0, -0.25, 0.97];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

const ease = (a: number) => (a < 0 ? 0 : a > 1 ? 1 : a);

/**
 * A real 3D die (CSS 3D planes, no library). It drops, tumbles, bounces a few times with each bounce lower than the last, slows
 * down and comes to rest with the rolled face to the front. The pictures sit on the faces, so the neighbours show while it moves.
 */
export function Die3D({ sides, face, picture, size, motion, onHit, onLanded }: Props) {
  const { solid } = useMemo(() => solidFor(sides, size * 0.5), [sides, size]);
  // which physical face carries which value, and which physical face it lands on (any of those that carry the value)
  const landOn = useMemo(() => {
    const cand = solid.faces.map((_f, i) => i).filter((i) => i % sides === face % sides);
    return cand[Math.floor(Math.random() * cand.length)] ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solid, sides, face]);
  const dieRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const shadeRefs = useRef<Array<HTMLDivElement | null>>([]);
  const edgeRefs = useRef<Array<SVGPolygonElement | null>>([]);
  const hitRef = useRef(onHit);
  const doneRef = useRef(onLanded);
  hitRef.current = onHit;
  doneRef.current = onLanded;

  // the whole tumble, planned once
  useEffect(() => {
    const D = Math.max(200, motion.durationMs);
    const nb = Math.max(1, Math.round(motion.bounces));
    const hScale = Math.max(0, motion.bounceHeight) / 100;
    const sp = Math.max(0, motion.spin) / 100;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const sgn = () => (Math.random() < 0.5 ? -1 : 1);
    // impact times (fraction of the tumble) and the peak of every bounce
    const tFall = nb === 1 ? 0.5 : 0.26;
    const rest = 0.96 - tFall;
    const ratio = 0.58;
    const f2 = nb > 1 ? (rest * (1 - ratio)) / (1 - Math.pow(ratio, nb - 1)) : rest;
    const H1 = 0.42 * size * hScale;
    const flights: number[] = []; // flight time of bounce k (k >= 2)
    for (let k = 0; k < nb - 1; k++) flights.push(f2 * Math.pow(ratio, k));
    const peaks = flights.map((f) => H1 * Math.pow(f / f2, 2));
    const impacts: number[] = [tFall];
    flights.forEach((f) => impacts.push(impacts[impacts.length - 1] + f));
    const H0 = Math.min(1.05 * size, Math.max(0.5 * size, 4 * H1 * Math.pow(tFall / (nb > 1 ? f2 : 0.3), 2))) || 0.7 * size;
    const A: V3 = [sgn() * Math.PI * 2 * rnd(1.3, 2.6) * sp, sgn() * Math.PI * 2 * rnd(1.3, 2.6) * sp, sgn() * Math.PI * 2 * rnd(0.8, 1.8) * sp];
    const x0 = sgn() * rnd(0.35, 0.7) * size;
    // it comes to rest face-forward but tipped a little, so the neighbouring faces stay visible
    const Rf = restRotation(solid.faces[landOn]);
    const light = LIGHT;

    const y = (u: number): number => {
      if (u <= impacts[0]) {
        const s = u / impacts[0];
        return -H0 * (1 - s * s);
      }
      for (let k = 0; k < flights.length; k++) {
        const a = impacts[k];
        const b = impacts[k + 1];
        if (u <= b) {
          const s = (u - a) / (b - a);
          return -4 * peaks[k] * s * (1 - s);
        }
      }
      return 0;
    };

    const apply = (u: number) => {
      const el = dieRef.current;
      if (!el) return;
      const r = Math.pow(1 - u, 2.2);
      const R: M3 = mm(mm(mm(rotX(A[0] * r), rotY(A[1] * r)), rotZ(A[2] * r)), Rf);
      const px = x0 * Math.pow(1 - u, 1.6);
      const py = y(u);
      el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) ${cssMatrix(R)}`;
      if (shadowRef.current) {
        const h = Math.min(1, -py / (size * 0.9));
        shadowRef.current.style.transform = `translate(${px.toFixed(1)}px, 0) scale(${(1 - 0.45 * h).toFixed(3)}, ${(1 - 0.45 * h).toFixed(3)})`;
        shadowRef.current.style.opacity = String(0.55 - 0.35 * h);
      }
      solid.faces.forEach((f, i) => {
        const sh = shadeRefs.current[i];
        if (!sh) return;
        const n = mv(R, f.n);
        const lit = dot(n, light);
        sh.style.opacity = String(Math.min(0.55, Math.max(0, 0.62 * (1 - lit))).toFixed(3));
      });
    };

    let raf = 0;
    let hit = 0;
    let finished = false;
    const t0 = performance.now();
    apply(0);
    const frame = () => {
      const u = ease((performance.now() - t0) / D);
      while (hit < impacts.length && u >= impacts[hit]) {
        const strength = hit === 0 ? 1 : Math.sqrt(peaks[hit - 1] / (H1 || 1)) * 0.8;
        hitRef.current?.(hit, Math.min(1, strength));
        hit++;
      }
      apply(u);
      if (u >= 1) {
        if (!finished) {
          finished = true;
          // the result: a gold edge on the face that came up, like the badge the player gets
          const e = edgeRefs.current[landOn];
          if (e) {
            e.setAttribute('stroke', '#E6B44C');
            e.setAttribute('stroke-width', '4');
          }
          doneRef.current?.();
        }
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solid, landOn, size, motion.durationMs, motion.bounces, motion.bounceHeight, motion.spin]);

  const pad = 3;
  return (
    <div className="absolute left-1/2 top-1/2" style={{ width: 0, height: 0 }}>
      <div
        ref={shadowRef}
        aria-hidden="true"
        className="absolute rounded-full"
        style={{ left: -size * 0.45, top: size * 0.5, width: size * 0.9, height: size * 0.16, background: 'radial-gradient(ellipse at center, rgba(0,0,0,.6), rgba(0,0,0,0) 70%)' }}
      />
      <div ref={dieRef} style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transformStyle: 'preserve-3d' }} data-die-solid={solid.name}>
        {solid.faces.map((f, i) => {
          const xs = f.poly.map((p) => p[0]);
          const ys = f.poly.map((p) => p[1]);
          const minX = Math.min(...xs) - pad;
          const maxX = Math.max(...xs) + pad;
          const minY = Math.min(...ys) - pad;
          const maxY = Math.max(...ys) + pad;
          const W = maxX - minX;
          const H = maxY - minY;
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;
          const pts = f.poly.map((p) => `${(p[0] - minX).toFixed(1)},${(p[1] - minY).toFixed(1)}`).join(' ');
          const ico = Math.max(10, f.inr * 1.9);
          return (
            <div
              key={i}
              data-die-face={i}
              style={{ position: 'absolute', left: -W / 2, top: -H / 2, width: W, height: H, transform: faceMatrix(f, [cx, cy]), backfaceVisibility: 'hidden' }}
            >
              <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }} aria-hidden="true">
                <defs>
                  <linearGradient id={`dieg${i}`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#FBF6EA" />
                    <stop offset="1" stopColor="#DDD2BA" />
                  </linearGradient>
                </defs>
                <polygon
                  ref={(el) => {
                    edgeRefs.current[i] = el;
                  }}
                  points={pts}
                  fill={`url(#dieg${i})`}
                  stroke="#7a6a45"
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              </svg>
              <div style={{ position: 'absolute', left: -minX - ico / 2, top: -minY - ico / 2, width: ico, height: ico }}>{picture(i % sides, ico)}</div>
              <div
                ref={(el) => {
                  shadeRefs.current[i] = el;
                }}
                style={{ position: 'absolute', inset: 0, background: '#1a1205', opacity: 0, clipPath: `polygon(${f.poly.map((p) => `${(p[0] - minX).toFixed(1)}px ${(p[1] - minY).toFixed(1)}px`).join(',')})`, pointerEvents: 'none' }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
