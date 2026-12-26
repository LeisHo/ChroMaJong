import { useEffect, useRef, useState } from 'react';
import { loadDevPanel, useDevValues } from '../devpanel/devSettings.ts';

/** The panel's own controls are what these buttons drive; the panel is not loaded until needed, so load it (closed) first. */
async function panelEl(id: string): Promise<HTMLElement | null> {
  let el = document.getElementById(id);
  if (!el) {
    try { await loadDevPanel(false); } catch { return null; }
    for (let i = 0; i < 50 && !(el = document.getElementById(id)); i++) await new Promise((r) => setTimeout(r, 100));
    // The panel's own restore of the saved settings must be done before a click lands, or it would undo it.
    const st = () => (window as unknown as { chromaSettingsStatus?: { load: string } }).chromaSettingsStatus?.load;
    for (let i = 0; i < 80 && st() !== 'ok' && st() !== 'failed'; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    // This click is the user's own act, like the first click on the page that the panel's "edit modes start OFF" guard waits for.
    (window as unknown as { chromaModesUnlocked?: boolean }).chromaModesUnlocked = true;
  }
  return el;
}
import { redo, undo, useHistory } from '../devpanel/undoHistory.ts';
import { setGuide, useGuides } from '../devpanel/panelGuides.ts';
import { AnnotationButton } from './DevAnnotations.tsx';

/**
 * Dev-mode shortcuts on every page, at the bottom left (right of the Set sketcher button on the startup page): panel sizing mode, text family edit mode and
 * Copy game state. They drive the same controls as the dev panel (clicking its own checkbox / button), so both stay in step.
 */
const POS_KEY = 'chromajong.devtoolbar'; // synced to GitHub with the other chromajong.* saves
type Pos = { x: number; y: number };
const UI_KEY = 'chromajong.devtoolbar.ui'; // width and collapsed state, kept like the position
type Ui = { w: number | null; c: boolean };
const readUi = (): Ui => {
  try {
    const p = JSON.parse(localStorage.getItem(UI_KEY) ?? 'null');
    return { w: p && Number.isFinite(p.w) ? p.w : null, c: !!(p && p.c) };
  } catch {
    return { w: null, c: false };
  }
};
const MIN_W = 150;
const readPos = (): Pos | null => {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null');
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
  } catch {
    return null;
  }
};

export function DevQuickButtons() {
  const dev = useDevValues();
  const [textOn, setTextOn] = useState(false);
  const [msg, setMsg] = useState('');
  // Page-dependent bits, read from the page: the Set sketcher button (startup page only) and the in-game copy button.
  const [inGame, setInGame] = useState(false);
  const isDev = typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
  // The buttons live in one panel that can be dragged anywhere (grab its title bar); where it sits is remembered and saved with the other saves.
  const [pos, setPos] = useState<Pos | null>(readPos);
  const [ui, setUi] = useState<Ui>(readUi);
  const saveUi = (u: Ui) => {
    setUi(u);
    try {
      localStorage.setItem(UI_KEY, JSON.stringify(u));
    } catch {
      /* ignore */
    }
  };
  const boxRef = useRef<HTMLDivElement>(null);
  const clampPos = (q: Pos): Pos => {
    const el = boxRef.current;
    const w = el?.offsetWidth ?? 300;
    const h = el?.offsetHeight ?? 60;
    return { x: Math.max(0, Math.min(window.innerWidth - Math.min(w, window.innerWidth), q.x)), y: Math.max(0, Math.min(window.innerHeight - 30, Math.min(window.innerHeight - h, q.y))) };
  };
  useEffect(() => {
    // A position saved in another browser shows up here when the saves are loaded.
    const onStore = () => {
      setPos(readPos());
      setUi(readUi());
    };
    const onResize = () => {
      setPos((q) => (q ? clampPos(q) : q));
      setUi((u) => (u.w && u.w > window.innerWidth - 8 ? { ...u, w: Math.max(MIN_W, window.innerWidth - 8) } : u));
    };
    window.addEventListener('storage', onStore);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('storage', onStore);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const startMove = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    let last: Pos = { x: r.left, y: r.top };
    const move = (ev: PointerEvent) => {
      last = clampPos({ x: ev.clientX - dx, y: ev.clientY - dy });
      setPos(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(last));
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Drag the right edge for the width; buttons wrap to fit. It never goes past the window edges.
  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let w = r.width;
    const move = (ev: PointerEvent) => {
      w = Math.round(Math.max(MIN_W, Math.min(window.innerWidth - r.left - 4, ev.clientX - r.left)));
      setUi((u) => ({ ...u, w }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      saveUi({ w, c: readUi().c });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  useEffect(() => {
    if (!isDev) return;
    const read = () => {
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

  const guides = useGuides();
  const hist = useHistory();
  if (!isDev) return null;
  const panelOn = dev.chkUiPanelEdit === true;
  const btn = (on: boolean) =>
    `px-3 py-2 rounded-full text-xs font-semibold shadow-lg border ${on ? 'bg-[#C82828] text-[#F5F0E1] border-[#F5F0E1]' : 'bg-[#F5F0E1] text-[#1C1C1C] border-[#F5F0E1] hover:bg-[#FFFFFF]'}`;
  const snapRaw = Number(dev.sliderUiPanelSnap);
  const snap = Number.isFinite(snapRaw) ? snapRaw : 10;
  // Drives the dev panel's own "Panel grid snap" slider, so the value is live, in step with the panel and saved by its Save.
  const setSlider = async (id: string, raw: string, max: number) => {
    const el = (await panelEl(id)) as HTMLInputElement | null;
    const n = Math.max(0, Math.min(max, Math.round(Number(raw) || 0)));
    if (!el) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, String(n));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const setSnap = (raw: string) => setSlider('sliderUiPanelSnap', raw, 100);
  const gapRaw = Number(dev.sliderUiPanelGap);
  const gap = Number.isFinite(gapRaw) ? gapRaw : 20;
  const edgeRaw = Number(dev.sliderUiPanelEdge);
  const edge = Number.isFinite(edgeRaw) ? edgeRaw : 16;
  const click = (id: string) => void panelEl(id).then((el) => el?.click());
  return (
    <div
      ref={boxRef}
      data-no-apptext
      className="fixed z-[70] rounded-2xl bg-[#1C1C1C]/90 border border-[#F5F0E1]/40 shadow-2xl backdrop-blur-sm max-w-[calc(100vw-1rem)]"
      style={{ ...(pos ? { left: pos.x, top: pos.y } : { bottom: '1rem', left: '1rem' }), width: ui.w ?? undefined, ...(ui.w ? {} : { maxWidth: 'min(30rem, calc(100vw - 1rem))' }) }}
    >
      <div onPointerDown={startMove} className="cursor-move select-none touch-none overflow-hidden px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#F5F0E1]/80 border-b border-[#F5F0E1]/20" title="Drag to move this panel">
        <span>⠿ Dev tools</span>
        <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => saveUi({ ...ui, c: !ui.c })} className="float-right -mt-0.5 px-1.5 rounded bg-[#F5F0E1]/20 hover:bg-[#F5F0E1]/40 text-[#F5F0E1] text-xs leading-4" title={ui.c ? 'Show the dev tools' : 'Collapse the dev tools'}>
          {ui.c ? '▢' : '▁'}
        </button>
      </div>
      {!ui.c && <div className="flex flex-wrap items-center gap-2 p-2">
      <button type="button" className={btn(panelOn)} onClick={() => click('chkUiPanelEdit')} title="Panel sizing mode: drag, resize, add and delete panels on the startup page">
        Panel sizing: {panelOn ? 'ON' : 'OFF'}
      </button>
      <span className="inline-flex gap-1">
        <button type="button" disabled={!hist.undo} className={`${btn(false)} ${hist.undo ? '' : 'opacity-40 cursor-not-allowed'}`} onClick={() => undo()} title="Undo the last edit of panels, boxes and texts (Ctrl+Z)">
          Undo
        </button>
        <button type="button" disabled={!hist.redo} className={`${btn(false)} ${hist.redo ? '' : 'opacity-40 cursor-not-allowed'}`} onClick={() => redo()} title="Redo (Ctrl+Shift+Z or Ctrl+Y)">
          Redo
        </button>
      </span>
      {panelOn && (
        <>
          <button type="button" className={btn(false)} onClick={() => window.dispatchEvent(new Event('chroma:add-panel'))} title="Add a new panel (title and body you can type into)">
            + Add panel
          </button>
          <span className="text-[10px] text-[#BCD6C6] max-w-[11rem] leading-tight">Delete: the X on a panel's top bar (added panels)</span>
          <button type="button" className={btn(false)} onClick={() => window.dispatchEvent(new Event('chroma:reset-panels'))} title="Back to the original grid">
            Reset layout
          </button>
          <label className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F0E1] text-[#1C1C1C] border border-[#F5F0E1] px-3 py-1.5 text-xs font-semibold shadow-lg" title="Grid size panels snap to while you drag or resize (px, 0 = no grid). Saved with the dev panel Save.">
            Snap grid
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={Number.isFinite(snap) ? snap : 10}
              onChange={(e) => setSnap(e.target.value)}
              className="w-14 rounded-md border border-[#1C1C1C]/40 bg-white px-1.5 py-0.5 text-xs font-mono text-[#1C1C1C]"
            />
            px
          </label>
          <button type="button" className={btn(guides.grid)} onClick={() => setGuide('grid', !guides.grid)} title="Show the snap grid behind the panels (only while sizing panels)">
            Grid: {guides.grid ? 'ON' : 'OFF'}
          </button>
          <button type="button" className={btn(guides.gaps)} onClick={() => setGuide('gaps', !guides.gaps)} title="Show the lines that mark the gap around every panel (only while sizing panels)">
            Gaps: {guides.gaps ? 'ON' : 'OFF'}
          </button>
          <label className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F0E1] text-[#1C1C1C] border border-[#F5F0E1] px-3 py-1.5 text-xs font-semibold shadow-lg" title="Space between panels (px), sideways and up and down. Panels can never be closer than this. Saved with the dev panel Save.">
            Panel spacing
            <input
              type="number"
              min={0}
              max={80}
              step={1}
              value={gap}
              onChange={(e) => setSlider('sliderUiPanelGap', e.target.value, 80)}
              className="w-14 rounded-md border border-[#1C1C1C]/40 bg-white px-1.5 py-0.5 text-xs font-mono text-[#1C1C1C]"
            />
            px
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F0E1] text-[#1C1C1C] border border-[#F5F0E1] px-3 py-1.5 text-xs font-semibold shadow-lg" title="Space between the browser sides and the panels (px); the header text does not move">
            Edge padding
            <input
              type="number"
              min={0}
              max={80}
              step={1}
              value={edge}
              onChange={(e) => setSlider('sliderUiPanelEdge', e.target.value, 80)}
              className="w-14 rounded-md border border-[#1C1C1C]/40 bg-white px-1.5 py-0.5 text-xs font-mono text-[#1C1C1C]"
            />
            px
          </label>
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
      </div>}
      <div onPointerDown={startResize} className="absolute top-0 -right-1 bottom-0 w-2 cursor-ew-resize hover:bg-[#F5F0E1]/40 rounded touch-none" title="Drag to change the width" />
    </div>
  );
}
