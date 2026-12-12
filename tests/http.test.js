import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {counter} from '../service/register.js';
import {app} from '../service/http.js';
import {bundle} from '../lab/build.js';
import {budget} from '../lab/budget.js';

const plan={train:'morning',from:'gate',through:'mill',seat:'C01',passenger:'旅客甲',activity:'craft'};

async function run(t,assets='dist/split') {
  const model=counter(':memory:');
  const service=app(model,assets);
  service.listen(0,'127.0.0.1');
  await once(service,'listening');
  t.after(async()=>{
    await new Promise(resolve=>service.close(resolve));
    model.close();
  });
  const origin='http://127.0.0.1:'+service.address().port;
  const get=async(path)=>{
    const response=await fetch(origin+'/api/'+path);
    return {status:response.status,value:await response.json()};
  };
  const post=async(path,key,value,type='application/json')=>{
    const response=await fetch(origin+'/api/ticket/'+path,{
      method:'POST',headers:{'x-operation':key,'content-type':type},
      body:typeof value==='string'?value:JSON.stringify(value),
    });
    return {status:response.status,value:await response.json()};
  };
  return {model,origin,get,post};
}

test('two tabs cannot issue overlapping promises for the same seat',async t=>{
  const {model,post,get}=await run(t);
  const results=await Promise.all([
    post('book','booking-one',plan),
    post('book','booking-two',{...plan,through:'yard',activity:'kiln'}),
  ]);
  assert.deepEqual(results.map(row=>row.status).sort(),[201,409]);
  const rejected=results.find(row=>row.status===409);
  assert.equal(rejected.value.code,'no_seat');
  assert.ok(rejected.value.details.alternatives.includes('C02'));
  const issue=results.find(row=>row.status===201);
  assert.equal(issue.value.code,'r0001');
  assert.equal(model.grid('morning')[0].free,7);
  assert.equal((await get('ticket/r0001')).value.seat,'C01');
  assert.equal((await get('ticket/r0002')).status,404);
});

test('station, handover and printed details reflect actual receipts without adding bookings',async t=>{
  const {post,get,origin}=await run(t);
  const ticket=await post('book','book-http',plan);
  assert.equal(ticket.status,201);
  assert.equal(ticket.value.code,'r0001');
  const station=(await get('train/morning/station?id=gate')).value;
  assert.equal(station.waiting.length,1);
  assert.equal(station.boarded.length,0);
  const board=await post('r0001/board','board-http',{revision:0,stop:'gate'});
  assert.equal(board.status,201);
  const repeat=await post('r0001/board','board-http',{revision:0,stop:'gate'});
  assert.deepEqual(repeat.value,{...board.value,reused:true});
  assert.equal(repeat.status,200);
  const atMill=(await get('train/morning/station?id=mill')).value;
  assert.equal(atMill.due.length,1);
  assert.equal(atMill.reached.length,0);
  assert.equal((await post('r0001/arrive','arrive-http',{revision:1,stop:'mill'})).status,201);
  assert.equal((await post('r0001/use','use-http',{revision:2,stop:'mill'})).status,201);
  const venue=(await get('venue/mill')).value.activities[0];
  assert.equal(venue.bookings[0].stage,'used');
  assert.equal(venue.groups[0].used,1);
  const sheet=await fetch(origin+'/api/ticket/r0001.txt');
  assert.equal(sheet.status,200);
  assert.match(sheet.headers.get('content-disposition'),/rail-r0001.txt/);
  assert.match(await sheet.text(),/已核销/);
  const handover=await fetch(origin+'/api/train/morning/handover.txt?id=mill');
  assert.equal(handover.status,200);
  assert.match(await handover.text(),/河磨站/);
});

test('bad payloads and invalid selections leave the first trusted receipt available',async t=>{
  const {post,get}=await run(t);
  assert.equal((await post('book','bad-media',plan,'text/plain')).status,415);
  assert.equal((await post('book','bad-shape','[]')).status,400);
  assert.equal((await post('book','bad-json','{')).status,400);
  assert.equal((await post('book','bad-size','x'.repeat(9000))).status,413);
  assert.equal((await post('book','noway',{...plan,from:'yard'})).status,400);
  assert.equal((await get('train/morning/choices?from=yard&through=gate')).value.code,'span');
  assert.equal((await get('train/express/station?id=lake')).value.code,'station');
  assert.equal((await get('train/express/handover?id=lake')).value.code,'station');
  assert.equal((await get('venue/invalid')).value.code,'station');
  assert.equal((await get('ticket/r0000')).status,404);
  assert.equal((await get('timetable')).value.length,3);
  assert.equal((await get('train/morning/grid')).value[0].free,8);
  assert.equal((await post('book','proper-first',plan)).value.code,'r0001');
});

test('build contains separate dynamic imports and hashed files',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'rail-assets-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const manifest=await bundle(folder);
  assert.equal(manifest.single.length,1);
  assert.ok(manifest.split.length>=9);
  const budgets=budget(manifest);
  assert.equal(budgets.single.urls.length,1);
  assert.equal(budgets.split.urls.length,1);
  assert.ok(budgets.split.bytes<budgets.single.bytes*.7);
  for(const item of manifest.split) {
    const body=await readFile(join(folder,'split',item.url));
    assert.equal(body.length,item.bytes);
    assert.ok(item.sha256.length===64&&item.gzip>0);
  }
  const {origin}=await run(t,join(folder,'split'));
  const page=await fetch(origin);
  assert.match(await page.text(),/主题列车接待台/);
  const marker=manifest.split.find(item=>item.sources.includes('web/handover.js'));
  assert.ok(marker.url.startsWith('chunks/'));
  const part=await fetch(origin+'/'+marker.url);
  assert.match(part.headers.get('cache-control'),/immutable/);
  assert.equal(Number(part.headers.get('content-length')),marker.bytes);
});

test('newly cancelled booking is removed from station and venue dashboards',async t=>{
  const {post,get}=await run(t);
  const issued=await post('book','booking-cancels',plan);
  const code=issued.value.code;
  assert.equal((await get('train/morning/station?id=gate')).value.waiting.length,1);
  assert.equal((await get('venue/mill')).value.activities[0].remaining,3);
  const cancelled=await post(code+'/cancel','cancel-confirm',{revision:0});
  assert.equal(cancelled.value.state,'cancelled');
  assert.equal((await get('train/morning/station?id=gate')).value.waiting.length,0);
  assert.equal((await get('train/morning/grid')).value[0].free,8);
  assert.equal((await get('venue/mill')).value.activities[0].remaining,4);
  assert.deepEqual((await get('ticket/'+code)).value.history.map(row=>row.kind),['book','cancel']);
});
