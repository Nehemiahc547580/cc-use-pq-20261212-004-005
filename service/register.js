import {DatabaseSync} from 'node:sqlite';
import {departure,resolveSpan,resolveStop,route,rule,timetable,trainView,turnDwell} from '../line/routes.js';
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
    CREATE TABLE IF NOT EXISTS turns (id TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts (key TEXT PRIMARY KEY, signature TEXT NOT NULL, value TEXT NOT NULL);
  `);
  const select=db.prepare('SELECT value FROM tickets WHERE id=?');
  const rows=db.prepare('SELECT value FROM tickets ORDER BY id');
  const maximum=db.prepare('SELECT coalesce(max(id),0) AS number FROM tickets');
  const save=db.prepare('INSERT INTO tickets VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value');
  const getReceipt=db.prepare('SELECT signature,value FROM receipts WHERE key=?');
  const setReceipt=db.prepare('INSERT INTO receipts VALUES (?,?,?)');
  const readTurn=db.prepare('SELECT value FROM turns WHERE id=?');
  const writeTurn=db.prepare('INSERT INTO turns VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value');
  const removeTurn=db.prepare('DELETE FROM turns WHERE id=?');
  const turnRows=db.prepare('SELECT id,value FROM turns');
  const all=()=>rows.all().map(decode);
  const turnMap=()=>Object.fromEntries(turnRows.all().map(row=>[row.id,decode(row)]));

  function idFor(code) {
    rule(typeof code==='string'&&/^r[0-9]{4,10}$/.test(code),'ticket_invalid','票据编号无效',422);
    return Number(code.slice(1));
  }

  function ticket(code) {
    const row=select.get(idFor(code));
    rule(row,'ticket_missing','未找到该票据',404);
    return decode(row);
  }

  function viewOf(trainId) {
    const stored=readTurn.get(trainId);
    return trainView(trainId,!!stored);
  }

  function choices(trainId,input,through,existing=null) {
    const request=typeof input==='string'?{from:input,through}:input;
    const train=viewOf(trainId);
    const journey=resolveSpan(train,request);
    const ignored=existing?ticket(existing):null;
    if(ignored) rule(ignored.state==='booked','move','只可改签尚未上车的行程');
    const tickets=all();
    return {train:trainId,journey,seats:seats(train,tickets,journey,ignored?.code),
      activities:available(train,journey,tickets,ignored?.code)};
  }

  function station(trainId,stop) {
    const train=viewOf(trainId);
    const index=resolveStop(train,stop);
    const data=all();
    const board=stationBoard(index,train,data);
    return {...board,waiting:boardable(board.waiting,data,train),
      activities:stationActivity(index,data,train)};
  }

  function turnChange(kind,key,input) {
    rule(typeof key==='string'&&/^[\w-]{8,80}$/.test(key),'key','操作号格式不正确',400);
    rule(['enable','disable'].includes(kind),'action','没有此办理动作',404);
    const train=departure(input.train);
    const signature=JSON.stringify(canonical({kind,input}));
    db.exec('BEGIN IMMEDIATE');
    try {
      const previous=getReceipt.get(key);
      if(previous) {
        rule(previous.signature===signature,'different_request','操作号已用于不同办理');
        db.exec('COMMIT');
        return {...decode(previous),reused:true};
      }
      const stored=readTurn.get(train.id);
      const doc=stored?decode(stored):null;
      rule(input.revision===undefined||input.revision===(doc?.revision??0),'stale','折返配置版本已变化，请重新查询');
      let output;
      if(kind==='enable') {
        rule(!doc,'turn_active','该车次折返已开启',409);
        const dwell=turnDwell[train.id];
        const stops=trainView(train.id,true).stations.length;
        const next={train:train.id,enabled:true,dwell,revision:1,at:clock().toISOString(),stops};
        writeTurn.run(train.id,JSON.stringify(next));
        output={train:train.id,turn:{enabled:true,dwell,revision:1,stops}};
      } else {
        rule(doc,'turn_inactive','该车次尚未开启折返',409);
        const blocking=all().filter(row=>row.train===train.id&&row.state!=='cancelled'&&
          row.span.b>train.stations.length-1);
        rule(blocking.length===0,'return_tickets','尚有返程区段有效票据，不能撤回折返',409,
          {tickets:blocking.map(row=>row.code)});
        removeTurn.run(train.id);
        output={train:train.id,turn:{enabled:false,revision:doc.revision+1,stops:train.stations.length}};
      }
      setReceipt.run(key,signature,JSON.stringify(output));
      db.exec('COMMIT');
      return {...output,reused:false};
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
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
      let stopIndex=null;
      if(kind==='book'||kind==='move') {
        const train=viewOf(input.train);
        if(kind==='move') rule(old.state==='booked','move','只可改签尚未上车的行程');
        next=collect(input,train,all(),identifier,old);
      } else {
        rule(old,'ticket_missing','请选择票据',404);
        const train=viewOf(old.train);
        if(['board','arrive','use'].includes(kind)) stopIndex=resolveStop(train,input.stop);
        const updated=advance(old,kind,{...input,stopIndex},at,train);
        if(kind==='board') beforeBoard(old,all(),train);
        next={...updated,revision:old.revision+1};
      }
      const eventStop=['board','arrive','use'].includes(kind)?input.stop:null;
      const event={kind,at,span:next.span,seat:next.seat,train:next.train,
        stop:eventStop,stopIndex};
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
    timetable,
    route:id=>route(viewOf(id)),
    choices,station,ticket,change,turnChange,turnMap,
    handover:(id,stop)=>handover(viewOf(id),resolveStop(viewOf(id),stop),all()),
    handoverText:(id,stop)=>handoverText(handover(viewOf(id),resolveStop(viewOf(id),stop),all())),
    flow:id=>circulation(viewOf(id),all()),
    segment:(id,from,through)=>{
      const train=viewOf(id);
      return segmentEvidence(train,all(),resolveStop(train,from),resolveStop(train,through));
    },
    venue:id=>venue(id,all(),turnMap()),
    venueText:id=>venueText(venue(id,all(),turnMap())),
    grid:id=>grid(viewOf(id),all()),
    print:code=>{
      const item=ticket(code);
      return printed(item,viewOf(item.train));
    },
    close:()=>db.close(),
  };
}
