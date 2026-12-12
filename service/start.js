import {resolve} from 'node:path';
import {counter} from './register.js';
import {app} from './http.js';

const variant=process.env.RAIL_BUILD??'split';
if(!['single','split'].includes(variant)) throw new Error('请选择 single 或 split');
const register=counter(process.env.RAIL_DB??'rail.sqlite');
const server=app(register,resolve('dist',variant));
server.listen(Number(process.env.PORT??8080),'127.0.0.1',()=>{
  console.log('主题列车接待台 http://127.0.0.1:'+server.address().port);
});
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>register.close()));
