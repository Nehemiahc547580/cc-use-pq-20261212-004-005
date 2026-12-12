import {rule,stopTitle} from '../line/routes.js';

function pairing(train,id,tickets) {
  const arrivals=tickets.filter(row=>row.span.through===id);
  const departures=tickets.filter(row=>row.span.from===id);
  const reusable=[];
  for(const ending of arrivals) {
    for(const starting of departures) {
      if(starting.seat!==ending.seat) continue;
      reusable.push({
        seat:starting.seat,
        relinquishes:ending.code,
        accepts:starting.code,
        departed:starting.state!=='booked',
        alighted:ending.state==='arrived',
      });
    }
  }
  return reusable.sort((left,right)=>left.seat.localeCompare(right.seat));
}

export function handover(train,stop,all) {
  const index=train.stations.findIndex(row=>row.id===stop);
  rule(index>=0,'station','本车不停靠该站',404);
  const tickets=all.filter(row=>row.state!=='cancelled'&&row.train===train.id);
  const remaining=tickets.filter(row=>row.span.a<index&&index<row.span.b).map(row=>({
    code:row.code,
    seat:row.seat,
    destination:stopTitle(row.span.through),
    boarded:row.history.some(event=>event.kind==='board'),
  }));
  const pairs=pairing(train,stop,tickets);
  const requests=tickets.filter(row=>row.span.from===stop&&row.state==='booked'&&!pairs.some(pair=>pair.accepts===row.code))
    .map(row=>({code:row.code,seat:row.seat,destination:stopTitle(row.span.through)}));
  return {
    train:train.id,
    station:stop,
    name:stopTitle(stop),
    pairs,
    remaining,
    requests,
    unconfirmed:pairs.filter(row=>!row.alighted).length,
  };
}

export function handoverText(data) {
  const lines=[data.name+' · 座席接待交班',''];
  for(const row of data.pairs) {
    lines.push([row.seat,row.relinquishes,row.alighted?'已下车':'待确认下车',
      row.accepts,row.departed?'已上车':'待检票'].join('\t'));
  }
  lines.push('','留乘');
  for(const row of data.remaining) lines.push([row.code,row.seat,row.destination,row.boarded?'已上车':'未检票'].join('\t'));
  lines.push('','新增上车');
  for(const row of data.requests) lines.push([row.code,row.seat,row.destination].join('\t'));
  return lines.join('\n')+'\n';
}

export function beforeBoard(ticket,tickets) {
  const previous=tickets.find(other=>other.code!==ticket.code &&
    other.state==='boarded' &&
    other.train===ticket.train &&
    other.seat===ticket.seat &&
    other.span.through===ticket.span.from);
  rule(!previous,'seat_in_use','前一区段旅客尚未确认下车',409,{
    seat:ticket.seat,previous:previous?.code,
  });
}

export function boardable(rows,all) {
  return rows.map(row=>{
    const ticket=all.find(item=>item.code===row.code);
    const prior=all.find(other=>other.train===ticket.train&&other.seat===ticket.seat&&
      other.state==='boarded'&&other.span.through===ticket.span.from);
    return {...row,previous:prior?.code??null};
  });
}
