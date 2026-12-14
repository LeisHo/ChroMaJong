export interface SeatColorTheme {
  name: string;
  swatchClass: string;
  tileRingClass: string;
  badgeTextClass: string;
}

export const SEAT_COLORS: SeatColorTheme[] = [
  {
    name: 'Amber',
    swatchClass: 'bg-amber-400',
    tileRingClass: 'ring-2 ring-amber-400 border-amber-400',
    badgeTextClass: 'text-amber-300',
  },
  {
    name: 'Sky',
    swatchClass: 'bg-sky-400',
    tileRingClass: 'ring-2 ring-sky-400 border-sky-400',
    badgeTextClass: 'text-sky-300',
  },
  {
    name: 'Rose',
    swatchClass: 'bg-rose-400',
    tileRingClass: 'ring-2 ring-rose-400 border-rose-400',
    badgeTextClass: 'text-rose-300',
  },
  {
    name: 'Emerald',
    swatchClass: 'bg-emerald-400',
    tileRingClass: 'ring-2 ring-emerald-400 border-emerald-400',
    badgeTextClass: 'text-emerald-300',
  },
  {
    name: 'Violet',
    swatchClass: 'bg-violet-400',
    tileRingClass: 'ring-2 ring-violet-400 border-violet-400',
    badgeTextClass: 'text-violet-300',
  },
  {
    name: 'Orange',
    swatchClass: 'bg-orange-400',
    tileRingClass: 'ring-2 ring-orange-400 border-orange-400',
    badgeTextClass: 'text-orange-300',
  },
];

export function getSeatColor(seatIndex: number): SeatColorTheme {
  return SEAT_COLORS[Math.abs(seatIndex) % SEAT_COLORS.length];
}
