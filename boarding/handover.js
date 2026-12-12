import {rule,stopLabel} from '../line/routes.js';

// 同一席位前后两次占用的接续停靠次序；折返站停驻把终点 pivot 与返程首站 pivot+1 视为同一场接续
function meetingIndex(train,index,role) {
  if(role==='end'&&train.turn&&index===train.turn.pivot+1) return train.turn.pivot;
  return index;
}
export function meetsAt(train,ticket,index,role) {
  const edge=role==='end'?ticket.span.b:ticket.span.a;
  return edge===meetingIndex(train,index,role);
}

function pairing(train,index,tickets) {
  const arrivals=tickets.filter(row=>meetsAt(train,row,index,'end'));
  const departures=tickets.filter(row=>meetsAt(train,row,index,'start'));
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

export function handover(train,index,all) {
  rule(Number.isInteger(index)&&index>=0&&index<train.stations.length,'station','本车不停靠该站',404);
  const tickets=all.filter(row=>row.state!=='cancelled'&&row.train===train.id);
  const remaining=tickets.filter(row=>row.span.a<index&&index<row.span.b).map(row=>({
    code:row.code,
    seat:row.seat,
    destination:stopLabel(train,row.span.b),
    boarded:row.history.some(event=>event.kind==='board'),
  }));
  const pairs=pairing(train,index,tickets);
  const requests=tickets.filter(row=>meetsAt(train,row,index,'start')&&row.state==='booked'&&
      !pairs.some(pair=>pair.accepts===row.code))
    .map(row=>({code:row.code,seat:row.seat,destination:stopLabel(train,row.span.b)}));
  return {
    train:train.id,
    station:train.stations[index].id,
    index,
    name:stopLabel(train,index),
    leg:train.stations[index].leg??'out',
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

// 同一席位上一段占用仍在途中时，接续旅客不得检票上车
export function beforeBoard(ticket,tickets,train=null) {
  const previous=tickets.find(other=>other.code!==ticket.code &&
    other.state==='boarded' &&
    other.train===ticket.train &&
    other.seat===ticket.seat &&
    (train?meetsAt(train,other,ticket.span.a,'end'):other.span.b===ticket.span.a));
  rule(!previous,'seat_in_use','前一区段旅客尚未确认下车',409,{
    seat:ticket.seat,previous:previous?.code,
  });
}

export function boardable(rows,all,train=null) {
  return rows.map(row=>{
    const ticket=all.find(item=>item.code===row.code);
    const prior=all.find(other=>other.train===ticket.train&&other.seat===ticket.seat&&
      other.state==='boarded'&&
      (train?meetsAt(train,other,ticket.span.a,'end'):other.span.b===ticket.span.a));
    return {...row,previous:prior?.code??null};
  });
}
