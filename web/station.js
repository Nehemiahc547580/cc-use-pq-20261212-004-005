import {query} from './api.js';
import {bar,button,card,field,h,list,p,select} from './dom.js';

export async function render(host,id,nav,prior=null) {
  const route=await query('train/'+id,{signal:nav.signal});
  if(nav.signal.aborted) return;
  const pane=card();
  const handover=card();
  const station=select('stop',route.stops.map(r=>({id:String(r.index),title:r.label+' '+r.time})));
  station.value=prior!=null?String(prior):'0';
  const key=()=>station.value;
  const events={board:['上车','data-board'],arrive:['下车','data-arrive'],use:['核销','data-use']};
  async function record(code,action,scope) {
    try {
      const ticket=await query('ticket/'+code,{signal:scope});
      if(scope.aborted) return;
      await nav.issue('ticket/'+code+'/'+action,{revision:ticket.revision,stop:key()},
        ()=>nav.open('station',id,Number(key())));
    } catch(error) {
      if(!scope.aborted) pane.textContent=error.message;
    }
  }
  const action=(code,kind,scope)=>
    button(events[kind][0],()=>record(code,kind,scope),{[events[kind][1]]:code});
  const tripList=(title,rows,kind,scope)=>card(h(4,title),rows.length?list(rows.map(row=>[
      h(4,row.passenger+' · '+row.seat),
      p(row.code+' · '+row.caption,{class:'muted'}),
      ...(row.previous?[p('等候 '+row.previous+' 下车',{class:'error'})]:kind?[bar(action(row.code,kind,scope))]:[]),
    ])):p('暂无旅客。'));
  let active;
  async function show() {
    active?.abort();
    active=new AbortController();
    const signal=AbortSignal.any([nav.signal,active.signal]);
    pane.textContent='读取到站办理…';
    handover.replaceChildren();
    try {
      const data=await query('train/'+id+'/station?'+new URLSearchParams({index:key()}),{signal});
      if(signal.aborted) return;      const cards=data.activities.map(row=>card(h(4,row.title),
        p('预约 '+row.reserved+' / '+row.capacity+' · 核销 '+row.used),
        ...(row.waiting.length?[list(row.waiting.map(code=>[p(code),bar(action(code,'use',signal))]))]:[])));
      pane.replaceChildren(h(3,data.title,{'data-station':String(data.index)}),
        tripList('待上车',data.waiting,'board',signal),
        tripList('已上车',data.boarded,null,signal),
        tripList('待下车',data.due,'arrive',signal),
        tripList('已下车',data.reached,null,signal),
        bar(button('座席交班',async()=>{
          handover.textContent='读取交班…';
          try{
            const {showHandover}=await import('./handover.js');
            if(!signal.aborted) await showHandover(handover,id,key(),signal);
          }catch(error){if(!signal.aborted) handover.textContent=error.message;}
        },{'data-handover-open':data.index,class:'alt'})),
        ...(cards.length?[h(4,'本站体验'),...cards,
          bar(button('活动接待',()=>nav.open('venue',data.id,id),{'data-venue-open':data.id,class:'alt'}))]:[]));
    } catch(error) {
      if(!signal.aborted) pane.textContent=error.message;
    }
  }
  station.addEventListener('change',show);
  host.replaceChildren(h(2,route.title+' · 站台办理'),field('站点',station),pane,handover);
  await show();
}
