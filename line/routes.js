export class Reject extends Error {
  constructor(code,message,status=409,details={}) {
    super(message);
    Object.assign(this,{code,status,details});
  }
}

export function rule(value,code,message,status=409,details={}) {
  if(!value) throw new Reject(code,message,status,details);
}

const stations=[
  {id:'gate',title:'城门站',minute:0},
  {id:'mill',title:'河磨站',minute:22},
  {id:'yard',title:'砖窑站',minute:43},
  {id:'lake',title:'湖畔站',minute:72},
  {id:'park',title:'松林站',minute:96},
];
const stops=stations.map(({id,title})=>({id,title}));
export const departures=[
  {id:'morning',title:'河岸晨班',start:9*60,stations,seats:8},
  {id:'evening',title:'松林晚班',start:14*60,stations,seats:6},
  {id:'express',title:'砖窑短途',start:11*60,stations:stations.slice(0,3),seats:4},
];

// 折返站停驻整备时长（分钟），按车次配置
export const turnDwell={morning:15,evening:15,express:12};

const timeMinutes=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');

export function departure(id) {
  const run=departures.find(row=>row.id===id);
  rule(run,'departure','找不到这趟列车',404);
  return run;
}

// 按折返开关生成当前生效的车次视图：开启后 stations 为完整往返停靠序列
export function trainView(id,enabled) {
  const base=departure(id);
  if(!enabled) return {...base,turn:null};
  const dwell=turnDwell[base.id];
  return {...base,turn:{enabled:true,dwell,pivot:base.stations.length-1},
    stations:turnStations(base,dwell)};
}

// 原去程各站 + 折返站停驻 + 镜像区间耗时的返程停靠序列
export function turnStations(train,dwell=turnDwell[train.id]) {
  const base=train.stations;
  const pivot=base.length-1;
  const outward=base.map((stop,index)=>({
    ...stop,index,leg:index===pivot?'turn':'out',dwell:index===pivot?dwell:null,
  }));
  let clock=base[pivot].minute+dwell;
  const backward=[];
  for(let index=pivot-1;index>=0;index--) {
    clock+=base[index+1].minute-base[index].minute;
    backward.push({...base[index],minute:clock,index:pivot+(pivot-index),leg:'back',dwell:null});
  }
  return [...outward,...backward];
}

export function stopLabel(train,index) {
  const stop=train.stations[index];
  if(!train.turn) return stop.title;
  const suffix={out:'（去程）',turn:'（折返站）',back:'（返程）'}[stop.leg];
  return stop.title+suffix;
}

export function route(train) {
  const view=typeof train==='string'?departure(train):train;
  return {
    id:view.id,title:view.title,
    turn:view.turn?{enabled:true,dwell:view.turn.dwell,pivot:view.turn.pivot}:{enabled:false},
    stops:view.stations.map((station,index)=>({
      id:station.id,title:station.title,time:timeMinutes(view.start+station.minute),
      index,leg:station.leg??'out',label:stopLabel(view,index),
      dwell:station.dwell??null,
    })),
  };
}
export function timetable() {
  return departures.map(train=>({
    id:train.id,title:train.title,time:timeMinutes(train.start),
    from:train.stations[0].title,to:train.stations.at(-1).title,
  }));
}
// 传统入参：仅按站点代号取首次（去程）停靠，保持既有调用方兼容
export function span(train,from,through) {
  const a=train.stations.findIndex(stop=>stop.id===from);
  const b=train.stations.findIndex(stop=>stop.id===through);
  rule(a>=0&&a<b,'span','请选择按列车顺序排列的起讫站',422);
  return {from,through,a,b,caption:train.stations[a].title+' → '+train.stations[b].title};
}
// 按具体停靠次序构造半开区间
export function spanAt(train,a,b) {
  rule(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&a<b&&b<train.stations.length,
    'span','请选择按停靠次序排列的起讫站',422);
  return {
    from:train.stations[a].id,through:train.stations[b].id,a,b,
    caption:stopLabel(train,a)+' → '+stopLabel(train,b),
  };
}
function asIndex(value) {
  if(value===undefined||value===null||value==='') return null;
  if(typeof value==='number') return Number.isInteger(value)?value:NaN;
  if(/^\d+$/.test(value)) return Number(value);
  return null;
}
// 兼容两种入参：fromIndex/throughIndex 指定具体停靠，或缺省按站点代号匹配首次停靠
export function resolveSpan(train,input) {
  let a=asIndex(input.fromIndex);
  let b=asIndex(input.throughIndex);
  const indexed=a!==null&&b!==null;
  if(a===null) a=train.stations.findIndex(stop=>stop.id===input.from);
  if(b===null) b=train.stations.findIndex(stop=>stop.id===input.through);
  rule(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&a<b&&b<train.stations.length,
    'span','请选择按停靠次序排列的起讫站',422);
  // 仅当未显式给停靠次序、却给了站点代号时才校验代号（传统纯去程入参）
  if(!indexed) {
    if(input.from) rule(train.stations[a].id===input.from,'span','上车站与停靠次序不一致',422);
    if(input.through) rule(train.stations[b].id===input.through,'span','下车站与停靠次序不一致',422);
  }
  return spanAt(train,a,b);
}
// 站台/交班入口：数字为停靠次序，站点代号则回退到首次停靠
export function resolveStop(train,value) {
  const index=asIndex(value);
  const resolved=index===null?train.stations.findIndex(stop=>stop.id===value):index;
  rule(Number.isInteger(resolved)&&resolved>=0&&resolved<train.stations.length,
    'station','本车不停靠该站',404);
  return resolved;
}
export function stopTitle(id) {
  return stops.find(stop=>stop.id===id)?.title??id;
}

export function name(value) {
  const clean=typeof value==='string'?value.trim():'';
  rule(clean.length>0&&clean.length<=36&&!/[\u0000-\u001f]/.test(clean),'name','请填写有效的旅客称呼',422);
  return clean;
}
