import {rule,stopTitle} from '../line/routes.js';

const activities=[
  {id:'craft',title:'河磨织带讲解',stop:'mill',capacity:4,trains:['morning','evening','express']},
  {id:'kiln',title:'砖窑导览体验',stop:'yard',capacity:3,trains:['morning','evening','express']},
  {id:'shore',title:'湖边旧物展示',stop:'lake',capacity:4,trains:['morning','evening']},
  {id:'woods',title:'松林识景行程',stop:'park',capacity:2,trains:['morning','evening']},
];

function entry(id) {
  const value=activities.find(row=>row.id===id);
  rule(value,'activity','没有该体验场次',404);
  return value;
}

export function available(train,journey,tickets,except=null) {
  return activities.filter(item=>item.trains.includes(train.id)&&item.stop===journey.through)
    .map(({id,title,stop,capacity})=>{
      const taken=tickets.filter(row=>row.code!==except&&row.state!=='cancelled'&&row.activity?.id===id).length;
      return {id,title,stop,caption:stopTitle(stop),free:Math.max(0,capacity-taken),capacity};
    });
}

export function entitlement(train,journey,tickets,id,except) {
  if(!id) return null;
  entry(id);
  const selected=available(train,journey,tickets,except).find(row=>row.id===id);
  rule(selected,'stop_activity','所选活动仅向该体验站下车的乘客开放',422);
  rule(selected.free>0,'activity_full','该体验已没有名额');
  return {id,title:selected.title,stop:selected.stop,used:null};
}

export function use(ticket,stop,at) {
  rule(ticket.activity,'no_activity','这张票没有预留活动');
  rule(ticket.state==='arrived','not_arrived','旅客需要先确认在活动站下车');
  rule(ticket.activity.stop===stop,'wrong_activity_stop','请到票面活动站核销');
  rule(!ticket.activity.used,'already_used','该活动已经核销');
  return {...ticket,activity:{...ticket.activity,used:{stop,at}}};
}

export function stationActivity(id,tickets,train) {
  return activities.filter(row=>row.stop===id).map(row=>{
    const selected=tickets.filter(item=>item.state!=='cancelled'&&item.activity?.id===row.id);
    return {
      id:row.id,title:row.title,capacity:row.capacity,
      reserved:selected.length,
      used:selected.filter(item=>item.activity.used).length,
      waiting:selected.filter(item=>item.train===train&&item.state==='arrived'&&!item.activity.used).map(item=>item.code),
    };
  });
}
