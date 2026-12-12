import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import {counter} from '../service/register.js';
import {departure,name,route,span,timetable} from '../line/routes.js';
import {active,overlap,seats} from '../line/seats.js';
import {beforeBoard} from '../boarding/handover.js';

const fixture=(t,path=':memory:')=>{
  const model=counter(path,()=>new Date('2026-12-12T02:00:00Z'));
  t.after(()=>model.close());
  return model;
};
const plan={train:'morning',from:'gate',through:'mill',seat:'C01',passenger:'旅客甲',activity:'craft'};
function fail(code,fn) {
  assert.throws(fn,error=>{
    assert.equal(error.code,code);
    return true;
  });
}
function desk(model) {
  let index=0;
  return (kind,input,code=null,key='operation-'+(++index))=>
    model.change(kind,key,{revision:code?model.ticket(code).revision:undefined,...input},code);
}

test('daily directory keeps routes and real times distinct',()=>{
  const index=timetable();
  assert.deepEqual(index.map(row=>row.time),['09:00','14:00','11:00']);
  assert.equal(index[0].from,'城门站');
  assert.equal(index[2].to,'砖窑站');
  assert.deepEqual(Object.keys(index[1]),['id','title','time','from','to']);
  assert.equal(route('morning').stops[3].time,'10:12');
  assert.equal(route('evening').stops[4].time,'15:36');
  assert.equal(route('express').stops.length,3);
  fail('departure',()=>departure('missing'));
});

test('span accepts strictly forward stops on the same real line',()=>{
  const line=departure('express');
  assert.deepEqual(span(line,'gate','yard'),{from:'gate',through:'yard',a:0,b:2,caption:'城门站 → 砖窑站'});
  for(const [from,to] of [['yard','gate'],['mill','mill'],['gate','park'],['missing','yard'],[null,'mill']]) {
    fail('span',()=>span(line,from,to));
  }
  assert.equal(name('  合成旅客  '),'合成旅客');
  for(const value of [null,'','a'.repeat(38),'a\nb',33]) fail('name',()=>name(value));
});

test('overlap is half open over every pair of reachable segments',()=>{
  const train=departure('morning');
  const segments=train.stations.flatMap((first,i)=>
    train.stations.slice(i+1).map(last=>span(train,first.id,last.id)));
  assert.equal(segments.length,10);
  for(const a of segments) {
    for(const b of segments) {
      const crossed=train.stations.slice(0,-1).some((_,index)=>index>=a.a&&index<a.b&&index>=b.a&&index<b.b);
      assert.equal(overlap(a,b),crossed,[a.caption,b.caption].join(' / '));
      assert.equal(overlap(a,b),overlap(b,a));
    }
  }
});

test('empty grid reports eight seats on each leg of one departure',t=>{
  const model=fixture(t);
  const initial=model.grid('morning');
  assert.equal(initial.length,4);
  assert.ok(initial.every(row=>row.free===8&&row.total===8));
  assert.equal(initial[0].seats[0].id,'C01');
  assert.equal(initial[0].seats[0].position,'window');
  assert.equal(initial[0].seats[1].position,'aisle');
  assert.deepEqual(model.flow('morning').peaks,[]);
  assert.deepEqual(model.flow('morning').reused,[]);
  assert.equal(model.grid('express')[0].free,4);
  assert.equal(model.grid('evening')[0].free,6);
});

test('adjacent tickets can independently book identical seats while spanning reservations conflict',t=>{
  const model=fixture(t);
  const act=desk(model);
  const first=act('book',plan);
  const later={...plan,from:'mill',through:'yard',passenger:'乙',activity:'kiln'};
  const second=act('book',later);
  assert.equal(first.code,'r0001');
  assert.equal(second.code,'r0002');
  assert.equal(model.ticket(first.code).seat,model.ticket(second.code).seat);
  assert.equal(model.choices('morning','gate','yard').seats[0].open,false);
  assert.equal(model.choices('morning','yard','lake').seats[0].open,true);
  fail('no_seat',()=>act('book',{...plan,through:'yard',activity:''}));
  assert.deepEqual(model.flow('morning').reused[0].uses.map(row=>row.code),['r0001','r0002']);
  assert.deepEqual(model.grid('morning').map(row=>row.free),[7,7,8,8]);
  assert.equal(model.grid('evening')[0].free,6);
});

test('segment evidence clips displayed use to the requested interval',t=>{
  const model=fixture(t);
  const act=desk(model);
  const first=act('book',{...plan,through:'lake',activity:'shore'});
  const data=model.segment('morning','mill','yard');
  assert.equal(data.caption,'河磨站 → 砖窑站');
  assert.deepEqual(data.held,[{seat:'C01',uses:[{code:first.code,from:'河磨站',through:'砖窑站',state:'booked'}]}]);
  assert.deepEqual(model.segment('morning','lake','park').held,[]);
  assert.deepEqual(model.segment('evening','mill','yard').held,[]);
  fail('span',()=>model.segment('morning','yard','gate'));
});

test('all available seats may be resolved without identifying a seat in advance',t=>{
  const model=fixture(t);
  const act=desk(model);
  for(let i=1;i<=4;i++) {
    const next=act('book',{...plan,train:'express',seat:undefined,activity:''});
    assert.equal(model.ticket(next.code).seat,'C0'+i);
  }
  assert.equal(model.grid('express')[0].free,0);
  assert.equal(model.grid('express')[1].free,4);
  fail('no_seat',()=>act('book',{...plan,train:'express',seat:undefined,activity:''}));
  const next=act('book',{...plan,train:'express',from:'mill',through:'yard',seat:undefined,activity:''});
  assert.equal(next.code,'r0005');
  assert.equal(model.ticket(next.code).seat,'C01');
});

test('changing an unused reservation performs complete availability checks before preserving history',t=>{
  const model=fixture(t);
  const act=desk(model);
  const {code}=act('book',plan);
  act('book',{...plan,from:'mill',through:'lake',activity:'shore'});
  const before=model.ticket(code);
  fail('no_seat',()=>act('move',{...plan,through:'yard',activity:'kiln'},code));
  assert.deepEqual(model.ticket(code),before);
  assert.equal(model.choices('morning','gate','mill',code).seats[0].open,true);
  const move=act('move',{...plan,train:'evening',through:'yard',activity:'kiln'},code);
  assert.equal(move.revision,1);
  const updated=model.ticket(code);
  assert.equal(updated.train,'evening');
  assert.equal(updated.activity.id,'kiln');
  assert.equal(updated.history[0].span.through,'mill');
  assert.equal(updated.history[1].span.through,'yard');
  assert.equal(model.grid('morning')[0].free,8);
  assert.equal(model.grid('evening')[0].free,5);
});

test('activity capacity is shared by departures and checked independently of seats',t=>{
  const model=fixture(t);
  const act=desk(model);
  const bookings=[];
  for(const [train,seat] of [['morning','C01'],['morning','C02'],['evening','C01'],['express','C01']]) {
    bookings.push(act('book',{...plan,train,seat}));
  }
  const offered=model.choices('evening','gate','mill');
  assert.equal(offered.activities[0].capacity,4);
  assert.equal(offered.activities[0].free,0);
  assert.equal(offered.seats[1].open,true);
  fail('activity_full',()=>act('book',{...plan,train:'evening',seat:'C02'}));
  assert.equal(model.grid('evening')[0].free,5);
  act('cancel',{},bookings[1].code);
  const result=act('book',{...plan,train:'evening',seat:'C02'});
  assert.equal(result.code,'r0005');
  assert.equal(model.venue('mill').activities[0].remaining,0);
});

test('cancel releases both seat and activity but original ticket remains readable',t=>{
  const model=fixture(t);
  const act=desk(model);
  const {code}=act('book',plan);
  const before=model.venue('mill');
  assert.equal(before.activities[0].remaining,3);
  const stop=act('cancel',{},code);
  assert.equal(stop.state,'cancelled');
  assert.equal(model.choices('morning','gate','mill').seats[0].open,true);
  assert.equal(model.venue('mill').activities[0].remaining,4);
  assert.match(model.print(code),/已取消/);
  assert.deepEqual(model.ticket(code).history.map(row=>row.kind),['book','cancel']);
  fail('cancel',()=>act('cancel',{},code));
  fail('boarding_state',()=>act('board',{stop:'gate'},code));
  assert.equal(model.ticket(code).revision,1);
});

test('arrival and reward checks reject wrong stop, order, and duplicate use independently',t=>{
  const model=fixture(t);
  const act=desk(model);
  const {code}=act('book',plan);
  fail('arrival_state',()=>act('arrive',{stop:'mill'},code));
  fail('not_arrived',()=>act('use',{stop:'mill'},code));
  fail('boarding_stop',()=>act('board',{stop:'yard'},code));
  act('board',{stop:'gate'},code);
  fail('cancel',()=>act('cancel',{},code));
  fail('move',()=>act('move',{...plan,train:'evening'},code));
  fail('arrival_stop',()=>act('arrive',{stop:'yard'},code));
  fail('boarding_state',()=>act('board',{stop:'gate'},code));
  act('arrive',{stop:'mill'},code);
  fail('wrong_activity_stop',()=>act('use',{stop:'yard'},code));
  act('use',{stop:'mill'},code);
  fail('already_used',()=>act('use',{stop:'mill'},code));
  const ticket=model.ticket(code);
  assert.equal(ticket.revision,3);
  assert.equal(ticket.activity.used.stop,'mill');
  assert.deepEqual(ticket.history.map(row=>row.kind),['book','board','arrive','use']);
});

test('optional activity cannot be booked on a different destination',t=>{
  const model=fixture(t);
  const act=desk(model);
  fail('stop_activity',()=>act('book',{...plan,activity:'kiln'}));
  fail('activity',()=>act('book',{...plan,activity:'unexpected'}));
  const {code}=act('book',{...plan,activity:''});
  assert.equal(model.ticket(code).activity,null);
  act('board',{stop:'gate'},code);
  act('arrive',{stop:'mill'},code);
  fail('no_activity',()=>act('use',{stop:'mill'},code));
  assert.equal(model.ticket(code).revision,2);
});

test('later valid ticket cannot board a seat until first trip actually alights',t=>{
  const model=fixture(t);
  const act=desk(model);
  const first=act('book',plan).code;
  const later=act('book',{...plan,from:'mill',through:'yard',activity:'kiln'}).code;
  act('board',{stop:'gate'},first);
  fail('seat_in_use',()=>act('board',{stop:'mill'},later));
  assert.equal(model.station('morning','mill').waiting[0].previous,first);
  assert.equal(model.handover('morning','mill').unconfirmed,1);
  assert.equal(model.ticket(later).revision,0);
  act('arrive',{stop:'mill'},first);
  assert.equal(model.station('morning','mill').waiting[0].previous,null);
  act('board',{stop:'mill'},later);
  const handover=model.handover('morning','mill');
  assert.deepEqual(handover.pairs[0],{seat:'C01',relinquishes:first,accepts:later,departed:true,alighted:true});
  assert.equal(handover.unconfirmed,0);
  assert.match(model.handoverText('morning','mill'),/已下车/);
});

test('handover excludes there-and-gone riders and shows through riders and new passengers',t=>{
  const model=fixture(t);
  const act=desk(model);
  const through=act('book',{...plan,through:'lake',activity:'shore'}).code;
  const local=act('book',{...plan,seat:'C02',from:'mill',through:'yard',activity:'kiln'}).code;
  const cancelled=act('book',{...plan,seat:'C03',from:'mill',through:'yard',activity:'kiln'}).code;
  act('cancel',{},cancelled);
  const first=model.handover('morning','mill');
  assert.equal(first.remaining[0].code,through);
  assert.equal(first.remaining[0].destination,'湖畔站');
  assert.equal(first.remaining[0].boarded,false);
  assert.equal(first.requests[0].code,local);
  assert.deepEqual(first.pairs,[]);
  act('board',{stop:'gate'},through);
  assert.equal(model.handover('morning','mill').remaining[0].boarded,true);
  assert.equal(model.flow('morning').calls[1].continuing,1);
  assert.equal(model.flow('morning').calls[1].bookedOut,2);
});

test('venue keeps shared capacity but station waiting list follows the current train',t=>{
  const model=fixture(t);
  const act=desk(model);
  const one=act('book',plan).code;
  const two=act('book',{...plan,train:'evening'}).code;
  for(const code of [one,two]) {
    act('board',{stop:'gate'},code);
    act('arrive',{stop:'mill'},code);
  }
  const morning=model.station('morning','mill').activities[0];
  const evening=model.station('evening','mill').activities[0];
  assert.equal(morning.reserved,2);
  assert.deepEqual(morning.waiting,[one]);
  assert.deepEqual(evening.waiting,[two]);
  act('use',{stop:'mill'},one);
  const venue=model.venue('mill').activities[0];
  assert.equal(venue.remaining,2);
  assert.deepEqual(venue.groups.map(row=>[row.id,row.used,row.checked]),[['morning',1,0],['evening',0,1]]);
  assert.ok(model.venueText('mill').includes('已核销'));
  fail('station',()=>model.venue('elsewhere'));
});

test('receipts are stable under property ordering and have exact action bindings',t=>{
  const model=fixture(t);
  const book=model.change('book','first-ticket',plan);
  const original={revision:0,stop:'gate'};
  const first=model.change('board','original-boarding',original,book.code);
  const act=desk(model);
  act('arrive',{stop:'mill'},book.code);
  assert.deepEqual(model.change('board','original-boarding',{stop:'gate',revision:0},book.code),{...first,reused:true});
  fail('different_request',()=>model.change('board','original-boarding',{revision:0,stop:'mill'},book.code));
  fail('different_request',()=>model.change('arrive','original-boarding',original,book.code));
  fail('stale',()=>model.change('use','fresh-try',{revision:1,stop:'mill'},book.code));
  assert.equal(model.ticket(book.code).revision,2);
  assert.equal(model.ticket(book.code).history.filter(row=>row.kind==='board').length,1);
});

test('SQLite reopening keeps ticket references and only allocates new receipt numbers',async t=>{
  const root=await mkdtemp(join(tmpdir(),'rail-counter-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=join(root,'rail.sqlite');
  const first=counter(file);
  const original=first.change('book','reopen-book',plan);
  const ticket=first.ticket(original.code);
  first.close();
  const next=fixture(t,file);
  assert.deepEqual(next.ticket(original.code),ticket);
  assert.deepEqual(next.change('book','reopen-book',plan),{...original,reused:true});
  const newOrder=next.change('book','reopen-next',{...plan,seat:'C02'});
  assert.equal(newOrder.code,'r0002');
  assert.equal(next.grid('morning')[0].free,6);
  assert.equal(next.venue('mill').activities[0].remaining,2);
});

test('seat availability removes only cancelled or explicitly ignored reservations',()=>{
  const train=departure('morning');
  const slice=span(train,'gate','mill');
  const seed={code:'r0012',seat:'C01',train:train.id,span:slice};
  for(const state of ['booked','boarded','arrived','cancelled']) {
    const ticket={...seed,state};
    assert.equal(seats(train,[ticket],slice)[0].open,!active(ticket));
    assert.equal(seats(train,[ticket],slice,ticket.code)[0].open,true);
    assert.equal(seats(train,[ticket],span(train,'mill','yard'))[0].open,true);
  }
  assert.doesNotThrow(()=>beforeBoard({...seed,span:span(train,'mill','yard')},[]));
});

test('a receipt from a failed change remains usable for a subsequent corrected request',t=>{
  const model=fixture(t);
  const act=desk(model);
  const source=act('book',plan).code;
  const old=model.ticket(source);
  const intent={...plan,from:'yard',through:'mill',revision:0};
  fail('span',()=>model.change('move','invalid-move',intent,source));
  assert.deepEqual(model.ticket(source),old);
  const changed=model.change('move','invalid-move',{...intent,from:'mill',through:'yard',activity:'kiln'},source);
  assert.equal(changed.revision,1);
  assert.equal(model.ticket(source).span.through,'yard');
  assert.equal(model.ticket(source).activity.id,'kiln');
  assert.equal(model.choices('morning','gate','mill').seats[0].open,true);
  assert.equal(model.choices('morning','mill','yard').seats[0].open,false);
});

test('slot reserved under original ticket persists if alternative activity is sold out',t=>{
  const model=fixture(t);
  const act=desk(model);
  const source=act('book',plan);
  for(const [train,seat] of [['morning','C02'],['evening','C02'],['express','C02']]) {
    act('book',{...plan,train,seat,through:'yard',activity:'kiln'});
  }
  const original=model.ticket(source.code);
  fail('activity_full',()=>act('move',{...plan,train:'evening',seat:'C01',through:'yard',activity:'kiln'},source.code));
  assert.deepEqual(model.ticket(source.code),original);
  assert.equal(model.grid('morning')[0].seats[0].open,false);
  assert.equal(model.grid('evening')[0].seats[0].open,true);
  assert.equal(model.venue('mill').activities[0].remaining,3);
  assert.equal(model.venue('yard').activities[0].remaining,0);
});

test('arrived tickets show up separately from through demand and pending arrivals',t=>{
  const model=fixture(t);
  const act=desk(model);
  const first=act('book',plan).code;
  const second=act('book',{...plan,seat:'C02',through:'lake',activity:'shore'}).code;
  act('board',{stop:'gate'},first);
  act('board',{stop:'gate'},second);
  const before=model.flow('morning');
  assert.deepEqual(before.peaks.map(row=>row.booked),[2]);
  assert.equal(before.calls[0].confirmedBoarding,2);
  assert.equal(before.calls[1].confirmedAlighting,0);
  assert.equal(before.calls[1].continuing,1);
  assert.deepEqual(model.station('morning','mill').due.map(row=>row.code),[first]);
  act('arrive',{stop:'mill'},first);
  const later=model.flow('morning');
  assert.equal(later.calls[1].confirmedAlighting,1);
  assert.equal(later.calls[1].continuing,1);
  assert.deepEqual(model.station('morning','mill').reached.map(row=>row.code),[first]);
  assert.equal(model.station('morning','mill').due.length,0);
});

test('changing cancelled and arrived tickets fails without reintroducing them as new reservations',t=>{
  const model=fixture(t);
  const act=desk(model);
  const cancelled=act('book',plan).code;
  act('cancel',{},cancelled);
  const reached=act('book',plan).code;
  act('board',{stop:'gate'},reached);
  act('arrive',{stop:'mill'},reached);
  fail('move',()=>act('move',plan,cancelled));
  fail('move',()=>act('move',plan,reached));
  fail('move',()=>model.choices('morning','gate','mill',cancelled));
  fail('move',()=>model.choices('morning','gate','mill',reached));
  assert.equal(model.ticket(cancelled).revision,1);
  assert.equal(model.ticket(reached).revision,2);
  assert.equal(model.grid('morning')[0].free,7);
});

test('station views and ticket downloads can be collected without changing bookings',t=>{
  const model=fixture(t);
  const act=desk(model);
  const {code}=act('book',{...plan,through:'yard',activity:'kiln'});
  const before=model.ticket(code);
  const rendered=model.print(code);
  assert.match(rendered,/砖窑导览体验/);
  assert.match(rendered,/尚未核销/);
  assert.equal(model.venue('yard').activities[0].bookings[0].stage,'expected');
  assert.equal(model.venue('mill').activities[0].bookings.length,0);
  assert.equal(model.handover('morning','mill').remaining[0].code,code);
  assert.equal(model.station('morning','gate').waiting[0].code,code);
  assert.deepEqual(model.ticket(code),before);
  assert.equal(model.print(code),rendered);
});
