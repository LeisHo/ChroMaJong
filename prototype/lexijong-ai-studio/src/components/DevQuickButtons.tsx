import { useEffect, useState } from 'react';
import { useDevValues } from '../devpanel/devSettings.ts';
import { AnnotationButton } from './DevAnnotations.tsx';

/**
 * Dev-mode shortcuts on every page, at the bottom left (right of the Set sketcher button on the startup page): panel sizing mode, text family edit mode and
 * Copy game state. They drive the same controls as the dev panel (clicking its own checkbox / button), so both stay in step.
 */
export function DevQuickButtons() {
  const dev = useDevValues();
  const [textOn, setTextOn] = useState(false);
  const [msg, setMsg] = useState('');
  // Page-dependent bits, read from the page: the Set sketcher button (startup page only) and the in-game copy button.
  const [fab, setFab] = useState(false);
  const [inGame, setInGame] = useState(false);
  const isDev = typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');

  useEffect(() => {
    if (!isDev) return;
    const read = () => {
      setFab(!!document.querySelector('[data-sketcher-fab]'));
      setInGame(!!document.querySelector('[data-copy-state-btn]'));
      setTextOn(/ON\s*$/i.test(document.getElementById('btnUiTextFamilyEditor')?.textContent ?? ''));
    };
    read();
    const t = window.setInterval(read, 400);
    const onCopied = (e: Event) => {
      setMsg(String((e as CustomEvent).detail ?? ''));
      window.setTimeout(() => setMsg(''), 2500);
    };
    window.addEventListener('chroma:state-copied', onCopied);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('chroma:state-copied', onCopied);
    };
  }, [isDev]);

  if (!isDev) return null;
  const panelOn = dev.chkUiPanelEdit === true;
  const btn = (on: boolean) =>
    `px-3 py-2 rounded-full text-xs font-semibold shadow-lg border ${on ? 'bg-[#C82828] text-[#F5F0E1] border-[#F5F0E1]' : 'bg-[#F5F0E1] text-[#1C1C1C] border-[#F5F0E1] hover:bg-[#FFFFFF]'}`;
  const click = (id: string) => (document.getElementById(id) as HTMLElement | null)?.click();
  return (
    <div data-no-apptext className="fixed bottom-4 z-40 flex items-center gap-2" style={{ left: fab ? '9.5rem' : '1rem' }}>
      <button type="button" className={btn(panelOn)} onClick={() => click('chkUiPanelEdit')} title="Panel sizing mode: drag, resize, add and delete panels on the startup page">
        Panel sizing: {panelOn ? 'ON' : 'OFF'}
      </button>
      {panelOn && (
        <>
          <button type="button" className={btn(false)} onClick={() => window.dispatchEvent(new Event('chroma:add-panel'))} title="Add a new panel (title and body you can type into)">
            + Add panel
          </button>
          <span className="text-[10px] text-[#BCD6C6] max-w-[11rem] leading-tight">Delete: the X on a panel's top bar (added panels)</span>
          <button type="button" className={btn(false)} onClick={() => window.dispatchEvent(new Event('chroma:reset-panels'))} title="Back to the original grid">
            Reset layout
          </button>
        </>
      )}
      <button type="button" className={btn(textOn)} onClick={() => click('btnUiTextFamilyEditor')} title="Click any text to see and change its text family (Esc to stop)">
        Text family: {textOn ? 'ON' : 'OFF'}
      </button>
      <AnnotationButton btn={btn} />
      <button
        type="button"
        disabled={!inGame}
        className={`${btn(false)} ${inGame ? '' : 'opacity-40 cursor-not-allowed'}`}
        onClick={() => (document.querySelector('[data-copy-state-btn]') as HTMLElement | null)?.click()}
        title={inGame ? 'Copy the current game state for a bug report' : 'Available while a game is running'}
      >
        {msg || 'Copy game state'}
      </button>
    </div>
  );
}
