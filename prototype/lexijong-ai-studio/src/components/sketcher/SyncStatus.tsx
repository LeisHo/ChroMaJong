import { useState } from 'react';
import { hasLocalBackup, pullRemote, pushNow, restoreLocalBackup, setPasscode, useSyncState } from './githubSync.ts';

/** Small button (bottom-left) that shows whether saves are kept in GitHub, with the choices when something needs deciding. */
export function SyncStatus() {
  const st = useSyncState();
  const [pass, setPass] = useState('');
  if (st.kind === 'off') return null;
  // No status chip or text any more. The box only appears when saves cannot go on without a choice from the player.
  const attention = st.kind === 'needs-passcode' || st.kind === 'conflict';
  const btn = 'px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-white/30 text-xs';
  return (
    <div className="sync-fab fixed bottom-2 left-2 z-[60] text-[#F5F0E1]">
      {attention && (
        <div className="mb-1 w-72 rounded-xl bg-[#0C2A1D] border border-white/15 p-3 text-xs space-y-2 shadow-2xl">
          {st.kind === 'needs-passcode' && (
            <>
              <div>Enter the saves passcode.</div>
              <div className="flex gap-1.5">
                <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} aria-label="Saves passcode" className="flex-1 bg-[#12392A] border border-white/15 rounded px-2 py-1" />
                <button type="button" className={btn} onClick={() => setPasscode(pass)}>OK</button>
              </div>
            </>
          )}
          {st.kind === 'conflict' && (
            <>
              <div>GitHub and this browser both have saves. Keep which?</div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={btn} onClick={() => pullRemote(st.remote)}>GitHub's copy (replaces this browser's)</button>
                <button type="button" className={btn} onClick={() => void pushNow()}>This browser's copy (replaces GitHub's)</button>
              </div>
            </>
          )}
          {hasLocalBackup() && st.kind === 'conflict' && (
            <div className="flex flex-wrap items-center gap-1.5 text-[#E9C98F]">
              <span>The browser copy that GitHub's replaced is still stored here.</span>
              <button type="button" className={btn} onClick={() => restoreLocalBackup()}>Restore previous browser copy</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
