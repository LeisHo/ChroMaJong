# ChroMaJong hand-frequency simulation (2026-12-13)

Standalone Python Monte Carlo (`sim/mauvesim.py`), no AI in the loop. 78,000 bot games, 4 players, 12-tile hands (4 sets), any complete hand wins. Prototype code unchanged.

## Headline

1. **Color/Number/Shape and Color/Fill/Shape play the same.** Every frequency is within noise of the other. Pick Number for readability; balance does not change.
2. **Proposed points (C/N/S, all-different sets off), +1 per halving of frequency vs an ordinary win:**

| Hand | Share of wins | Points |
|---|---|---|
| Ordinary complete hand | 100% | 0 (base) |
| Concealed (no claimed sets) | 46% | +1 |
| Self-draw | 24% | +2 |
| Exactly 2 values of a property (any) | 4.5% | +4 |
| 1+ special triple (Clover/Moon/Sun) | 4.8% | +4 |
| All sets 1-match | 15% | +3 |
| All sets 2-match | 1.2% | +6 |
| Single value of a property (any) | 2.0% | +6 (per property: color 7, number 7, shape 8) |
| 3+ Pure Triples | 0.12% | +10 |
| 2+ special triples | 0.075% | +10 to 11 |
| All Pure Triples | not seen in 12k games (seen once in C/F/S) | ~+14 (estimate) |
| All 3 special triples + 1 set | not seen | ≥+14, suggest +16 |
| Jackpot "Truly Bad Hand" | 2.1% when chased, 0.017% when nobody chases | +6 by the rule; see note |

3. **The jackpot is too easy if people chase it.** A player who starts chasing it from a scattered deal completes it about half as often as a normal player completes any hand. The doubling rule then gives it only +6. If you want it to be a 15-20 point jackpot, it needs a harder condition (for example, all 12 tiles self-drawn, or a cap on how early it can be declared).
4. **All-different sets (optional kind) make the deck easier to complete** and push concealed wins from 46% to 58%. "All 1-match" gets 2 points rarer (3 -> 5) and "two values" gets rarer (4 -> 6).
5. **The 4-property deck can't use this jackpot.** With 4 properties, 9 tiles with no set are easy (27% of wins). Fine only for the 3-property decks.

## Bot assumptions (these drive the numbers)

- Discard: keeps the hand that places the most tiles into 4 groups (complete set 3, pair whose third tile is still live 2+, single 1), weighted slightly by how many copies of the needed tile are unseen.
- Claims: always claim a discard to win (closest seat first). Pong / chow only if it advances the hand by at least half a tile-equivalent.
- Pattern chasers: at the deal, if 8+ of 11 tiles share a value of one property, that bot chases a single-value hand (penalises off-value tiles, only claims on-value sets). This is why single-value hands are 2% instead of 0.03%.
- Jackpot chasers: if at the deal 9+ of 11 tiles already fit the jackpot (cap tiles + distinct specials), the bot goes for it (~17% of seats), never claims, and only discards to keep the largest jackpot shape. 9 standard tiles must be **distinct** types.
- Nobody chases Pure Triples or special triples, so those numbers are a floor on how common they are with human players (points for them are upper bounds).
- Specials only form Pure Triples. Specials keep their color and fill/number for single-value and two-value hands, and never match a standard shape.

## Full table (share of wins · rule points; "0 (≥n)" = never seen, so at least n points)

C/N/S and C/F/S = 3-property decks, 27 types x4 + 4 of each special (120 tiles). Baseline = current 4-property deck (81 x4 + 6 specials). "No chasing" = no flush or jackpot chasers.

| Pattern | Color/Number/Shape | Color/Fill/Shape | C/N/S + all-diff sets | C/F/S + all-diff sets | 4-prop baseline | C/N/S no chasing | C/F/S no chasing |
|---|---|---|---|---|---|---|---|
| Games (wins / draws) | 12000 (11991/9) | 12000 (11995/5) | 12000 (11993/7) | 12000 (11995/5) | 12000 (12000/0) | 6000 (6000/0) | 6000 (6000/0) |
| Any complete hand | 100% · 0 | 100% · 0 | 100% · 0 | 100% · 0 | 100% · 0 | 100% · 0 | 100% · 0 |
| All 1-match sets | 15.3% · 3 | 15.2% · 3 | 4.35% · 5 | 4.58% · 4 | 4.03% · 5 | 16.1% · 3 | 16.6% · 3 |
| All 2-match sets | 1.18% · 6 | 1.43% · 6 | 0.342% · 8 | 0.392% · 8 | 1.42% · 6 | 1.47% · 6 | 1.22% · 6 |
| All 3-match sets (4-prop only) | 0 (≥14) | 0 (≥14) | 0 (≥14) | 0 (≥14) | 0.0167% · 13 | 0 (≥13) | 0 (≥13) |
| All all-different sets | 0 (≥14) | 0 (≥14) | 0.834% · 7 | 0.917% · 7 | 0 (≥14) | 0 (≥13) | 0 (≥13) |
| All Pure Triples | 0 (≥14) | 0.00834% · 14 | 0 (≥14) | 0 (≥14) | 0 (≥14) | 0 (≥13) | 0 (≥13) |
| 3+ Pure Triples | 0.117% · 10 | 0.125% · 10 | 0.0584% · 11 | 0.025% · 12 | 0 (≥14) | 0.0333% · 12 | 0.0167% · 13 |
| 1+ special triple | 4.76% · 4 | 4.77% · 4 | 4.73% · 4 | 4.76% · 4 | 1.69% · 6 | 5.93% · 4 | 6.03% · 4 |
| 2+ special triples | 0.0751% · 10 | 0.025% · 12 | 0.0334% · 12 | 0.0333% · 12 | 0.00833% · 14 | 0.05% · 11 | 0.05% · 11 |
| All 3 special triples + 1 set | 0 (≥14) | 0 (≥14) | 0 (≥14) | 0 (≥14) | 0 (≥14) | 0 (≥13) | 0 (≥13) |
| Single value: color | 0.734% · 7 | 0.684% · 7 | 0.5% · 8 | 0.367% · 8 | 1.56% · 6 | 0.0167% · 13 | 0.0167% · 13 |
| Single value: number | 0.976% · 7 | 0 (≥14) | 0.575% · 7 | 0 (≥14) | 1.47% · 6 | 0.0167% · 13 | 0 (≥13) |
| Single value: fill | 0 (≥14) | 0.7% · 7 | 0 (≥14) | 0.509% · 8 | 1.47% · 6 | 0 (≥13) | 0.0167% · 13 |
| Single value: shape | 0.334% · 8 | 0.442% · 8 | 0.183% · 9 | 0.317% · 8 | 1.2% · 6 | 0 (≥13) | 0 (≥13) |
| Single value (any property) | 2.04% · 6 | 1.83% · 6 | 1.26% · 6 | 1.19% · 6 | 5.69% · 4 | 0.0333% · 12 | 0.0333% · 12 |
| Exactly 2 values: color | 1.59% · 6 | 1.64% · 6 | 0.392% · 8 | 0.459% · 8 | 0.925% · 7 | 1.77% · 6 | 1.55% · 6 |
| Exactly 2 values: number | 1.45% · 6 | 0 (≥14) | 0.517% · 8 | 0 (≥14) | 0.967% · 7 | 1.63% · 6 | 0 (≥13) |
| Exactly 2 values: fill | 0 (≥14) | 1.61% · 6 | 0 (≥14) | 0.609% · 7 | 0.942% · 7 | 0 (≥13) | 1.97% · 6 |
| Exactly 2 values: shape | 1.52% · 6 | 1.4% · 6 | 0.484% · 8 | 0.45% · 8 | 0.658% · 7 | 1.8% · 6 | 1.42% · 6 |
| Exactly 2 values (any, no single) | 4.5% · 4 | 4.59% · 4 | 1.38% · 6 | 1.51% · 6 | 3.41% · 5 | 5.15% · 4 | 4.9% · 4 |
| Jackpot (Truly Bad Hand) | 2.1% · 6 | 2.02% · 6 | 1.26% · 6 | 1.29% · 6 | 27.1% · 2 | 0.0167% · 13 | 0 (≥13) |
| Concealed | 45.9% · 1 | 45.9% · 1 | 57.6% · 1 | 58.1% · 1 | 48.2% · 1 | 47.2% · 1 | 47% · 1 |
| Self-draw | 24.4% · 2 | 24.4% · 2 | 24.8% · 2 | 24.5% · 2 | 23% · 2 | 24.9% · 2 | 26.1% · 2 |

Exhaustive draws are under 0.1% in all decks, so almost every game produces a winner.

---

# Update 2026-12-14: harder jackpot and payment rule

## Payment rule (Leis)

Self-draw win: every other player pays a share of the hand's points. Win on a claimed discard: the player who discarded it pays all of it. This changes who pays, not how often hands happen, so none of the frequencies above change.

## Balanced jackpot test (Color/Number/Shape deck)

New condition tested: the 9 standard tiles are distinct and set-free (no three form any set, all-different included) **and** have exactly 3 of each value in two of the three properties, plus one Sun, one Moon and one Clover. Checked by brute force: 486 of the 2,106 set-free 9-tile patterns qualify. No claimed sets allowed.

Jackpot chasers: a bot goes for it when 9 of its 11 dealt tiles already fit the balanced shape (~11% of seats; ~17% under the old rule). The "aggressive" rows use 8 of 11 (~54% of seats), which is far more chasing than real players would do, so they're a floor for the points.

| Jackpot rule | Games | Share of wins | 1 in | Points (+1 per halving) |
|---|---|---|---|---|
| Old: set-free only, winning tile may be claimed | 12,000 | 2.1% | 48 | 6 |
| Balanced, winning tile may be claimed | 12,000 | 0.62% | 162 | 7 |
| **Balanced, winning tile must also be self-drawn** | 12,000 | 0.13% | 750 | **10** |
| Balanced, claimable, aggressive chasers | 6,000 | 5.0% | 20 | 4 |
| Balanced, self-draw only, aggressive chasers | 6,000 | 1.6% | 64 | 6 |
| Old rule, nobody chases (only happens by accident) | 6,000 | 0.017% | 6,000 | 13 |

Notes:
- Balanced + self-draw-only is the hardest version: about 16x rarer than the old rule, worth about +10. Only 16 jackpots were seen, so read it as +9 to +10.
- A single attempt rarely pays off. Under balanced + self-draw, a chasing seat completes the jackpot in about 0.3% of attempts, while an ordinary seat wins about 25% of games. For chasing to be worth it, the jackpot has to pay roughly 80x an ordinary win, which is more than +10 gives you.
- Strictly by the doubling rule, the jackpot lands at +10, not 15 to 20. Making it a fixed "limit" payout (like a Mahjong limit hand) instead of using the rule is a design choice the simulation can't make for you.
