// Single-use delegation to the Stupeni receiver. No CRM records, phone numbers or
// portal credentials cross the exchange endpoint. Only opaque digests go into D1.
function result(body, status = 200) {
  return Response.json(body, {status, headers: {'Cache-Control':'private, no-store'}});
}
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
async function digest(ticket) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ticket)));
}
const actions = new Set(['list', 'save']);
export async function issueStupeni(db, auth, request) {
  if (!auth?.adm || auth.client || !['master','user'].includes(auth.kind)) return result({ok:false},403);
  const op = await request.text();
  if (!actions.has(op)) return result({ok:false},400);
  return result({ok:true,ticket:await mintGrant(db,op)});
}
// Only the scheduled Worker can issue the exchange-only notice scope.
export const noticeGrant = db => mintGrant(db,'notice');
async function mintGrant(db,op) {
  const now = Date.now();
  const ticket = hex(crypto.getRandomValues(new Uint8Array(32)));
  await db.prepare('CREATE TABLE IF NOT EXISTS stupeni_grants (hash TEXT PRIMARY KEY, op TEXT NOT NULL, until_ms INTEGER NOT NULL)').run();
  await db.prepare('DELETE FROM stupeni_grants WHERE until_ms <= ?').bind(now).run();
  await db.prepare('INSERT INTO stupeni_grants(hash,op,until_ms) VALUES(?,?,?)')
    .bind(await digest(ticket), op, now+45000).run();
  return ticket;
}
export async function redeemStupeni(db, request) {
  const deny = () => result({ok:false},403);
  if (request.headers.has('Origin') || Number(request.headers.get('Content-Length')) > 80) return deny();
  const match = /^(list|save|notice):([a-f0-9]{64})$/.exec(await request.text());
  if (!match) return deny();
  try {
    const used = await db.prepare('DELETE FROM stupeni_grants WHERE hash=? AND op=? AND until_ms>?')
      .bind(await digest(match[2]),match[1],Date.now()).run();
    return used.meta?.changes===1 ? result({ok:true,op:match[1]}) : deny();
  } catch {
    return deny(); // includes a DB that has not issued its first grant yet
  }
}
