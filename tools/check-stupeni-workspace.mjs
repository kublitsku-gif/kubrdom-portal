// Production smoke check. Portal credentials stay on the portal. Never request
// the live list from REG.RU or submit a phone, customer ID, stage or note.
const portal = 'https://portal.kubrdom.ru';
const receiver = 'https://remont-biznes-klass.ru/stupeni-api.php';
const token = process.env.ADMIN_TOKEN;
if (!token) throw new Error('Missing portal deployment credential');

async function post(url, headers, body, status, step) {
  const r = await fetch(url, {
    method: 'POST', body, headers, redirect: 'error', credentials: 'omit', cache:'no-store',
    signal: AbortSignal.timeout(20000)
  });
  if (r.status !== status) throw new Error(step+' returned HTTP '+r.status);
  return r;
}
async function issue(op) {
  const r = await post(portal+'/api/crm/stupeni/grant',
    {'X-Admin-Token':token,'Content-Type':'text/plain'},op,200,'Portal grant');
  const {ok,ticket} = await r.json();
  if (!ok || !/^[a-f0-9]{64}$/.test(ticket)) throw new Error('Invalid portal grant response');
  return ticket;
}
// Destroy the read ticket directly on the portal. No lead data enters CI.
const read = await issue('list');
const redeemed = await post(portal+'/api/stupeni/redeem',{'Content-Type':'text/plain'},'list:'+read,200,'Redemption');
if (!(await redeemed.json()).ok) throw new Error('Portal did not consume grant');
// A save without a record ID must pass auth and fail validation. Replay must fail auth.
const headers = {'X-Stupeni-Grant':await issue('save'),'Content-Type':'application/json',Origin:portal};
const body = JSON.stringify({op:'save'});
const checked = await post(receiver,headers,body,422,'Receiver validation');
if (checked.headers.get('access-control-allow-origin')!==portal) throw new Error('Unexpected CORS policy');
await post(receiver,headers,body,403,'Single-use grant check');
console.log('Stupeni access verified: read grant, receiver authorization, empty update rejected, replay denied.');
