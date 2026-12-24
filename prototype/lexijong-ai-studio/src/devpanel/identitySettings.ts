import { useMemo, useSyncExternalStore } from 'react';
import { PROPS } from '../../shared/deckConfig.ts';
import { readIdentitySettings, setIdentitySettingsProvider, standardValues, type IdentitySettings } from '../../shared/identity.ts';
import { getDevValues, useDevValues } from './devSettings.ts';

/**
 * A game with an identity rule of its own (the 3D table page's identity dice) lays it over the dev panel's settings while it runs, and takes it off
 * at the end. The dev panel's values themselves never change, so the main game and its saves don't notice.
 */
let over: Partial<IdentitySettings> | null = null;
const listeners = new Set<() => void>();
export function overrideIdentity(v: Partial<IdentitySettings> | null): void {
  over = v;
  listeners.forEach((f) => f());
}
/** The identity settings from the dev panel right now (live: read again on every call). */
export function getIdentitySettings(): IdentitySettings {
  const s = readIdentitySettings(getDevValues());
  return over ? { ...s, ...over } : s;
}
/** Same, for components: re-renders when a dev panel value changes. */
export function useIdentitySettings(): IdentitySettings {
  const vals = useDevValues();
  const mine = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => over);
  return useMemo(() => (mine ? { ...readIdentitySettings(vals), ...mine } : readIdentitySettings(vals)), [vals, mine]);
}

// The bots (shared/mauveEngine.ts) read the same live settings.
setIdentitySettingsProvider(getIdentitySettings);
// The dev panel's die readout asks how many values each property has in the active deck.
if (typeof window !== 'undefined') (window as unknown as { chromaIdentityInfo: () => Record<string, number> }).chromaIdentityInfo = () => Object.fromEntries(PROPS.map((p) => [p, standardValues(p).length]));
