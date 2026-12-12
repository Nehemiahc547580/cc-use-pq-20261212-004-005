import {query} from './api.js';
import {bar,button,card,field,form,h,p,select} from './dom.js';

export async function render(host,id,nav,existing=null) {
  let active;
  const detail=card();
  const title=h(2,existing?'改签行程':'区段购票',{'data-journeys':id});
  const after=response=>nav.open('ticket',response.code);
  const train=select('train',nav.table.map(row=>({id:row.id,title:row.title})));
  train.value=id;
  const result=card();
  async function load() {
    active?.abort();
    active=new AbortController();
    const signal=AbortSignal.any([nav.signal,active.signal]);
    detail.replaceChildren();
    result.textContent='读取停靠站…';
    const run=train.value;
    try {
      const data=await query('train/'+run,{signal});
      if(signal.aborted) return;
      const options=data.stops.map(row=>({id:String(row.index),title:row.label+' · '+row.time}));
      const from=select('from',options.slice(0,-1));
      const through=select('through',options.slice(1));
      if(existing&&existing.train===run) {
        from.value=String(existing.span.a);
        through.value=String(existing.span.b);
      }
      const clear=()=>detail.replaceChildren();
      from.addEventListener('change',clear);
      through.addEventListener('change',clear);
      result.replaceChildren(h(3,data.title+(data.turn.enabled?' · 往返折返':''),
        {'data-route-turn':data.turn.enabled?'on':'off'}),        form(async values=>{
          detail.textContent='检查席位…';
          try {
            const {offer}=await import('./offer.js');
            const params=new URLSearchParams({fromIndex:values.from,throughIndex:values.through});
            if(existing) params.set('existing',existing.code);
            const available=await query('train/'+run+'/choices?'+params,{signal});
            if(signal.aborted||from.value!==values.from||through.value!==values.through) return;
            const operation=existing?'ticket/'+existing.code+'/move':'ticket/book';
            offer(detail,available,existing,input=>nav.issue(operation,{
              ...input,fromIndex:Number(values.from),throughIndex:Number(values.through),
              train:run,revision:existing?.revision,
            },after));
          } catch(error) {
            if(!signal.aborted) detail.textContent=error.message;
          }
        },'查看可用座席','data-choices',
          field('上车站次序',from),field('下车站次序',through)));
    } catch(error) {
      if(!signal.aborted) result.textContent=error.message;
    }
  }
  train.addEventListener('change',load);
  host.replaceChildren(title,field('车次',train),result,detail,
    ...(existing?[bar(button('回到原票',()=>nav.open('ticket',existing.code),{class:'alt'}))]:[]));
  await load();
}
