import assert from 'node:assert/strict';
import {sqliteDB} from './harness/sqlite-db.js';
import {issueStupeni,redeemStupeni} from '../src/stupeni-access.js';
import {deliverStupeniNotices} from '../src/stupeni-notices.js';
const local=sqliteDB({
  users:{data:[{id:'yuriy',roles:['admin']},{id:'second',roles:['admin']}],at:1000},
  crmClients:{data:[{id:'unchanged'}],at:1000}
});
const env={DB:local.db,TG_BOT_TOKEN:'test-token',TG_SALES_BOT_TOKEN:'other',TG_SALES_CHAT_ID:'-99',TG_CHAT_ID:'-98'};
const q=sql=>env.DB.prepare(sql);
const portal='https://portal.kubrdom.ru';
const site='https://remont-biznes-klass.ru/stupeni-api.php';
const row={id:'ABC120123456',kind:'plan',lease:'a'.repeat(32),event:'b'.repeat(32),test:true,phone:'not for Telegram',note:'private note'};
let items=[row],acks=[],sent=[],failAck=true,failTelegram=false;
const request=body=>new Request(portal+'/api/stupeni/redeem',{method:'POST',body});
try{
  await q('CREATE TABLE tg_links(uid TEXT PRIMARY KEY, chat_id TEXT)').run();
  await q("INSERT INTO tg_links VALUES('yuriy','12345'),('second','23456')").run();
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
      if(body.action==='take')return Response.json({ok:true,items});
      assert.equal(body.action,'ack');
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
  assert.doesNotMatch(JSON.stringify(sent[0]),/not for Telegram|private note|123456789|test-token/);
  assert.equal(sent[0].reply_markup.inline_keyboard[0][0].web_app.url,portal+'/crm?pipeline=stupeni&lead='+row.id);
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
  await deliverStupeniNotices(env);
  local.set('users',[{id:'yuriy',roles:['marketing']}]);
  await deliverStupeniNotices(env);
  local.set('users',[{id:'yuriy',roles:['admin']}]);
  items=[{...row,id:'<script>'},{...row,kind:'custom message from form'}];
  await deliverStupeniNotices(env);
  assert.equal(sent.length,3);assert.equal(acks.length,3);
  assert.deepEqual(local.get('crmClients').data,[{id:'unchanged'}]);
  console.log('✓ Only linked private owner, no PII, Telegram acknowledgement, retries and duplicate prevention');
}finally{local.close()}
