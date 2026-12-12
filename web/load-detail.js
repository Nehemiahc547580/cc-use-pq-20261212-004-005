import {query} from './api.js';
import {bar,button,card,h,list,p} from './dom.js';

export async function flow(host,train,nav) {
  const data=await query('train/'+train+'/flow',{signal:nav.signal});
  if(nav.signal.aborted) return;
  const stops=data.calls.map(s=>[
    h(4,s.title),
    p('上车 '+s.boarding+' · 下车 '+s.alighting+' · 留车 '+s.continuing),
    p('已上 '+s.confirmedBoarding+' · 已下 '+s.confirmedAlighting,{class:'muted'}),
  ]);
  const peaks=data.peaks.map(r=>[h(4,r.title),p('已占 '+r.booked+' / '+r.total)]);
  const reused=data.reused.map(r=>[h(4,r.id),
    list(r.uses.map(u=>[p(u.code+' · '+u.from+' → '+u.through)]))]);
  host.replaceChildren(h(3,'接待负荷',{'data-flow':train}),
    card(h(4,'各停靠站'),list(stops)),
    card(h(4,'最忙区段'),peaks.length?list(peaks):p('暂无出票区段。')),
    card(h(4,'接续座席'),reused.length?list(reused):p('暂无接续。')),
    bar(button('返回席位表',()=>nav.open('grid',train),{class:'alt'})));
}

export async function segment(host,train,range,nav) {
  const search=new URLSearchParams({fromIndex:range.fromIndex,throughIndex:range.throughIndex});
  const data=await query('train/'+train+'/segment?'+search,{signal:nav.signal});
  if(nav.signal.aborted) return;
  const rows=data.held.map(r=>[h(4,r.seat),
    list(r.uses.map(i=>[p(i.code+' · '+i.from+' → '+i.through)]))]);
  host.replaceChildren(h(3,data.caption,{'data-segment':range.fromIndex+'-'+range.throughIndex}),
    rows.length?list(rows):p('本段无占用。'));
}
