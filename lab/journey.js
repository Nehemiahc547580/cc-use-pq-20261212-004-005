import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function walk(page,lab,model,origin) {
  const loc=selector=>page.locator(selector);
  const click=selector=>loc(selector).click();
  const wait=selector=>loc(selector).waitFor({state:'visible'});
  const select=(name,value)=>loc('[name="'+name+'"]').selectOption(value);
  async function choice(from,through) {
    await select('from',from);
    await select('through',through);
    await click('[data-choices]');
    await wait('[data-offer]');
  }
  async function book(from,through,who,experience='',seat='C01') {
    await choice(from,through);
    await select('seat',seat);
    await select('activity',experience);
    await loc('[name="passenger"]').fill(who);
    await click('[data-book]');
  }
  await page.goto(origin);
  await wait('[data-train="morning"]');
  await page.waitForLoadState('networkidle');
  const initial=await lab.metrics();

  lab.boundary('itinerary');
  await click('[data-train="morning"]');
  await wait('[data-journeys="morning"]');
  lab.boundary('offer');
  await book('0','1','甲旅客','craft');
  await wait('[data-ticket="r0001"]');
  assert.equal(model.ticket('r0001').seat,'C01');

  lab.boundary('overlap');
  await click('[data-train="morning"]');
  await choice('0','2');
  assert.equal(await loc('[name="seat"] option[value="C01"]').count(),0);
  await book('1','2','乙旅客','kiln');
  await wait('[data-ticket="r0002"]');
  assert.equal(model.ticket('r0002').seat,'C01');

  lab.boundary('move');
  await click('[data-move]');
  await wait('[data-journeys="morning"]');
  await choice('1','3');
  await select('seat','C01');
  await select('activity','shore');
  await click('[data-book]');
  await wait('[data-ticket="r0002"]');
  assert.equal(model.ticket('r0002').span.through,'lake');
  assert.equal(model.ticket('r0002').activity.id,'shore');

  lab.boundary('station');
  await click('[data-station-open="morning"]');
  await wait('[data-station="0"]');
  const endpoint=origin+'/api/ticket/r0001/board';
  let count=0;
  await page.route(endpoint,async route=>{
    if(count++) return route.continue();
    const original=await route.fetch();
    assert.equal(original.status(),201);
    await route.abort('failed');
  });
  await click('[data-board="r0001"]');
  await page.getByText('暂时没有收到办理回执。').waitFor();
  assert.equal(model.ticket('r0001').state,'boarded');
  await page.getByRole('button',{name:'确认原操作'}).click();
  await page.getByText('原回执已取回。').waitFor();
  await page.unroute(endpoint);
  await wait('[data-station="0"]');
  assert.equal(model.ticket('r0001').history.filter(row=>row.kind==='board').length,1);
  await select('stop','1');
  await wait('[data-arrive="r0001"]');
  await click('[data-arrive="r0001"]');
  await wait('[data-use="r0001"]');
  await click('[data-use="r0001"]');
  await page.waitForFunction(()=>!document.querySelector('[data-use="r0001"]')&&
    document.querySelector('[data-station="1"]'));
  assert.equal(model.ticket('r0001').activity.used.stop,'mill');
  await wait('[data-station="1"]');

  lab.boundary('handover');
  await click('[data-handover-open="1"]');
  await wait('[data-handover="1"]');
  assert.deepEqual(model.handover('morning','1').pairs[0],
    {seat:'C01',relinquishes:'r0001',accepts:'r0002',departed:false,alighted:true});
  lab.boundary('venue');
  await click('[data-venue-open="mill"]');
  await wait('[data-venue="mill"]');
  assert.equal(model.venue('mill').activities[0].groups[0].used,1);

  // 折返：开启往返序列
  lab.boundary('turn');
  await click('[data-turn-open="morning"]');
  await wait('[data-turn="morning"]');
  assert.equal(model.route('morning').stops.length,5);
  await click('[data-turn-action="enable"]');
  await page.waitForFunction(()=>/折返已开启|已开启/.test(document.querySelector('[data-turn="morning"]').parentElement.textContent));
  assert.equal(model.route('morning').turn.enabled,true);
  assert.equal(model.route('morning').stops.length,9);
  await page.waitForFunction(()=>document.querySelector('#work').textContent.includes('往返 9 停'));

  // 跨折返环游票：河磨去程(1) → 河磨返程(7)，C02（C01 已被去程票占用）
  lab.boundary('tour');
  await click('[data-train="morning"]');
  await wait('[data-journeys="morning"]');
  await book('1','7','环游观光客','craft','C02');
  await wait('[data-ticket="r0003"]');
  const tour=model.ticket('r0003');
  assert.equal(tour.span.a,1);
  assert.equal(tour.span.b,7);
  assert.equal(tour.seat,'C02');
  assert.match(tour.span.caption,/河磨站（去程）/);

  // 返程接续票：湖畔返程(6) → 城门返程(8)，C03（避开环游票 C02 的返程段）
  lab.boundary('return');
  await click('[data-train="morning"]');
  await book('6','8','返程接续客','','C03');
  await wait('[data-ticket="r0004"]');
  assert.equal(model.ticket('r0004').span.a,6);

  // 去程同名站（河磨 idx1）查验：环游客是留乘，不在待下车名单
  lab.boundary('station2');
  await click('[data-station-open="morning"]');
  await wait('[data-station="0"]');
  await select('stop','1');
  await wait('[data-station="1"]');
  const millOut=model.station('morning','1');
  assert.ok(!millOut.due.some(row=>row.code==='r0003'));
  // 环游客在去程河磨站检票上车
  await click('[data-board="r0003"]');
  await page.waitForFunction(()=>!document.querySelector('[data-board="r0003"]'));
  assert.equal(model.ticket('r0003').state,'boarded');

  // 折返站松林 idx4 查验交班：环游客留乘保有原席位
  await select('stop','4');
  await wait('[data-station="4"]');
  const pivot=model.handover('morning','4');
  assert.ok(pivot.remaining.some(row=>row.code==='r0003'));
  await click('[data-handover-open="4"]');
  await wait('[data-handover="4"]');

  // 返程河磨 idx7 到站核销环游客
  lab.boundary('return2');
  await select('stop','7');
  await wait('[data-station="7"]');
  await wait('[data-arrive="r0003"]');
  await click('[data-arrive="r0003"]');
  await wait('[data-use="r0003"]');
  await click('[data-use="r0003"]');
  await page.waitForFunction(()=>!document.querySelector('[data-use="r0003"]'));
  assert.equal(model.ticket('r0003').state,'arrived');
  assert.equal(model.ticket('r0003').activity.used?.stop,'mill');

  // 往返席位表：仅容器内横滑，整页宽 390
  lab.boundary('grid');
  await click('[data-grid-open="morning"]');
  await wait('[data-grid="morning"]');
  const grid=model.grid('morning');
  assert.equal(grid.length,8);
  const matrix=await loc('.matrix').boundingBox();
  assert.ok(matrix.width<=390);

  lab.boundary('load');
  await click('[data-segment-open="1-2"]');
  await wait('[data-segment="1-2"]');
  await click('[data-flow-open="morning"]');
  await wait('[data-flow="morning"]');
  assert.equal(model.flow('morning').calls.length,9);

  lab.boundary('history');
  await loc('[name="code"]').fill('r0001');
  await click('[data-ticket-open]');
  await wait('[data-ticket="r0001"][data-ticket-state="arrived"]');
  await click('[data-history]');
  await wait('[data-history-for="r0001"]');
  const [download]=await Promise.all([
    page.waitForEvent('download'),page.getByRole('link',{name:'下载票据'}).click(),
  ]);
  const slip=await readFile(await download.path(),'utf8');
  assert.ok(slip.includes('河磨织带讲解'));
  assert.ok(slip.includes('已核销'));
  await page.waitForLoadState('networkidle');
  return {initial,end:await lab.metrics(),requests:lab.rows(),result:{
    ticket:model.ticket('r0001'),extended:model.ticket('r0002'),tour:model.ticket('r0003'),
    returning:model.ticket('r0004'),grid,slip,station:model.station('morning','1'),
  }};
}
