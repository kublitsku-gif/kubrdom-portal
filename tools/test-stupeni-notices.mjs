import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {sqliteDB} from './harness/sqlite-db.js';
import {issueStupeni,redeemStupeni} from '../src/stupeni-access.js';
import {deliverStupeniNotices,noticeText} from '../src/stupeni-notices.js';
import worker from '../src/worker.js';
const local=sqliteDB({
  users:{data:[{id:'yuriy',roles:['admin']},{id:'second',roles:['admin']}],at:1000},
  crmClients:{data:[{id:'unchanged'}],at:1000}
});
const env={DB:local.db,TG_BOT_TOKEN:'test-token',TG_SALES_BOT_TOKEN:'other',TG_SALES_CHAT_ID:'-99',TG_CHAT_ID:'-98'};
const q=sql=>env.DB.prepare(sql);
const portal='https://portal.kubrdom.ru';
const site='https://remont-biznes-klass.ru/stupeni-api.php';
const row={id:'ABC120123456',kind:'plan',lease:'a'.repeat(32),event:'b'.repeat(32),test:true,phone:'not for Telegram',note:'private note'};
row.quote={area:47,package:'classic',total:4500000,messenger:'max',servicesTotal:0,preparationOnly:false,phone:'not for Telegram'};
const example=(kind,fields)=>noticeText({...row,kind,test:false,quote:{...row.quote,...fields}});
const light=example('estimate',{area:62.5,package:'light',total:3220477,servicesTotal:10000,messenger:'telegram'});
assert.match(light,/62,5 м².*Business Light/);
assert.match(light,/3 220 477 ₽[\s\S]*Подготовка отдельно · <b>10 000 ₽[\s\S]*Ответить в Telegram/);
assert.doesNotMatch(light,/3 230 477/);
const prep=example('estimate',{package:null,total:null,preparationOnly:true,servicesTotal:20000});
assert.match(prep,/Подготовка к ремонту[\s\S]+20 000 ₽/);
assert.doesNotMatch(prep,/Business|Ремонт ≈/);
for(const kind of ['visit','video'])assert.doesNotMatch(example(kind,{package:null,total:null}),/₽|Business|подсчёт|индивидуальный/);
assert.match(example('custom',{}),/Подбор комплектации/);
assert.match(example('callback',{messenger:'call'}),/Позвонить/);
assert.match(example('estimate',{area:160,total:null}),/индивидуальный расчёт/);
assert.doesNotMatch(example('estimate',{area:'<b>unsafe',package:'unsafe',messenger:'unsafe'}),/unsafe/);
assert.doesNotMatch(example('estimate',{package:'unsafe',messenger:'unsafe',total:'unsafe',servicesTotal:'unsafe'}),/unsafe/);
assert.match(noticeText({...row,quote:undefined}),/Расчёт ремонта/);
let items=[row],acks=[],sent=[],failAck=true,failTelegram=false,wake;
const request=body=>new Request(portal+'/api/stupeni/redeem',{method:'POST',body});
function signed(user,age=0) {
  const fields={auth_date:String(Math.floor(Date.now()/1000)-age),query_id:'ABC',user:JSON.stringify({id:user})};
  const data=Object.entries(fields).map(([k,v])=>k+'='+v).join('\n');
  const key=createHmac('sha256','WebAppData').update(env.TG_BOT_TOKEN).digest();
  const hash=createHmac('sha256',key).update(data).digest('hex');
  return new URLSearchParams({...fields,hash}).toString();
}
const card=(initData,id=row.id,Origin=portal)=>worker.fetch(new Request(portal+'/api/stupeni/card',{
  method:'POST',headers:{Origin,'Content-Type':'application/json'},body:JSON.stringify({initData,id})
}),env,{});
try{
  await q('CREATE TABLE tg_links(uid TEXT PRIMARY KEY, chat_id TEXT)').run();
  await q("INSERT INTO tg_links VALUES('yuriy','12345'),('second','23456')").run();
  const owner=signed(12345);
  for(const attempt of [[signed(23456)],[signed(12345,125)],[''],[owner+'x'],[owner,'list'],[owner,row.id,'https://irrelevant.test']]) {
    assert.equal((await card(...attempt)).status,403);
  }
  const response=await card(owner);
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/no-store/);
  const ticketCard=(await response.json()).ticket;
  for(const op of ['list','save','notice','card-FFFFFFFFFFFF']) {
    assert.equal((await redeemStupeni(env.DB,request(op+':'+ticketCard))).status,403);
  }
  const scope='card-'+row.id;
  assert.equal((await issueStupeni(env.DB,{kind:'user',adm:true},request(scope))).status,400);
  const useCard=()=>redeemStupeni(env.DB,request(scope+':'+ticketCard));
  assert.equal((await useCard()).status,200);
  assert.equal((await useCard()).status,403);
  assert.equal((await issueStupeni(env.DB,{kind:'master',adm:true},request('notice'))).status,400);
  globalThis.fetch=async(url,opts)=>{
    assert.equal(opts.redirect,'manual');
    const body=JSON.parse(opts.body);
    if(url===site){
      assert.equal(opts.headers.Origin,portal);
      assert.equal(body.op,'notice');
      const grant=opts.headers['X-Stupeni-Grant'];
      const redeemed=await redeemStupeni(env.DB,request('notice:'+grant));
      assert.equal(redeemed.status,200);
      if(body.action==='take'){
        assert.match(body.wake,/^[a-f0-9]{64}$/);
        wake=body.wake;
        return Response.json({ok:true,items});
      }
      assert.equal(body.action,'ack');
      assert.equal(body.wake,undefined);
      acks.push(body);
      if(failAck) return Response.json({ok:false},{status:503});
      return Response.json({ok:true});
    }
    assert.equal(url,'https://api.telegram.org/bottest-token/sendMessage');
    sent.push(body);
    if(failTelegram)return Response.json({ok:false},{status:429});
    return Response.json({ok:true,result:{chat:{type:'private',id:12345},message_id:988,from:{username:'Test_Bot'}}});
  };
  await assert.rejects(()=>deliverStupeniNotices(env),/Receiver unavailable/);
  assert.equal(sent.length,1);assert.equal(sent[0].chat_id,'12345');
  assert.match(sent[0].text,/Проверка уведомлений/);assert.match(sent[0].text,/Расчёт ремонта/);
  assert.match(sent[0].text,/47 м².*Business Classic[\s\S]*4 500 000 ₽[\s\S]*Ответить в MAX/);
  assert.equal(sent[0].protect_content,true);
  assert.equal(sent[0].link_preview_options.is_disabled,true);
  assert.doesNotMatch(JSON.stringify(sent[0]),/not for Telegram|private note|123456789|test-token/);
  assert.equal(sent[0].reply_markup.inline_keyboard[0][0].web_app.url,portal+'/stupeni-card?lead='+row.id);
  assert.equal(sent[0].reply_markup.inline_keyboard[1][0].web_app.url,portal+'/crm?pipeline=stupeni&lead='+row.id);
  failAck=false;
  items=[{...row,lease:'1'.repeat(32)}];
  await deliverStupeniNotices(env);
  assert.equal(sent.length,1);assert.equal(acks.length,2);
  assert.equal(acks[1].message,988);assert.equal(acks[1].lease,items[0].lease);
  const regular={...row,id:'123456ABCDEF',event:'c'.repeat(32),test:false,kind:'callback'};
  items=[regular];failTelegram=true;
  await deliverStupeniNotices(env);
  assert.equal(acks.length,2);assert.equal(sent.length,2);
  failTelegram=false;
  await deliverStupeniNotices(env);
  assert.equal(acks.length,3);assert.equal(sent.length,3);
  assert.match(sent[2].text,/Новая заявка/);assert.match(sent[2].text,/Обратный звонок/);
  items=[{...row,event:'d'.repeat(32)}];
  await q("UPDATE tg_links SET chat_id='-100111' WHERE uid='yuriy'").run();
  await deliverStupeniNotices(env);
  await q("UPDATE tg_links SET chat_id='12345' WHERE uid='yuriy'").run();
  local.set('users',[{id:'yuriy',roles:['admin'],disabled:true}]);
  assert.equal((await card(signed(12345))).status,403);
  await deliverStupeniNotices(env);
  local.set('users',[{id:'yuriy',roles:['marketing']}]);
  assert.equal((await card(signed(12345))).status,403);
  await deliverStupeniNotices(env);
  local.set('users',[{id:'yuriy',roles:['admin']}]);
  items=[{...row,id:'<script>'},{...row,kind:'custom message from form'}];
  await deliverStupeniNotices(env);
  assert.equal(sent.length,3);assert.equal(acks.length,3);
  const pending=[];
  const trigger=async(body,headers={})=>worker.fetch(new Request(portal+'/api/stupeni/wake',{
    method:'POST',body,headers
  }),env,{waitUntil:p=>pending.push(p)});
  const ticket=wake;
  assert.equal((await issueStupeni(env.DB,{kind:'user',adm:true},request('wake'))).status,400);
  assert.equal((await redeemStupeni(env.DB,request('notice:'+ticket))).status,403);
  assert.equal((await trigger(ticket,{Origin:portal})).status,403);
  assert.equal((await trigger('x')).status,403);
  assert.equal(pending.length,0);
  items=[{...regular,event:'e'.repeat(32)}];
  assert.equal((await trigger(ticket)).status,202);
  assert.equal(pending.length,1);
  await Promise.all(pending);
  assert.notEqual(wake,ticket);
  assert.equal((await trigger(ticket)).status,403);
  await deliverStupeniNotices(env);
  assert.equal(sent.length,4);
  assert.equal(acks.length,5);
  assert.doesNotMatch(JSON.stringify(sent),new RegExp(ticket));
  assert.deepEqual(local.get('crmClients').data,[{id:'unchanged'}]);
  console.log('✓ Only linked private owner, no PII, Telegram acknowledgement, retries and duplicate prevention');
}finally{local.close()}
