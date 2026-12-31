import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { issueStupeni, redeemStupeni } from '../src/stupeni-access.js';
import { stupeniRequest } from '../src/stupeni-ui.js';
import worker from '../src/worker.js';

const records = new Map();
const DB = {prepare(sql){
  assert.match(sql,/stupeni_grants/);
  return {bind(...args){this.args=args;return this;},async run(){
    const [hash,op,until]=this.args||[];
    if(sql.startsWith('INSERT'))records.set(hash,{op,until});
    if(sql.includes('WHERE hash=')){
      const row=records.get(hash);
      if(!row || row.op!==op || row.until<=until)return {meta:{changes:0}};
      records.delete(hash);return {meta:{changes:1}};
    }
    return {meta:{changes:0}};
  }};
}};
const request=(body,headers={})=>new Request('https://portal.kubrdom.ru/api/crm/stupeni/grant',{method:'POST',body,headers});
const owner={kind:'user',adm:true};
assert.equal((await worker.fetch(request('list'),{DB},{})).status,401);
for (const auth of [null,{kind:'user',permissions:['crm','marketing']},{...owner,client:true},{kind:'client',adm:true}]) {
  assert.equal((await issueStupeni(DB,auth,request('list'))).status,403);
}
assert.equal((await issueStupeni(DB,owner,request('other'))).status,400);
const grant=async op=>(await (await issueStupeni(DB,owner,request(op))).json()).ticket;
const ticket=await grant('save');
assert.match(ticket,/^[a-f0-9]{64}$/);
assert.ok(!records.has(ticket));
const redeem=(op,token=ticket,h={})=>redeemStupeni(DB,request(op+':'+token,h));
assert.equal((await redeem('list')).status,403);
assert.equal((await redeem('save',ticket,{Origin:'https://other.test'})).status,403);
assert.deepEqual(await (await redeem('save')).json(),{ok:true,op:'save'});
assert.equal((await redeem('save')).status,403);
const expired=await grant('list');
for (const row of records.values())row.until=0;
assert.equal((await redeem('list',expired)).status,403);
globalThis.fetch=async(url,opts)=>{
  assert.equal(url,'https://remont-biznes-klass.ru/stupeni-api.php');
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers['X-Admin-Token'],undefined);
  assert.equal((await redeem('list',opts.headers['X-Stupeni-Grant'])).status,200);
  return Response.json({ok:true,rows:[]});
};
assert.deepEqual((await stupeniRequest(grant,'list')).rows,[]);
const ui=readFileSync(new URL('../src/stupeni-ui.js',import.meta.url),'utf8');
assert.doesNotMatch(ui,/localStorage|sessionStorage|crmClients|work_states|website-lead|innerHTML\s*=\s*data\b/);
console.log('Stupeni: isolated access, single use, scopes, expiry and browser transport OK');
