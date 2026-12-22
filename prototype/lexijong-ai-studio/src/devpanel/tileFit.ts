/**
 * Tile displays scale down together when their panel (or box) is narrower than they are, and grow back when there is room.
 * Three scales, set on a scope element (a startup panel, the How to play box) and read by CSS (index.css, devSettings.ts):
 *  --fit-set  every set display ([data-tfit="set"]) shares it: the largest scale at which the tightest set display fits,
 *  --fit-hand every hand display ([data-tfit="hand"]) shares it the same way (the example hand included),
 *  --pg-fit   other displays that cannot wrap ([data-fitbox], any other tile group) scale as a whole.
 * Set displays and hand displays can differ in size, but within a kind they never differ.
 */
export const FIT_MIN = 0.3;
const VARS: Array<[string, string]> = [
  ['set', '--fit-set'],
  ['hand', '--fit-hand'],
];

const num = (v: string) => parseFloat(v) || 0;
/** Room an element has: the width inside its parent (visual px). */
function room(el: HTMLElement): number {
  const p = el.parentElement;
  if (!p) return Infinity;
  const cs = getComputedStyle(p);
  return p.getBoundingClientRect().width - num(cs.paddingLeft) - num(cs.paddingRight) - num(cs.borderLeftWidth) - num(cs.borderRightWidth);
}

export function solveFit(scope: HTMLElement): void {
  const prev: Record<string, string> = {};
  const all = ['--fit-set', '--fit-hand', '--pg-fit'];
  for (const v of all) {
    prev[v] = scope.style.getPropertyValue(v);
    scope.style.setProperty(v, '1');
  }
  const final: Record<string, number> = { '--fit-set': 1, '--fit-hand': 1, '--pg-fit': 1 };
  for (const [kind, v] of VARS) {
    let f = 1;
    // A row of displays that shrink-wraps them (data-tfit-row) is measured as a whole; the displays inside it are not measured one by one.
    scope.querySelectorAll<HTMLElement>(`[data-tfit="${kind}"], [data-tfit-row="${kind}"]`).forEach((el) => {
      if (el.hasAttribute('data-tfit') && el.parentElement?.hasAttribute('data-tfit-row')) return;
      const w = el.getBoundingClientRect().width;
      if (w <= 0) return;
      const r = room(el);
      if (r <= 0) f = FIT_MIN;
      else if (w > r + 0.5) f = Math.min(f, (r / w) * 0.985);
    });
    final[v] = f;
  }
  let g = 1;
  scope.querySelectorAll<HTMLElement>('[data-fitbox]').forEach((el) => {
    if (el.clientWidth <= 0) return;
    const need = el.scrollWidth;
    if (need > el.clientWidth + 1) g = Math.min(g, (el.clientWidth / need) * 0.985);
  });
  final['--pg-fit'] = g;
  for (const v of all) {
    const f = Math.max(FIT_MIN, Math.min(1, final[v]));
    const old = parseFloat(prev[v]);
    // Keep the old value when the change is tiny, so nothing twitches.
    const val = Number.isFinite(old) && Math.abs(old - f) < 0.004 ? old : f >= 0.999 ? 1 : f;
    scope.style.setProperty(v, String(val));
  }
}

/** Is anything in the scope still wider than it can be, after scaling? Used to decide a panel's minimum width. */
export const stillOver = (scope: HTMLElement): boolean => {
  const inner = scope.querySelector<HTMLElement>(':scope > div > [data-panel-id]') ?? scope;
  return inner.scrollWidth > inner.clientWidth + 12;
};

let raf = 0;
const SCOPES = '[data-fit-scope], [data-panel-id]';
function run() {
  raf = 0;
  document.querySelectorAll<HTMLElement>(SCOPES).forEach((el) => {
    const outer = el.parentElement?.closest(SCOPES);
    if (!outer) solveFit(el);
  });
}
const schedule = () => {
  if (!raf) raf = requestAnimationFrame(run);
};
/** Keeps every scope's scales up to date (page and panel resizes, content changes). */
export function initTileFit(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('resize', schedule);
  const ro = new ResizeObserver(schedule);
  const seen = new WeakSet<Element>();
  const watch = () => {
    document.querySelectorAll(SCOPES).forEach((el) => {
      if (!seen.has(el)) {
        seen.add(el);
        ro.observe(el);
      }
    });
    schedule();
  };
  new MutationObserver(watch).observe(document.body, { childList: true, subtree: true });
  watch();
}
