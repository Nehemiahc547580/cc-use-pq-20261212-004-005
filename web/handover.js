import {query} from './api.js';
import {bar,card,el,h,list,p} from './dom.js';

export async function showHandover(host,train,stopIndex,signal) {
  const path='train/'+train+'/handover?'+new URLSearchParams({index:stopIndex});
  const data=await query(path,{signal});
  if(signal.aborted) return;
  const pairs=data.pairs.map(i=>[
    h(4,i.seat),p(i.relinquishes+' → '+i.accepts),
    p((i.alighted?'已下车':'待确认下车')+' · '+(i.departed?'已上车':'待检票'))]);
  const remaining=data.remaining.map(r=>[
    h(4,r.seat+' · '+r.code),p('到 '+r.destination+' · '+(r.boarded?'已检票':'未检票'))]);
  const fresh=data.requests.map(r=>[h(4,r.seat+' · '+r.code),p('到 '+r.destination)]);
  host.replaceChildren(h(3,data.name+' · 座席交班',{'data-handover':String(data.index)}),
    p('待确认下车接续 '+data.unconfirmed+' 个'),
    card(h(4,'票据接续'),pairs.length?list(pairs):p('无接续。')),
    card(h(4,'留乘'),remaining.length?list(remaining):p('无留乘。')),
    card(h(4,'新增上车'),fresh.length?list(fresh):p('无待上车。')),
    bar(el('a',{href:'/api/train/'+train+'/handover.txt?'+new URLSearchParams({index:stopIndex}),
      download:true},'下载交班记录')));
}
