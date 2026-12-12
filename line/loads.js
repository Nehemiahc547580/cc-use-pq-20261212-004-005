import {active,grid,overlap} from './seats.js';
import {spanAt,stopLabel,stopTitle} from './routes.js';

export function demandByStop(train,tickets) {
  const available=tickets.filter(ticket=>ticket.train===train.id&&active(ticket));
  return train.stations.map((stop,index)=>{
    const starting=available.filter(ticket=>ticket.span.a===index);
    const ending=available.filter(ticket=>ticket.span.b===index);
    const continuing=available.filter(ticket=>{
      const {a,b}=ticket.span;
      return a<index&&index<b;
    });
    return {
      id:stop.id,index,title:stopLabel(train,index),leg:stop.leg??'out',
      boarding:starting.length,
      confirmedBoarding:starting.filter(ticket=>ticket.history.some(row=>row.kind==='board')).length,
      alighting:ending.length,
      confirmedAlighting:ending.filter(ticket=>ticket.state==='arrived').length,
      continuing:continuing.length,
      bookedOut:starting.length+continuing.length,
      bookedIn:ending.length+continuing.length,
    };
  });
}

function traces(train,tickets) {
  const booked=tickets.filter(ticket=>ticket.train===train.id&&active(ticket));
  return Array.from({length:train.seats},(_,index)=>{
    const id='C'+String(index+1).padStart(2,'0');
    const actual=booked.filter(ticket=>ticket.seat===id)
      .sort((first,second)=>first.span.a-second.span.a);
    return {
      id,
      uses:actual.map(row=>({
        code:row.code,
        from:stopTitle(row.span.from),
        through:stopTitle(row.span.through),
        caption:row.span.caption,
        state:row.state,
      })),
    };
  });
}

export function circulation(train,tickets) {
  const topology=grid(train,tickets);
  const calls=demandByStop(train,tickets);
  const segments=topology.map(row=>({
    from:row.from,
    through:row.through,
    fromIndex:row.fromIndex,
    throughIndex:row.throughIndex,
    title:row.title,
    total:row.total,
    booked:row.total-row.free,
  }));
  const maximum=Math.max(...segments.map(row=>row.booked));
  const peaks=segments.filter(row=>row.booked===maximum&&maximum>0);
  return {
    train:train.id,title:train.title,turn:train.turn,
    calls,segments,peaks,
    reused:traces(train,tickets).filter(row=>row.uses.length>=2),
  };
}

export function segmentEvidence(train,tickets,from,through) {
  const scope=spanAt(train,from,through);
  const overlapping=tickets.filter(ticket=>ticket.train===train.id&&active(ticket)&&overlap(ticket.span,scope));
  const held=new Map();
  for(const ticket of overlapping) {
    const first=Math.max(scope.a,ticket.span.a);
    const last=Math.min(scope.b,ticket.span.b);
    const usage=held.get(ticket.seat)??[];
    usage.push({
      code:ticket.code,
      from:stopLabel(train,first),
      through:stopLabel(train,last),
      state:ticket.state,
    });
    held.set(ticket.seat,usage);
  }
  return {caption:scope.caption,held:[...held].sort(([a],[b])=>a.localeCompare(b))
    .map(([seat,uses])=>({seat,uses}))};
}
