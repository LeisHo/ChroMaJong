# Code update 2026-12-14: brief rules + Set Sketcher

Code: `prototype/lexijong-ai-studio` (the original zip is still in `archive/`).

## Run it

```
cd prototype/lexijong-ai-studio
bun install          # or: npm install
bun run dev          # or: npm run dev   (runs `tsx server.ts`)
```

Open http://localhost:3000. The **Set Sketcher** button is bottom-left in the lobby, or go straight to http://localhost:3000/#sketcher. No Gemini key is needed.

## Game changes (follows MECHANICS_AND_SCORING_BRIEF.md)

- Deck: color, number, shape (fill removed). 27 types x4 + Red Clover, Blue Moon, Yellow Sun x4 = 120 tiles. Specials count as number 1 and keep their color. Special copies are selectable in the lobby (0-8).
- Sets: Pure Triple (any player may Pong), 2-match, 1-match (next player only), optional All-different.
- Scoring from the brief's table. The "1 of each different tile" bonus is gone.
- Payment: self-draw, every other player pays an equal share; claimed discard, the discarder pays all. Scores can go negative and show up to 2 decimals.
- Jackpot "Truly Bad Hand" (balanced): 9 different set-free standard tiles with 3/3/3 in two properties + Sun, Moon, Clover, no claimed sets. Takes claim priority. Checked: 486 of 2,106 set-free patterns qualify.
- Every open rule is one line in `shared/mauveScoring.ts` (`MAUVE_SCORING`).

### Choices made where the brief is open (all in `MAUVE_SCORING`)

| Open question | Current value |
|---|---|
| Jackpot points | 10, limit hand (nothing else added) |
| Winning tile must be self-drawn | yes |
| Minimum points to win | 0 (lobby can change it) |
| Base points per set | 0 for every set |
| Base points for any win | 1 (brief says 0; set `baseWinPoints: 0` to match) |
| Exactly-2-values bonus | +4, paid once per hand |
| Single value | color +7, number +7, shape +8, stacks per property |
| Pure Triple tiers | 3+ = 10, all = 14 (highest only) |
| Special triple tiers | 1 = 4, 2 = 10, all 3 = 16 (highest only) |
| Pure and special tiers stack | no, the larger one is paid |
| All-different on | all 1-match +5, all 2-match +8, two values +6 (sim values) |
| Quick mode (9 tiles) | same table; jackpot only in 12-tile mode |

## Set Sketcher

1. All tiles: one of each (30) or with duplicates (120); sort by color, number or shape; drag tiles anywhere.
2. Rows: + adds a row, click a row to activate it, click tiles above (or drag them down) to add, click a row tile to remove it, drag to reorder or leave gaps, drag out of the rows to remove, rename, duplicate, - deletes, grip to reorder rows. Each row shows the exact chance that N random tiles are exactly these and that a 12-tile deal contains them, plus what the tiles make (set kind, or a complete hand with its points).
3. Set and hand types: build rules per set (kind, specials, and for each property any / all same / all different plus allowed values) and for the whole hand (single color, exactly 2 numbers, number of Pure Triples, ...). Results are exact: every combination of sets in the deck is checked, each hand counted once however it splits. Shows the count, the chance, the split by set kinds, examples, and a schematic of the rule (letters = same/different values, ? = any). Presets include Leis's examples.

Studies save in the browser (localStorage) and export/import as JSON.

Probability checks: the sketcher reproduces the brief's dealt odds for "all 3 special triples + 1 set" (1 in 31.1B at 4 specials, 2.72B at 5, 460M at 6, 37.5M at 8) and the jackpot (1 in 1.29M). Any complete 12-tile hand (no all-different) is dealt 1 in 1,212.


---

## Update 2: rules 1-3 and the Sketcher's study upgrades

### Game rules

1. **Concealed bonus = whole hand only.** There are no per-set concealed points (there were none in the code either; set base points are 0). The +1 is paid when the winning hand has no claimed sets, whether you win by self-draw or on a claimed discard (the last tile claimed from a discard still counts as concealed). The rules text in the table UI now says so.
2. **Lock-in (+2).** Engine: `findMauveLockDiscardIds`, `isLockedHandDiscard` (`shared/mauveEngine.ts`), `MAUVE_SCORING.lockedWin` and `MAUVE_SCORING.lock` (`shared/mauveScoring.ts`). Players have `locked` and `lockedKeys`. `mauve_discard_tile` takes `lock: true`. A locked hand only discards the tile that leaves the locked hand unchanged, cannot claim sets (can claim a win), and a lock is cleared each deal. Bots lock when they can. The table has a *Lock hand* toggle beside the discard button, and the win summary shows "Locked +2". Locking does not need a concealed hand (flag `requiresConcealed`).
3. **Turn order after a claim** was already correct: the claimer becomes the active player (`activePlayerIndex = claimer.seatIndex`), discards, and play continues from the next seat. This holds on the server and in the local game.

### Sketcher (feature numbers as before)

- **Studying: Sets | Hands** switch at the top. Rows (feature 2) and types (feature 3) belong to one mode. Older saved studies are sorted into a mode by size.
- **Feature 1:** right-click a tile to set how many copies of it are in the deck (0 to 20, reset button). Every tile shows its copy count; edited tiles are outlined and the header and feature 1 show the **deck total**. All odds recompute from the edited deck (including the jackpot card). Types with 0 copies stay visible, dimmed, so they can be restored. Changing the Specials selector clears special-tile edits.
- **Feature 2 rows:** a **+/- hand size** (set size in Sets mode) per row, with dashed empty slots for tiles still to place. In **Hands** mode, a gap between tiles starts a new group, so 13 tiles with sets of 3 leaves a single, 14 leaves a pair, and any group size works (drag to space them, type sizes such as `3 3 3 3 1` and press Enter, or press *Split in 3s*). Each group is labelled (set kind, pair sharing N properties, single tile, N tiles). **Hands show points** even when incomplete: only groups of 3 that are sets are scored, and patterns are measured over those sets. Complete 9/12-tile hands still show the best split. **Sets** rows are one set; type a point value (blank = the game's value, currently 0 for every set kind).
- **Feature 3:** a **+/- hand size** (tiles) per type; groups can be any size from 1 to 5, each with its own rule. Size 3 keeps the set-kind chips; other sizes use "properties the same" chips (a pair with 3 = identical pair, 2 = shares two properties, ...) plus the usual any/same/different and value filters per property. Switch to *A rule and size per group* to mix sizes (the +/- does this for you: 12 to 13 adds a single, then grows it to a pair, then a set). Hand types show the **points** of every qualifying hand (range, average, split by points) and each example hand's points. New presets: matching pair, pair sharing 2, 13 tiles (4 sets + single), 14 tiles (3 Pure Triples + set + pair).
- Engine: `DeckSpec.perTile`, `generateGroups`, `scoreTileGroups`, `jackpotWays` in `shared/mauveProbability.ts`; `patternBonusesFromSummary` in `shared/mauveScoring.ts`. Verified unchanged at default: all 3 special triples + 1 set 1 in 31.13B, jackpot 1 in 1.29M, any complete 12-tile hand 1 in 1,212.

### Choices made where the request was open

| Question | Choice |
|---|---|
| Does locking need a concealed hand? | No (`lock.requiresConcealed`) |
| What does "how many points a set is worth" mean? | Each set row/type has a points field. Blank shows the game's value (0 for every set kind today). Hands always use the game's scoring, not these typed values. |
| How are incomplete hands scored? | Only groups of 3 that are valid sets; hand patterns (all 1-match, single color, ...) use those sets' tiles. Base win, concealed, self-draw and lock bonuses are listed but not added. |
| Largest group in feature 3 | 5 tiles (bigger groups explode the combination count). Feature 2 has no limit. |
| Feature 3 speed | Counting is exact, so a hand with many groups can exceed the 25M combination limit; the panel says so and you narrow the rules. |

## Update 3: rule decisions and deck variants in the Sketcher

### Game rules (live game)
- A win alone earns no points: `MAUVE_SCORING.baseWinPoints` = 0 (was 1).
- The jackpot's winning tile no longer has to be self-drawn: `MAUVE_SCORING.jackpot.winningTileMustBeSelfDrawn` = false (was true). A toggle for it sits on the jackpot row in the Sketcher.

### Sketcher
- Deck variants: several named decks, auto-saved, switched from the header. Each variant holds its own tiles, specials, deal size, rules, rows and hand/set types. Code: `sketcherStore.ts` (`VariantStore`).
- Deck model: `shared/deckConfig.ts` (`DeckConfig`: active properties in key order, extra tile types, specials). Active deck is set with `activateDeck(config, scoring)` in `mauveProbability.ts`; the live game keeps its fixed 3-property deck and is not affected.
- Properties: swap one of color / number / shape for fill (filled / outlined / hatched) or add fill as a 4th property. A change that would drop tiles or rules shows a popup offering a new deck (`deckMigrate.ts`).
- Add tiles: shape (icon dropdown, regular shapes then special symbols), color, number 1-9, fill. New special symbols have no rules (they form no Pure Triples) until switched on in feature 4.
- Numerical sequence rule on any group (1-2-3, 3-4-5).
- Feature 4, rules and scoring per deck: win / concealed / self-draw / locked points, points per set kind, hand patterns, jackpot (with the winning-tile switch), special tiles' Pure Triple switch, and extra set rules built with the group editor. These drive the points shown in features 1 to 3.
- Not done: applying a sketcher deck to the live game; the jackpot is only defined for 3-property decks that contain the Clover, Moon and Sun.

### Specials and property rules (2026-12-14)
- Special tiles are ignored by every property-based rule except color. Game: `mauveScoring.ts` (`computeMauvePatternBonuses` judges kinds and number/shape distinct values on standard tiles and sets only; `propertyValue` no longer gives specials number 1). Sketcher: `scoreKinds`, `handOk` (hand property modes, Pure Triple counts) and `pointsOfChosen` in `mauveProbability.ts`, and `patternBonusesGeneric` in `deckScoring.ts`.
- Effect: a hand of three 1-match sets plus a special triple now also gets "All 1-match"; "Single number / shape" ignores the specials; a hand of only special triples can still earn Single Color.
- Sim-derived values left as they are (about 1 win in 16 has a special triple, so shares move less than one halving).

### All 1-match = 0 points (2026-12-14, Leis)
- `MAUVE_SCORING.allOneMatch` is now 0 (the bonus line is not shown at all). The all-different-ON override (`allDifferentOnOverrides.allOneMatch`, 5) is unchanged: say if it should be 0 too.
- Sketcher: default deck uses it; saved decks with the old 3 are moved to 0 (`normalizeScoring`). Also moved there: self-draw / lock 2 -> 1, 3+ Pure Triples 10 -> 0.
