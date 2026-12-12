import {h,list,p} from './dom.js';
const actions={book:'出票',move:'改签',cancel:'取消',board:'上车',arrive:'下车',use:'核销体验'};

export function renderHistory(host,ticket) {
  const entries=ticket.history.map(row=>[
    h(4,actions[row.kind]+' · '+row.seat),
    p(row.span.caption),
    p(row.at,{class:'muted'}),
  ]);
  host.replaceChildren(h(3,'票据办理流水',{'data-history-for':ticket.code}),list(entries));
}
