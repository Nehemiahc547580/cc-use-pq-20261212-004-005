import {query} from './api.js';
import {bar,card,el,h,list,p} from './dom.js';

export async function showHandover(host,train,station,signal) {
  const path='train/'+train+'/handover?'+new URLSearchParams({id:station});
  const data=await query(path,{signal});
  if(signal.aborted) return;
  const pair=data.pairs.map(item=>[
    h(4,item.seat),p(item.relinquishes+' → '+item.accepts),
    p((item.alighted?'已下车':'待确认下车')+' · '+(item.departed?'已上车':'待检票')),
  ]);
  const continuing=data.remaining.map(row=>[
    h(4,row.seat+' · '+row.code),
    p('到 '+row.destination+' · '+(row.boarded?'已检票':'尚未检票'))]);
  const newBoard=data.requests.map(row=>[h(4,row.seat+' · '+row.code),p('到 '+row.destination)]);
  host.replaceChildren(h(3,data.name+' · 座席接续交班',{'data-handover':station}),
    p('需要核对 '+data.unconfirmed+' 个尚未确认下车的接续座席'),
    card(h(4,'前后票据接续'),pair.length?list(pair):p('本站无接续安排。')),
    card(h(4,'留乘'),continuing.length?list(continuing):p('本站无留乘。')),
    card(h(4,'新增上车'),newBoard.length?list(newBoard):p('暂无其他待上车。')),
    bar(el('a',{href:'/api/train/'+train+'/handover.txt?'+new URLSearchParams({id:station}),
      download:true},'下载交班记录')));
}
