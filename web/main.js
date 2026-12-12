import {Fault,query,send} from './api.js';
import {bar,button,card,field,form,h,input,p} from './dom.js';

const results=document.getElementById('trains');
const workspace=document.getElementById('work');
const message=document.getElementById('message');
let view;
let deferred;
let busy=false;
const table=await query('timetable').catch(error=>{
  notice(error.message,true);
  return [];
});

function notice(text,error=false) {
  message.textContent=text;
  message.classList.toggle('error',error);
}

function issue(path,input,success,signal) {
  if(deferred||busy||signal.aborted) return;
  deferred={path,input,key:crypto.randomUUID(),success,signal};
  return settle();
}

async function settle() {
  if(!deferred||busy) return;
  const current=deferred;
  busy=true;
  notice('正在办理…');
  try {
    const response=await send(current.path,current.key,current.input);
    deferred=null;
    notice(response.reused?'原回执已取回。':'办理完成。');
    if(!current.signal.aborted) await current.success(response);
  } catch(error) {
    if(deferred&&(!(error instanceof Fault)||error.status>=500)) {
      notice('暂时没有收到办理回执。',true);
      message.append(' ',button('确认原操作',settle));
    } else {
      deferred=null;
      notice(error.message,true);
    }
  } finally {busy=false;}
}

async function open(kind,id,details) {
  view?.abort();
  view=new AbortController();
  const {signal}=view;
  workspace.hidden=false;
  workspace.textContent='正在读取接待台…';
  const navigation={signal,table,open,issue:(path,input,success)=>issue(path,input,success,signal)};
  const loads={
    journeys:()=>import('./journeys.js'),
    ticket:()=>import('./ticket.js'),
    station:()=>import('./station.js'),
    grid:()=>import('./grid.js'),
    venue:()=>import('./venue.js'),
    turn:()=>import('./turn.js'),
  };
  try {
    const module=await loads[kind]();
    if(signal.aborted) return;
    if(kind==='venue') await module.showVenue(workspace,id,details,navigation);
    else if(kind==='turn') await module.showTurn(workspace,id,navigation);
    else await module.render(workspace,id,navigation,details);
  } catch(error) {
    if(!signal.aborted) workspace.textContent=error.message;
  }
}

results.replaceChildren(...table.map(row=>card(
  h(3,row.title),p(row.time+' · '+row.from+' 到 '+row.to),
  bar(button('查询与购票',()=>open('journeys',row.id),{'data-train':row.id}),
    button('折返管理',()=>open('turn',row.id),{'data-turn-open':row.id,class:'alt'}),
    button('站台办理',()=>open('station',row.id),{'data-station-open':row.id,class:'alt'}),
    button('席位区段',()=>open('grid',row.id),{'data-grid-open':row.id,class:'alt'})),
)));
document.querySelector('#ticket-finder').replaceChildren(
  form(({code})=>open('ticket',code.trim()),'打开票据','data-ticket-open',
    field('票据编号',input('code',{placeholder:'r0001',pattern:'r[0-9]{4,10}'}))),
);
