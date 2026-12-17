// Deploy a standalone script only. No portal routes, data bindings or account tokens in the script.
import {readFileSync} from 'node:fs'
import {bundle} from './web-build.mjs'
const e=process.env
const key=readFileSync('device.sha256','utf8').trim()
if(!/^[A-Za-z0-9+/]{43}=$/.test(key)||!e.CLOUDFLARE_ACCOUNT_ID||!e.CLOUDFLARE_API_TOKEN)throw Error('Не указан ключ устройства или Cloudflare')
const name='dialog-crm-dev', path='/scripts/'+name
const base='https://api.cloudflare.com/client/v4/accounts/'+e.CLOUDFLARE_ACCOUNT_ID+'/workers'
async function request(route,method='GET',body,optional=false){
 const res=await fetch(base+route,{method,headers:{Authorization:'Bearer '+e.CLOUDFLARE_API_TOKEN,...(typeof body==='string'?{'Content-Type':'application/json'}:{})},body})
 if(optional&&res.status===404)return null
 if(!res.ok)throw Error('Cloudflare '+method+' '+route+' — '+res.status)
 const out=await res.json()
 if(!out.success)throw Error('Cloudflare отказ '+route)
 return out.result
}
const existing=await request(path+'/settings','GET',undefined,true)
if(existing&&!existing.bindings?.some(x=>x.name==='DIALOG_APP'&&x.text==='dialog-crm-dev-v1'))throw Error('Имя уже занято другим Worker')
const vars={DEVICE_HASH:key,DIALOG_APP:'dialog-crm-dev-v1',YANDEX_FOLDER_ID:'b1gh7n0m534hu478vc3u',VOX_ACCOUNT_ID:'11124723'}
const bindings=Object.entries(vars).map(([name,text])=>({type:'plain_text',name,text}))
bindings.push({type:'durable_object_namespace',name:'ROOM',class_name:'Room'})
for(const name of ['OPENAI_API_KEY','AI_API_KEY','KIMI_API_KEY','CLAUDE_API_KEY','YANDEX_API_KEY','VOX_API_KEY','DIALOG_RULE_ID','VOX_CALLER_ID']){
 if(e[name])bindings.push({name,type:'secret_text',text:e[name]})
}
const meta={main_module:'worker.mjs',compatibility_date:'2025-08-01',bindings,keep_bindings:['secret_text'],observability:{enabled:false}}
if(!existing)meta.migrations={new_tag:'v1',steps:[{new_sqlite_classes:['Room']}]}
const body=new FormData()
body.set('metadata',new Blob([JSON.stringify(meta)],{type:'application/json'}),'metadata.json')
body.set('worker.mjs',new Blob([bundle()],{type:'application/javascript+module'}),'worker.mjs')
const domain=await request('/subdomain')
if(!domain.subdomain)throw Error('Нет домена workers.dev')
await request(path,'PUT',body)
await request(path+'/subdomain','POST',JSON.stringify({enabled:true,previews_enabled:false}))
console.log('https://'+name+'.'+domain.subdomain+'.workers.dev')
