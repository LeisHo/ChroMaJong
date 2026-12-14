# ChroMaJong: Mechanics and Scoring Brief

*Current design as of 2026-12-14 (rule changes 1 to 3 added later the same day). This replaces the prototype rules in `GAME_DESIGN.md` wherever they differ. The prototype code has not been updated yet.*

MauveJaune plays like Mahjong (draw, discard, claim discards, build a hand of sets), but the sets are made the way you make them in Set: by matching and differing properties.

---

## 1. The tiles (120)

Each standard tile has **3 properties** with 3 values each:

| Property | Values |
|---|---|
| Color | red, blue, yellow |
| Number | 1, 2, 3 |
| Shape | circle, triangle, square |

- **27 standard types × 4 copies = 108 tiles.**
- **3 special tiles × 4 copies = 12 tiles:** Red Clover, Blue Moon, Yellow Sun.
  - Specials have a color (and count as number 1), so they count toward color and number hand bonuses.
  - Specials only ever form Pure Triples with themselves. They never match a standard shape.
- Fill was dropped in favor of Number, because numbers are easier to read on a tile. In simulation the two play the same.

## 2. Sets (groups of 3)

For a set, every property must be **all the same** or **all different** across the 3 tiles (the classic Set rule).

| Set | What matches | Who may claim a discard for it |
|---|---|---|
| **Pure Triple** | 3 identical tiles | Any player ("Pong") |
| **2-match** | 2 properties same, 1 all different | Next player only ("Chow") |
| **1-match** | 1 property same, 2 all different | Next player only |
| **All-different** *(optional)* | Nothing matches, all 3 all different | Next player only, if enabled |

With 3 properties, the old "3-match" set no longer exists, because it would be 3 identical tiles.

## 3. Turn flow

1. Each player holds **11 tiles** (Quick mode: 8).
2. On your turn you draw 1 tile. Then you either declare a win or discard 1 tile.
3. A **claim window** (12 s in the prototype) opens on each discard. Any player can claim it for a Pure Triple or to win. Only the next player can claim it for another kind of set. A claimed set is laid face up (exposed).
   **After a claim, play continues from the claimer:** they discard a tile, then the next player in the circle after the claimer takes their turn. Players sitting between the discarder and the claimer are skipped. (If nobody claims, play simply goes to the next player.)
4. **To win**, you need 12 tiles that split into 4 sets (Quick mode: 9 tiles in 3 sets) and that reach the minimum points. You can also win with the Jackpot hand (section 6).
5. The round ends on a win or when the wall runs out. In simulation, a round without a winner happens less than 0.1% of the time.

## 4. Scoring

**Rule of thumb:** every hand pattern is worth **+1 point each time it gets half as likely** as an ordinary win. All values are whole numbers and come from about 80,000 simulated bot games (see `SIM_REPORT.md`). Bonuses add up.

| Pattern | How often (share of wins) | Points |
|---|---|---|
| Ordinary complete hand | 100% | 0 (base). Winning alone earns no points; bonuses are the only source (decided 2026-12-14). |
| Concealed: the **whole** hand has no claimed sets (self-draw or a win on a claimed discard; no points for individual concealed sets) | 46% | +1 |
| Self-draw (you drew the winning tile) | 24% | +1 |
| All sets are 1-match | 15% | 0 (Leis, 2026-12-14: worth nothing) |
| Exactly 2 values of one property (e.g. only red and blue) | 4.5% | +4 |
| At least 1 special Pure Triple | 4.8% | +4 |
| All sets are 2-match | 1.2% | +6 |
| Single value of one property (e.g. all red) | 2.0% | +6 to +8 *(color 7, number 7, shape 8)* |
| 2 or more special Pure Triples | 0.075% | +10 to +11 |
| All Pure Triples (only when every set is a Pure Triple; 3 of 4 earns nothing) | never seen in the sim | ~+14 *(estimate)* |
| All 3 special triples + 1 more set | never seen in the sim | ~+16 *(estimate)* |

**Special tiles and patterns (decided 2026-12-14):** the Clover, Moon and Sun (and any new special symbols) are ignored by every property-based pattern except color. "All 1-match", "all 2-match", "all Pure Triples", single value / exactly 2 values of number or shape are judged on the standard sets only; a special triple never spoils them and never counts toward them. Specials count toward color patterns (single color, exactly 2 colors) and have their own special-triple tiers. Before this, specials counted as number 1 and as their own shape value.
*Point values:* they come from sims where specials counted in these patterns. About 1 win in 16 holds a special triple, so the shares above move by a few percent at most (well under one halving), so the whole-number values still stand. Re-run `sim/mauvesim.py` with specials excluded if you want exact shares.

**Removed:** the "one of each different tile" bonus (the old 10-point all-unique win). There are also no points for concealed *sets*; only an entirely concealed winning hand earns the concealed bonus.

### Lock-in (+1)

When your hand is **one tile from winning**, you can **lock** it as you discard (like a riichi declaration):

- Only a discard that leaves a hand one tile from a win (reaching the minimum points) can lock. In the table UI, press *Lock hand*, then pick a tile marked lockable and discard it.
- From then on the hand **cannot change**. Each tile you draw that does not win must be discarded right away, and you cannot claim sets from discards (you may still claim a winning discard).
- **Winning with a locked hand is +1**, on top of every other bonus.
- Choice made where the rule was open: locking does **not** require a concealed hand (`MAUVE_SCORING.lock.requiresConcealed = false`). Switch it to `true` to copy the riichi restriction.
- The jackpot is a limit hand, so a lock adds nothing to it.

### Adding a 4th tile to a Pure Triple (+1)

If you hold a **Pure Triple** and **self-draw the 4th identical tile**, you may add it to that set for **+1 point** (`MAUVE_SCORING.kongBonus`, paid per 4-tile set if you win), then you **draw a replacement tile** and your turn continues.

- It works on an exposed Pure Triple and on three identical tiles in your concealed hand (they become an exposed 4-tile set). Special Pure Triples count too.
- Optional: a button (*Add 4th tile*) appears when it is possible. Bots use it.
- Only the tile you just drew counts, never a claimed discard. Not available with a locked hand or an empty wall.
- The 4-tile set still counts as one set for the win check, so the hand is one tile bigger per such set.
- A set made from your own concealed tiles does not break the concealed bonus; upgrading a set you claimed does not undo that it was claimed.

**Status:** these values are **proposals** from the simulation and have not been signed off. The rarest rows are estimates, because the sim saw them too rarely or not at all. Bots don't deliberately chase Pure Triples, so real players may hit those more often than shown.

## 5. Payment

- **Self-draw win:** all the other players split the payment.
- **Win on a claimed discard:** the player who discarded that tile pays the whole amount.

## 6. Jackpot: "Truly Bad Hand"

This is a Thirteen Orphans-style limit hand for very bad deals. **Official version (Leis, 2026-12-14): "balanced".**

- **9 standard tiles, all different types, where no three form any set** (all-different sets included).
- Those 9 tiles must have **exactly 3 of each value in two of the three properties**. 486 of the 2,106 set-free 9-tile patterns qualify.
- Plus **1 Sun, 1 Moon and 1 Clover**.
- **All tiles except the winning one must be self-drawn.** No claimed tiles.
- **The winning tile does not have to be self-drawn by default** (decided 2026-12-14). It is a switch on the jackpot in the Set Sketcher rules (`MAUVE_SCORING.jackpot.winningTileMustBeSelfDrawn`, default off). Points are still open (currently 10).

| Winning tile | How often | Points by the doubling rule |
|---|---|---|
| May be claimed | 1 in 162 wins | +7 |
| Must also be self-drawn | 1 in 750 wins | +10 |
| *(old set-free version, for reference)* | *1 in 48 wins* | *+6* |

Ruled out: requiring a bad hand at the deal (it can't be checked) and declaring the attempt early (it gives away what you're going for).

**Odds of being dealt the hand outright** (12 random tiles from 108 standard tiles plus *s* copies of each special):

| Copies of each special (*s*) | All 3 special triples + 1 set | Balanced jackpot | Special triples are rarer by |
|---|---|---|---|
| 4 *(current default)* | 1 in 31 billion | 1 in 1.3 million | ~24,000x |
| 5 | 1 in 2.7 billion | 1 in 900,000 | ~3,000x |
| 6 | 1 in 460 million | 1 in 710,000 | ~650x |
| 8 | 1 in 38 million | 1 in 535,000 | ~70x |

At every count, the special-triples hand is the rarer of the two to be dealt.

## 7. Open questions

1. **Jackpot points, and whether the winning tile must also be self-drawn.** By the doubling rule, the balanced jackpot is worth +7 (winning tile may be claimed) or +10 (self-drawn). To make it a 15 to 20 point jackpot, it would have to be a fixed "limit" payout outside the rule.
2. **Minimum points to win: now 4 by default (Leis, 2026-12-14; the lobby can change it).** Earlier note:  The old minimum of 6 was set for the prototype's scoring (3 points per Pure Triple, 1 per other set, concealed +4). With the new scale, 6 points would block most ordinary hands. The suggestion is to lower it (to around 0 to 2), or to keep a small amount of base points per set.
3. **Do sets still give base points** (prototype: Pure Triple 3, special +1, others 1), or does everything come from the pattern table above?
4. **Sign off on the bonus values** in section 4, especially the estimated rows (All Pure Triples, all 3 specials).
5. **All-different sets: on or off?** Turning them on makes hands easier (concealed wins rise from 46% to 58%) and shifts some values: all 1-match becomes +5 and two values becomes +6.
6. **Number of specials:** 4 each is the current default but undecided. It changes how rare the special-triple hands are compared with the jackpot (see the dealt-hand table in section 6).
7. **Quick mode (9 tiles in 3 sets)** has not been simulated, so its point values are untested.
8. Claim priority when several players want the same discard, and how a multi-round match is scored.
