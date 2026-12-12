import {query} from './api.js';
import {bar,button,card,el,h,p} from './dom.js';

const state={booked:'待上车',boarded:'途中',arrived:'已下车',cancelled:'已取消'};
export async function render(host,code,nav) {
  const ticket=await query('ticket/'+code,{signal:nav.signal});
  if(nav.signal.aborted) return;
  const actions=bar();
  const details=card();
  if(ticket.state==='booked') {
    actions.append(
      button('改签',()=>nav.open('journeys',ticket.train,ticket),{'data-move':true}),
      button('取消票据',()=>nav.issue('ticket/'+code+'/cancel',{revision:ticket.revision},()=>nav.open('ticket',code)),
        {class:'alt','data-cancel':true}),
    );
  }
  actions.append(
    button('查办理流水',async()=>{
      const {renderHistory}=await import('./ticket-history.js');
      if(!nav.signal.aborted) renderHistory(details,ticket);
    },{'data-history':true,class:'alt'}),
    el('a',{href:'/api/ticket/'+code+'.txt',download:true},'下载票据'),
  );
  host.replaceChildren(card(h(2,'票据 '+code,{'data-ticket':code,'data-ticket-state':ticket.state}),
    p(ticket.passenger+' · '+ticket.title),
    p(ticket.span.caption+' · '+ticket.seat),
    p(state[ticket.state]+' · 版本 '+ticket.revision),
    ...(ticket.activity?[p(ticket.activity.title+' · '+(ticket.activity.used?'已核销':'待核销'))]:[]),
    actions),details);
}
