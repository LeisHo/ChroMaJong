import json,sys,math
from collections import Counter
files=sys.argv[1:]
games=draws=0; wins=[]
for f in files:
    d=json.load(open(f)); games+=d['games']; draws+=d['draws']; wins+=d['wins']
W=len(wins)
def row(name,n):
    f=n/W if W else 0
    pts = round(math.log2(1/f)) if n else None
    return name,n,f,pts
rows=[]
rows.append(row('any win',W))
nm=[w for w in wins if not w['jackpot']]
for k in ['all_1match','all_2match','all_0match','all_pure']:
    rows.append(row(k,sum(1 for w in nm if w.get(k))))
rows.append(row('uniform kind (any)',sum(1 for w in nm if w['uniform_kind'])))
rows.append(row('>=1 special triple',sum(1 for w in nm if w['special_triples']>=1)))
rows.append(row('>=2 special triples',sum(1 for w in nm if w['special_triples']>=2)))
rows.append(row('3 special triples + 1 set',sum(1 for w in nm if w['special_triples']==3)))
rows.append(row('>=3 pure triples (incl special)',sum(1 for w in nm if w['max_pure']>=3)))
props=set(p for w in nm for p in w['single']+w['two'])
for p in sorted(props):
    rows.append(row('single '+p,sum(1 for w in nm if p in w['single'])))
    rows.append(row('two values '+p,sum(1 for w in nm if p in w['two'])))
rows.append(row('single value (any prop)',sum(1 for w in nm if w['single'])))
rows.append(row('two values (any prop, none single)',sum(1 for w in nm if w['two'] and not w['single'])))
rows.append(row('jackpot',sum(1 for w in wins if w['jackpot'])))
rows.append(row('concealed',sum(1 for w in wins if w['concealed'])))
rows.append(row('self-draw',sum(1 for w in wins if w['self_draw'])))
rows.append(row('concealed + self-draw',sum(1 for w in wins if w['self_draw'] and w['concealed'])))
rows.append(row('winner was flush-chasing',sum(1 for w in wins if w['target'])))
rows.append(row('winner in jackpot mode',sum(1 for w in wins if w['mode']=='jackpot')))
print(f"games {games}  wins {W}  exhaustive draws {draws}")
for n,c,f,p in rows:
    print(f"{n:38s} {c:7d}  {100*f:8.3f}%  1 in {('%.0f'%(1/f)) if c else '-':>8}  pts {p}")
