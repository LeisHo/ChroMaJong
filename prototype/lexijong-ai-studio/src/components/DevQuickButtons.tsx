import { useEffect, useState } from 'react';
import { useDevValues } from '../devpanel/devSettings.ts';

/**
 * Dev-mode shortcuts at the bottom left, right of the Set sketcher button: panel sizing mode, text family edit mode and
 * Copy game state. They drive the same controls as the dev panel (clicking its own checkbox / button), so both stay in step.
 */
export function DevQuickButtons({ left, inGame }: { left: string; inGame: boolean }) {
  const dev = useDevValues();
  const [textOn, setTextOn] = useState(false);
  const [msg, setMsg] = useState('');
  const isDev = typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');

  useEffect(() => {
    if (!isDev) return;
    const read = () => setTextOn(/ON\s*$/i.test(document.getElementById('btnUiTextFamilyEditor')?.textContent ?? ''));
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
    `px-3 py-2 rounded-full text-xs font-semibold shadow-lg border ${on ? 'bg-[#C48A3F] text-[#17211E] border-[#C48A3F]' : 'bg-[#0C2A1D] text-[#F5F0E1] border-white/25 hover:border-white/50'}`;
  const click = (id: string) => (document.getElementById(id) as HTMLElement | null)?.click();
  return (
    <div data-no-apptext className="fixed bottom-4 z-40 flex items-center gap-2" style={{ left }}>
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
