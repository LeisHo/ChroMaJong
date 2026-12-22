import { useEffect, useRef, useState } from 'react';
import { DraftText } from './DraftText.tsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Leis's own written description of how the game should work. A normal chromajong.* key, so it is saved with the other saves (GitHub). */
export const GAME_RULES_TEXT_KEY = 'chromajong.gamerules.text.v1';
/** Panel width and open/closed: only this browser's layout, not part of the saves. */
const UI_KEY = 'cmj.ui.rulesnotes';

interface Saved {
  text: string;
  editedAt?: string;
}

function loadText(): Saved {
  try {
    const raw = localStorage.getItem(GAME_RULES_TEXT_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Saved;
      if (typeof v.text === 'string') return v;
    }
  } catch {
    // unreadable: start empty
  }
  return { text: '' };
}

function loadUi(): { open: boolean; w: number } {
  try {
    const v = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as { open?: boolean; w?: number };
    return { open: v.open === true, w: Math.min(900, Math.max(220, v.w ?? 380)) };
  } catch {
    return { open: false, w: 380 };
  }
}

const stamp = (iso?: string): string =>
  iso ? new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }) + ' EST' : 'not edited yet';

/**
 * General notes for the whole sketcher page, on the right of the numbered sections: collapsible, drag its left edge to make it
 * wider or narrower, and it stays in view while the page scrolls (below the sticky header), with its own vertical scroll.
 * The text does not change scoring or win checks.
 */
export function GameRulesNotes() {
  const [ui, setUi] = useState(loadUi);
  const [saved, setSaved] = useState<Saved>(loadText);
  const [text, setText] = useState(saved.text);
  const [top, setTop] = useState(0);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setUiSaved = (next: { open: boolean; w: number }) => {
    setUi(next);
    try {
      localStorage.setItem(UI_KEY, JSON.stringify(next));
    } catch {
      // layout is not important enough to fail on
    }
  };
  // The panel sits just below the sticky page header, whatever height it has.
  useEffect(() => {
    const header = document.querySelector('header');
    const measure = () => setTop(Math.round(header ? header.getBoundingClientRect().bottom : 0));
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true });
    const ro = header && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (header && ro) ro.observe(header);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
  }, []);
  // The text is saved a moment after typing stops.
  useEffect(() => {
    if (text === saved.text) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const next: Saved = { text, editedAt: new Date().toISOString() };
      localStorage.setItem(GAME_RULES_TEXT_KEY, JSON.stringify(next));
      setSaved(next);
    }, 700);
    return () => clearTimeout(timer.current);
  }, [text, saved.text]);

  if (!ui.open) {
    return (
      <button
        type="button"
        onClick={() => setUiSaved({ ...ui, open: true })}
        title="Open general notes (they do not change scoring)"
        style={{ top: top + 8 }}
        className="fixed right-0 z-20 inline-flex flex-col items-center gap-1 rounded-l-xl border border-r-0 border-[#C48A3F]/50 bg-[#0A2418] px-1.5 py-3 text-[11px] text-[#E8B86A] hover:bg-[#12392A]"
      >
        <ChevronLeft className="w-4 h-4" />
        <span className="[writing-mode:vertical-rl]">General notes{saved.text ? ' •' : ''}</span>
      </button>
    );
  }
  return (
    <>
      {/* Wide screens: a column of its own on the right (the sections narrow to make room). */}
      {wide ? (
      <div
        className="flex shrink-0 sticky self-start pr-3"
        style={{ top: top + 8, height: `calc(100vh - ${top + 16}px)`, width: ui.w + 8 + 12 }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to make the panel wider or narrower"
          className="w-2 mr-1 cursor-col-resize rounded bg-white/10 hover:bg-[#C48A3F]/60 touch-none"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, w: ui.w };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const w = Math.min(Math.round(window.innerWidth * 0.6), Math.max(220, drag.current.w + (drag.current.x - e.clientX)));
            setUi((u) => ({ ...u, w }));
          }}
          onPointerUp={() => {
            if (drag.current) setUiSaved(ui);
            drag.current = null;
          }}
        />
        <Body text={text} setText={setText} saved={saved} onClose={() => setUiSaved({ ...ui, open: false })} />
      </div>
      ) : (
      /* Narrow screens: an overlay over the page. */
      <div className="fixed inset-x-2 bottom-2 z-40 flex" style={{ top: top + 8 }}>
        <Body text={text} setText={setText} saved={saved} onClose={() => setUiSaved({ ...ui, open: false })} />
      </div>
      )}
    </>
  );
}

function Body({ text, setText, saved, onClose }: { text: string; setText: (t: string) => void; saved: Saved; onClose: () => void }) {
  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-1.5 rounded-xl border border-[#C48A3F]/40 bg-[#0A2418] p-3 shadow-xl">
      <div className="flex items-center gap-2">
        <div className="text-[10px] uppercase tracking-wide text-[#C48A3F] font-semibold">General notes</div>
        <button type="button" onClick={onClose} title="Collapse" className="ml-auto p-1 rounded hover:bg-white/10">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      <div className="text-[11px] text-[#E8B86A]">Notes only: this text does not change scoring or win checks yet. Describe how the game should work.</div>
      <DraftText
        multiline
        data-no-apptext
        value={text}
        onCommit={(v) => setText(v)}
        placeholder="Type your notes..."
        className="flex-1 min-h-[120px] w-full resize-none overflow-y-auto rounded-lg bg-[#12392A] border border-white/15 px-2 py-1.5 text-xs text-[#F5F0E1] leading-relaxed"
      />
      <div className="text-[10px] text-[#8DB8A2]">Saved automatically. Last edited: {stamp(saved.editedAt)}.</div>
    </div>
  );
}
