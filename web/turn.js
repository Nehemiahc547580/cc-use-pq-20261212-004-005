import {query,send} from './api.js';
import {bar,button,card,h,p} from './dom.js';

export async function showTurn(host,train,nav) {
  const route=await query('train/'+train,{signal:nav.signal});
  if(nav.signal.aborted) return;
  const detail=card();
  const view=()=>{
    const on=route.turn.enabled,action=on?'disable':'enable';
    detail.replaceChildren(
      h(3,route.title+' · 折返',{'data-turn':train}),
      p(on?'已开启 · 往返 '+route.stops.length+' 停 · 停驻 '+route.turn.dwell+' 分'
        :'未开启 · 去程 '+route.stops.length+' 停'),
      bar(button(on?'撤回折返':'开启折返',async()=>{
        try{
          const r=await send('train/'+train+'/turn/'+action,crypto.randomUUID(),
            {train,revision:route.turn.revision});
          route.turn=r.turn;route.stops={length:r.turn.stops};view();
        }catch(e){detail.append(p(e.message+(e.details?.tickets?'：'+e.details.tickets.join('、'):''),{class:'error'}));}
      },{'data-turn-action':action})),
      p('按原站间距与停驻时长生成往返序列；有返程有效票时撤回被拒。',{class:'muted'}));
  };
  host.replaceChildren(h(2,'折返运行 · '+route.title),detail,
    bar(button('返回购票',()=>nav.open('journeys',train),{class:'alt'})));
  view();
}
