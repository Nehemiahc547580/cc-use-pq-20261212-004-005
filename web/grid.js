import {query} from './api.js';
import {bar,button,card,el,h,p} from './dom.js';

function table(rows) {
  const head=el('tr',{},el('th',{scope:'col'},'区段'),
    ...rows[0].seats.map(seat=>el('th',{scope:'col'},seat.id)));
  const body=rows.map(row=>el('tr',{},el('th',{scope:'row'},row.title),
    ...row.seats.map(seat=>el('td',{class:seat.open?'free':'used'},seat.open?'余':'占'))));
  return el('div',{class:'matrix',tabindex:0,'aria-label':'可横向滚动的座席表'},
    el('table',{},el('thead',{},head),el('tbody',{},...body)));
}

export async function render(host,id,nav) {
  const rows=await query('train/'+id+'/grid',{signal:nav.signal});
  if(nav.signal.aborted) return;
  const detail=card();
  async function drill(range) {
    detail.textContent='正在查询这段占用…';
    try {
      const {segment}=await import('./load-detail.js');
      if(!nav.signal.aborted) await segment(detail,id,range,nav);
    } catch(error) {
      if(!nav.signal.aborted) detail.textContent=error.message;
    }
  }
  async function flow() {
    detail.textContent='正在查看接待负荷…';
    try {
      const module=await import('./load-detail.js');
      if(!nav.signal.aborted) await module.flow(detail,id,nav);
    } catch(error) {
      if(!nav.signal.aborted) detail.textContent=error.message;
    }
  }
  const limits=rows.map(row=>card(h(4,row.title),p('余 '+row.free+' / '+row.total),
    bar(button('查区段占用',()=>drill(row),{'data-segment-open':row.from+'-'+row.through,class:'alt'}))));
  host.replaceChildren(h(2,'区段席位',{'data-grid':id}),...limits,table(rows),
    bar(button('去购票',()=>nav.open('journeys',id)),
      button('查看接待负荷',flow,{'data-flow-open':id,class:'alt'})),detail);
}
