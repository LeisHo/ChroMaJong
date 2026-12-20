import { getDevValues } from './devSettings.ts';
import { annotationModeOn } from '../components/DevAnnotations.tsx';

/**
 * While any dev edit mode is on (text edit, text family editor, panel sizing, annotation mode), clicks on the app never
 * trigger its buttons or other actions. What keeps working: the dev panel, the dev quick buttons and annotation tools,
 * the Set sketcher and Saves buttons at the bottom (anything marked data-no-apptext or data-sketcher-fab), and text being edited.
 */
const ALLOW = '#dev-panel-host, #devPanel, [data-no-apptext], [data-sketcher-fab], .sync-fab, [contenteditable="true"], .dev-txe-outline, .dev-txe-box';

function anyEditMode(): boolean {
  if (!document.documentElement.classList.contains('dev-mode')) return false;
  const v = getDevValues();
  if (v.chkUiTextEdit === true || v.chkUiPanelEdit === true) return true;
  if (/ON\s*$/i.test(document.getElementById('btnUiTextFamilyEditor')?.textContent ?? '')) return true;
  return annotationModeOn();
}

function guard(e: Event) {
  const t = e.target as Element | null;
  if (!t || !(t instanceof Element) || !anyEditMode()) return;
  if (t.closest(ALLOW)) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
}

export function initEditGuard(): void {
  if (typeof document === 'undefined') return;
  // Registered after the text editor's own click handler (appText), so that one still sees the click first.
  for (const type of ['click', 'dblclick', 'auxclick', 'mousedown', 'pointerdown', 'touchstart', 'submit']) document.addEventListener(type, guard, true);
}
