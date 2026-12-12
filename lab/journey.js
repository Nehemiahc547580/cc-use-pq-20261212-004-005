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
  async function book(from,through,who,experience='') {
    await choice(from,through);
    await select('seat','C01');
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
  await book('gate','mill','甲旅客','craft');
  await wait('[data-ticket="r0001"]');
  assert.equal(model.ticket('r0001').seat,'C01');

  lab.boundary('overlap');
  await click('[data-train="morning"]');
  await choice('gate','yard');
  assert.equal(await loc('[name="seat"] option[value="C01"]').count(),0);
  await book('mill','yard','乙旅客','kiln');
  await wait('[data-ticket="r0002"]');
  assert.equal(model.ticket('r0002').seat,'C01');

  lab.boundary('move');
  await click('[data-move]');
  await wait('[data-journeys="morning"]');
  await choice('mill','lake');
  await select('seat','C01');
  await select('activity','shore');
  await click('[data-book]');
  await wait('[data-ticket="r0002"]');
  assert.equal(model.ticket('r0002').span.through,'lake');
  assert.equal(model.ticket('r0002').activity.id,'shore');

  lab.boundary('station');
  await click('[data-station-open="morning"]');
  await wait('[data-station="gate"]');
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
  await wait('[data-station="gate"]');
  assert.equal(model.ticket('r0001').history.filter(row=>row.kind==='board').length,1);
  await select('stop','mill');
  await wait('[data-arrive="r0001"]');
  await click('[data-arrive="r0001"]');
  await wait('[data-use="r0001"]');
  await click('[data-use="r0001"]');
  await page.waitForFunction(()=>!document.querySelector('[data-use="r0001"]')&&
    document.querySelector('[data-station="mill"]'));
  assert.equal(model.ticket('r0001').activity.used.stop,'mill');
  await wait('[data-station="mill"]');

  lab.boundary('handover');
  await click('[data-handover-open="mill"]');
  await wait('[data-handover="mill"]');
  assert.deepEqual(model.handover('morning','mill').pairs[0],
    {seat:'C01',relinquishes:'r0001',accepts:'r0002',departed:false,alighted:true});
  lab.boundary('venue');
  await click('[data-venue-open="mill"]');
  await wait('[data-venue="mill"]');
  assert.equal(model.venue('mill').activities[0].groups[0].used,1);

  lab.boundary('grid');
  await click('[data-grid-open="morning"]');
  await wait('[data-grid="morning"]');
  const grid=model.grid('morning');
  assert.deepEqual(grid.map(row=>row.seats[0].open),[false,false,false,true]);

  lab.boundary('load');
  await click('[data-segment-open="mill-yard"]');
  await wait('[data-segment="mill-yard"]');
  await click('[data-flow-open="morning"]');
  await wait('[data-flow="morning"]');
  assert.equal(model.flow('morning').reused.length,1);
  assert.equal(model.flow('morning').calls.find(row=>row.id==='mill').confirmedAlighting,1);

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
    ticket:model.ticket('r0001'),extended:model.ticket('r0002'),grid,slip,station:model.station('morning','mill'),
  }};
}
