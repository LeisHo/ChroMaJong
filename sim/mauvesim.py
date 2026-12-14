"""MauveJaune Monte Carlo hand-frequency simulator (standalone, no LLM in the loop).

Decks:
  cfs  : color x fill x shape (27 types x4) + Clover/Moon/Sun x4  = 120 tiles  (primary)
  full : color x count x fill x shape (81 types x4) + specials x6  = 342 tiles (current prototype)
Specials only form pure triples. They keep color/fill (and count=1 in 'full') for
single-value / two-value patterns; their shape is 'special'.

Usage: python3 mauvesim.py DECK ALLDIFF(0/1) GAMES SEED [CHASE(0/1)]
"""
import random, sys, json, itertools
from collections import Counter

NPLAYERS = 4
GROUPS = 4  # 12-tile hand = 4 sets


class Deck:
    def __init__(self, kind, alldiff):
        self.kind = kind
        self.alldiff = alldiff
        if kind == 'cns':
            self.nprops = 3
            std = list(itertools.product(range(3), repeat=3))  # color, count, shape
            spec = [(0, 0, 3), (1, 0, 3), (2, 0, 3)]  # all specials are count 1
            self.copies_std, self.copies_spec = 4, 4
            self.prop_names = ['color', 'count', 'shape']
        elif kind == 'cfs':
            self.nprops = 3
            std = list(itertools.product(range(3), repeat=3))  # color, fill, shape
            # specials: (color, fill, shape=3)  fill: 0 outline,1 fill,2 hatch
            spec = [(0, 1, 3), (1, 2, 3), (2, 0, 3)]  # clover, moon, sun
            self.copies_std, self.copies_spec = 4, 4
            self.prop_names = ['color', 'fill', 'shape']
        else:
            self.nprops = 4
            std = list(itertools.product(range(3), repeat=4))  # color,count,fill,shape
            spec = [(0, 0, 1, 3), (1, 0, 2, 3), (2, 0, 0, 3)]
            self.copies_std, self.copies_spec = 4, 6
            self.prop_names = ['color', 'count', 'fill', 'shape']
        self.attrs = std + spec
        self.nstd = len(std)
        self.ntypes = len(self.attrs)
        self.special = [i >= self.nstd for i in range(self.ntypes)]
        idx = {a: i for i, a in enumerate(std)}
        n = self.ntypes
        # third[a][b] -> c completing a valid set (respecting alldiff option), else -1
        # third_any: ignoring the alldiff option (used for the jackpot "no set" test)
        self.third = [[-1] * n for _ in range(n)]
        self.third_any = [[-1] * n for _ in range(n)]
        self.match = [[-1] * n for _ in range(n)]  # number of matching props of the set
        for a in range(n):
            for b in range(n):
                if self.special[a] or self.special[b]:
                    if a == b:
                        self.third[a][b] = self.third_any[a][b] = a
                        self.match[a][b] = self.nprops
                    continue
                A, B = self.attrs[a], self.attrs[b]
                C = tuple(x if x == y else 3 - x - y for x, y in zip(A, B))
                m = sum(1 for x, y in zip(A, B) if x == y)
                c = idx[C]
                self.third_any[a][b] = c
                if m == 0 and not alldiff:
                    continue
                self.third[a][b] = c
                self.match[a][b] = m

    def wall(self, rng):
        w = []
        for t in range(self.ntypes):
            w += [t] * (self.copies_spec if self.special[t] else self.copies_std)
        rng.shuffle(w)
        return w


# ---------------------------------------------------------------- hand analysis

def partitions(deck, tiles):
    """All partitions of sorted tile list into sets. Yields list of (a,b,c)."""
    if not tiles:
        yield []
        return
    a = tiles[0]
    rest = tiles[1:]
    seen = set()
    third = deck.third
    for i in range(len(rest)):
        b = rest[i]
        if b in seen:
            continue
        seen.add(b)
        c = third[a][b]
        if c < 0:
            continue
        r2 = rest[:i] + rest[i + 1:]
        try:
            j = r2.index(c)
        except ValueError:
            continue
        # c must not be counted below b's position twice; fine since multiset
        r3 = r2[:j] + r2[j + 1:]
        for p in partitions(deck, r3):
            yield [(a, b, c)] + p


def is_complete(deck, tiles):
    for _ in partitions(deck, sorted(tiles)):
        return True
    return False


def evaluate(deck, tiles, groups, live, memo, target=None):
    """Heuristic: max 'units' placing tiles into `groups` groups.
    set=3, live pair=2+small, single=1. target=(prop,val) -> off-target tiles penalised."""
    key = (tiles, groups)
    v = memo.get(key)
    if v is not None:
        return v
    if groups == 0 or not tiles:
        v = 0.0
        if groups and not tiles:
            v = 0.0
        memo[key] = v
        return v
    a = tiles[0]
    rest = tiles[1:]
    # option: a unused
    best = evaluate(deck, rest, groups, live, memo, target)
    third = deck.third
    seenb = set()
    for i in range(len(rest)):
        b = rest[i]
        if b in seenb:
            continue
        seenb.add(b)
        c = third[a][b]
        if c < 0:
            continue
        r2 = rest[:i] + rest[i + 1:]
        if c in r2:
            j = r2.index(c)
            v = 3.0 + evaluate(deck, r2[:j] + r2[j + 1:], groups - 1, live, memo, target)
            if v > best:
                best = v
        L = live[c]
        if L > 0:
            v = 2.0 + 0.12 * min(L, 4) + evaluate(deck, r2, groups - 1, live, memo, target)
            if v > best:
                best = v
    v = 1.0 + evaluate(deck, rest, groups - 1, live, memo, target)
    if v > best:
        best = v
    memo[key] = best
    return best


def target_penalty(deck, tiles, target):
    if target is None:
        return 0.0
    p, val = target
    return 0.9 * sum(1 for t in tiles if deck.attrs[t][p] != val)


def max_cap(deck, std_tiles):
    """Largest subset of distinct standard types with no 3 forming any set (incl all-different)."""
    types = sorted(set(std_tiles))
    best = [0, ()]
    ta = deck.third_any

    def rec(i, chosen, forbidden):
        if len(chosen) + (len(types) - i) <= best[0]:
            return
        if i == len(types):
            best[0] = len(chosen)
            best[1] = tuple(chosen)
            return
        t = types[i]
        if t not in forbidden:
            nf = set(forbidden)
            for x in chosen:
                nf.add(ta[x][t])
            chosen.append(t)
            rec(i + 1, chosen, nf)
            chosen.pop()
        rec(i + 1, chosen, forbidden)

    rec(0, [], set())
    return best[0], best[1]


BALANCED = False
JP_SELFDRAW = False


def max_cap_balanced(deck, std_tiles):
    """Largest set-free subset of distinct types where, for some pair of properties,
    no value occurs more than 3 times in either property (9 => exactly 3 each)."""
    types = sorted(set(std_tiles))
    ta = deck.third_any
    attrs = deck.attrs
    best = 0
    for pa, pb in itertools.combinations(range(deck.nprops), 2):
        bb = [0]

        def rec(i, chosen, forbidden, ca, cb):
            if len(chosen) + (len(types) - i) <= bb[0]:
                return
            if i == len(types):
                bb[0] = len(chosen)
                return
            t = types[i]
            va, vb = attrs[t][pa], attrs[t][pb]
            if t not in forbidden and ca[va] < 3 and cb[vb] < 3 and len(chosen) < 9:
                nf = set(forbidden)
                for x in chosen:
                    nf.add(ta[x][t])
                chosen.append(t)
                ca[va] += 1; cb[vb] += 1
                rec(i + 1, chosen, nf, ca, cb)
                ca[va] -= 1; cb[vb] -= 1
                chosen.pop()
            rec(i + 1, chosen, forbidden, ca, cb)

        rec(0, [], set(), [0, 0, 0], [0, 0, 0])
        best = max(best, bb[0])
        if best == 9:
            break
    return best


def jackpot_score(deck, tiles):
    if BALANCED:
        std = [t for t in tiles if not deck.special[t]]
        sp = len(set(t for t in tiles if deck.special[t]))
        return min(max_cap_balanced(deck, std), 9) + sp
    return _jackpot_score(deck, tiles)


def _jackpot_score(deck, tiles):
    std = [t for t in tiles if not deck.special[t]]
    sp = len(set(t for t in tiles if deck.special[t]))
    c, _ = max_cap(deck, std)
    return min(c, 9) + sp


def is_jackpot(deck, tiles):
    if len(tiles) != 12:
        return False
    sp = sorted(t for t in tiles if deck.special[t])
    if sp != list(range(deck.nstd, deck.ntypes)):
        return False
    std = [t for t in tiles if not deck.special[t]]
    if len(set(std)) != 9:
        return False
    if BALANCED:
        return max_cap_balanced(deck, std) == 9
    c, _ = max_cap(deck, std)
    return c == 9


# ---------------------------------------------------------------- players

class Player:
    def __init__(self, seat):
        self.seat = seat
        self.hand = []
        self.exposed = []  # list of (a,b,c)
        self.mode = 'normal'  # 'normal' | 'jackpot'
        self.target = None
        self.claimed_any = False


class Game:
    def __init__(self, deck, rng, chase, jp_threshold):
        self.deck = deck
        self.rng = rng
        self.chase = chase
        self.jp_threshold = jp_threshold

    def live_counts(self, p):
        d = self.deck
        live = [d.copies_spec if d.special[t] else d.copies_std for t in range(d.ntypes)]
        for t in self.visible:
            live[t] -= 1
        for t in p.hand:
            live[t] -= 1
        return live

    def hand_value(self, p, tiles, groups, live, memo):
        tiles = tuple(sorted(tiles))
        if p.mode == 'jackpot':
            return jackpot_score(self.deck, tiles)
        return evaluate(self.deck, tiles, groups, live, memo) - target_penalty(self.deck, tiles, p.target)

    def choose_discard(self, p):
        groups = GROUPS - len(p.exposed)
        live = self.live_counts(p)
        memo = {}
        best, bestv = None, -1e9
        for t in set(p.hand):
            h = list(p.hand)
            h.remove(t)
            v = self.hand_value(p, h, groups, live, memo) + self.rng.random() * 0.01
            if v > bestv:
                bestv, best = v, t
        return best

    def pick_target(self, p):
        if not self.chase:
            return None
        d = self.deck
        best = None
        for prop in range(d.nprops):
            cnt = Counter(d.attrs[t][prop] for t in p.hand)
            val, n = cnt.most_common(1)[0]
            if prop == d.nprops - 1 and val == 3:
                continue
            if n >= 8 and (best is None or n > best[2]):
                best = (prop, val, n)
        return (best[0], best[1]) if best else None

    def can_win_with(self, p, tiles, self_draw=True):
        if is_complete(self.deck, tiles):
            return 'normal'
        if JP_SELFDRAW and not self_draw:
            return None
        if not p.exposed and is_jackpot(self.deck, tiles):
            return 'jackpot'
        return None

    def claim_gain(self, p, d, pair):
        x, y = pair
        groups = GROUPS - len(p.exposed)
        live = self.live_counts(p)
        memo = {}
        cur = self.hand_value(p, p.hand, groups, live, memo)
        h = list(p.hand)
        h.remove(x)
        h.remove(y)
        if p.target is not None:
            pr, val = p.target
            if any(self.deck.attrs[t][pr] != val for t in (x, y, d)):
                return -1
        best = -1e9
        for t in set(h):
            h2 = list(h)
            h2.remove(t)
            v = 3.0 + self.hand_value(p, h2, groups - 1, live, memo)
            best = max(best, v)
        return best - cur

    def play(self):
        d = self.deck
        rng = self.rng
        wall = d.wall(rng)
        players = [Player(i) for i in range(NPLAYERS)]
        for p in players:
            p.hand = [wall.pop() for _ in range(3 * GROUPS - 1)]
            if jackpot_score(d, p.hand) >= self.jp_threshold:
                p.mode = 'jackpot'
            else:
                p.target = self.pick_target(p)
        self.visible = []
        cur = 0
        need_draw = True
        while True:
            p = players[cur]
            if need_draw:
                if not wall:
                    return None
                t = wall.pop()
                p.hand.append(t)
                w = self.can_win_with(p, p.hand)
                if w:
                    return self.record(p, w, self_draw=True)
            disc = self.choose_discard(p)
            p.hand.remove(disc)
            self.visible.append(disc)
            # claims: win (closest first)
            order = [(cur + k) % NPLAYERS for k in range(1, NPLAYERS)]
            for s in order:
                q = players[s]
                w = self.can_win_with(q, q.hand + [disc], self_draw=False)
                if w:
                    q.hand.append(disc)
                    self.visible.pop()
                    return self.record(q, w, self_draw=False)
            claimed = None
            # pong (any player, closest first), then chow by next player
            for s in order:
                q = players[s]
                if q.mode == 'jackpot':
                    continue
                if q.hand.count(disc) >= 2 and not d.special[disc] or (d.special[disc] and q.hand.count(disc) >= 2):
                    if self.claim_gain(q, disc, (disc, disc)) >= 0.5:
                        claimed = (q, (disc, disc))
                        break
            if claimed is None:
                q = players[order[0]]
                if q.mode != 'jackpot':
                    best = None
                    hs = set(q.hand)
                    for x in hs:
                        y = d.third[x][disc]
                        if y < 0 or y == x == disc or x == disc or y == disc:
                            continue
                        if y in hs and (x < y):
                            g = self.claim_gain(q, disc, (x, y))
                            if g >= 0.5 and (best is None or g > best[0]):
                                best = (g, (x, y))
                    if best:
                        claimed = (q, best[1])
            if claimed:
                q, (x, y) = claimed
                q.hand.remove(x)
                q.hand.remove(y)
                q.exposed.append(tuple(sorted((x, y, disc))))
                q.claimed_any = True
                self.visible += [x, y]  # disc already visible
                cur = q.seat
                need_draw = False
                continue
            cur = (cur + 1) % NPLAYERS
            need_draw = True

    # ------------------------------------------------------------ classification
    def record(self, p, how, self_draw):
        d = self.deck
        tiles = p.hand + [t for m in p.exposed for t in m]
        r = {'self_draw': self_draw, 'concealed': not p.exposed, 'mode': p.mode,
             'target': p.target is not None, 'claimed_win': not self_draw}
        if how == 'jackpot':
            r['jackpot'] = True
            return r
        r['jackpot'] = False
        exp_kinds = [d.match[m[0]][m[1]] for m in p.exposed]
        kinds_options = []
        for part in partitions(d, sorted(p.hand)):
            kinds_options.append(exp_kinds + [d.match[s[0]][s[1]] for s in part])
        np_ = d.nprops
        def any_all(k):
            return any(all(x == k for x in ks) for ks in kinds_options)
        r['all_pure'] = any_all(np_)
        for m in range(np_):
            r['all_%dmatch' % m] = any_all(m)
        r['uniform_kind'] = any(len(set(ks)) == 1 for ks in kinds_options)
        nspec = sum(1 for t in set(tiles) if d.special[t])
        r['special_triples'] = nspec
        # max pure triples count among partitions
        r['max_pure'] = max(sum(1 for x in ks if x == np_) for ks in kinds_options)
        # property value counts
        single, two = [], []
        for prop in range(np_):
            vals = set(d.attrs[t][prop] for t in tiles)
            if len(vals) == 1:
                single.append(d.prop_names[prop])
            elif len(vals) == 2:
                two.append(d.prop_names[prop])
        r['single'] = single
        r['two'] = two
        return r


def main():
    kind, alldiff, games, seed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
    chase = int(sys.argv[5]) if len(sys.argv) > 5 else 1
    jp = int(sys.argv[6]) if len(sys.argv) > 6 else 9
    global BALANCED, JP_SELFDRAW
    BALANCED = len(sys.argv) > 7 and sys.argv[7] == '1'
    JP_SELFDRAW = len(sys.argv) > 8 and sys.argv[8] == '1'
    deck = Deck(kind, bool(alldiff))
    rng = random.Random(seed)
    g = Game(deck, rng, chase, jp)
    out = []
    draws = 0
    for _ in range(games):
        r = g.play()
        if r is None:
            draws += 1
        else:
            out.append(r)
    print(json.dumps({'games': games, 'draws': draws, 'wins': out}))


if __name__ == '__main__':
    main()
