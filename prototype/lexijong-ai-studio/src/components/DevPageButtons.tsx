import { useEffect, useState } from 'react';
import { devPanelLoaded, loadDevPanel } from '../devpanel/devSettings.ts';

/**
 * Dev mode only: "Set sketcher", "Hand visualizer", "Sketchpad", "3D table" and "Save" buttons on every page, left of the DEV button (same look and size).
 * The button of the page being shown becomes "Main page", so a page never offers a button to itself.
 * Pages are the hash of the address (#sketcher, #visualizer, #sketchpad, #table3d); the game state lives in App, so switching pages loses nothing.
 */
type Page = 'sketcher' | 'viz' | 'pad' | 'table3d' | 'main';
const page = (): Page => (window.location.hash === '#sketcher' ? 'sketcher' : window.location.hash === '#visualizer' ? 'viz' : window.location.hash === '#sketchpad' ? 'pad' : window.location.hash === '#table3d' ? 'table3d' : 'main');
export const goPage = (p: Page) => {
  if (p === 'main') {
    history.pushState('', document.title, window.location.pathname + window.location.search);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else window.location.hash = p === 'sketcher' ? 'sketcher' : p === 'pad' ? 'sketchpad' : p === 'table3d' ? 'table3d' : 'visualizer';
};

/** What public/devpanel/dev-panel.js reports about loading and saving its settings. */
interface SettingsStatus { load: 'loading' | 'ok' | 'failed'; save?: 'saving' | 'saved' | 'failed'; reason?: string }
type DevWindow = Window & { chromaSettingsStatus?: SettingsStatus; saveDevPanelSettings?: () => void };
const LOCAL_SETTINGS = 'chromajong.devpanel.v1';

/** The dev panel's own Save, without opening the panel. It says "saved" only once GitHub has confirmed it. */
function SaveButton({ style }: { style: React.CSSProperties }) {
  const [st, setSt] = useState<SettingsStatus>(() => (window as DevWindow).chromaSettingsStatus ?? { load: 'loading' });
  const [starting, setStarting] = useState(false);
  const loaded = devPanelLoaded() || starting;
  useEffect(() => {
    let back: number | undefined;
    const on = (e: Event) => {
      const s = (window as DevWindow).chromaSettingsStatus;
      if (!s) return;
      setSt({ ...s });
      if ((e as CustomEvent<{ what: string }>).detail.what !== 'save') return;
      window.clearTimeout(back);
      if (s.save === 'saved') back = window.setTimeout(() => setSt((x) => ({ ...x, save: undefined })), s.reason ? 9000 : 2500);
      else if (s.save === 'saving') back = window.setTimeout(() => setSt((x) => ({ ...x, save: 'failed', reason: 'no answer from GitHub yet' })), 45000);
    };
    window.addEventListener('chroma-settings-status', on);
    return () => { window.removeEventListener('chroma-settings-status', on); window.clearTimeout(back); };
  }, []);
  // Until the saved settings are in, the panel holds its defaults: saving then would overwrite the real ones.
  const unread = loaded && st.load === 'failed' && !localStorage.getItem(LOCAL_SETTINGS);
  const wait = (loaded && st.load === 'loading') || st.save === 'saving';
  const off = wait || unread;
  const failed = st.save === 'failed';
  // The panel is not loaded until needed: Save loads it closed, waits until the saved settings are in, then saves them.
  const save = async () => {
    if (!devPanelLoaded()) {
      setStarting(true);
      try { await loadDevPanel(false); } catch { setSt({ load: 'failed', save: 'failed', reason: 'the dev panel could not be loaded' }); setStarting(false); return; }
      for (let i = 0; i < 300 && (window as DevWindow).chromaSettingsStatus?.load !== 'ok' && (window as DevWindow).chromaSettingsStatus?.load !== 'failed'; i++) await new Promise((r) => setTimeout(r, 100));
      const ls = (window as DevWindow).chromaSettingsStatus;
      if (ls?.load !== 'ok' && !(ls?.load === 'failed' && localStorage.getItem(LOCAL_SETTINGS))) { setSt({ load: 'failed', save: 'failed', reason: 'the saved settings could not be loaded first, so nothing was saved' }); return; }
    }
    (window as DevWindow).saveDevPanelSettings?.();
  };
  const title = !loaded ? 'Save the dev panel settings to GitHub (loads the panel, closed, first)' : st.load === 'loading' ? 'Loading the saved settings first' : unread ? 'The saved settings could not be loaded from GitHub, so saving could overwrite them. Reload the page.' : failed ? 'Not saved to GitHub. Click to try again.' : 'Save the dev panel settings to GitHub';
  return (
    <button type="button" data-no-apptext disabled={off} title={title} aria-live="polite" onClick={() => void save()}
      style={{ ...style, ...(failed ? { background: '#d63b3b', color: '#fff' } : st.save === 'saved' ? { background: '#3fbf6b', color: '#000' } : {}), ...(off ? { opacity: 0.5, cursor: 'default' } : {}) }}>
      {st.save === 'saving' ? 'SAVING...' : st.save === 'saved' ? (st.reason ? 'SAVED (BROWSER FULL)' : 'SAVED') : failed ? `NOT SAVED: ${st.reason || 'unknown error'}` : unread ? 'SAVE (SETTINGS NOT LOADED)' : 'SAVE'}
    </button>
  );
}

export function DevPageButtons() {
  const isDev = typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
  const [cur, setCur] = useState<Page>(() => (typeof window === 'undefined' ? 'main' : page()));
  const [right, setRight] = useState(70);
  const [menu, setMenu] = useState(false);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 760);
  useEffect(() => {
    if (!isDev) return;
    const onHash = () => { setCur(page()); setMenu(false); };
    window.addEventListener('hashchange', onHash);
    // Sits just left of the DEV button, wherever its width ends up.
    const place = () => {
      const b = document.getElementById('devToggleBtn');
      if (b) setRight(Math.round(window.innerWidth - b.getBoundingClientRect().left + 6));
      setNarrow(window.innerWidth < 760);
    };
    place();
    const t = window.setInterval(place, 600);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('resize', place);
      window.clearInterval(t);
    };
  }, [isDev]);
  if (!isDev) return null;
  const style: React.CSSProperties = {
    background: 'var(--dev-accent-color, #0ff)',
    color: 'var(--dev-panel-button-text-color, #000)',
    border: 'none',
    borderRadius: 4,
    padding: '6px 10px',
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: 'bold',
    cursor: 'pointer',
    opacity: 0.85,
    whiteSpace: 'nowrap',
  };
  const b = (label: string, to: Page, title: string) => (
    <button type="button" data-no-apptext style={style} title={title} onClick={() => goPage(to)} onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')} onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.85')}>
      {label}
    </button>
  );
  const rows = (
    <>
      {cur === 'sketcher' ? b('MAIN PAGE', 'main', 'Back to the main page') : b('DECK EDIT', 'sketcher', 'Open deck edit')}
      {cur === 'viz' ? b('MAIN PAGE', 'main', 'Back to the main page') : b('HAND VISUALIZER', 'viz', 'Open the 3D hand visualizer')}
      {cur === 'pad' ? b('MAIN PAGE', 'main', 'Back to the main page') : b('SKETCHPAD', 'pad', 'Open the sketchpad')}
      {cur === 'table3d' ? b('MAIN PAGE', 'main', 'Back to the main page') : b('3D TABLE', 'table3d', 'Open the 3D table test page')}
      <SaveButton style={style} />
    </>
  );
  // A phone has no room for the whole row beside DEV: one small PAGES button opens it above the DEV button, so nothing is covered until asked.
  if (narrow) {
    return (
      <>
        <div data-no-apptext className="fixed" style={{ bottom: 10, right: 62, zIndex: 100000 }}>
          <button type="button" data-no-apptext style={style} title="Dev pages and Save" onClick={() => setMenu((m) => !m)}>{menu ? 'PAGES ▾' : 'PAGES ▴'}</button>
        </div>
        {menu && <div data-no-apptext className="fixed flex flex-wrap justify-end gap-1.5" style={{ bottom: 44, right: 10, zIndex: 100000, maxWidth: 'calc(100vw - 20px)' }}>{rows}</div>}
      </>
    );
  }
  return (
    <div data-no-apptext className="fixed flex gap-1.5" style={{ bottom: 10, right, zIndex: 100000, maxWidth: 'calc(100vw - 5rem)' }}>
      {rows}
    </div>
  );
}
