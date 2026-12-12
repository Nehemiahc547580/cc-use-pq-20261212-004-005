import {rule,spanAt} from './routes.js';

export const active=ticket=>['booked','boarded','arrived'].includes(ticket.state);
export const overlap=(left,right)=>left.a<right.b && right.a<left.b;

export function seats(train,tickets,requested,ignored=null) {
  const candidates=[];
  for(let index=1;index<=train.seats;index++) {
    const label='C'+String(index).padStart(2,'0');
    const blocks=tickets.filter(ticket=>ticket.train===train.id&&ticket.code!==ignored&&active(ticket)&&ticket.seat===label);
    const conflict=blocks.filter(ticket=>overlap(ticket.span,requested));
    candidates.push({id:label,position:index%2?'window':'aisle',open:conflict.length===0});
  }
  return candidates;
}

export function assign(train,tickets,requested,seat,ignored=null) {
  const choices=seats(train,tickets,requested,ignored);
  const selected=seat?choices.find(row=>row.id===seat&&row.open):choices.find(row=>row.open);
  rule(selected,'no_seat','所选席位在本区段已经被占用',409,{
    alternatives:choices.filter(row=>row.open).map(row=>row.id),
  });
  return selected.id;
}

export function grid(train,tickets) {
  return train.stations.slice(0,-1).map((stop,index)=>{
    const through=train.stations[index+1];
    const selected=spanAt(train,index,index+1);
    const choices=seats(train,tickets,selected);
    return {
      from:stop.id,through:through.id,fromIndex:index,throughIndex:index+1,
      leg:stop.leg??'out',title:selected.caption,
      free:choices.filter(row=>row.open).length,total:choices.length,
      seats:choices,
    };
  });
}
