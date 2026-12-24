import type { ReactNode } from 'react';
import type { DieFace, RollStep } from '../../shared/identity.ts';
import { getSeatColor } from '../utils/playerColors.ts';
import { colorHex } from './IdentityBadge.tsx';
import { SymbolIcon } from './sketcher/SketchTile.tsx';

/**
 * The pictures on the identity dice. One big, plain, high-contrast icon per face (no numbers, no text, no background tile), drawn in a
 * circle of radius 1 so it fits any face shape. Used by the 3D dice of the roll; the 3D table page uses the same art.
 */
const INK = '#1F2937';

function Svg({ size, children }: { size: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="-1 -1 2 2" aria-hidden="true" style={{ display: 'block' }}>
      {children}
    </svg>
  );
}

/** A color: one big disc of that color with a heavy outline. */
export function ColorArt({ value, size }: { value: string; size: number }) {
  return (
    <Svg size={size}>
      <circle r={0.88} fill={colorHex(value)} stroke={INK} strokeWidth={0.14} />
      <ellipse cx={-0.28} cy={-0.34} rx={0.26} ry={0.15} transform="rotate(-35 -0.28 -0.34)" fill="#fff" opacity={0.35} />
    </Svg>
  );
}

/** A shape: one big solid ink figure. */
export function ShapeArt({ value, size }: { value: string; size: number }) {
  if (value === 'circle_small' || value === 'circle') return <Svg size={size}><circle r={0.8} fill={INK} /></Svg>;
  if (value === 'square_large' || value === 'square') return <Svg size={size}><rect x={-0.7} y={-0.7} width={1.4} height={1.4} rx={0.08} fill={INK} /></Svg>;
  if (value.startsWith('line')) return <Svg size={size}><line x1={-0.72} y1={0.72} x2={0.72} y2={-0.72} stroke={INK} strokeWidth={0.5} strokeLinecap="round" /></Svg>;
  if (value === 'triangle') return <Svg size={size}><polygon points="0,-0.85 0.85,0.65 -0.85,0.65" fill={INK} /></Svg>;
  return (
    <div style={{ width: size, height: size }}>
      <SymbolIcon symbol={value} className="w-full h-full block" bg={INK} />
    </div>
  );
}

/** A fill: a big square that is solid, empty (thick frame) or striped. */
export function FillArt({ value, size }: { value: string; size: number }) {
  const q = 0.74;
  return (
    <Svg size={size}>
      {value === 'filled' && <rect x={-q} y={-q} width={2 * q} height={2 * q} rx={0.06} fill={INK} />}
      {value === 'outlined' && <rect x={-q + 0.09} y={-q + 0.09} width={2 * q - 0.18} height={2 * q - 0.18} rx={0.04} fill="none" stroke={INK} strokeWidth={0.18} />}
      {value === 'hatched' && (
        <g>
          <clipPath id="dieHatchClip"><rect x={-q} y={-q} width={2 * q} height={2 * q} /></clipPath>
          <rect x={-q + 0.09} y={-q + 0.09} width={2 * q - 0.18} height={2 * q - 0.18} rx={0.04} fill="none" stroke={INK} strokeWidth={0.18} />
          <g clipPath="url(#dieHatchClip)" stroke={INK} strokeWidth={0.2}>
            {[-1.2, -0.6, 0, 0.6, 1.2].map((o) => (
              <line key={o} x1={-q + o} y1={q} x2={q + o} y2={-q} />
            ))}
          </g>
        </g>
      )}
      {value !== 'filled' && value !== 'outlined' && value !== 'hatched' && <rect x={-q} y={-q} width={2 * q} height={2 * q} rx={0.06} fill="none" stroke={INK} strokeWidth={0.16} strokeDasharray="0.3 0.2" />}
    </Svg>
  );
}

/** The Clover: the green Clover tile symbol, filling the face. */
export function CloverArt({ size }: { size: number }) {
  return (
    <div style={{ width: size, height: size }}>
      <SymbolIcon symbol="clover" className="w-full h-full block" bg="#0F9D58" />
    </div>
  );
}

const SEAT_HEX: Record<string, string> = { Amber: '#FBBF24', Sky: '#38BDF8', Rose: '#FB7185', Emerald: '#34D399', Violet: '#A78BFA', Orange: '#FB923C' };

/** The dealer die: one big disc in the color of the seat that deals (the same color as the dot beside that player's name). */
export function SeatArt({ k, size }: { k: number; size: number }) {
  const hex = SEAT_HEX[getSeatColor(k).name] ?? '#FBBF24';
  return (
    <Svg size={size}>
      <circle r={0.9} fill={hex} stroke={INK} strokeWidth={0.14} />
      <circle r={0.52} fill="none" stroke={INK} strokeWidth={0.1} opacity={0.85} />
      <circle r={0.2} fill={INK} />
    </Svg>
  );
}

/** The picture of value `i` on the die of a roll step. */
export function dieFaceArt(step: RollStep, i: number, size: number): ReactNode {
  if (step.kind === 'dealer') return <SeatArt k={i} size={size} />;
  const f: DieFace | { kind: 'value'; prop: string; value: string } = step.kind === 'role' ? { kind: 'value', prop: step.prop, value: step.faceValues[i] } : step.faces[i];
  if (f.kind === 'clover') return <CloverArt size={size} />;
  if (f.prop === 'color') return <ColorArt value={f.value} size={size} />;
  if (f.prop === 'fill') return <FillArt value={f.value} size={size} />;
  return <ShapeArt value={f.value} size={size} />;
}
