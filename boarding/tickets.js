import {departure,name,rule,span,stopTitle} from '../line/routes.js';
import {assign} from '../line/seats.js';
import {entitlement,use} from './visits.js';

export function collect(input,tickets,code,current) {
  const train=departure(input.train);
  const journey=span(train,input.from,input.through);
  const seat=assign(train,tickets,journey,input.seat,code);
  const activity=entitlement(train,journey,tickets,input.activity,code);
  return {
    code,train:train.id,title:train.title,span:journey,seat,activity,
    passenger:name(input.passenger),state:'booked',
    revision:(current?.revision??-1)+1,history:current?.history??[],
  };
}

export function advance(current,kind,input,at) {
  if(kind==='cancel') {
    rule(current.state==='booked','cancel','只可取消尚未检票的行程');
    return {...current,state:'cancelled'};
  }
  if(kind==='board') {
    rule(current.state==='booked','boarding_state','当前票据不能重新上车');
    rule(current.span.from===input.stop,'boarding_stop','请到票面起站办理上车');
    return {...current,state:'boarded'};
  }
  if(kind==='arrive') {
    rule(current.state==='boarded','arrival_state','请先完成上车查验');
    rule(current.span.through===input.stop,'arrival_stop','请到票面到站办理下车');
    return {...current,state:'arrived'};
  }
  rule(kind==='use','action','没有此办理动作',404);
  return use(current,input.stop,at);
}

export function printed(ticket) {
  const titles={booked:'待上车',boarded:'途中',arrived:'已下车',cancelled:'已取消'};
  const activity=ticket.activity;
  return [
    '主题列车接待记录',ticket.code,ticket.passenger,ticket.title,
    ticket.span.caption+' · '+ticket.seat,'当前状态 '+titles[ticket.state],
    ...(activity?['体验 '+activity.title,'站点 '+stopTitle(activity.stop),
      activity.used?'已核销 '+activity.used.at:'尚未核销']:[]),
    '',
    ...ticket.history.map(row=>[row.kind,row.at,row.stop&&stopTitle(row.stop),row.span?.caption].filter(Boolean).join(' · ')),
    '',
  ].join('\n');
}

export function stationBoard(id,train,tickets) {
  rule(train.stations.some(stop=>stop.id===id),'station','本车不停靠该站',404);
  const lines=tickets.filter(row=>row.train===train.id&&row.state!=='cancelled');
  const arrivals=lines.filter(row=>row.span.through===id&&['boarded','arrived'].includes(row.state));
  const waiting=lines.filter(row=>row.span.from===id&&row.state==='booked');
  const boarded=lines.filter(row=>row.span.from===id&&row.history.some(event=>event.kind==='board'));
  const reached=arrivals.filter(row=>row.state==='arrived');
  const display=({code,seat,passenger,span,state})=>({code,seat,passenger,caption:span.caption,state});
  return {
    id,title:stopTitle(id),train:train.id,
    waiting:waiting.map(display),
    boarded:boarded.map(display),
    due:arrivals.filter(row=>row.state==='boarded').map(display),
    reached:reached.map(display),
  };
}
