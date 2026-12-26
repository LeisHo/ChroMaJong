import { useState } from 'react';

/** "3D table" on the startup page: games against the AI players open on the 3D table. Remembered, off until it is switched on. */
const KEY = 'chromajong.table3dGame';
export function table3dOn(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}
export function useTable3dOn(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(table3dOn);
  return [on, (v) => {
    setOn(v);
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* storage full: counts until the page is closed */ }
  }];
}
/** The table has four sides, so it is for four players. */
export const TABLE3D_PLAYERS = 4;
