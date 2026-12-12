import {active,grid,overlap} from './seats.js';
import {span,stopTitle} from './routes.js';

function splitStop(train,ticket) {
  const start=train.stations.findIndex(stop=>stop.id===ticket.span.from);
  const end=train.stations.findIndex(stop=>stop.id===ticket.span.through);
  return {start,end};
}

export function demandByStop(train,tickets) {
  const available=tickets.filter(ticket=>ticket.train===train.id&&active(ticket));
  return train.stations.map((stop,index)=>{
    const starting=available.filter(ticket=>ticket.span.from===stop.id);
    const ending=available.filter(ticket=>ticket.span.through===stop.id);
    const continuing=available.filter(ticket=>{
      const {start,end}=splitStop(train,ticket);
      return start<index&&index<end;
    });
    return {
      id:stop.id,title:stop.title,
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
    title:row.title,
    total:row.total,
    booked:row.total-row.free,
  }));
  const maximum=Math.max(...segments.map(row=>row.booked));
  const peaks=segments.filter(row=>row.booked===maximum&&maximum>0);
  return {
    train:train.id,title:train.title,
    calls,segments,peaks,
    reused:traces(train,tickets).filter(row=>row.uses.length>=2),
  };
}

export function segmentEvidence(train,tickets,from,through) {
  const scope=span(train,from,through);
  const overlapping=tickets.filter(ticket=>ticket.train===train.id&&active(ticket)&&overlap(ticket.span,scope));
  const held=new Map();
  for(const ticket of overlapping) {
    const first=Math.max(scope.a,ticket.span.a);
    const last=Math.min(scope.b,ticket.span.b);
    const usage=held.get(ticket.seat)??[];
    usage.push({
      code:ticket.code,
      from:train.stations[first].title,
      through:train.stations[last].title,
      state:ticket.state,
    });
    held.set(ticket.seat,usage);
  }
  return {caption:scope.caption,held:[...held].sort(([a],[b])=>a.localeCompare(b))
    .map(([seat,uses])=>({seat,uses}))};
}
