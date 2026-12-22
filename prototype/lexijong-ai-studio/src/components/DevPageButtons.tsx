import { useEffect, useState } from 'react';

/**
 * Dev mode only: "Set sketcher", "Hand visualizer" and "Sketchpad" buttons on every page, left of the DEV button (same look and size).
 * The button of the page being shown becomes "Main page", so a page never offers a button to itself.
 * Pages are the hash of the address (#sketcher, #visualizer, #sketchpad); the game state lives in App, so switching pages loses nothing.
 */
type Page = 'sketcher' | 'viz' | 'pad' | 'main';
const page = (): Page => (window.location.hash === '#sketcher' ? 'sketcher' : window.location.hash === '#visualizer' ? 'viz' : window.location.hash === '#sketchpad' ? 'pad' : 'main');
export const goPage = (p: Page) => {
  if (p === 'main') {
    history.pushState('', document.title, window.location.pathname + window.location.search);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else window.location.hash = p === 'sketcher' ? 'sketcher' : p === 'pad' ? 'sketchpad' : 'visualizer';
};

export function DevPageButtons() {
  const isDev = typeof document !== 'undefined' && document.documentElement.classList.contains('dev-mode');
  const [cur, setCur] = useState<Page>(() => (typeof window === 'undefined' ? 'main' : page()));
  const [right, setRight] = useState(70);
  useEffect(() => {
    if (!isDev) return;
    const onHash = () => setCur(page());
    window.addEventListener('hashchange', onHash);
    // Sits just left of the DEV button, wherever its width ends up.
    const place = () => {
      const b = document.getElementById('devToggleBtn');
      if (b) setRight(Math.round(window.innerWidth - b.getBoundingClientRect().left + 6));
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
  return (
    <div data-no-apptext className="fixed flex gap-1.5" style={{ bottom: 10, right, zIndex: 100000, maxWidth: 'calc(100vw - 5rem)' }}>
      {cur === 'sketcher' ? b('MAIN PAGE', 'main', 'Back to the main page') : b('SET SKETCHER', 'sketcher', 'Open the set sketcher')}
      {cur === 'viz' ? b('MAIN PAGE', 'main', 'Back to the main page') : b('HAND VISUALIZER', 'viz', 'Open the 3D hand visualizer')}
      {cur === 'pad' ? b('MAIN PAGE', 'main', 'Back to the main page') : b('SKETCHPAD', 'pad', 'Open the sketchpad')}
    </div>
  );
}
