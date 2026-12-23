import type { LucideIcon } from 'lucide-react';
import { Plus } from 'lucide-react';

/** A square button with only an icon. `name` is what it is called (also for screen readers), `tip` the sentence shown with it when the mouse rests on it. */
export function PadButton({ icon: Icon, name, tip, keys, onClick, on, disabled, plus, red, small, autoFocus }: {
  icon: LucideIcon | '1:1';
  name: string;
  tip?: string;
  keys?: string;
  onClick: () => void;
  /** Pressed or not, for buttons that stay on. */
  on?: boolean;
  disabled?: boolean;
  /** A small plus in the corner: the button makes a new one. */
  plus?: boolean;
  red?: boolean;
  small?: boolean;
  autoFocus?: boolean;
}) {
  const look = on ? 'border-[#F4B942] bg-[#F4B942] text-[#1C1C1C]' : `border-white/15 bg-white/5 hover:bg-white/15 ${red ? 'text-[#FF9A8A]' : ''}`;
  const size = small ? 'w-4 h-4' : 'w-[17px] h-[17px]';
  return (
    <button type="button" autoFocus={autoFocus} aria-label={name} aria-pressed={on} disabled={disabled} title={`${name}${keys ? ` (${keys})` : ''}${tip ? `\n${tip}` : ''}`} onClick={onClick} className={`relative inline-flex shrink-0 items-center justify-center rounded-lg border ${small ? 'w-6 h-6' : 'w-8 h-8'} ${look} disabled:opacity-35 disabled:hover:bg-white/5`}>
      {Icon === '1:1' ? <span aria-hidden className="text-[11px] font-bold leading-none">1:1</span> : <Icon aria-hidden className={size} />}
      {plus && <Plus aria-hidden strokeWidth={4} className="absolute right-0.5 top-0.5 w-2.5 h-2.5 text-[#F4B942]" />}
    </button>
  );
}
