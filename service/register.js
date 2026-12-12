import {DatabaseSync} from 'node:sqlite';
import {departure,route,rule,span,timetable} from '../line/routes.js';
import {grid,seats} from '../line/seats.js';
import {available,stationActivity} from '../boarding/visits.js';
import {circulation,segmentEvidence} from '../line/loads.js';
import {venue,venueText} from '../boarding/venue.js';
import {beforeBoard,boardable,handover,handoverText} from '../boarding/handover.js';
import {advance,collect,printed,stationBoard} from '../boarding/tickets.js';

const decode=row=>JSON.parse(row.value);
function canonical(value) {
  if(Array.isArray(value)) return value.map(canonical);
  if(!value||typeof value!=='object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
}

export function counter(path,clock=()=>new Date()) {
  const db=new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, signature TEXT NOT NULL, value TEXT NOT NULL);
  `);
  const select=db.prepare('SELECT value FROM tickets WHERE id=?');
  const rows=db.prepare('SELECT value FROM tickets ORDER BY id');
  const maximum=db.prepare('SELECT coalesce(max(id),0) AS number FROM tickets');
  const save=db.prepare('INSERT INTO tickets VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value');
  const getReceipt=db.prepare('SELECT signature,value FROM receipts WHERE key=?');
  const setReceipt=db.prepare('INSERT INTO receipts VALUES (?,?,?)');
  const all=()=>rows.all().map(decode);

  function idFor(code) {
    rule(typeof code==='string'&&/^r[0-9]{4,10}$/.test(code),'ticket_invalid','票据编号无效',422);
    return Number(code.slice(1));
  }

  function ticket(code) {
    const row=select.get(idFor(code));
    rule(row,'ticket_missing','未找到该票据',404);
    return decode(row);
  }

  function choices(trainId,from,through,existing=null) {
    const train=departure(trainId);
    const journey=span(train,from,through);
    const ignored=existing?ticket(existing):null;
    if(ignored) rule(ignored.state==='booked','move','只可改签尚未上车的行程');
    const tickets=all();
    return {train:trainId,journey,seats:seats(train,tickets,journey,ignored?.code),
      activities:available(train,journey,tickets,ignored?.code)};
  }

  function station(trainId,id) {
    const train=departure(trainId);
    const data=all();
    const board=stationBoard(id,train,data);
    return {...board,waiting:boardable(board.waiting,data),activities:stationActivity(id,data,trainId)};
  }

  function change(kind,key,input,code=null) {
    rule(typeof key==='string'&&/^[\w-]{8,80}$/.test(key),'key','操作号格式不正确',400);
    const signature=JSON.stringify(canonical({kind,code,input}));
    db.exec('BEGIN IMMEDIATE');
    try {
      const previous=getReceipt.get(key);
      if(previous) {
        rule(previous.signature===signature,'different_request','操作号已用于不同办理');
        db.exec('COMMIT');
        return {...decode(previous),reused:true};
      }
      const at=clock().toISOString();
      const old=code?ticket(code):null;
      if(old) rule(input.revision===old.revision,'stale','票据版本已变化，请重新查询');
      const numeric=code?idFor(code):maximum.get().number+1;
      const identifier=code??'r'+String(numeric).padStart(4,'0');
      let next;
      if(kind==='book'||kind==='move') {
        if(kind==='move') rule(old.state==='booked','move','只可改签尚未上车的行程');
        next=collect(input,all(),identifier,old);
      } else {
        rule(old,'ticket_missing','请选择票据',404);
        const updated=advance(old,kind,input,at);
        if(kind==='board') beforeBoard(old,all());
        next={...updated,revision:old.revision+1};
      }
      const event={kind,at,span:next.span,seat:next.seat,train:next.train,stop:input.stop??null};
      next.history=[...next.history,event];
      save.run(numeric,JSON.stringify(next));
      const output={code:identifier,revision:next.revision,state:next.state,activityUsed:next.activity?.used??null};
      setReceipt.run(key,signature,JSON.stringify(output));
      db.exec('COMMIT');
      return {...output,reused:false};
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {
    timetable,route,choices,station,ticket,change,
    handover:(id,stop)=>handover(departure(id),stop,all()),
    handoverText:(id,stop)=>handoverText(handover(departure(id),stop,all())),
    flow:id=>circulation(departure(id),all()),
    segment:(id,from,through)=>segmentEvidence(departure(id),all(),from,through),
    venue:id=>venue(id,all()),
    venueText:id=>venueText(venue(id,all())),
    grid:id=>grid(departure(id),all()),
    print:code=>printed(ticket(code)),
    close:()=>db.close(),
  };
}
