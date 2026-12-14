# ChroMaJong — Game Design Document

Status: draft, reverse-engineered from the prototype code in `prototype/lexijong-ai-studio` (Mauve edition). Anything not in the code is listed under **Open questions** rather than invented.

## 1. Concept

Mahjong's turn structure (draw, discard, claim discards, build a hand of sets) combined with Set's matching logic (each tile has 4 properties; a valid group of 3 is defined by which properties match and which differ).

## 2. Tiles

Four properties, three values each:

| Property | Values |
|---|---|
| Color | red, blue, yellow |
| Count | 1, 2, 3 |
| Form (fill) | outline, fill, hatch |
| Shape | circle, triangle, square |

- 81 standard tile types (3⁴) × **4 copies** each = 324 tiles.
- 3 **special** tiles: Red 4-Leaf Clover (red/1/fill), Blue Moon (blue/1/hatch), Yellow Sun (yellow/1/outline). Default **6 copies** each (configurable 0–12).

## 3. Sets (melds of 3 tiles)

| Set | Rule | Points | Who may claim a discard for it |
|---|---|---|---|
| Pure Triple | 3 identical tiles (4/4 match) | 3 (+1 if special) | Any player ("Pong") |
| 3 Properties Match | 3 match, 1 all-different | 1 | Next player only |
| 2 Properties Match | 2 match, 2 all-different | 1 | Next player only |
| 1 Property Match | 1 matches, 3 all-different | 1 | Next player only |
| All Different | all 4 all-different | 0 by default (option: 1) | Next player only (option) |

Every property must be either all-same or all-different across the 3 tiles (classic Set rule); otherwise it is not a set.

## 4. Turn flow (from the prototype)

Phases: Lobby → Draw → Discard → Claim window → Round over.

1. Active player draws from the wall.
2. Active player discards, or declares a win.
3. A timed claim window opens on the discard. Players may claim it to complete an exposed set (scope per table above) or to win.
4. Round ends on a win (self-draw or claimed discard) or an exhaustive draw when the wall empties.

## 5. Hands and winning

| Preset | Winning hand | Default min. points |
|---|---|---|
| Standard (`standard_12`) | 12 tiles = 4 sets | 6 (options 4/6/8/10) |
| Quick (`quick_9`) | 9 tiles = 3 sets | 6 (options 4/5/6/8) |

A hand wins when it partitions fully into sets and its set points meet the minimum, or it is an **all-unique hand** (every tile a different type).

### Scoring

- Set points (above)
- Concealed bonus: **+4** if no exposed melds
- Self-draw bonus: **+2**
- Hand bonuses:
  - Special pure triple: +1 each
  - All sets the same kind (all 3/2/1-prop or all-different): +1
  - All pure triples, diverse across colors/shapes/numbers: +2
  - All pure triples: +3
  - Two-property patterns (2 colors / shapes / fills / numbers): +6 each
  - Single-property hand (same color / shape / fill / number): +9 each
  - All 3 special triples: +9
  - One of each different tile: 10 pts

## 6. Table options in the prototype

Show rules on screen, per-player helper hints (waits, recommended combos), shared center discard pool (optionally sorted), color-coded discards per player, bots.

## 7. Open questions

- Name: "MauveJaune" vs the prototype's "LexiJong"/"Mauve" edition. Which is the product name?
- Keep the LexiJong word edition in this project, or split it out?
- Target platform: web only, physical tabletop, or both?
- Are 4 copies per standard tile and 6 per special the intended balance?
- Should All Different sets score by default?
- Are hand-bonus values (e.g. +9 single-property) final, or placeholders?
- Claim priority when several players claim the same discard (win vs Pong vs next-player set)?
- Multi-round scoring: how many rounds, and how is a match winner decided?
- Art direction for tiles (the prototype draws them in code).
