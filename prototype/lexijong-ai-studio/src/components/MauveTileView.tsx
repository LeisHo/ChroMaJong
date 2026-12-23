import {
  COLOR_LABEL,
  SHAPE_LABEL,
  TILE_META_BY_KEY,
} from '../../shared/mauveEngine.ts';
import type {
  MauveTile,
  TileColor,
  TileCount,
  TileShape,
  TileTypeKey,
} from '../../shared/mauveTypes.ts';
import { getSeatColor } from '../utils/playerColors.ts';
import { useContext } from 'react';
import { TileSkinContext } from './tileSkin.ts';

interface MauveTileViewProps {
  tile: Pick<MauveTile, 'color' | 'count' | 'shape' | 'key'> & {
    id?: string;
    special?: MauveTile['special'];
  };
  size?: 'dict' | 'ex' | 'xs' | 'sm' | 'rack' | 'md' | 'lg' | 'xl';
  selected?: boolean;
  locked?: boolean;
  pairHint?: boolean;
  highlighted?: boolean;
  claimedMark?: boolean;
  playerColorIndex?: number;
  showCode?: boolean;
  title?: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  /** Which group of tiles this is (dev panel size sliders): oppHand, oppExposed, playerHand, playerExposed, discard, latest, drawn. */
  role?: string;
}

const SIZE_CLASSES: Record<NonNullable<MauveTileViewProps['size']>, string> = {
  dict: 'w-6 h-[30px] rounded-[5px]',
  ex: 'w-[26px] h-[33px] rounded-[5px]',
  xs: 'w-8 h-10 sm:w-9 sm:h-11 rounded-[6px]',
  sm: 'w-10 h-13 sm:w-11 sm:h-14 rounded-[7px]',
  rack: 'w-12 h-[62px] sm:w-[58px] sm:h-[76px] rounded-[9px]',
  md: 'w-12 h-[64px] sm:w-[58px] sm:h-[76px] rounded-[9px]',
  lg: 'w-16 h-[84px] rounded-[11px]',
  xl: 'w-20 h-[104px] rounded-[13px]',
};

const COLOR_PALETTE: Record<TileColor, { fill: string; stroke: string; stripe: string }> = {
  red: { fill: '#DC2626', stroke: '#DC2626', stripe: '#DC2626' },
  blue: { fill: '#2563EB', stroke: '#2563EB', stripe: '#2563EB' },
  yellow: { fill: '#EAB308', stroke: '#EAB308', stripe: '#EAB308' },
};

// Special tiles: filled background in their own color, white symbol, single white border.
const SPECIAL_BORDER_CLASS: Record<TileColor, string> = {
  red: 'border-white',
  blue: 'border-white',
  yellow: 'border-white',
};

/**
 * Fill is no longer a game property (3-property deck). It survives only as a drawing style:
 * standard tiles are drawn solid; the specials keep their original looks.
 */
type TileForm = 'outline' | 'fill' | 'hatch';
const SPECIAL_VISUAL_FORM: Record<string, TileForm> = { clover: 'outline', moon: 'outline', sun: 'outline' };
export function visualFormFor(t: { shape: TileShape; special?: string }): TileForm {
  return SPECIAL_VISUAL_FORM[t.special ?? t.shape] ?? 'fill';
}

const OUTLINE_STROKE_WIDTH = 3.2;
const HATCH_PITCH = 6.5;
const HATCH_STROKE_WIDTH = 3.4;
const HATCH_HALF_BAND = HATCH_STROKE_WIDTH / 2;
const HATCH_RING_LEVELS = [8, 7, 6, 5, 4, 3, 2, 1] as const;
const SQRT3_HALF = Math.sqrt(3) / 2;
const SUN_RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;
const CLOVER_LEAF_ANGLES = [45, 135, 225, 315] as const;

const OUTLINE_TILE_BG_CLASS: Record<TileColor, string> = {
  red: 'bg-[#DC2626]',
  blue: 'bg-[#2563EB]',
  yellow: 'bg-[#EAB308]',
};

function buildMoonPath(cx: number, cy: number, radius: number): string {
  const s = radius / 16.5;
  // Shifted so the crescent's area centroid (not its bounding box) sits at (cx, cy).
  const xTip = cx + 14.22 * s;
  const yTop = cy - 14.1 * s;
  const yBot = cy + 14.1 * s;
  return `M ${xTip} ${yTop} A ${16.5 * s} ${16.5 * s} 0 1 0 ${xTip} ${yBot} A ${13.2 * s} ${14.6 * s} 0 0 1 ${xTip} ${yTop} Z`;
}

function buildCloverLeafPath(cx: number, cy: number, s: number): string {
  return `M ${cx} ${cy} C ${cx - 6.8 * s} ${cy - 4.8 * s}, ${cx - 8.4 * s} ${cy - 13.6 * s}, ${cx - 2.6 * s} ${cy - 14.4 * s} C ${cx - 0.8 * s} ${cy - 14.7 * s}, ${cx} ${cy - 12.6 * s}, ${cx} ${cy - 11.2 * s} C ${cx} ${cy - 12.6 * s}, ${cx + 0.8 * s} ${cy - 14.7 * s}, ${cx + 2.6 * s} ${cy - 14.4 * s} C ${cx + 8.4 * s} ${cy - 13.6 * s}, ${cx + 6.8 * s} ${cy - 4.8 * s}, ${cx} ${cy} Z`;
}

function OffsetSolidShape({
  shape,
  cx,
  cy,
  radius,
  angle = 0,
  offset,
  color,
}: {
  shape: TileShape;
  cx: number;
  cy: number;
  radius: number;
  angle?: number;
  offset: number;
  color: string;
}) {
  const transform = angle !== 0 ? `rotate(${angle} ${cx} ${cy})` : undefined;

  if (shape === 'circle') {
    return (
      <g transform={transform}>
        <circle cx={cx} cy={cy} r={Math.max(0.5, radius + offset)} fill={color} />
      </g>
    );
  }

  if (shape === 'square') {
    const half = Math.max(0.5, radius * 0.9 + offset);
    return (
      <g transform={transform}>
        <rect
          x={cx - half}
          y={cy - half}
          width={half * 2}
          height={half * 2}
          fill={color}
        />
      </g>
    );
  }

  if (shape === 'moon') {
    const d = buildMoonPath(cx, cy, radius);
    return (
      <g transform={transform}>
        <path
          d={d}
          fill={color}
          stroke={color}
          strokeWidth={Math.max(0, offset * 2)}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </g>
    );
  }

  // True equilateral triangle centered at centroid (cx, cy)
  const topY = cy - radius;
  const botY = cy + radius * 0.5;
  const halfW = radius * SQRT3_HALF;
  const points = `${cx},${topY} ${cx - halfW},${botY} ${cx + halfW},${botY}`;
  return (
    <g transform={transform}>
      <polygon
        points={points}
        fill={color}
        stroke={color}
        strokeWidth={Math.max(0, offset * 2)}
        strokeLinejoin="miter"
      />
    </g>
  );
}

function ShapeElement({
  shape,
  cx,
  cy,
  radius,
  angle = 0,
  isFilled,
  fill,
  stroke,
  strokeWidth,
}: {
  shape: TileShape;
  cx: number;
  cy: number;
  radius: number;
  angle?: number;
  isFilled: boolean;
  fill: string;
  stroke: string;
  strokeWidth: number;
}) {
  const transform = angle !== 0 ? `rotate(${angle} ${cx} ${cy})` : undefined;
  const strokeHalf = OUTLINE_STROKE_WIDTH / 2;

  if (shape === 'circle') {
    return (
      <g transform={transform}>
        <circle
          cx={cx}
          cy={cy}
          r={isFilled ? radius + strokeHalf : radius}
          fill={fill}
          stroke={isFilled ? 'none' : stroke}
          strokeWidth={isFilled ? 0 : strokeWidth}
        />
      </g>
    );
  }

  if (shape === 'square') {
    const half = radius * 0.9 + (isFilled ? strokeHalf : 0);
    return (
      <g transform={transform}>
        <rect
          x={cx - half}
          y={cy - half}
          width={half * 2}
          height={half * 2}
          fill={fill}
          stroke={isFilled ? 'none' : stroke}
          strokeWidth={isFilled ? 0 : strokeWidth}
        />
      </g>
    );
  }

  if (shape === 'clover') {
    const s = (radius + (isFilled ? strokeHalf : 0)) / 16.5;
    const hubY = cy - 2.2 * s;
    const leafPath = buildCloverLeafPath(cx, hubY, s);
    return (
      <g transform={transform}>
        {CLOVER_LEAF_ANGLES.map((deg) => (
          <path
            key={deg}
            d={leafPath}
            transform={`rotate(${deg} ${cx} ${hubY})`}
            fill={fill}
            stroke={isFilled ? 'none' : stroke}
            strokeWidth={isFilled ? 0 : strokeWidth}
            strokeLinejoin="round"
          />
        ))}
        <circle cx={cx} cy={hubY} r={2.2 * s} fill={fill} />
        <path
          d={`M ${cx} ${hubY + 1.5 * s} Q ${cx - 0.5 * s} ${cy + 11 * s} ${cx + 3.4 * s} ${cy + 16.2 * s}`}
          fill="none"
          stroke={isFilled ? fill : stroke}
          strokeWidth={2.7 * s}
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (shape === 'moon') {
    const d = buildMoonPath(cx, cy, isFilled ? radius + strokeHalf : radius);
    return (
      <g transform={transform}>
        <path
          d={d}
          fill={fill}
          stroke={isFilled ? 'none' : stroke}
          strokeWidth={isFilled ? 0 : strokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (shape === 'sun') {
    // One single star-burst polygon: 8 sharp rays merged into the body (no separate circle or ray shapes).
    const s = (radius + (isFilled ? strokeHalf : 0)) / 16.5;
    const outer = 17.8 * s;
    const inner = 9.4 * s;
    const pts = Array.from({ length: 16 }, (_x, i) => {
      const a = ((-90 + i * 22.5) * Math.PI) / 180;
      const rr = i % 2 === 0 ? outer : inner;
      return `${(cx + Math.cos(a) * rr).toFixed(2)},${(cy + Math.sin(a) * rr).toFixed(2)}`;
    }).join(' ');
    return (
      <g transform={transform}>
        <polygon
          points={pts}
          fill={fill}
          stroke={isFilled ? 'none' : stroke}
          strokeWidth={isFilled ? 0 : strokeWidth}
          strokeLinejoin="miter"
        />
      </g>
    );
  }

  // True equilateral triangle centered on its exact geometric centroid (cx, cy).
  // Inradius = 0.5 * R, so expanding inradius by strokeHalf = 1.6 adds +3.2 to circumradius.
  const effR = isFilled ? radius + OUTLINE_STROKE_WIDTH : radius;
  const topY = cy - effR;
  const botY = cy + effR * 0.5;
  const halfW = effR * SQRT3_HALF;
  const points = `${cx},${topY} ${cx - halfW},${botY} ${cx + halfW},${botY}`;
  return (
    <g transform={transform}>
      <polygon
        points={points}
        fill={fill}
        stroke={isFilled ? 'none' : stroke}
        strokeWidth={isFilled ? 0 : strokeWidth}
        strokeLinejoin="miter"
        strokeMiterlimit={10}
      />
    </g>
  );
}

export interface GlyphSlot {
  cx: number;
  cy: number;
  r: number;
  angle: number;
}

/** Scales a whole pattern about the tile centre (24, 32). */
function scaleSlots(slots: GlyphSlot[], f: number): GlyphSlot[] {
  return slots.map((s) => ({ ...s, cx: 24 + (s.cx - 24) * f, cy: 32 + (s.cy - 32) * f, r: s.r * f }));
}

// 2-shape patterns are 15% larger and 3-shape patterns 25% larger than the base layouts below.
export function getGlyphSlots(count: TileCount, shape: TileShape): GlyphSlot[] {
  if (count === 3) return getThreeShapeSlots(shape);
  const base = getBaseGlyphSlots(count, shape);
  if (count === 2) {
    const scaled = scaleSlots(base, 1.15);
    // Triangles are 10% smaller than the scaled pattern, keeping their centres (so the gap opens up a little).
    return shape === 'triangle' ? scaled.map((sl) => ({ ...sl, r: 10.86 })) : scaled;
  }
  return base;
}

/**
 * 3-shape tiles: shapes as large as the tile allows (the two lower shapes span the full tile width),
 * with only a small gap between them.
 */
function getThreeShapeSlots(shape: TileShape): GlyphSlot[] {
  if (shape === 'square') {
    return [
      // 20% smaller squares; the gap between them matches the 2-square tile's gap (about 4.8 units).
      { cx: 24, cy: 21.6, r: 7.1, angle: 0 },
      { cx: 13.59, cy: 42.4, r: 7.1, angle: 0 },
      { cx: 34.41, cy: 42.4, r: 7.1, angle: 0 },
    ];
  }
  if (shape === 'triangle') {
    return [
      // 10% smaller triangles on the same centres.
      { cx: 24, cy: 15.4, r: 9.94, angle: 180 },
      { cx: 9.6, cy: 41.0, r: 9.94, angle: 60 },
      { cx: 38.4, cy: 41.0, r: 9.94, angle: 300 },
    ];
  }
  return [
    { cx: 24, cy: 22.7, r: 8.39, angle: 0 },
    { cx: 13.26, cy: 41.3, r: 8.39, angle: 0 },
    { cx: 34.74, cy: 41.3, r: 8.39, angle: 0 },
  ];
}

function getBaseGlyphSlots(count: TileCount, shape: TileShape): GlyphSlot[] {
  if (count === 1) {
    // Lower single equilateral triangle by 0.3 of its height (16.5 * 1.5 * 0.3 = 7.43)
    if (shape === 'triangle') {
      return [{ cx: 24, cy: 39.43, r: 16.5, angle: 0 }];
    }
    if (shape === 'clover' || shape === 'moon' || shape === 'sun') {
      return [{ cx: 24, cy: 32, r: 16.5, angle: 0 }];
    }
    return [{ cx: 24, cy: 32, r: 15.1, angle: 0 }];
  }

  // Uniform ~3.8-unit outer edge-to-edge gap across 2-shape and 3-shape tiles
  if (count === 2) {
    if (shape === 'triangle') {
      return [
        { cx: 24, cy: 16.1, r: 10.8, angle: 180 },
        { cx: 24, cy: 47.9, r: 10.8, angle: 0 },
      ];
    }
    if (shape === 'square') {
      return [
        { cx: 24, cy: 20.04, r: 9.4, angle: 0 },
        { cx: 24, cy: 43.96, r: 9.4, angle: 0 },
      ];
    }
    return [
      { cx: 24, cy: 19.5, r: 9.0, angle: 0 },
      { cx: 24, cy: 44.5, r: 9.0, angle: 0 },
    ];
  }

  // count === 3: triangular arrangement (1 top centered, 2 side-by-side below) with uniform gap
  if (shape === 'square') {
    return [
      { cx: 24, cy: 20.94, r: 8.4, angle: 0 },
      { cx: 12.94, cy: 43.06, r: 8.4, angle: 0 },
      { cx: 35.06, cy: 43.06, r: 8.4, angle: 0 },
    ];
  }

  if (shape === 'triangle') {
    // Larger equilateral triangles rotated (180, 60, 300) with ~3.64-unit uniform gap
    return [
      { cx: 24, cy: 18.43, r: 8.8, angle: 180 },
      { cx: 11.79, cy: 39.57, r: 8.8, angle: 60 },
      { cx: 36.21, cy: 39.57, r: 8.8, angle: 300 },
    ];
  }

  // Circle: equilateral triangular formation spaced out with 3.8-unit edge-to-edge gap
  return [
    { cx: 24, cy: 22.2, r: 7.8, angle: 0 },
    { cx: 12.7, cy: 41.8, r: 7.8, angle: 0 },
    { cx: 35.3, cy: 41.8, r: 7.8, angle: 0 },
  ];
}

export function MauveTileGlyph({
  color,
  count,
  form: formProp,
  shape,
  className = 'w-full h-full overflow-visible',
}: {
  color: TileColor;
  count: TileCount;
  form?: TileForm;
  shape: TileShape;
  className?: string;
}) {
  const pal = COLOR_PALETTE[color];
  const slots = getGlyphSlots(count, shape);
  const form = formProp ?? visualFormFor({ shape });

  if (form === 'outline') {
    return (
      <svg
        viewBox="-1.53 -2.04 51.06 68.08"
        preserveAspectRatio="xMidYMid meet"
        className={className}
        aria-hidden="true"
      >
        <rect x="-24" y="-24" width="96" height="112" fill={pal.fill} />
        {slots.map((slot, idx) => (
          <ShapeElement
            key={idx}
            shape={shape}
            cx={slot.cx}
            cy={slot.cy}
            radius={slot.r}
            angle={slot.angle}
            isFilled={true}
            fill="#FFFDF8"
            stroke="none"
            strokeWidth={0}
          />
        ))}
      </svg>
    );
  }

  if (form === 'hatch') {
    return (
      <svg
        viewBox="-1.53 -2.04 51.06 68.08"
        preserveAspectRatio="xMidYMid meet"
        className={className}
        aria-hidden="true"
      >
        <rect x="-24" y="-24" width="96" height="112" fill="#FFFDF8" />
        {HATCH_RING_LEVELS.map((k) => {
          const outerColorOffset = k * HATCH_PITCH + HATCH_HALF_BAND;
          const innerWhiteOffset = k * HATCH_PITCH - HATCH_HALF_BAND;
          return (
            <g key={k}>
              {slots.map((slot, idx) => (
                <OffsetSolidShape
                  key={`c_${idx}`}
                  shape={shape}
                  cx={slot.cx}
                  cy={slot.cy}
                  radius={slot.r}
                  angle={slot.angle}
                  offset={outerColorOffset}
                  color={pal.stripe}
                />
              ))}
              {slots.map((slot, idx) => (
                <OffsetSolidShape
                  key={`w_${idx}`}
                  shape={shape}
                  cx={slot.cx}
                  cy={slot.cy}
                  radius={slot.r}
                  angle={slot.angle}
                  offset={innerWhiteOffset}
                  color="#FFFDF8"
                />
              ))}
            </g>
          );
        })}
        {slots.map((slot, idx) => (
          <ShapeElement
            key={idx}
            shape={shape}
            cx={slot.cx}
            cy={slot.cy}
            radius={slot.r}
            angle={slot.angle}
            isFilled={false}
            fill="#FFFDF8"
            stroke={pal.stroke}
            strokeWidth={OUTLINE_STROKE_WIDTH}
          />
        ))}
      </svg>
    );
  }

  return (
    <svg
      viewBox="-1.53 -2.04 51.06 68.08"
      preserveAspectRatio="xMidYMid meet"
      className={className}
      aria-hidden="true"
    >
      {slots.map((slot, idx) => (
        <ShapeElement
          key={idx}
          shape={shape}
          cx={slot.cx}
          cy={slot.cy}
          radius={slot.r}
          angle={slot.angle}
          isFilled={true}
          fill={pal.fill}
          stroke="none"
          strokeWidth={0}
        />
      ))}
    </svg>
  );
}

export function MauveTileView({
  tile,
  size = 'md',
  selected = false,
  locked = false,
  pairHint = false,
  highlighted = false,
  claimedMark = false,
  playerColorIndex,
  title,
  onClick,
  disabled = false,
  className = '',
  role,
}: MauveTileViewProps) {
  const skin = useContext(TileSkinContext);
  const skinGlyph = skin ? skin(tile, size) : null;
  const skinNoBorder = Boolean(skinGlyph && skin?.noBorder?.(tile));
  const meta = TILE_META_BY_KEY[tile.key];
  const fullLabel = meta
    ? meta.label
    : `${tile.count} ${COLOR_LABEL[tile.color]} ${SHAPE_LABEL[tile.shape]}`;
  const tileForm = visualFormFor(tile);

  const isSpecial =
    Boolean(tile.special) ||
    Boolean(meta?.special) ||
    tile.shape === 'clover' ||
    tile.shape === 'moon' ||
    tile.shape === 'sun';

  const borderWidthClass = isSpecial
    ? size === 'dict' || size === 'ex' || size === 'xs'
      ? 'border-[2.8px] sm:border-[3.5px]'
      : size === 'sm'
        ? 'border-[3.5px] sm:border-[4.2px]'
        : 'border-[4.2px] sm:border-[5.6px]'
    : size === 'dict' || size === 'ex' || size === 'xs'
      ? 'border-[1.5px] sm:border-2'
      : 'border-2 sm:border-[2.5px]';

  const defaultBorderClass = isSpecial
    ? SPECIAL_BORDER_CLASS[tile.color]
    : 'border-[#FFFFFF]';

  const surfaceClass = selected
    ? 'mahjong-tile-face-selected -translate-y-[18px] ring-2 ring-[#C48A3F] border-[#C48A3F]'
    : locked
      ? `mahjong-tile-face-locked ${isSpecial ? SPECIAL_BORDER_CLASS[tile.color] : 'border-[#86C5A7]'}`
      : pairHint
        ? `bg-gradient-to-b from-amber-50 to-amber-100 shadow-[0_3px_0_#d97706,0_6px_10px_rgba(0,0,0,0.28)] ${
            isSpecial ? SPECIAL_BORDER_CLASS[tile.color] : 'border-amber-400'
          }`
        : `mahjong-tile-face ${defaultBorderClass}`;

  const outlineBgClass =
    tileForm === 'outline' && !skinGlyph ? OUTLINE_TILE_BG_CLASS[tile.color] : '';

  const needsSpecialInnerFrame =
    false;

  const interactiveClass =
    onClick && !disabled
      ? 'cursor-pointer hover:-translate-y-1 active:translate-y-0 transition-transform duration-150'
      : '';

  const playerRingClass =
    playerColorIndex !== undefined ? getSeatColor(playerColorIndex).tileRingClass : '';

  const ringClass =
    playerColorIndex !== undefined
      ? playerRingClass
      : highlighted && !selected
        ? 'ring-2 ring-[#C48A3F]'
        : '';

  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={onClick ? disabled : undefined}
      title={title ?? fullLabel}
      aria-label={fullLabel}
      data-tsize={size}
      data-trole={role}
      aria-pressed={onClick ? selected : undefined}
      style={skinNoBorder ? { borderWidth: 0 } : undefined}
      className={`relative select-none overflow-hidden inline-flex items-center justify-center ${borderWidthClass} ${SIZE_CLASSES[size]} ${surfaceClass} ${outlineBgClass} ${interactiveClass} ${ringClass} ${className}`}
    >
      {needsSpecialInnerFrame ? (
        <div
          className={`w-full h-full rounded-[inherit] overflow-hidden ${
            size === 'dict' || size === 'ex' || size === 'xs' ? 'p-[1px]' : 'p-[1.5px]'
          } bg-[#FFFDF8]`}
        >
          <div className="w-full h-full rounded-[inherit] overflow-hidden">
            <MauveTileGlyph
              color={tile.color}
              count={tile.count}
              form={tileForm}
              shape={tile.shape}
            />
          </div>
        </div>
      ) : skinGlyph ? (
        skinGlyph
      ) : (
        <MauveTileGlyph
          color={tile.color}
          count={tile.count}
          form={tileForm}
          shape={tile.shape}
        />
      )}

      {claimedMark && (
        <span
          title="Claimed from discard"
          className="absolute top-0.5 left-1 w-2 h-2 rounded-full bg-[#B45309] ring-1 ring-white/90 shadow-sm"
          aria-hidden="true"
        />
      )}

      {playerColorIndex !== undefined && (
        <span
          data-seatdot className={`absolute top-1 left-1 w-2 h-2 rounded-full ring-1 ring-white/90 shadow-sm ${getSeatColor(playerColorIndex).swatchClass}`}
          aria-hidden="true"
        />
      )}
    </Tag>
  );
}

export function MauveMissingTileHint({
  tileKey,
  remaining,
}: {
  tileKey: TileTypeKey;
  remaining?: number;
}) {
  const meta = TILE_META_BY_KEY[tileKey];
  if (!meta) return null;

  return (
    <div
      title={`Need ${meta.label} (${remaining ?? 0} left unseen)`}
      aria-label={`Need ${meta.label}, ${remaining ?? 0} left`}
      className="relative select-none shrink-0 inline-flex flex-col items-center justify-center w-12 h-[62px] sm:w-[58px] sm:h-[76px] rounded-[9px] border-2 border-dashed border-amber-400/75 bg-amber-950/40 p-1"
    >
      <div
        className={`w-7 h-10 overflow-hidden rounded-[4px] opacity-90 border ${
          meta.special ? SPECIAL_BORDER_CLASS[meta.color] : 'border-white/80'
        } ${visualFormFor(meta) === 'outline' ? OUTLINE_TILE_BG_CLASS[meta.color] : 'bg-[#FFFDF8]'}`}
      >
        <MauveTileGlyph
          color={meta.color}
          count={meta.count}
          shape={meta.shape}
          className="w-full h-full overflow-visible"
        />
      </div>
      <span
        className={`text-[9px] font-mono tabular-nums font-bold leading-none mt-0.5 ${
          remaining === 0 ? 'text-neutral-400' : 'text-amber-200'
        }`}
      >
        {remaining !== undefined ? `${remaining} left` : meta.shortCode}
      </span>
    </div>
  );
}

export function MauveTileBack({ size = 'xs', role }: { size?: 'xs' | 'sm' | 'md'; role?: string }) {
  const dim =
    size === 'xs'
      ? 'w-3.5 h-5 rounded-[3px]'
      : size === 'sm'
        ? 'w-5 h-7 rounded-[4px]'
        : 'w-6 h-8 rounded-[4px]';
  return (
    <div
      data-tback={size}
      data-trole={role}
      className={`${dim} mauve-tile-back border border-[#6E8FD6]/20 inline-block shrink-0`}
      aria-hidden="true"
    />
  );
}
