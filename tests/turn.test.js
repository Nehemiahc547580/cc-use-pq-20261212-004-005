import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import {counter} from '../service/register.js';
import {trainView,turnStations} from '../line/routes.js';
import {meetsAt} from '../boarding/handover.js';

const fixture=(t,path=':memory:')=>{
  const model=counter(path,()=>new Date('2026-12-12T02:00:00Z'));
  t.after(()=>model.close());
  return model;
};
function desk(model) {
  let index=0;
  return (kind,input,code=null)=>
    model.change(kind,'operation-'+(++index),{revision:code?model.ticket(code).revision:undefined,...input},code);
}
function fail(code,fn) {
  assert.throws(fn,error=>{assert.equal(error.code,code);return true;});
}

test('turn sequence keeps dwell and mirrored interval minutes',()=>{
  const express=trainView('express',true);
  assert.equal(express.stations.length,5);
  assert.equal(express.turn.dwell,12);
  assert.deepEqual(express.stations.map(s=>s.leg),['out','out','turn','back','back']);
  const morning=trainView('morning',true);
  assert.equal(morning.stations.length,9);
  assert.equal(morning.turn.pivot,4);
  assert.equal(morning.stations[4].dwell,15);
  // 镜像区间耗时：返程相邻两站分钟差与去程一致
  const gaps=stops=>stops.slice(1).map((s,i)=>s.minute-stops[i].minute-(stops[i+1].dwell??0));
  const built=turnStations({id:'morning',stations:[
    {id:'a',minute:0},{id:'b',minute:22},{id:'c',minute:43}]} ,15);
  assert.equal(built[3].minute-built[2].minute,15+21);
  assert.equal(built[4].minute-built[3].minute,22);
});

test('enable is idempotent and disable follows revision and 409 rules',t=>{
  const model=fixture(t);
  const first=model.turnChange('enable','turn-enable-1',{train:'express'});
  assert.equal(first.turn.enabled,true);
  assert.equal(first.turn.dwell,12);
  // 同一操作号回执复用
  assert.equal(model.turnChange('enable','turn-enable-1',{train:'express'}).reused,true);
  fail('turn_active',()=>model.turnChange('enable','turn-enable-2',{train:'express'}));
  fail('turn_inactive',()=>model.turnChange('disable','turn-disable-1',{train:'evening'}));
  // 无返程票时可撤回
  const done=model.turnChange('disable','turn-disable-2',{train:'express',revision:1});
  assert.equal(done.turn.enabled,false);
  assert.equal(model.route('express').stops.length,3);
});

test('disable is refused with 409 while valid return-section tickets exist',t=>{
  const model=fixture(t);
  const act=desk(model);
  model.turnChange('enable','turn-enable-x',{train:'express'});
  const outbound=act('book',{train:'express',fromIndex:0,throughIndex:2,seat:'C02',passenger:'去程',activity:'kiln'});
  const back=act('book',{train:'express',fromIndex:3,throughIndex:4,seat:'C03',passenger:'返程',activity:''});
  const tour=act('book',{train:'express',fromIndex:1,throughIndex:3,seat:'C01',passenger:'环游',activity:'craft'});
  let blocked;
  try{model.turnChange('disable','turn-disable-x',{train:'express',revision:1});}
  catch(error){blocked=error;}
  assert.equal(blocked.status,409);
  assert.equal(blocked.code,'return_tickets');
  assert.deepEqual(blocked.details.tickets.sort(),[back.code,tour.code]);
  // 取消全部返程区段票后允许撤回（纯去程票不阻塞）
  act('cancel',{},back.code);
  act('cancel',{},tour.code);
  assert.doesNotThrow(()=>model.turnChange('disable','turn-disable-x2',{train:'express',revision:1}));
  assert.ok(model.ticket(outbound.code));
});

test('tickets issued before enabling map losslessly to outward stop order',t=>{
  const model=fixture(t);
  const act=desk(model);
  const {code}=act('book',{train:'express',from:'gate',through:'yard',seat:'C01',passenger:'老票',activity:'kiln'});
  const before=model.ticket(code);
  model.turnChange('enable','turn-enable-legacy',{train:'express'});
  const after=model.ticket(code);
  assert.deepEqual(after.span,before.span);
  assert.deepEqual([after.span.a,after.span.b],[0,2]);
  // 传统站点代号参数仍然可用（匹配首次停靠）
  act('board',{stop:'gate'},code);
  act('arrive',{stop:'yard'},code);
  assert.equal(model.ticket(code).state,'arrived');
});

test('tour ticket holds one seat across both legs and is hidden from outward alighting list',t=>{
  const model=fixture(t);
  const act=desk(model);
  model.turnChange('enable','turn-enable-tour',{train:'express'});
  const tour=act('book',{train:'express',fromIndex:1,throughIndex:3,seat:'C01',passenger:'观光客',activity:'craft'});
  // 河磨去程(1)→砖窑(2) 与 砖窑(2)→河磨返程(3) 两段同一席位均被占用
  const grid=model.grid('express');
  assert.equal(grid[1].seats[0].open,false);
  assert.equal(grid[2].seats[0].open,false);
  assert.equal(grid[0].seats[0].open,true);
  act('board',{stop:'1'},tour.code);
  const millOut=model.station('express','1');
  assert.deepEqual(millOut.due,[]);
  assert.deepEqual(millOut.boarded.map(r=>r.code),[tour.code]);
  // 去程河磨站不得提前核销/下车
  fail('arrival_stop',()=>act('arrive',{stop:'1'},tour.code));
  // 折返站：环游客属留乘，不在待下车名单
  const pivot=model.station('express','2');
  assert.deepEqual(pivot.due.map(r=>r.code),[]);
  assert.deepEqual(model.handover('express','2').remaining.map(r=>r.code),[tour.code]);
  // 只有返程河磨站是票面到站
  act('arrive',{stop:'3'},tour.code);
  const used=act('use',{stop:'3'},tour.code);
  assert.equal(used.activityUsed.stop,'mill');
  fail('wrong_activity_stop',()=>act('use',{stop:'1'},tour.code));
});

test('pivot handover blocks return boarding until outward passenger alights',t=>{
  const model=fixture(t);
  const act=desk(model);
  model.turnChange('enable','turn-enable-handover',{train:'express'});
  const tour=act('book',{train:'express',fromIndex:1,throughIndex:3,seat:'C01',passenger:'环游',activity:'craft'});
  const outward=act('book',{train:'express',fromIndex:0,throughIndex:2,seat:'C02',passenger:'砖窑客',activity:'kiln'});
  const returning=act('book',{train:'express',fromIndex:3,throughIndex:4,seat:'C02',passenger:'返程客',activity:''});
  act('board',{stop:'1'},tour.code);
  act('board',{stop:'0'},outward.code);
  // 折返站待下车只有去程旅客，环游客留乘
  assert.deepEqual(model.station('express','2').due.map(r=>r.code),[outward.code]);
  // 去程未确认下车前，同席返程旅客禁止上车
  fail('seat_in_use',()=>act('board',{stop:'3'},returning.code));
  assert.equal(model.station('express','3').waiting[0].previous,outward.code);
  // 全部去程下车确认后，返程可上车；环游客继续保有 C01 无需重检
  act('arrive',{stop:'2'},outward.code);
  act('board',{stop:'3'},returning.code);
  assert.equal(model.ticket(returning.code).state,'boarded');
  assert.equal(model.ticket(tour.code).state,'boarded');
  const pair=model.handover('express','3').pairs.find(p=>p.accepts===returning.code);
  assert.deepEqual(pair,{seat:'C02',relinquishes:outward.code,accepts:returning.code,departed:true,alighted:true});
});

test('venue shares physical capacity across legs but redemption binds the exact call',t=>{
  const model=fixture(t);
  const act=desk(model);
  model.turnChange('enable','turn-enable-venue',{train:'express'});
  const outward=act('book',{train:'express',fromIndex:0,throughIndex:1,seat:'C01',passenger:'去河磨',activity:'craft'});
  const homeward=act('book',{train:'express',fromIndex:2,throughIndex:3,seat:'C02',passenger:'返河磨下',activity:'craft'});
  const venue=()=>model.venue('mill').activities[0];
  assert.equal(venue().reserved,2);
  // 去程票在去程河磨站（第2次停靠）核销
  act('board',{stop:'0'},outward.code);
  act('arrive',{stop:'1'},outward.code);
  act('use',{stop:'1'},outward.code);
  // 返程票未到站前不能核销
  fail('not_arrived',()=>act('use',{stop:'3'},homeward.code));
  // 站台界面只列本次停靠可核销的票
  assert.deepEqual(model.station('express','1').activities[0].waiting,[]);
  act('board',{stop:'2'},homeward.code);
  // 在途中时返程河磨站暂无待核销
  assert.deepEqual(model.station('express','3').activities[0].waiting,[]);
  act('arrive',{stop:'3'},homeward.code);
  // 抵达绑定的返程停靠后才进入待核销名单
  assert.deepEqual(model.station('express','3').activities[0].waiting,[homeward.code]);
  act('use',{stop:'3'},homeward.code);
  assert.equal(model.ticket(homeward.code).activity.used.stop,'mill');
  const bookings=venue().bookings;
  assert.deepEqual(bookings.map(b=>b.legTitle).sort(),['去程','返程']);
  assert.ok(model.venueText('mill').includes('返程'));
});

test('pure outward, pure return and tour spans all settle on half-open segments',t=>{
  const model=fixture(t);
  const act=desk(model);
  model.turnChange('enable','turn-enable-spans',{train:'morning'});
  const out=act('book',{train:'morning',fromIndex:0,throughIndex:1,seat:'C01',passenger:'纯去程',activity:''});
  const back=act('book',{train:'morning',fromIndex:6,throughIndex:8,seat:'C01',passenger:'纯返程',activity:''});
  const tour=act('book',{train:'morning',fromIndex:1,throughIndex:7,seat:'C02',passenger:'环游',activity:''});
  // 同席纯去程 [0,1) 与纯返程 [6,8) 不冲突
  assert.equal(model.ticket(out.code).seat,model.ticket(back.code).seat);
  // 环游 [1,7) 连续占用六段
  const flow=model.flow('morning');
  const occupied=flow.segments.filter(s=>s.booked>0).map(s=>s.fromIndex+'-'+s.throughIndex);
  assert.deepEqual(occupied,['0-1','1-2','2-3','3-4','4-5','5-6','6-7','7-8']);
  const evidence=model.segment('morning','2','3');
  assert.equal(evidence.held[0].seat,'C02');
  assert.match(evidence.caption,/砖窑站/);
  assert.equal(evidence.held[0].uses[0].code,tour.code);
  // 返程首段凭据从折返站开始裁剪
  const backEvidence=model.segment('morning','4','5');
  assert.match(backEvidence.held[0].uses[0].from,/松林站（折返站）/);
  // 负荷统计按具体停靠次序
  const pivotCall=flow.calls.find(c=>c.leg==='turn');
  assert.equal(pivotCall.continuing,1);
  assert.ok(meetsAt(trainView('morning',true),model.ticket(back.code),6,'start'));
});

test('printed ticket and handover text distinguish outward and return calls',t=>{
  const model=fixture(t);
  const act=desk(model);
  model.turnChange('enable','turn-enable-text',{train:'express'});
  const tour=act('book',{train:'express',fromIndex:1,throughIndex:3,seat:'C01',passenger:'观光客',activity:'craft'});
  const slip=model.print(tour.code);
  assert.match(slip,/河磨站（去程） → 河磨站（返程）/);
  assert.match(slip,/环游/);
  assert.match(slip,/第2次停靠/);
  const handover=model.handoverText('express','2');
  assert.match(handover,/砖窑站（折返站）/);
});

test('turn configuration survives a SQLite reopen',async t=>{
  const root=await mkdtemp(join(tmpdir(),'rail-turn-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=join(root,'rail.sqlite');
  const first=counter(file);
  first.turnChange('enable','turn-persist-1',{train:'express'});
  const issued=first.change('book','turn-persist-book',
    {train:'express',fromIndex:3,throughIndex:4,seat:'C01',passenger:'持久返程',activity:''});
  first.close();
  const next=fixture(t,file);
  assert.equal(next.route('express').stops.length,5);
  assert.equal(next.ticket(issued.code).span.a,3);
  assert.throws(()=>next.turnChange('disable','turn-persist-disable',{train:'express',revision:1}),
    e=>e.code==='return_tickets');
});

test('turn revision conflicts are rejected like ticket revisions',t=>{
  const model=fixture(t);
  model.turnChange('enable','turn-rev-1',{train:'express'});
  fail('stale',()=>model.turnChange('disable','turn-rev-2',{train:'express',revision:9}));
});
