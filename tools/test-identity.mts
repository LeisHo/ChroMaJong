// Proof that the identity layer is non-destructive and behaves: scores the same hands with the system off, on, off again.
// Usage (from prototype/lexijong-ai-studio): npx tsx ../../tools/test-identity.mts <decoded saves json>  (decode with tools/decode-saves.mjs)
(globalThis as any).window = { addEventListener(){}, dispatchEvent(){}, location:{hostname:'x',search:''} };
(globalThis as any).document = { documentElement:{ classList:{add(){}}, style:{setProperty(){},removeProperty(){}} }, getElementById(){return null}, addEventListener(){} };
const store: Record<string,string> = {};
(globalThis as any).localStorage = { getItem:(k:string)=>store[k]??null, setItem:(k:string,v:string)=>{store[k]=v}, removeItem(){}, };
import fs from 'node:fs';
import assert from 'node:assert/strict';
const R=new URL('../prototype/lexijong-ai-studio/', import.meta.url).pathname;
const { deckFromVariant } = await import(R+'src/deckPlay.ts');
const { setDeckGame } = await import(R+'shared/deckGame.ts');
const E = await import(R+'shared/mauveEngine.ts');
const SC = await import(R+'shared/mauveScoring.ts');
const I = await import(R+'shared/identity.ts');
const IS = await import(R+'shared/identityScore.ts');
const b = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const v = JSON.parse(b.keys['mauvejaune.sketcher.variants.v1']).variants.find((x:any)=>x.id==='deck_j965e8ahq7d');
setDeckGame(deckFromVariant(v));
const rc = E.getMauveRuleConfig('standard' as any, 4, 4, true, false, 4, undefined);
let n=0; const tile=(key:string)=>({id:'t'+(n++),key,color:'x',count:1,shape:'x'} as any);
const mk=(keys:string[])=>keys.map(tile);
function win(keys:string[], selfDraw=true){
  const p = E.findWinningMauvePartition(mk(keys), [], rc, {selfDraw});
  assert(p, 'no win for '+keys.join(','));
  const score = SC.scoreMauveWin(p.sets, {concealed:true,selfDraw,ruleConfig:rc});
  return {p,score};
}
const x3=(k:string)=>[k,k,k];
const allRedSolid = [...x3('red_circle_small_filled'),...x3('red_square_large_filled'),...x3('red_line_d1_filled'),...x3('red_circle_small_hatched'),'red_line_d1_outlined','red_line_d1_outlined'];
const A = win(allRedSolid); console.log('base total all red', A.score.total, A.score.handBonuses.map((l:any)=>l.label+' '+l.points).join(' | '));
const withPlus = [...x3('red_plus_filled'),...x3('red_circle_small_filled'),...x3('red_square_large_filled'),...x3('red_line_d1_filled'),'red_line_d1_outlined','red_line_d1_outlined'];
const B = win(withPlus); console.log('base total plus', B.score.total);
const clover = [...x3('green_clover_hatchborder_wild'),...x3('red_circle_small_filled'),...x3('red_square_large_filled'),...x3('red_line_d1_filled'),'red_line_d1_outlined','red_line_d1_outlined'];
const Cc = win(clover); console.log('base total clover', Cc.score.total);

const V = (o:any)=>({ ...o });
const off = I.readIdentitySettings({});
assert.equal(off.enabled,false);
const onS = (extra:any={})=>I.readIdentitySettings({chkIdEnabled:true,...extra});
const rng = (seq:number[])=>{let i=0;return ()=>seq[i++%seq.length]};

// ---- seats: dealer = seat 0
const st = I.planIdentity(undefined,1,4,onS(),{rng:rng([0])})!;
console.log('seats dealer',st.dealer, st.players.map((p:any)=>p.parts.map((x:any)=>x.t+':'+(x.symbol??x.value)).join('+')).join(' / '));
// seat 2 = plus (dist 2) -> Plus is red solid
const plusSeat = st.players.findIndex((p:any)=>p.parts[0]?.symbol==='plus');
const cloverSeat = st.dealer!;
const nextWin = (s:any,i:number,r:any)=>IS.withIdentityBonus(r.score,s,i,r.p.sets,onS(),{ruleConfig:rc});
// verify off == base object, on adds lines, off again == base
const o1 = IS.withIdentityBonus(A.score, st, plusSeat, A.p.sets, off, {ruleConfig:rc});
assert.equal(o1, A.score);
const on1 = nextWin(st, plusSeat, A);
console.log('plus seat, all red hand: total',on1.total,'lines',on1.handBonuses.slice(A.score.handBonuses.length).map((l:any)=>l.label+' '+l.points));
const o2 = IS.withIdentityBonus(A.score, st, plusSeat, A.p.sets, off, {ruleConfig:rc});
assert.deepEqual(JSON.stringify(o2), JSON.stringify(A.score));
assert.equal(A.score.total, SC.scoreMauveWin(A.p.sets,{concealed:true,selfDraw:true,ruleConfig:rc}).total);
// own triple
const onB = nextWin(st, plusSeat, B); console.log('plus seat, own plus triple: +', onB.total-B.score.total, onB.handBonuses.slice(B.score.handBonuses.length).map((l:any)=>l.label+' '+l.points));
const onC = nextWin(st, cloverSeat, Cc); console.log('dealer clover set: +', onC.total-Cc.score.total, onC.handBonuses.slice(Cc.score.handBonuses.length).map((l:any)=>l.label+' '+l.points));
// the state is a plain object: turning off drops it and nothing else changes
assert.equal(I.planIdentity(st,2,4,off), undefined);
// ---- dealer rotation across a cycle
let cur:any = undefined; const dl:number[]=[];
for(let r=1;r<=9;r++){ cur = I.planIdentity(cur,r,4,onS(),{rng:rng([0.3,0.6])}); dl.push(cur.dealer); }
console.log('seat dealers over 9 rounds (4 players, cycle=4):', dl.join(','), 'cycles', cur.cycle);
// ---- rolled d12 style A and B
cur=undefined; const S12=onS({selectIdFamily:'rolled',sliderIdCloverFaces:3,chkIdNoDuplicates:true});
const faces=I.buildDieFaces(S12); console.log('die sides',faces.length);
cur=I.planIdentity(undefined,1,4,S12,{rng:Math.random})!;
console.log('rolled A',cur.players.map((p:any)=>p.parts.map((x:any)=>x.t==='clover'?'CLOVER':x.prop+'='+x.value).join('+')).join(' | '));
const SB=onS({selectIdFamily:'rolled',selectIdStyle:'B',selectIdStyleBClover:'stack',chkIdRollRotate:true});
cur=I.planIdentity(undefined,1,4,SB,{rng:Math.random})!; let c2=I.planIdentity(cur,2,4,SB)!;
console.log('B stack r1',cur.players.map((p:any)=>(p.dealer?'D:':'')+p.parts.map((x:any)=>x.t==='clover'?'CLOVER':x.value).join('+')).join(' | '));
console.log('B stack r2',c2.players.map((p:any)=>(p.dealer?'D:':'')+p.parts.map((x:any)=>x.t==='clover'?'CLOVER':x.value).join('+')).join(' | '));
// ---- roles
const SR=onS({selectIdFamily:'roles',selectIdRolesScope:'shared',chkIdRolesDealerStacks:true});
const rs=I.planIdentity(undefined,1,4,SR,{rng:Math.random})!;
console.log('roles shared',JSON.stringify(rs.shared),'dealer',rs.dealer, rs.players.map((p:any)=>p.parts.map((x:any)=>x.t==='clover'?'CLOVER':x.prop+'='+x.value).join('+')).join(' | '));
const rs2=I.planIdentity(rs,2,4,SR)!; console.log('roles r2 same shared',JSON.stringify(rs2.shared)===JSON.stringify(rs.shared),'dealer',rs2.dealer, rs2.players.map((p:any)=>p.parts.map((x:any)=>x.t==='clover'?'CLOVER':x.prop+'='+x.value).join('+')).join(' | '));
console.log('roleDice',JSON.stringify(rs.roll!.roleDice));
// hand matching all three shared values for a role player
const shared=rs.shared!; 

// ---- "Roll the dice: every round" must only re-roll identities. Dealer still moves clockwise (or stays after a win); new dealer + cycle only when the cycle ends.
for (const fam of ['seats','rolled','roles'] as const) {
  const Sx = onS({selectIdFamily:fam, selectIdRollTiming:'round', chkIdRollRotate:false, selectIdStyle:'B'});
  let c:any = I.planIdentity(undefined,1,4,Sx,{rng:Math.random})!;
  const d0=c.dealer, cyc0=c.cycle; const seen:number[]=[c.dealer]; let ids:string[]=[JSON.stringify(c.players.map((p:any)=>p.parts))];
  let changed=0;
  for (let r=2;r<=4;r++){ c=I.planIdentity(c,r,4,Sx,{rng:Math.random})!; assert.equal(c.cycle,cyc0,fam+' cycle must not change inside the cycle'); assert.equal(c.dealer,(seen[seen.length-1]+1)%4,fam+' dealer moves clockwise'); seen.push(c.dealer); const j=JSON.stringify(c.players.map((p:any)=>p.parts)); if(fam!=='seats'&&j!==ids[ids.length-1]) changed++; ids.push(j); }
  assert.equal(seen[0],d0); assert.equal(new Set(seen).size,4,fam+' every seat is dealer once per cycle');
  c=I.planIdentity(c,5,4,Sx,{rng:Math.random})!; assert.equal(c.cycle,cyc0+1,fam+' cycle +1 only at the end'); assert.equal(c.roundInCycle,0);
  // after a win by the dealer: dealer stays, cycle count does not move
  const Sk = onS({selectIdFamily:fam, selectIdRollTiming:'round', chkIdDealerKeeps:true, selectIdStyle:'B'});
  let k:any = I.planIdentity(undefined,1,4,Sk,{rng:Math.random})!; const kd=k.dealer, kc=k.cycle;
  const k2:any = I.planIdentity(k,2,4,Sk,{rng:Math.random, prevWinnerIndex:kd})!; assert.equal(k2.dealer,kd,fam+' dealer keeps after own win'); assert.equal(k2.cycle,kc);
  const k3:any = I.planIdentity(k2,3,4,Sk,{rng:Math.random, prevWinnerIndex:(kd+1)%4})!; assert.equal(k3.dealer,(kd+1)%4,fam+' moves on after another wins'); assert.equal(k3.cycle,kc);
  console.log(fam,'every-round: dealers',seen.join(','),'identity changed in',changed,'of 3 rounds; keeps ok');
}

// ---- Clover bonus mode: on top of the deck's Clover points (default) vs listed points as the total
{
  const cp = win(clover).p; const base = cp.score.total;
  const mkSt = (S:any)=>I.planIdentity(undefined,1,4,S,{rng:()=>0})!; // dealer = seat 0 (Clover)
  const bonus = (S:any)=>I.identityBonus(mkSt(S),0,cp.sets,S).total;
  const top = onS({sliderIdCloverDealerPts:2}), tot3 = onS({sliderIdCloverDealerPts:3, selectIdCloverMode:'total', sliderIdCloverDeckPts:2}), tot2 = onS({sliderIdCloverDealerPts:2, selectIdCloverMode:'total'}), tot1 = onS({sliderIdCloverDealerPts:1, selectIdCloverMode:'total'});
  assert.equal(bonus(top),2); assert.equal(bonus(tot3),1); assert.equal(bonus(tot2),0); assert.equal(bonus(tot1),0);
  console.log('clover triple: deck pays',2,'| on top (2 listed) ->',base+bonus(top),'| total 3 ->',base+bonus(tot3),'| total 2 ->',base+bonus(tot2), '(base hand total',base,')');
}
// ---- identity bonus toward the minimum (off by default): rule config copy only when on
{
  const rcx:any = E.getMauveRuleConfig('standard' as any, 4, 4, true, false, 99, undefined);
  const offS = onS(), onMin = onS({chkIdBonusCountsToMin:true});
  const st = I.planIdentity(undefined,1,4,onMin,{rng:()=>0})!;
  I.setIdentitySettingsProvider(()=>onMin);
  rcx.maxPoints = 99;
  const needs = (r:any)=>E.findWinningMauvePartition(mk(clover), [], r, {selfDraw:true});
  const tot = needs(rcx)!.score.total;
  rcx.minWinPoints = tot+1;  assert.equal(needs(rcx)!.meetsThreshold,false,'without bonus below min');
  const rp = I.ruleForPlayer(rcx,st,0); assert.notEqual(rp,rcx);
  I.setIdentitySettingsProvider(()=>offS); assert.equal(needs(I.ruleForPlayer(rcx,st,0))!.meetsThreshold,false,'setting off: the bonus does not count toward the min');
  I.setIdentitySettingsProvider(()=>onMin);
  assert.equal(needs(rp)!.meetsThreshold,true,'with identity bonus counted it reaches the min');
  assert.equal(needs(I.ruleForPlayer(rcx,st,1))!.meetsThreshold,false,'other seat has no Clover bonus');
  I.setIdentitySettingsProvider(null); console.log('counts-toward-min ok');
}
console.log('ALL OK');
