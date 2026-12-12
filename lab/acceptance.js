import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {counter} from '../service/register.js';
import {app} from '../service/http.js';
import {phases,stability,standard,trace,waterfall} from './trace.js';
import {walk} from './journey.js';
import {markdown} from './report.js';

const manifest=JSON.parse(await readFile('dist/manifest.json','utf8'));
const browser=await chromium.launch({args:['--no-sandbox','--disable-dev-shm-usage']});
const chunkStages={journeys:'itinerary',offer:'offer',ticket:'offer','ticket-history':'history',station:'station',grid:'grid',handover:'handover',venue:'venue','load-detail':'load'};
const pathStages={
  '/api/train/morning':'itinerary',
  '/api/train/morning/choices':'offer',
  '/api/ticket/r0001':'offer',
  '/api/train/morning/station':'station',
  '/api/train/morning/grid':'grid',
  '/api/train/morning/handover':'handover',
  '/api/venue/mill':'venue',
  '/api/train/morning/flow':'load',
  '/api/train/morning/segment':'load',
};

function visibility(variant,rows) {
  const first=rows.filter(row=>row.phase==='entry'&&row.path.startsWith('/api'));
  assert.deepEqual(first.map(row=>row.path),['/api/timetable']);
  for(const [path,stage] of Object.entries(pathStages)) {
    const request=rows.find(row=>row.path===path);
    assert.equal(request?.phase,stage,path);
    assert.equal(request?.status,200,path);
  }
  if(variant==='split') {
    for(const [chunk,stage] of Object.entries(chunkStages)) {
      const matching=manifest.split.find(row=>row.sources.includes('web/'+chunk+'.js'));
      assert.ok(matching?.url.startsWith('chunks/'),chunk);
      assert.equal(rows.find(row=>row.path==='/'+matching.url)?.phase,stage,chunk);
    }
  }
}

async function visit(variant) {
  const model=counter(':memory:',()=>new Date('2026-12-12T00:00:00Z'));
  const server=app(model,resolve('dist',variant));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const context=await browser.newContext({viewport:standard.viewport,isMobile:true,hasTouch:true,acceptDownloads:true});
  try {
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const lab=await trace(context,page,origin);
    const measured=await walk(page,lab,model,origin);
    visibility(variant,measured.requests);
    const layout=stability(measured.end.display.layout);
    assert.ok(layout<=.1);
    assert.deepEqual(errors,[]);
    assert.equal(measured.end.display.viewport,measured.end.display.content);
    return {buckets:phases(measured.requests),waterfall:waterfall(measured.requests),
      initial:measured.initial,runtime:measured.end.values,outcome:measured.result,layout};
  } finally {
    await context.close();
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    model.close();
  }
}

try {
  const single=await visit('single');
  const split=await visit('split');
  assert.deepEqual(split.outcome,single.outcome);
  assert.ok(split.buckets.entry.script.wire<single.buckets.entry.script.wire*.7);
  const report={chromium:browser.version(),standard,single,split};
  const folder=resolve(process.env.RAIL_REPORT??'dist/report');
  await mkdir(folder,{recursive:true});
  await writeFile(resolve(folder,'traffic.json'),JSON.stringify(report,null,2)+'\n');
  await writeFile(resolve(folder,'comparison.md'),markdown(report));
  console.log(JSON.stringify({single:single.buckets,split:split.buckets,
    layout:[single.layout,split.layout],actualState:split.outcome.ticket.state,
    activity:split.outcome.ticket.activity,grid:split.outcome.grid.map(row=>row.free)},null,2));
} finally {
  await browser.close();
}
