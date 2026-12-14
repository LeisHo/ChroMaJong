import { useMemo, useState } from 'react';
import { X, Search } from 'lucide-react';
import { LEXICON_THEMES, SCRABBLE_POINTS, buildThemeLetterCounts } from '../../shared/lexicons.ts';
import type { LexiconThemeId } from '../../shared/types.ts';

interface TileBagModalProps {
  open: boolean;
  onClose: () => void;
  initialCounts: Record<string, number>;
  unseenCounts: Record<string, number>;
  wallCount: number;
}

export function TileBagModal({
  open,
  onClose,
  initialCounts,
  unseenCounts,
  wallCount,
}: TileBagModalProps) {
  if (!open) return null;

  const activeLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    .split('')
    .filter((ch) => (initialCounts[ch] || 0) > 0);
  const totalInitial = Object.values(initialCounts).reduce((a, b) => a + b, 0);
  const totalUnseen = Object.values(unseenCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#0D271F] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#FAF6EE]">Tile Distribution Tracker</h2>
            <p className="text-xs text-[#A7C4B8] mt-0.5 tabular-nums">
              {wallCount} in wall · {totalUnseen} unseen · {activeLetters.length} active letters ({totalInitial} total tiles)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tile tracker"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#A7C4B8] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto space-y-4">
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
            {activeLetters.map((ch) => {
              const start = initialCounts[ch] || 0;
              const left = unseenCounts[ch] || 0;
              const depleted = left === 0;
              return (
                <div
                  key={ch}
                  className={`rounded-xl px-2.5 py-2 border flex flex-col items-center justify-between transition-opacity ${
                    depleted
                      ? 'bg-neutral-800/80 border-neutral-700/60 text-neutral-500 opacity-50 grayscale'
                      : 'bg-[#13382C] border-emerald-400/20'
                  }`}
                >
                  <div className="w-full flex items-center justify-between text-[11px] text-[#9BB7AB] font-mono tabular-nums">
                    <span>{SCRABBLE_POINTS[ch]}pt</span>
                    <span>/{start}</span>
                  </div>
                  <div
                    className={`text-2xl font-bold my-0.5 ${
                      depleted ? 'text-neutral-400 line-through' : 'text-[#FAF6EE]'
                    }`}
                  >
                    {ch}
                  </div>
                  <div
                    className={`text-xs font-mono tabular-nums font-semibold ${
                      left === 0 ? 'text-neutral-400' : left === 1 ? 'text-[#E6A735]' : 'text-emerald-300'
                    }`}
                  >
                    {left} left
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-[#8AA99C]">
            Only letters in this lexicon appear in the bag. Rarer dictionary letters get more tiles (6–12), with +40% extra vowels. Depleted letters (0 left) are grayed out.
          </p>
        </div>
      </div>
    </div>
  );
}

interface LexiconModalProps {
  open: boolean;
  onClose: () => void;
  themeId: LexiconThemeId;
}

export function LexiconModal({ open, onClose, themeId }: LexiconModalProps) {
  const [query, setQuery] = useState('');
  const [lenFilter, setLenFilter] = useState<number | 'all'>('all');

  const theme = LEXICON_THEMES[themeId];
  const lengths = useMemo(
    () => Object.keys(theme.wordsByLength).map(Number).sort((a, b) => a - b),
    [theme]
  );

  const filteredWords = useMemo(() => {
    const q = query.trim().toUpperCase();
    return theme.words.filter((w) => {
      if (lenFilter !== 'all' && w.length !== lenFilter) return false;
      if (q && !w.includes(q)) return false;
      return true;
    });
  }, [theme.words, query, lenFilter]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#0D271F] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#FAF6EE]">
              {theme.name} Lexicon
            </h2>
            <p className="text-xs text-[#A7C4B8] mt-0.5">{theme.ruleSummary}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close word list"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#A7C4B8] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-white/10 space-y-3 shrink-0 bg-[#0A2019]">
          <div className="relative">
            <Search className="w-4 h-4 text-[#89A89B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter letters or words (e.g. COR or Q)..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#123328] border border-white/10 text-sm text-[#FAF6EE] placeholder:text-[#789689] focus:outline-none focus:ring-2 focus:ring-[#E6A735]"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setLenFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                lenFilter === 'all'
                  ? 'bg-[#E6A735] text-[#17211E]'
                  : 'bg-[#123328] text-[#B7CEC4] hover:text-white'
              }`}
            >
              All ({theme.words.length})
            </button>
            {lengths.map((len) => (
              <button
                key={len}
                type="button"
                onClick={() => setLenFilter(len)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                  lenFilter === len
                    ? 'bg-[#E6A735] text-[#17211E]'
                    : 'bg-[#123328] text-[#B7CEC4] hover:text-white'
                }`}
              >
                {len} letters
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {themeId === 'sentences' && theme.sentenceGrammar && lenFilter === 'all' && !query.trim() ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-semibold text-[#E6A735] mb-2">
                  1. Subjects (Plural &amp; Singular)
                </h3>
                <div className="flex flex-wrap gap-2 text-xs font-mono text-[#E7E3D8]">
                  {[...theme.sentenceGrammar.pluralSubjects, ...theme.sentenceGrammar.singularSubjects].map((w) => (
                    <span key={w} className="px-2 py-1 rounded bg-[#14392D] border border-white/10">
                      {w}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-[#E6A735] mb-2">
                  2. Verbs (Agreement Matches Subject)
                </h3>
                <div className="flex flex-wrap gap-2 text-xs font-mono text-[#E7E3D8]">
                  {[...theme.sentenceGrammar.pluralVerbs, ...theme.sentenceGrammar.singularVerbs].map((w) => (
                    <span key={w} className="px-2 py-1 rounded bg-[#14392D] border border-white/10">
                      {w}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-[#E6A735] mb-2">
                  3. Objects &amp; Complements
                </h3>
                <div className="flex flex-wrap gap-2 text-xs font-mono text-[#E7E3D8]">
                  {theme.sentenceGrammar.objects.map((w) => (
                    <span key={w} className="px-2 py-1 rounded bg-[#14392D] border border-white/10">
                      {w}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {filteredWords.map((word) => (
                <div
                  key={word}
                  className="px-2.5 py-1.5 rounded-lg bg-[#14392D] border border-white/10 flex items-center justify-between text-xs font-mono text-[#FAF6EE]"
                >
                  <span className="truncate font-semibold">{word}</span>
                  <span className="text-[#88A89B] ml-1 tabular-nums">{word.length}</span>
                </div>
              ))}
              {filteredWords.length === 0 && (
                <p className="col-span-full text-sm text-[#89A89B] py-6 text-center">
                  No words match that filter.
                </p>
              )}
            </div>
          )}

          {/* Bag Letter Counts Panel */}
          <div className="pt-4 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#FAF6EE]">Letter Counts in Bag</span>
              <span className="text-[11px] text-[#8AA99C]">Rarer letters = more tiles (6–12, +40% vowels)</span>
            </div>
            <div className="grid grid-cols-5 sm:grid-cols-7 gap-1.5">
              {Object.entries(buildThemeLetterCounts(themeId, 4))
                .filter(([, cnt]) => cnt > 0)
                .map(([ch, cnt]) => (
                  <div
                    key={ch}
                    className="px-2 py-1 rounded bg-[#102E24] border border-white/10 flex items-center justify-between font-mono text-xs tabular-nums"
                  >
                    <span className="font-bold text-[#FAF6EE]">{ch}</span>
                    <span className="text-[#E6A735]">{cnt}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RulesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[#0D271F] border border-white/15 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="font-display text-xl font-semibold text-[#FAF6EE]">How LexiJong Works</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#A7C4B8] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-[#D6E4DD] max-h-[75vh] overflow-y-auto leading-relaxed">
          <div>
            <h3 className="font-semibold text-[#FAF6EE] mb-1">01. Build Your Target Word Set</h3>
            <p className="text-[#B3CCC0]">
              Each lexicon uses 4 to 20 target words and only includes letters that appear in those
              words. Hold one tile shy of the target count (9, 10, or 12 tiles), then draw or claim
              the final tile to partition your entire hand into valid words (e.g.{' '}
              <span className="font-mono text-[#FAF6EE]">RED</span> +{' '}
              <span className="font-mono text-[#FAF6EE]">ORANGE</span> = 9 tiles).
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[#FAF6EE] mb-1">02. Open Discard Rivers &amp; Keep-Tile Rule</h3>
            <p className="text-[#B3CCC0]">
              Every discarded tile stays face-up on the table for the entire round. If your concealed
              hand has fewer tiles than the longest word in the lexicon, you may choose{' '}
              <strong className="text-[#FAF6EE]">Keep Tile (No Discard)</strong> after drawing. You
              can also drag any tile in your rack slightly left or right to open or close a space
              between planned words—opponents can see those tile-back groupings too!
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-[#E6A735] mb-1">
              03. Claiming a Discard (The Expose-Word Caveat)
            </h3>
            <p className="text-[#B3CCC0]">
              When any player discards a letter you need, you may interrupt and claim it in two ways:
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-[#C7DDD2] pl-4 list-disc">
              <li>
                <strong className="text-[#FAF6EE]">Claim to Meld:</strong> Combine the discarded
                letter with tiles in your hand to immediately expose and lock a valid 3+ letter
                word face-up on the table, then discard 1 tile. Opponents now know your locked word
                and remaining tile count.
              </li>
              <li>
                <strong className="text-[#FAF6EE]">Claim to Win:</strong> If the discard completes
                your entire target set, claim it immediately to win the round (beats any meld claim).
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-semibold text-[#FAF6EE] mb-1">04. Scoring</h3>
            <p className="text-[#B3CCC0]">
              Winners earn 20 base points + tile letter values, plus +15 for winning with a fully
              concealed hand (no exposed melds) and +10 for winning on a self-draw.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
