import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,join} from 'node:path';
import {Reject,rule} from '../line/routes.js';

const format={'.html':'text/html','.css':'text/css','.js':'text/javascript'};
function reply(response,status,type,value,extra={}) {
  response.writeHead(status,{'content-type':type+'; charset=utf-8','cache-control':'no-store',...extra});
  response.end(value);
}
const json=(res,status,data)=>reply(res,status,'application/json',JSON.stringify(data));

async function body(request) {
  rule(request.headers['content-type']?.split(';')[0]==='application/json','media','请提交 JSON',415);
  const parts=[];
  let length=0;
  for await(const part of request) {
    length+=part.length;
    if(length<=8192) parts.push(part);
  }
  rule(length<=8192,'size','办理内容过长',413);
  let value;
  try {value=JSON.parse(Buffer.concat(parts));}
  catch {throw new Reject('json','无法读取办理内容',400);}
  rule(value&&typeof value==='object'&&!Array.isArray(value),'json','请提交单个对象',400);
  return value;
}

function read(model,url) {
  const path=url.pathname;
  if(path==='/api/timetable') return model.timetable();
  const ticket=path.match(/^\/api\/ticket\/(r\d+)$/);
  if(ticket) return model.ticket(ticket[1]);
  const venue=path.match(/^\/api\/venue\/([a-z]+)$/);
  if(venue) return model.venue(venue[1]);
  const train=path.match(/^\/api\/train\/([a-z]+)(?:\/(choices|grid|station|flow|segment|handover))?$/);
  rule(train,'route','没有这个查询入口',404);
  const [,id,feature]=train;
  const params=url.searchParams;
  if(feature==='choices') return model.choices(id,Object.fromEntries(params),null,params.get('existing'));
  if(feature==='station') return model.station(id,params.get('index')??params.get('id'));
  if(feature==='handover') return model.handover(id,params.get('index')??params.get('id'));
  if(feature==='grid') return model.grid(id);
  if(feature==='flow') return model.flow(id);
  if(feature==='segment') return model.segment(id,
    params.get('fromIndex')??params.get('from'),params.get('throughIndex')??params.get('through'));
  return model.route(id);
}

async function staticFile(response,root,path) {
  const file=path==='/'?'index.html':path.slice(1);
  rule(/^(?:chunks\/)?[\w-]+\.(?:html|css|js)$/.test(file),'asset','没有这个资源',404);
  let content;
  try {content=await readFile(join(root,file));}
  catch(error) {
    if(error.code==='ENOENT') throw new Reject('asset','没有这个资源',404);
    throw error;
  }
  reply(response,200,format[extname(file)],content,{
    'content-length':content.length,
    'cache-control':file.startsWith('chunks/')?'public,max-age=31536000,immutable':'no-cache',
  });
}

export function app(model,root) {
  return createServer(async(request,response)=>{
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    try {
      const url=new URL(request.url,'http://localhost');
      const path=url.pathname;
      if(request.method==='POST') {
        const turn=path.match(/^\/api\/train\/([a-z]+)\/turn\/(enable|disable)$/);
        if(turn) {
          const data=model.turnChange(turn[2],request.headers['x-operation'],await body(request));
          return json(response,data.reused?200:201,data);
        }
        const route=path.match(/^\/api\/ticket\/(book|(r\d+)\/(move|cancel|board|arrive|use))$/);
        rule(route,'route','没有这个办理入口',404);
        const [,action,code,kind]=route;
        const data=model.change(kind??action,request.headers['x-operation'],await body(request),code);
        return json(response,data.reused?200:201,data);
      }
      rule(request.method==='GET','method','此入口仅供查询',405);
      const download=path.match(/^\/api\/ticket\/(r\d+)\.txt$/);
      if(download) return reply(response,200,'text/plain',model.print(download[1]),{
        'content-disposition':'attachment; filename="rail-'+download[1]+'.txt"',
      });
      const venue=path.match(/^\/api\/venue\/([a-z]+)\.txt$/);
      if(venue) return reply(response,200,'text/plain',model.venueText(venue[1]),{
        'content-disposition':'attachment; filename="venue-'+venue[1]+'.txt"',
      });
      const shift=path.match(/^\/api\/train\/([a-z]+)\/handover\.txt$/);
      if(shift) return reply(response,200,'text/plain',model.handoverText(shift[1],url.searchParams.get('id')),{
        'content-disposition':'attachment; filename="handover-'+shift[1]+'.txt"',
      });
      if(path.startsWith('/api/')) return json(response,200,read(model,url));
      await staticFile(response,root,path);
    } catch(error) {
      if(error instanceof Reject) return json(response,error.status,{code:error.code,message:error.message,details:error.details});
      console.error(error);
      json(response,500,{code:'internal',message:'接待台暂不可用'});
    }
  });
}
