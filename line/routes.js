export class Reject extends Error {
  constructor(code,message,status=409,details={}) {
    super(message);
    Object.assign(this,{code,status,details});
  }
}

export function rule(value,code,message,status,details) {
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

const timeMinutes=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');

export function departure(id) {
  const run=departures.find(row=>row.id===id);
  rule(run,'departure','找不到这趟列车',404);
  return run;
}
export function route(id) {
  const train=departure(id);
  return {
    id:train.id,title:train.title,
    stops:train.stations.map(station=>({
      id:station.id,title:station.title,time:timeMinutes(train.start+station.minute),
    })),
  };
}
export function timetable() {
  return departures.map(train=>({
    id:train.id,title:train.title,time:timeMinutes(train.start),
    from:train.stations[0].title,to:train.stations.at(-1).title,
  }));
}
export function span(train,from,through) {
  const a=train.stations.findIndex(stop=>stop.id===from);
  const b=train.stations.findIndex(stop=>stop.id===through);
  rule(a>=0&&a<b,'span','请选择按列车顺序排列的起讫站',422);
  return {from,through,a,b,caption:train.stations[a].title+' → '+train.stations[b].title};
}
export function stopTitle(id) {
  return stops.find(stop=>stop.id===id)?.title??id;
}

export function name(value) {
  const clean=typeof value==='string'?value.trim():'';
  rule(clean.length>0&&clean.length<=36&&!/[\u0000-\u001f]/.test(clean),'name','请填写有效的旅客称呼',422);
  return clean;
}
