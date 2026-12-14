import type { Tile } from '../../shared/types.ts';
import { getSeatColor } from '../utils/playerColors.ts';

interface TileViewProps {
  tile: Tile;
  size?: 'xs' | 'sm' | 'rack' | 'md' | 'lg';
  selected?: boolean;
  locked?: boolean;
  partial?: boolean;
  highlighted?: boolean;
  claimedMark?: boolean;
  playerColorIndex?: number;
  altColorIndex?: number;
  title?: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TileViewProps['size']>, string> = {
  xs: 'w-8 h-10 sm:w-9 sm:h-11 rounded-[6px] text-base sm:text-lg',
  sm: 'w-9 h-12 sm:w-10 sm:h-[52px] rounded-[7px] text-lg sm:text-xl',
  rack: 'w-10 h-[54px] sm:w-[54px] sm:h-[68px] rounded-[8px] sm:rounded-[9px] text-2xl sm:text-[30px]',
  md: 'w-12 h-[62px] sm:w-[54px] sm:h-[68px] rounded-[8px] text-2xl sm:text-[30px]',
  lg: 'w-16 h-20 rounded-[10px] text-4xl',
};

const PIP_CLASSES: Record<NonNullable<TileViewProps['size']>, string> = {
  xs: 'text-[8px] bottom-0.5 right-0.5',
  sm: 'text-[9px] bottom-0.5 right-1',
  rack: 'text-[9px] sm:text-[10px] bottom-0.5 right-1 sm:bottom-1 sm:right-1.5',
  md: 'text-[10px] bottom-1 right-1.5',
  lg: 'text-xs bottom-1.5 right-2',
};

const ALT_RING_COLORS = [
  'ring-2 ring-sky-400 border-sky-500',
  'ring-2 ring-violet-400 border-violet-500',
  'ring-2 ring-rose-400 border-rose-500',
];

const ALT_DOT_COLORS = ['bg-sky-500', 'bg-violet-500', 'bg-rose-500'];

export function TileView({
  tile,
  size = 'md',
  selected = false,
  locked = false,
  partial = false,
  highlighted = false,
  claimedMark = false,
  playerColorIndex,
  altColorIndex,
  title,
  onClick,
  disabled = false,
  className = '',
}: TileViewProps) {
  const surfaceClass = selected
    ? 'mahjong-tile-face-selected -translate-y-2 ring-2 ring-[#E6A735]'
    : locked
      ? 'mahjong-tile-face-locked border-[#86C5A7]'
      : partial
        ? 'bg-gradient-to-b from-amber-50 to-amber-100 border-amber-400 shadow-[0_3px_0_#d97706,0_6px_10px_rgba(0,0,0,0.28)]'
        : 'mahjong-tile-face border-[#DFD2BA]';

  const interactiveClass =
    onClick && !disabled
      ? 'cursor-pointer hover:-translate-y-1 active:translate-y-0 transition-transform duration-150'
      : '';

  const playerRingClass =
    playerColorIndex !== undefined ? getSeatColor(playerColorIndex).tileRingClass : '';

  const altRingClass =
    altColorIndex !== undefined && !selected
      ? ALT_RING_COLORS[altColorIndex % ALT_RING_COLORS.length]
      : '';

  const ringClass =
    playerColorIndex !== undefined
      ? playerRingClass
      : altRingClass
        ? altRingClass
        : highlighted && !selected
          ? 'ring-2 ring-[#E6A735]'
          : '';

  const Tag = onClick ? 'button' : 'div';

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={onClick ? disabled : undefined}
      title={title}
      aria-pressed={onClick ? selected : undefined}
      className={`relative select-none inline-flex items-center justify-center font-black tracking-tight text-[#0D1512] border ${SIZE_CLASSES[size]} ${surfaceClass} ${interactiveClass} ${ringClass} ${className}`}
    >
      <span className="leading-none -mt-0.5">{tile.letter}</span>
      <span
        className={`absolute font-mono tabular-nums font-bold text-[#5C5548] leading-none ${PIP_CLASSES[size]}`}
      >
        {tile.points}
      </span>

      {claimedMark && (
        <span
          title="Claimed from discard"
          className="absolute top-0.5 left-1 text-[9px] font-bold text-[#B45309] leading-none"
        >
          ★
        </span>
      )}

      {playerColorIndex !== undefined && (
        <span
          className={`absolute top-1 left-1 w-2 h-2 rounded-full ${getSeatColor(playerColorIndex).swatchClass}`}
          aria-hidden="true"
        />
      )}

      {altColorIndex !== undefined && (
        <span
          className={`absolute top-1 left-1 w-2.5 h-2.5 rounded-full ${ALT_DOT_COLORS[altColorIndex % ALT_DOT_COLORS.length]}`}
          aria-hidden="true"
        />
      )}
    </Tag>
  );
}

export function MissingTileHint({ letter, remaining }: { letter: string; remaining?: number }) {
  return (
    <div
      title={
        remaining !== undefined
          ? `Missing letter hint: ${letter} — ${remaining} left unseen (hidden from opponents)`
          : `Missing letter hint: ${letter} (hidden from opponents)`
      }
      aria-label={`Missing letter ${letter}${remaining !== undefined ? `, ${remaining} left` : ''}`}
      className="relative select-none shrink-0 inline-flex items-center justify-center w-10 h-[54px] sm:w-[54px] sm:h-[68px] rounded-[8px] sm:rounded-[9px] border-2 border-dashed border-amber-400/75 bg-amber-950/45 text-amber-200/95 font-black text-2xl sm:text-[30px]"
    >
      <span className="leading-none -mt-1.5">{letter}</span>
      <span
        className={`absolute bottom-0.5 text-[9px] sm:text-[10px] font-mono tabular-nums font-bold tracking-tight leading-none ${
          remaining === 0
            ? 'text-neutral-400'
            : remaining === 1
              ? 'text-[#E6A735]'
              : 'text-amber-200/90'
        }`}
      >
        {remaining !== undefined ? `${remaining} left` : 'need'}
      </span>
    </div>
  );
}

export function TileBack({ size = 'xs' }: { size?: 'xs' | 'sm' }) {
  const dim = size === 'xs' ? 'w-3.5 h-5 rounded-[3px]' : 'w-5 h-7 rounded-[4px]';
  return (
    <div
      className={`${dim} mahjong-tile-back border border-emerald-300/20 inline-block shrink-0`}
      aria-hidden="true"
    />
  );
}
