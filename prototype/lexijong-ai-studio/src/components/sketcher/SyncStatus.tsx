import { useState } from 'react';
import { hasLocalBackup, loadLatestFromGitHub, pullRemote, pushNow, restoreLocalBackup, setPasscode, useSyncState } from './githubSync.ts';

/** Small button (bottom-left) that shows whether saves are kept in GitHub, with the choices when something needs deciding. */
export function SyncStatus() {
  const st = useSyncState();
  const [pass, setPass] = useState('');
  const [loadErr, setLoadErr] = useState('');
  if (st.kind === 'off') return null;
  // No status chip or text any more. The box only appears when saves cannot go on without a choice from the player.
  const attention = st.kind === 'needs-passcode' || st.kind === 'conflict';
  // A save that did not reach GitHub is always shown (nothing else on this box appears while saves work).
  const failed = st.kind === 'ok' && st.fail === true;
  const btn = 'px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-white/30 text-xs';
  return (
    <div className="sync-fab fixed bottom-2 left-2 z-[60] text-[#F5F0E1]">
      {failed && st.kind === 'ok' && (
        <div role="alert" className="mb-1 w-72 rounded-xl bg-[#3A1414] border border-[#E57373]/60 p-3 text-xs space-y-2 shadow-2xl">
          <div className="font-semibold text-[#FFB4B4]">Not saved to GitHub</div>
          <div>{(st.error ?? '').startsWith('This browser has no room') ? `${st.error} Closing this page now would lose that change.` : `${st.error}. Your work is kept in this browser; closing it does not lose anything, but other devices will not see it until a save works.`}</div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={btn} onClick={() => void pushNow()}>Try again</button>
            <button
              type="button"
              className={btn}
              onClick={async () => {
                if (!window.confirm("Load the latest copy from GitHub?\n\nEverything saved only in this browser (changes GitHub does not have yet) will be replaced. This browser's current copy is kept once as a backup, but only until the next time this happens. Calculated results are not in that backup, so any that only this browser has may be lost.")) return;
                setLoadErr((await loadLatestFromGitHub()) ?? '');
              }}
            >
              Load latest GitHub
            </button>
          </div>
          {loadErr && <div className="text-[#FFB4B4]">Could not load: {loadErr}</div>}
          {hasLocalBackup() && (
            <button type="button" className={btn} onClick={() => restoreLocalBackup()}>Restore previous browser copy</button>
          )}
        </div>
      )}
      {st.kind === 'ok' && st.note && !failed && (
        <div role="status" className="mb-1 w-72 rounded-xl bg-[#3A2E14] border border-[#E5C073]/60 p-3 text-xs shadow-2xl">{st.note}</div>
      )}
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
