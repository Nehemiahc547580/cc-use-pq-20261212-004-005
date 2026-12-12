import {card,field,form,h,input,list,p,select} from './dom.js';

export function offer(host,details,existing,save) {
  const choices=details.seats.filter(row=>row.open);
  const bookable=choices.length>0;
  const seating=choices.map(row=>({id:row.id,title:row.id+' · '+(row.position==='window'?'靠窗':'靠过道')}));
  const activities=details.activities.map(row=>[h(4,row.title),
    p(row.caption+' · '+row.free+' / '+row.capacity+' 个剩余名额')]);
  const activityChoices=details.activities.filter(row=>row.free).map(row=>({id:row.id,title:row.title}));
  const selected=select('seat',seating);
  const selection=select('activity',[{id:'',title:'本次不预约活动'},...activityChoices]);
  if(existing && activityChoices.some(value=>value.id===existing.activity?.id)) selection.value=existing.activity.id;
  const booking=form(save,existing?'确认改签':'确认出票','data-book',field('座席',selected),
    field('称呼',input('passenger',{maxlength:36,value:existing?.passenger})),
    field('到站体验',selection));
  host.replaceChildren(card(
    h(3,details.journey.caption,{'data-offer':true}),
    p('该区段剩余 '+choices.length+' 席'),
    ...(activities.length?[h(4,'下车站活动'),list(activities)]:[]),
    bookable?booking:p('本区段已满，请换一个区段或车次。',{class:'error'}),
  ));
}
