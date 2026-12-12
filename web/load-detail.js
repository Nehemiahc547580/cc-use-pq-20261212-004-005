import {query} from './api.js';
import {bar,button,card,h,list,p} from './dom.js';

export async function flow(host,train,nav) {
  const data=await query('train/'+train+'/flow',{signal:nav.signal});
  if(nav.signal.aborted) return;
  const stops=data.calls.map(stop=>[
    h(4,stop.title),
    p('预计上车 '+stop.boarding+' · 预计下车 '+stop.alighting+' · 留在车上 '+stop.continuing),
    p('实际已上 '+stop.confirmedBoarding+' · 实际已下 '+stop.confirmedAlighting,{class:'muted'}),
  ]);
  const peaks=data.peaks.map(row=>[h(4,row.title),p('区间已占 '+row.booked+' / '+row.total)]);
  const reused=data.reused.map(row=>[h(4,row.id),
    list(row.uses.map(use=>[p(use.code+' · '+use.from+' → '+use.through)]))]);
  host.replaceChildren(h(3,'沿线接待负荷',{'data-flow':train}),
    card(h(4,'各停靠站'),list(stops)),
    card(h(4,'最忙区段'),peaks.length?list(peaks):p('暂无已出票区段。')),
    card(h(4,'接续使用的座席'),reused.length?list(reused):p('暂无接续使用。')),
    bar(button('返回席位表',()=>nav.open('grid',train),{class:'alt'})));
}

export async function segment(host,train,range,nav) {
  const search=new URLSearchParams({from:range.from,through:range.through});
  const data=await query('train/'+train+'/segment?'+search,{signal:nav.signal});
  if(nav.signal.aborted) return;
  const rows=data.held.map(row=>[h(4,row.seat),
    list(row.uses.map(item=>[p(item.code+' · '+item.from+' → '+item.through)]))]);
  host.replaceChildren(h(3,data.caption,{'data-segment':range.from+'-'+range.through}),
    rows.length?list(rows):p('这个区段暂无占用。'));
}
