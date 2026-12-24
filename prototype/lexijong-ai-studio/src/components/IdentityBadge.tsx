import { COLOR_HEX } from '../../shared/deckConfig.ts';
import type { IdPart, PlayerIdentity, SharedValue } from '../../shared/identity.ts';
import { symbolLabel, valueLabel } from '../../shared/identity.ts';
import { getTileLook } from './sketcher/tileLook.ts';
import { SymbolIcon } from './sketcher/SketchTile.tsx';

/** Hex of a deck color (the tile look the player chose wins). */
export function colorHex(color: string | undefined, special = false): string {
  if (!color) return '#9CA3AF';
  const look = getTileLook();
  return look.colors[special ? `sp:${color}` : color] ?? look.colors[color] ?? (COLOR_HEX as Record<string, string>)[color] ?? color;
}

/** Picture of one property value: a color dot, a shape, or a fill swatch. No text on it. */
export function ValueIcon({ prop, value, size }: { prop: string; value: string; size: number }) {
  if (prop === 'color') {
    return (
      <svg width={size} height={size} viewBox="-1.2 -1.2 2.4 2.4" aria-hidden="true">
        <rect x={-1.2} y={-1.2} width={2.4} height={2.4} rx={0.35} fill="#F5EFE2" />
        <circle r={0.78} fill={colorHex(value)} stroke="#1f2937" strokeWidth={0.08} />
      </svg>
    );
  }
  if (prop === 'fill') {
    const ink = '#374151';
    return (
      <svg width={size} height={size} viewBox="-1.2 -1.2 2.4 2.4" aria-hidden="true">
        <rect x={-1.2} y={-1.2} width={2.4} height={2.4} rx={0.35} fill="#F5EFE2" />
        {value === 'filled' && <rect x={-0.7} y={-0.7} width={1.4} height={1.4} fill={ink} />}
        {value === 'outlined' && <rect x={-0.7} y={-0.7} width={1.4} height={1.4} fill="none" stroke={ink} strokeWidth={0.16} />}
        {value === 'hatched' && (
          <g>
            <clipPath id="idHatchClip"><rect x={-0.7} y={-0.7} width={1.4} height={1.4} /></clipPath>
            <rect x={-0.7} y={-0.7} width={1.4} height={1.4} fill="none" stroke={ink} strokeWidth={0.06} />
            <g clipPath="url(#idHatchClip)" stroke={ink} strokeWidth={0.12}>
              {[-1.2, -0.6, 0, 0.6, 1.2].map((o) => (
                <line key={o} x1={-0.7 + o} y1={0.7} x2={0.7 + o} y2={-0.7} />
              ))}
            </g>
          </g>
        )}
        {value !== 'filled' && value !== 'outlined' && value !== 'hatched' && <rect x={-0.7} y={-0.7} width={1.4} height={1.4} fill="none" stroke={ink} strokeWidth={0.1} strokeDasharray="0.2 0.2" />}
      </svg>
    );
  }
  return <SymbolIcon symbol={value} className="w-full h-full block" bg="#6B7280" />;
}

function partTitle(p: IdPart): string {
  if (p.t === 'clover') return p.source === 'dealer' ? `${symbolLabel(p.symbol)} (dealer)` : `${symbolLabel(p.symbol)} (rolled)`;
  if (p.t === 'seat') return `${symbolLabel(p.symbol)}${p.color ? ` · ${valueLabel('color', p.color)}` : ''}${p.fill ? ` · ${valueLabel('fill', p.fill)}` : ''}`;
  return valueLabel(p.prop, p.value);
}

function PartIcon({ p, size }: { p: IdPart; size: number }) {
  if (p.t === 'clover') return <SymbolIcon symbol={p.symbol} className="w-full h-full block" bg={colorHex(p.symbol === 'clover' ? 'green' : undefined, true)} />;
  if (p.t === 'seat') return <SymbolIcon symbol={p.symbol} className="w-full h-full block" bg={colorHex(p.color, true)} />;
  return <ValueIcon prop={p.prop} value={p.value} size={size} />;
}

/**
 * The identity of one player: a small icon per part (a Clover stacked on a rolled value shows both), a gold ring on the dealer.
 * Always the same fixed box, so nothing around it moves.
 */
export function IdentityBadge({ identity, size = 22, dealerChip = true }: { identity: PlayerIdentity | undefined; size?: number; dealerChip?: boolean }) {
  if (!identity || identity.parts.length === 0) {
    return <span className="inline-block shrink-0" style={{ width: size, height: size }} aria-hidden="true" />;
  }
  const dealer = identity.dealer && dealerChip;
  return (
    <span
      className="inline-flex items-center gap-0.5 shrink-0"
      title={`Identity: ${identity.parts.map(partTitle).join(' + ')}${identity.dealer ? ' · dealer' : ''}`}
      data-identity="1"
    >
      {identity.parts.map((p, i) => (
        <span
          key={i}
          className="inline-block rounded-md overflow-hidden"
          style={{ width: size, height: size, boxShadow: dealer ? '0 0 0 2px #E6B44C' : '0 0 0 1px rgba(255,255,255,.25)' }}
        >
          <PartIcon p={p} size={size} />
        </span>
      ))}
    </span>
  );
}

/** The values everyone can score from this cycle (property roles). */
export function SharedValuesStrip({ values, size = 22 }: { values: SharedValue[]; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1 shrink-0" title={`Shared values: ${values.map((v) => valueLabel(v.prop, v.value)).join(', ')}`}>
      {values.map((v) => (
        <span key={v.prop} className="inline-block rounded-md overflow-hidden" style={{ width: size, height: size, boxShadow: '0 0 0 1px rgba(255,255,255,.35)' }}>
          <ValueIcon prop={v.prop} value={v.value} size={size} />
        </span>
      ))}
    </span>
  );
}
