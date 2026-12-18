import { useSyncExternalStore } from 'react';
import { useDevValues } from './devSettings.ts';

/** Personal play aids (this browser only). Toggled in Game Setup, the dev panel's Game Setup > Display, or on the table. */
export interface HelperFlags {
  /** Own hand: can it still reach the minimum, and what is needed when close. */
  handCheck: boolean;
  /** Label my sets with their set type. */
  setLabels: boolean;
  /** Label opponents' exposed sets with their set type. */
  oppSetLabels: boolean;
  /** Show what each opponent is waiting for. */
  oppWaits: boolean;
}
export const HELPER_KEYS: Array<{ key: keyof HelperFlags; dev: string; label: string }> = [
  { key: 'handCheck', dev: 'HandCheck', label: 'Hand check' },
  { key: 'setLabels', dev: 'SetLabels', label: 'Label my sets' },
  { key: 'oppSetLabels', dev: 'OppSetLabels', label: 'Label opponents\u2019 sets' },
  { key: 'oppWaits', dev: 'OppWaits', label: 'Opponent waits' },
];

const LS = 'chromajong.helpers.v1';
let local: Partial<HelperFlags> = (() => {
  try {
    return JSON.parse(localStorage.getItem(LS) ?? '{}') ?? {};
  } catch {
    return {};
  }
})();
const subs = new Set<() => void>();

export function setHelperFlag(key: keyof HelperFlags, v: boolean): void {
  local = { ...local, [key]: v };
  try {
    localStorage.setItem(LS, JSON.stringify(local));
  } catch {
    /* ignore */
  }
  snapshot = null;
  subs.forEach((f) => f());
}

let snapshot: Partial<HelperFlags> | null = null;
function getLocal() {
  return (snapshot ??= { ...local });
}

/** Own choice wins; otherwise the dev panel default; otherwise off. */
export function useHelperFlags(): HelperFlags {
  const dev = useDevValues();
  const l = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getLocal,
    getLocal
  );
  const out = {} as HelperFlags;
  // The dev panel's master Hints switch off disables every helper.
  const master = dev.chkGsHints !== false;
  for (const { key, dev: d } of HELPER_KEYS) out[key] = master && (l[key] ?? dev['chkGs' + d] === true);
  return out;
}
