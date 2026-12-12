import {departure,rule,stopTitle} from '../line/routes.js';
import {stationActivity} from './visits.js';

function record(ticket) {
  const arrival=ticket.history.find(row=>row.kind==='arrive');
  return {
    code:ticket.code,departure:ticket.train,departureTitle:ticket.title,
    seat:ticket.seat,passenger:ticket.passenger,
    arrived:arrival?.at??null,
    used:ticket.activity.used?.at??null,
    stage:ticket.activity.used?'used':arrival?'checked':'expected',
  };
}

export function venue(stop,tickets) {
  const name=stopTitle(stop);
  rule(name!==stop,'station','找不到该活动站',404);
  const activities=stationActivity(stop,tickets,'');
  return {
    stop,name,
    activities:activities.map(activity=>{
      const bookings=tickets.filter(ticket=>
        ticket.state!=='cancelled'&&ticket.activity?.id===activity.id).map(record);
      const byRun=new Map();
      for(const line of bookings) {
        const key=line.departure;
        const group=byRun.get(key)??{
          id:key,title:departure(key).title,expected:0,checked:0,used:0,
        };
        group[line.stage]++;
        byRun.set(key,group);
      }
      return {
        id:activity.id,title:activity.title,
        capacity:activity.capacity,remaining:activity.capacity-activity.reserved,
        groups:[...byRun.values()],
        bookings,
      };
    }),
  };
}

export function venueText(data) {
  const lines=[data.name+' · 体验场次',''];
  const labels={expected:'等候到场',checked:'已到待核销',used:'已核销'};
  for(const group of data.activities) {
    lines.push(group.title+'（余 '+group.remaining+' / '+group.capacity+'）');
    for(const booking of group.bookings) {
      lines.push([booking.code,booking.departureTitle,labels[booking.stage],booking.arrived??'',booking.used??''].join('\t'));
    }
    lines.push('');
  }
  return lines.join('\n')+'\n';
}
