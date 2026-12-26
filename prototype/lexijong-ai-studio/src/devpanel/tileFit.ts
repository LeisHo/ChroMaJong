/**
 * Tile displays scale down together when their panel (or box) is narrower than they are, and grow back when there is room.
 * Three scales, set on a scope element (a startup panel, the How to play box) and read by CSS (index.css, devSettings.ts):
 *  --fit-set  every set display ([data-tfit="set"]) shares it: the largest scale at which the tightest set display fits,
 *  --fit-hand every hand display ([data-tfit="hand"]) shares it the same way (the example hand included),
 *  --pg-fit   other displays that cannot wrap ([data-fitbox], any other tile group) scale as a whole.
 * Set displays and hand displays can differ in size, but within a kind they never differ.
 */
import { getDevValues } from './devSettings.ts';

export const FIT_MIN = 0.18;
/** Hand displays may grow past their slider size up to this, to fill the room of the tightest one. */
export const HAND_MAX = 3;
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

/** How much each kind needs to fit right now (1 = fits), measured with the scales reset to 1. */
function measureFit(scope: HTMLElement): Record<string, number> {
  const out: Record<string, number> = { '--fit-set': 1, '--fit-hand': 1, '--pg-fit': 1 };
  for (const [kind, v] of VARS) {
    let f = kind === 'hand' ? HAND_MAX : 1;
    // A row of displays that shrink-wraps them (data-tfit-row) is measured as a whole; the displays inside it are not measured one by one.
    scope.querySelectorAll<HTMLElement>(`[data-tfit="${kind}"], [data-tfit-row="${kind}"]`).forEach((el) => {
      if (el.hasAttribute('data-tfit') && el.parentElement?.hasAttribute('data-tfit-row')) return;
      const w = el.getBoundingClientRect().width;
      if (w <= 0) return;
      const r = room(el);
      if (r <= 0) f = FIT_MIN;
      else f = Math.min(f, w > r + 0.5 ? (r / w) * 0.985 : Math.max(1, (r / w) * 0.985));
    });
    // A row is not exactly proportional to the scale (gaps, brackets and borders keep their size), so a strong shrink can leave it too wide: look again at the
    // smaller size and shrink the rest of the way.
    if (f < 0.999) {
      for (let pass = 0; pass < 3; pass++) {
        scope.style.setProperty(v, String(Math.max(FIT_MIN, f)));
        let worst = 1;
        scope.querySelectorAll<HTMLElement>(`[data-tfit="${kind}"], [data-tfit-row="${kind}"]`).forEach((el) => {
          if (el.hasAttribute('data-tfit') && el.parentElement?.hasAttribute('data-tfit-row')) return;
          const w = el.getBoundingClientRect().width;
          const r = room(el);
          if (w > 0 && r > 0 && w > r + 0.5) worst = Math.min(worst, r / w);
        });
        if (worst >= 1 || f <= FIT_MIN) break;
        f = Math.max(FIT_MIN, f * worst * 0.99);
      }
      scope.style.setProperty(v, '1');
    }
    out[v] = f;
  }
  // Displays that cannot wrap scale their tiles only (text keeps its size), so the width is not proportional: look for the scale by halving.
  const boxes = Array.from(scope.querySelectorAll<HTMLElement>('[data-fitbox]')).filter((el) => el.clientWidth > 0);
  const over = () => boxes.some((el) => el.scrollWidth > el.clientWidth + 1);
  let g = 1;
  if (boxes.length && over()) {
    let lo = FIT_MIN;
    let hi = 1;
    for (let i = 0; i < 5; i++) {
      const mid = (lo + hi) / 2;
      scope.style.setProperty('--pg-fit', String(mid));
      if (over()) hi = mid;
      else lo = mid;
    }
    g = lo;
    scope.style.setProperty('--pg-fit', '1');
  }
  out['--pg-fit'] = g;
  return out;
}

/**
 * Order of giving way, when a panel gets narrower: first the spacing (the empty space left and right of a display, the gaps inside it, --pd-sp 1 down to 0, with small floors in CSS),
 * and only when the tiles still do not fit at the smallest spacing do they scale (--fit-set, --fit-hand, --pg-fit), as little as needed.
 * With room again the tiles come back to full size first, then the spacing.
 */
let solveEnd = 0;
let solveCost = 0;
let pending = 0;
const lastAt = new WeakMap<HTMLElement, number>();
const lastSig = new WeakMap<HTMLElement, string>();
/** What the result depends on: the scope's width, how many displays it holds, and the tile / panel settings. Same signature = same result, so nothing is measured. */
let epoch = 0;
/** Anything that cannot be seen in the signature (late fonts, ...) can ask for one more solve of every scope. */
export const refitAll = (): void => {
  epoch++;
  schedule();
};
function signature(scope: HTMLElement): string {
  const v = getDevValues();
  let sl = '';
  for (const k in v) if (k.startsWith('sliderUiTile') || k.startsWith('sliderUiPanel')) sl += k + v[k] + ',';
  // The room each display has (its parent's width: box widths inside the panel), what is in the scope (decks, examples, edited text) and the panel itself.
  let rooms = 0;
  scope.querySelectorAll<HTMLElement>('[data-tfit], [data-tfit-row], [data-fitbox]').forEach((el, i) => {
    const p = el.parentElement;
    rooms += ((p ? p.clientWidth : 0) % 997) * ((i % 7) + 1);
  });
  const content = (scope.textContent ?? '').length + scope.querySelectorAll('svg').length * 7;
  return `${epoch}|${scope.clientWidth}|${scope.clientHeight}|${rooms}|${content}|${sl}`;
}
/** True while a dev panel slider is held: the fit waits (the drag only changes cheap rules) and runs once on release. */
let held = false;
export function solveFit(scope: HTMLElement): void {
  if (held) return;
  lastAt.set(scope, performance.now());
  // The solver takes many layout passes of a big panel: it only runs when something it depends on changed.
  const sig0 = signature(scope);
  if (lastSig.get(scope) === sig0) return;
  // A solve that cost a lot is not repeated until about three times its cost has passed (a size slider being dragged, a resize): the one that follows picks up the latest state.
  const t0 = performance.now();
  if (t0 - solveEnd < solveCost * 3) {
    if (!pending) pending = window.setTimeout(() => ((pending = 0), schedule()), Math.max(60, solveCost * 3 - (t0 - solveEnd)));
    return;
  }
  const all = ['--fit-set', '--fit-hand', '--pg-fit'];
  const prev: Record<string, string> = {};
  for (const v of [...all, '--pd-sp']) prev[v] = scope.style.getPropertyValue(v);
  for (const v of all) scope.style.setProperty(v, '1');
  const set = (sp: number) => scope.style.setProperty('--pd-sp', String(sp));
  const ok = (m: Record<string, number>, t: Record<string, number>) => all.every((v) => m[v] >= t[v] - 0.004);
  const one = Object.fromEntries(all.map((v) => [v, 1]));
  set(1);
  let sp = 1;
  let final = measureFit(scope);
  if (!ok(final, one)) {
    // (not everything fits at full spacing and size)
    // The tiles' best size is what they get with the spacing at its smallest; then the spacing takes back as much room as that size leaves.
    set(0);
    const best = measureFit(scope);
    for (const v of all) best[v] = Math.max(FIT_MIN, Math.min(v === '--fit-hand' ? HAND_MAX : 1, best[v]));
    final = best;
    const goal = Object.fromEntries(all.map((v) => [v, Math.min(1, best[v])]));
    sp = 0;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 4; i++) {
      const mid = (lo + hi) / 2;
      set(mid);
      if (ok(measureFit(scope), goal)) lo = mid;
      else hi = mid;
    }
    sp = lo;
  }
  const oldSp = parseFloat(prev['--pd-sp']);
  if (Number.isFinite(oldSp) && Math.abs(oldSp - sp) < 0.02) sp = oldSp;
  set(sp);
  let changed = !Number.isFinite(oldSp) || oldSp !== sp;
  for (const v of all) {
    const f = Math.max(FIT_MIN, Math.min(v === '--fit-hand' ? HAND_MAX : 1, final[v]));
    const old = parseFloat(prev[v]);
    // Keep the old value when the change is tiny, so nothing twitches.
    const val = Number.isFinite(old) && Math.abs(old - f) < 0.004 ? old : Math.abs(f - 1) < 0.001 ? 1 : f;
    if (val !== old) changed = true;
    scope.style.setProperty(v, String(val));
  }
  lastSig.set(scope, sig0);
  solveEnd = performance.now();
  solveCost = solveEnd - t0;
  if (changed) window.dispatchEvent(new Event('tilefit'));
}

/** Has the fit of this scope been solved for what it holds now? (False while a solve is waiting: sizes read then are in between.) */
export const fitIsCurrent = (scope: HTMLElement): boolean => !held && lastSig.get(scope) === signature(scope);

/** Is anything in the scope still wider than it can be, after scaling? Used to decide a panel's minimum width. */
export const stillOver = (scope: HTMLElement): boolean => {
  const inner = scope.querySelector<HTMLElement>(':scope > div > [data-panel-id]') ?? scope;
  return inner.scrollWidth > inner.clientWidth + 12;
};

let raf = 0;
const SCOPES = '[data-fit-scope], [data-panel-id]';
let lastRun = 0;
let later = 0;
let lastCost = 0;
function run() {
  raf = 0;
  if (held) return;
  // While a panel is held the fitting (many layout passes of big panels) runs about four times a second, and once more on the drop.
  const now = performance.now();
  if (document.documentElement.classList.contains('chroma-dragging') && now - lastRun < 250) {
    if (!later) later = window.setTimeout(() => ((later = 0), schedule()), 260);
    return;
  }
  // A solve that costs a lot (big panels) is not repeated until about four times its cost has passed, e.g. while a size slider is dragged; one more run follows when things settle.
  const wait = Math.max(0, lastCost * 4 - (now - lastRun));
  if (wait > 30) {
    if (!later) later = window.setTimeout(() => ((later = 0), schedule()), wait);
    return;
  }
  lastRun = now;
  document.querySelectorAll<HTMLElement>(SCOPES).forEach((el) => {
    const outer = el.parentElement?.closest(SCOPES);
    // PanelGrid solves its own panels too: a scope solved a moment ago is not solved again.
    if (!outer && now - (lastAt.get(el) ?? 0) > 80) solveFit(el);
  });
  lastCost = performance.now() - now;
}
const schedule = () => {
  if (!raf) raf = requestAnimationFrame(run);
};
/** Keeps every scope's scales up to date (page and panel resizes, content changes). */
export function initTileFit(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('resize', schedule);
  const isRange = (e: Event) => {
    const t = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
    return t instanceof HTMLInputElement && t.type === 'range';
  };
  document.addEventListener('pointerdown', (e) => {
    if (isRange(e)) held = true;
  }, true);
  const release = () => {
    if (!held) return;
    held = false;
    refitAll();
  };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  window.addEventListener('blur', release);
  window.addEventListener('chroma:refit', refitAll);
  void document.fonts?.ready.then(refitAll);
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
