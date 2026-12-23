import { useMemo } from 'react';
import { PROPS } from '../../shared/deckConfig.ts';
import { readIdentitySettings, setIdentitySettingsProvider, standardValues, type IdentitySettings } from '../../shared/identity.ts';
import { getDevValues, useDevValues } from './devSettings.ts';

/** The identity settings from the dev panel right now (live: read again on every call). */
export function getIdentitySettings(): IdentitySettings {
  return readIdentitySettings(getDevValues());
}
/** Same, for components: re-renders when a dev panel value changes. */
export function useIdentitySettings(): IdentitySettings {
  const vals = useDevValues();
  return useMemo(() => readIdentitySettings(vals), [vals]);
}

// The bots (shared/mauveEngine.ts) read the same live settings.
setIdentitySettingsProvider(getIdentitySettings);
// The dev panel's die readout asks how many values each property has in the active deck.
if (typeof window !== 'undefined') (window as unknown as { chromaIdentityInfo: () => Record<string, number> }).chromaIdentityInfo = () => Object.fromEntries(PROPS.map((p) => [p, standardValues(p).length]));
