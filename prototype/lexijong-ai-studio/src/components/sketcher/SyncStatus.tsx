import { useState } from 'react';
import { Cloud } from 'lucide-react';
import { hasLocalBackup, initSync, pullRemote, pushNow, restoreLocalBackup, setPasscode, useSyncState } from './githubSync.ts';

/** Small button (bottom-left) that shows whether saves are kept in GitHub, with the choices when something needs deciding. */
export function SyncStatus() {
  const st = useSyncState();
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState('');
  if (st.kind === 'off') return null;
  const label =
    st.kind === 'checking' ? 'Saves: checking...' : st.kind === 'needs-passcode' ? 'Saves: passcode needed' : st.kind === 'conflict' ? 'Saves: choose a copy' : st.error ? 'Saves: GitHub error' : st.busy ? 'Saves: uploading...' : 'Saves: in GitHub';
  const attention = st.kind === 'needs-passcode' || st.kind === 'conflict' || (st.kind === 'ok' && st.error);
  const btn = 'px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-white/30 text-xs';
  return (
    <div className="sync-fab fixed bottom-2 left-2 z-[60] text-[#F5F0E1]">
      {(open || attention) && (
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
          {hasLocalBackup() && (st.kind === 'ok' || st.kind === 'conflict') && (
            <div className="flex flex-wrap items-center gap-1.5 text-[#E9C98F]">
              <span>The browser copy that GitHub's replaced is still stored here.</span>
              <button type="button" className={btn} onClick={() => restoreLocalBackup()}>Restore previous browser copy</button>
            </div>
          )}
          {st.kind === 'ok' && (
            <>
              <div>{st.error ? `Problem: ${st.error}` : st.savedAt ? `Saved to GitHub ${new Date(st.savedAt).toLocaleString()}` : 'Nothing saved to GitHub yet.'}</div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={btn} onClick={() => void pushNow()}>Save now</button>
                <button type="button" className={btn} onClick={() => void initSync()}>Check GitHub</button>
              </div>
            </>
          )}
        </div>
      )}
      {/* The status text only shows when something needs attention or is happening; "in GitHub" is no longer displayed. */}
      {(attention || st.kind === 'checking' || (st.kind === 'ok' && st.busy)) && (
        <button type="button" onClick={() => setOpen((o) => !o)} title="Saves in GitHub" className={`inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/40 hover:bg-black/60 text-[10px] font-semibold tracking-wide backdrop-blur-sm ${attention ? 'text-[#C48A3F]' : 'text-[#F5F0E1]/80'}`}>
          <Cloud className="w-3 h-3" /> {label}
        </button>
      )}
    </div>
  );
}
