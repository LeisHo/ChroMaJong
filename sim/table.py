import json,glob,math
cfgs=[('cns_ad0','Color/Number/Shape'),('cfs_ad0','Color/Fill/Shape'),('cns_ad1','C/N/S + all-diff sets'),('cfs_ad1','C/F/S + all-diff sets'),('full_ad0','4-prop baseline'),('cns_plain','C/N/S no chasing'),('cfs_plain','C/F/S no chasing')]
data={}
for k,_ in cfgs:
    g=dr=0;w=[]
    for f in glob.glob(f'out/{k}_*.json'):
        d=json.load(open(f));g+=d['games'];dr+=d['draws'];w+=d['wins']
    data[k]=(g,dr,w)
pats=[('Any complete hand',lambda w:True),
('All 1-match sets',lambda w:w.get('all_1match')),
('All 2-match sets',lambda w:w.get('all_2match')),
('All 3-match sets (4-prop only)',lambda w:w.get('all_3match')),
('All all-different sets',lambda w:w.get('all_0match')),
('All Pure Triples',lambda w:w.get('all_pure')),
('3+ Pure Triples',lambda w:w.get('max_pure',0)>=3),
('1+ special triple',lambda w:w.get('special_triples',0)>=1),
('2+ special triples',lambda w:w.get('special_triples',0)>=2),
('All 3 special triples + 1 set',lambda w:w.get('special_triples',0)==3),
('Single value: color',lambda w:'color' in w.get('single',[])),
('Single value: number',lambda w:'count' in w.get('single',[])),
('Single value: fill',lambda w:'fill' in w.get('single',[])),
('Single value: shape',lambda w:'shape' in w.get('single',[])),
('Single value (any property)',lambda w:bool(w.get('single'))),
('Exactly 2 values: color',lambda w:'color' in w.get('two',[])),
('Exactly 2 values: number',lambda w:'count' in w.get('two',[])),
('Exactly 2 values: fill',lambda w:'fill' in w.get('two',[])),
('Exactly 2 values: shape',lambda w:'shape' in w.get('two',[])),
('Exactly 2 values (any, no single)',lambda w:bool(w.get('two')) and not w.get('single')),
('Jackpot (Truly Bad Hand)',lambda w:w['jackpot']),
('Concealed',lambda w:w['concealed']),
('Self-draw',lambda w:w['self_draw']),
]
def cell(n,W):
    if W==0: return '-'
    if n==0: return f'0 (≥{math.ceil(math.log2(W))})'
    f=n/W
    return f'{100*f:.3g}% · {round(math.log2(1/f))}'
hdr='| Pattern | '+' | '.join(n for _,n in cfgs)+' |'
print(hdr); print('|'+'---|'*(len(cfgs)+1))
g_row='| Games (wins / draws) | '+' | '.join(f'{data[k][0]} ({len(data[k][2])}/{data[k][1]})' for k,_ in cfgs)+' |'
print(g_row)
for name,fn in pats:
    cells=[]
    for k,_ in cfgs:
        g,dr,w=data[k]; W=len(w)
        n=sum(1 for x in w if fn(x))
        cells.append(cell(n,W))
    if all(c.startswith('0 (') or c=='-' for c in cells[:5]) and 'Number' in name or ('fill' in name and False): pass
    print(f'| {name} | '+' | '.join(cells)+' |')
