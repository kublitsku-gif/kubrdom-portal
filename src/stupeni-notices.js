import { noticeGrant } from './stupeni-access.js';

// Only a server-side grant can reach the outbox. No contact data, chat contents,
// free text, administrative credentials or bot tokens are shared between sites.
const portal = 'https://portal.kubrdom.ru';
const receiver = 'https://remont-biznes-klass.ru/stupeni-api.php';
const owner = 'yuriy';
const kinds = new Map([
  ['visit','Просмотр в ЖК «Шагал»'], ['video','Видео отделки в ЖК «Шагал»'],
  ['plan','Расчёт ремонта'], ['custom','Подбор комплектации'],
  ['estimate','Заявка на смету'], ['callback','Обратный звонок'], ['request','Заявка с сайта']
]);
const validKey = v => typeof v==='string' && /^[0-9a-f]{32}$/.test(v);

async function exchange(db,fields) {
  const code = await noticeGrant(db);
  const response = await fetch(receiver,{
    method:'POST', redirect:'manual', signal:AbortSignal.timeout(15000),
    headers:{Origin:portal,'Content-Type':'application/json','X-Stupeni-Grant':code},
    body:JSON.stringify({op:'notice',...fields})
  });
  if(!response.ok) throw Error('Receiver unavailable');
  const data=await response.json();
  if(data.ok!==true) throw Error('Receiver declined');
  return data;
}

async function privateRecipient(db) {
  const row=await db.prepare(`SELECT l.chat_id FROM tg_links l
    JOIN work_states w ON w.storage_key='admin_panel' AND w.work_id='users'
    JOIN json_each(w.data) u ON json_extract(u.value,'$.id')=l.uid
    WHERE l.uid=? AND COALESCE(json_extract(u.value,'$.disabled'),0)=0
      AND EXISTS (SELECT 1 FROM json_each(u.value,'$.roles') r WHERE r.value='admin')
      AND NOT EXISTS (SELECT 1 FROM tg_links other WHERE other.chat_id=l.chat_id AND other.uid<>l.uid)`).bind(owner).first();
  const chat=String(row?.chat_id || '');
  return /^[1-9]\d{0,15}$/.test(chat) ? chat : null;
}

function valid(n) {
  return n && validKey(n.event) && validKey(n.lease) && typeof n.test==='boolean' &&
    typeof n.id==='string' && /^[A-F0-9]{12}$/.test(n.id) && kinds.has(n.kind);
}
async function sendPrivate(env,chat,item) {
  const url=portal+'/crm?pipeline=stupeni&lead='+item.id;
  const title=item.test?'🧪 Ступени · Проверка уведомлений':'🔔 Ступени · Новая заявка';
  const text=[`<b>${title}</b>`,kinds.get(item.kind),`Заявка № <code>${item.id}</code>`];
  if(item.test) text.push('Тестовая заявка. Связываться с клиентом не нужно.');
  const r=await fetch('https://api.telegram.org/bot'+env.TG_BOT_TOKEN+'/sendMessage',{
    method:'POST',headers:{'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(10000),
    body:JSON.stringify({chat_id:chat,text:text.join('\n'),parse_mode:'HTML',disable_web_page_preview:true,
      reply_markup:{inline_keyboard:[[{text:'Открыть заявку в CRM',web_app:{url}}]]}})
  });
  if(!r.ok) return {error:'telegram_'+r.status};
  const response=await r.json();
  const msg=response.result;
  if(!response.ok || msg?.chat?.type!=='private' || String(msg.chat.id)!==chat ||
     !Number.isSafeInteger(msg.message_id) || msg.message_id<=0) return {error:'unconfirmed'};
  const bot=msg.from?.username;
  return {message:msg.message_id,bot:typeof bot==='string' && /^\w{5,32}$/.test(bot) ? bot : ''};
}

export async function deliverStupeniNotices(env) {
  const db=env.DB;
  const {items}=await exchange(db,{action:'take'});
  if(!Array.isArray(items) || items.length>3) throw Error('Invalid notice batch');
  if(!items.length)return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS stupeni_notice_receipts(
    event_key TEXT PRIMARY KEY, message_id INTEGER, bot TEXT, state TEXT NOT NULL, updated_ms INTEGER NOT NULL)`).run();
  const chat=await privateRecipient(db);
  for(const item of items) {
    if(!valid(item))continue;
    const existing=await db.prepare('SELECT message_id FROM stupeni_notice_receipts WHERE event_key=?').bind(item.event).first();
    let message=existing?.message_id;
    if(!message) {
      let receipt;
      if(!env.TG_BOT_TOKEN || !chat) receipt={error:'no_private_link'};
      else try { receipt=await sendPrivate(env,chat,item); }
      catch { receipt={error:'telegram_unreachable'}; }
      message=receipt.message;
      // A missing acknowledgement from REG.RU must not re-send an accepted message.
      await db.prepare(`INSERT INTO stupeni_notice_receipts(event_key,message_id,bot,state,updated_ms)
        VALUES (?,?,?,?,?) ON CONFLICT(event_key) DO UPDATE SET message_id=excluded.message_id,
        bot=excluded.bot,state=excluded.state,updated_ms=excluded.updated_ms
        WHERE stupeni_notice_receipts.message_id IS NULL`)
        .bind(item.event,message||null,receipt.bot||null,receipt.error||'accepted',Date.now()).run();
    }
    if(message) await exchange(db,{action:'ack',event:item.event,lease:item.lease,message});
  }
}
