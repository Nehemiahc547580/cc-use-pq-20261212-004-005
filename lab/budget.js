const main = 'main.js';

function startup(bundle) {
  const files = new Map(bundle.map(entry => [entry.url, entry]));
  const seen = new Set();
  function touch(path) {
    if (seen.has(path)) return;
    const file = files.get(path);
    if (!file) throw new Error('构建清单缺少脚本 ' + path);
    seen.add(path);
    for (const linked of file.staticImports) touch(linked);
  }
  touch(main);
  const loaded = [...seen].map(path => files.get(path));
  return {
    urls: [...seen],
    bytes: loaded.reduce((sum, item) => sum + item.bytes, 0),
    gzip: loaded.reduce((sum, item) => sum + item.gzip, 0),
  };
}

export const entryLimit = 6800;
export const firstScreenLimit = 10500;
// 折返全流程（开启折返、环游/返程购票、站台交班、返程核销、往返席位表）按需加载的界面块
export const turnFlow = ['turn', 'journeys', 'offer', 'station', 'handover', 'grid', 'load-detail'];
export const turnFlowLimit = 13200;

export function budget(manifest) {
  const single = startup(manifest.single);
  const split = startup(manifest.split);
  const early = new Set(split.urls);
  const delayed = manifest.split.filter(item => !early.has(item.url));
  const splitSources = delayed.flatMap(item => item.sources);
  const features = ['journeys','offer','ticket','ticket-history','station','grid','handover','venue','load-detail','turn'];
  const missing = features.filter(name => !splitSources.includes('web/' + name + '.js'));
  if (missing.length) throw new Error('应延迟加载的界面进入首屏 ' + missing.join('、'));
  if (split.bytes >= single.bytes * .7) throw new Error('拆包首屏脚本未低于基线七成');
  if (split.bytes > entryLimit) throw new Error('拆包入口脚本超出 ' + entryLimit + ' 字节');
  const flowChunks = turnFlow.map(name => {
    const item = manifest.split.find(entry => entry.sources.includes('web/' + name + '.js'));
    if (!item) throw new Error('折返流程缺少界面块 ' + name);
    return item;
  });
  const flowBytes = flowChunks.reduce((sum, item) => sum + item.bytes, 0);
  if (flowBytes > turnFlowLimit) throw new Error('折返全流程脚本超出 ' + turnFlowLimit + ' 字节');
  return {
    single, split,
    flow: {urls: flowChunks.map(item => item.url), bytes: flowBytes, limit: turnFlowLimit},
    delayed: delayed.map(item => ({url: item.url, bytes: item.bytes, gzip: item.gzip})),
  };
}
