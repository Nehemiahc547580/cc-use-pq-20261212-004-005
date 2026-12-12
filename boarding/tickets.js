import {departure,name,resolveSpan,rule,stopLabel,stopTitle} from '../line/routes.js';
import {assign} from '../line/seats.js';
import {entitlement,useAt} from './visits.js';

export function collect(input,train,tickets,code,current) {
  const journey=resolveSpan(train,input);
  const seat=assign(train,tickets,journey,input.seat,code);
  const activity=entitlement(train,journey,tickets,input.activity,code);
  return {
    code,train:train.id,title:train.title,span:journey,seat,activity,
    passenger:name(input.passenger),state:'booked',
    revision:(current?.revision??-1)+1,history:current?.history??[],
  };
}

export function advance(current,kind,input,at,train) {
  if(kind==='cancel') {
    rule(current.state==='booked','cancel','只可取消尚未检票的行程');
    return {...current,state:'cancelled'};
  }
  if(kind==='board') {
    rule(current.state==='booked','boarding_state','当前票据不能重新上车');
    rule(current.span.a===input.stopIndex,'boarding_stop','请到票面起站的本次停靠办理上车');
    return {...current,state:'boarded'};
  }
  if(kind==='arrive') {
    rule(current.state==='boarded','arrival_state','请先完成上车查验');
    rule(current.span.b===input.stopIndex,'arrival_stop','请到票面到站的本次停靠办理下车');
    return {...current,state:'arrived'};
  }
  rule(kind==='use','action','没有此办理动作',404);
  return useAt(current,input.stopIndex,at);
}

const legName={out:'去程',turn:'折返站',back:'返程'};
export function legTitle(span,train) {
  if(!train.turn) return '去程';
  const start=train.stations[span.a].leg;
  const end=train.stations[span.b].leg;
  if(start==='out'&&end==='back') return '环游（去程至返程）';
  return legName[end==='turn'?'turn':start==='back'?'back':'out'];
}

export function printed(ticket,train) {
  const titles={booked:'待上车',boarded:'途中',arrived:'已下车',cancelled:'已取消'};
  const activity=ticket.activity;
  return [
    '主题列车接待记录',ticket.code,ticket.passenger,ticket.title,
    ticket.span.caption+' · '+legTitle(ticket.span,train)+' · '+ticket.seat,
    '上车站 第'+(ticket.span.a+1)+'次停靠 · 下车站 第'+(ticket.span.b+1)+'次停靠',
    '当前状态 '+titles[ticket.state],
    ...(activity?['体验 '+activity.title,'站点 '+stopTitle(activity.stop),
      activity.used?'已核销 '+activity.used.at:'尚未核销']:[]),
    '',
    ...ticket.history.map(row=>[row.kind,row.at,
      row.stopIndex!=null?stopLabel(train,row.stopIndex):row.stop&&stopTitle(row.stop),
      row.span?.caption].filter(Boolean).join(' · ')),
    '',
  ].join('\n');
}

export function stationBoard(index,train,tickets) {
  const lines=tickets.filter(row=>row.train===train.id&&row.state!=='cancelled');
  const arrivals=lines.filter(row=>row.span.b===index&&['boarded','arrived'].includes(row.state));
  const waiting=lines.filter(row=>row.span.a===index&&row.state==='booked');
  const boarded=lines.filter(row=>row.span.a===index&&row.history.some(event=>event.kind==='board'));
  const reached=arrivals.filter(row=>row.state==='arrived');
  const display=({code,seat,passenger,span,state})=>({code,seat,passenger,caption:span.caption,state});
  return {
    id:train.stations[index].id,index,title:stopLabel(train,index),train:train.id,
    leg:train.stations[index].leg??'out',
    waiting:waiting.map(display),
    boarded:boarded.map(display),
    due:arrivals.filter(row=>row.state==='boarded').map(display),
    reached:reached.map(display),
  };
}
