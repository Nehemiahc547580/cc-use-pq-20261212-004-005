import {query} from './api.js';
import {bar,button,card,el,h,list,p} from './dom.js';

const labels={expected:'等候到场',checked:'到站待核销',used:'已核销'};
export async function showVenue(host,stop,train,nav) {
  const data=await query('venue/'+stop,{signal:nav.signal});
  if(nav.signal.aborted) return;
  const activities=data.activities.map(activity=>{
    const counts=activity.groups.map(group=>[h(4,group.title),
      p('等候 '+group.expected+' · 待核销 '+group.checked+' · 已用 '+group.used)]);
    const people=activity.bookings.map(booking=>[
      h(4,booking.code+' · '+booking.passenger),p(labels[booking.stage]+' · '+booking.departureTitle),
      ...(booking.arrived?[p('到站 '+booking.arrived,{class:'muted'})]:[]),
      ...(booking.used?[p('核销 '+booking.used,{class:'muted'})]:[]),
    ]);
    return card(h(3,activity.title),p('剩余 '+activity.remaining+' / '+activity.capacity+' 个名额'),
      ...(counts.length?[h(4,'分车次'),list(counts),h(4,'实际状态'),list(people)]:[p('暂无预留。')]));
  });
  host.replaceChildren(h(2,data.name+' · 活动接待',{'data-venue':stop}),
    ...(activities.length?activities:[p('本站没有主题体验。')]),
    bar(el('a',{href:'/api/venue/'+stop+'.txt',download:true},'下载场次记录'),
      button('返回站台',()=>nav.open('station',train,stop),{class:'alt'})));
}
