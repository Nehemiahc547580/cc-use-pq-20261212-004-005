import {query} from './api.js';
import {bar,button,card,field,h,list,p,select} from './dom.js';

export async function render(host,id,nav,prior=null) {
  const route=await query('train/'+id,{signal:nav.signal});
  if(nav.signal.aborted) return;
  const pane=card();
  let active;
  const handover=card();
  const station=select('stop',route.stops);
  station.value=prior??route.stops[0].id;
  const key=()=>station.value;
  const events={
    board:{name:'办理上车',marker:'data-board'},
    arrive:{name:'办理下车',marker:'data-arrive'},
    use:{name:'核销活动',marker:'data-use'},
  };
  async function record(code,action,scope) {
    const selected=key();
    try {
      const ticket=await query('ticket/'+code,{signal:scope});
      if(scope.aborted) return;
      await nav.issue('ticket/'+code+'/'+action,{revision:ticket.revision,stop:selected},
        ()=>nav.open('station',id,selected));
    } catch(error) {
      if(!scope.aborted) pane.textContent=error.message;
    }
  }
  function action(code,kind,scope) {
    return button(events[kind].name,()=>record(code,kind,scope),{[events[kind].marker]:code});
  }
  function tripList(title,rows,kind,scope) {
    return card(h(4,title),rows.length?list(rows.map(row=>[
      h(4,row.passenger+' · '+row.seat),
      p(row.code+' · '+row.caption,{class:'muted'}),
      ...(row.previous?[p('等候 '+row.previous+' 确认下车',{class:'error'})]:kind?[bar(action(row.code,kind,scope))]:[]),
    ])):p('暂无旅客。'));
  }
  async function show() {
    active?.abort();
    active=new AbortController();
    const signal=AbortSignal.any([nav.signal,active.signal]);
    pane.textContent='正在读取到站办理…';
    handover.replaceChildren();
    try {
      const data=await query('train/'+id+'/station?'+new URLSearchParams({id:key()}),{signal});
      if(signal.aborted) return;
      const activityCards=data.activities.map(row=>card(h(4,row.title),
        p('预约 '+row.reserved+' / '+row.capacity+' · 核销 '+row.used),
        ...(row.waiting.length?[list(row.waiting.map(code=>[p(code),bar(action(code,'use',signal))]))]:[])));
      pane.replaceChildren(h(3,data.title,{'data-station':data.id}),
        tripList('等待上车',data.waiting,'board',signal),
        tripList('已检票上车',data.boarded,null,signal),
        tripList('等待确认下车',data.due,'arrive',signal),
        tripList('已下车',data.reached,null,signal),
        bar(button('查看座席交班',async()=>{
          handover.textContent='正在读取接续交班…';
          try {
            const {showHandover}=await import('./handover.js');
            if(!signal.aborted) await showHandover(handover,id,data.id,signal);
          } catch(error) {
            if(!signal.aborted) handover.textContent=error.message;
          }
        },{'data-handover-open':data.id,class:'alt'})),
        ...(activityCards.length?[h(4,'本站体验'),...activityCards,
          bar(button('打开活动接待',()=>nav.open('venue',data.id,id),{'data-venue-open':data.id,class:'alt'}))]:[]));
    } catch(error) {
      if(!signal.aborted) pane.textContent=error.message;
    }
  }
  station.addEventListener('change',show);
  host.replaceChildren(h(2,route.title+' · 站台办理'),field('站点',station),pane,handover);
  await show();
}
