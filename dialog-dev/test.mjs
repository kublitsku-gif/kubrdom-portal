import worker,{Room,session,authorized,livePresets} from './worker.mjs'
import assert from 'node:assert/strict'
const alg={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256',modulusLength:2048,publicExponent:new Uint8Array([1,0,1])}
const pair=await crypto.subtle.generateKey(alg,true,['sign','verify'])
const pub=await crypto.subtle.exportKey('spki',pair.publicKey),b=x=>Buffer.from(x).toString('base64')
const e={DEVICE_HASH:b(await crypto.subtle.digest('SHA-256',pub)),OPENAI_API_KEY:'test'}
const url='https://dialog-crm-dev.test.workers.dev'
async function req(path,data){
 const nonce=crypto.randomUUID(),time=String(Date.now()),body=JSON.stringify(data)
 const sig=await crypto.subtle.sign(alg,pair.privateKey,Buffer.from([time,nonce,path,body].join('\n')))
 return new Request(url+path,{method:'POST',headers:{'Content-Type':'application/json','X-Device':b(pub),'X-Nonce':nonce,'X-Time':time,'X-Sig':b(sig)},body})
}
const mem=new Map(),s={get:k=>mem.get(k),put:(k,v)=>mem.set(k,structuredClone(v)),transaction:t=>t(s),getAlarm:()=>true}
const room=new Room({storage:s},e);e.ROOM={idFromName:()=>1,get:()=>({fetch:(u,opts)=>room.fetch(new Request(u,opts))})}
let r=await req('/status',{})
assert(await authorized(r,'{}',e));assert(!await authorized(r,'{ }',e))
assert.equal((await worker.fetch(r.clone(),e)).status,200)
assert.equal((await worker.fetch(r,e)).status,409)
assert.equal((await worker.fetch(await req('/status',{}),{...e,DEVICE_HASH:'bad'})).status,403)
const cfg={model:'mini',voice:'marin',script:'тест',id:'1'.repeat(32),phone:'+79000000001',requested:true,record:false}
assert.equal(session(cfg).audio.input.turn_detection.interrupt_response,true)
const run=async (p,d)=>worker.fetch(await req(p,d),e)
assert.equal((await run('/call',cfg)).status,400)
Object.assign(e,{DIALOG_RULE_ID:'1',VOX_CALLER_ID:'1',VOX_ACCOUNT_ID:'1',VOX_API_KEY:'fake'})
assert.equal((await run('/call',{...cfg,requested:false})).status,400)
let expectedAlisa
const designs=new Set()
let expectedLive='gpt-live-1.1'
let custom,selected,expectedPreset,voices=0
global.fetch=async (u,opts)=>{
 if(u.endsWith('/audio/voices')){voices++;const {name,prompt}=JSON.parse(opts.body),kat=name.includes('Ekaterina')
  if(expectedAlisa){
   assert.equal(name,'Dialog RU '+expectedAlisa+' 1')
   assert.match(prompt,/Женский голос.*московское произношение/)
   designs.add(prompt)
   return Response.json({id:'voice_'+expectedAlisa})
  }
  assert.match(prompt,kat?/женский/i:/мужской/i);return Response.json({id:kat?'voice_kat':name.includes('Alexander')?'voice_alex':'voice_test'})}
 if(u.endsWith('/live/sessions')){
  const {session,transport}=JSON.parse(opts.body)
  assert.equal(session.model,expectedLive);const alex=session.instructions.includes('Тебя зовут Александр')
  const kat=session.instructions.includes('Тебя зовут Екатерина')
  assert.equal(session.input[0].content[0].text.includes('Екатерина'),kat)
  if(alex)assert.match(session.instructions,/по ремонту квартир\. Говори просто и по делу\. Спокойно поясняй технические детали/)
  if(expectedAlisa){
   assert.equal(session.audio.output.voice.id,'voice_'+expectedAlisa)
   assert.match(session.instructions,/Тебя зовут Алиса/)
   assert.match(session.input[0].content[0].text,/Алиса как голосовой ИИ-помощник/)
  }else if(expectedPreset){
   assert.equal(session.audio.output.voice,expectedPreset)
   assert(!kat&&!alex)
   assert.match(session.instructions,/по-русски/)
  }else assert.equal(session.audio.output.voice.id,kat?'voice_kat':alex?'voice_alex':'voice_test')
  assert.equal(session.input[0].content[0].text.includes('Александр'),alex)
  assert.equal(transport.type,'webrtc')
  return Response.json({transport:{sdp:'answer'}})
 }
 if(u.includes('StartScenarios')){custom=JSON.parse(opts.body.get('script_custom_data'));return Response.json({result:1})}
 if(u.includes('client_secrets'))return Response.json({value:'example'})
 if(u.includes('realtime/calls')){selected=JSON.parse(opts.body.get('session')).model;return new Response('v=0')}
 if(u.includes('chat/completions'))return Response.json({choices:[{message:{content:'{"stage":4,"summary":"Отказ"}'}}]})
 throw Error('unmocked network')
}
const normalFetch=global.fetch
global.fetch=async()=>Response.json({error:{code:'invalid_value',param:'prompt',message:'Invalid prompt sk-secret123'}},{status:400})
const failure=await (await run('/session',{...cfg,model:'live',sdp:'v=0'})).json()
assert.match(failure.error,/400.*создание голоса.*invalid_value.*prompt.*Invalid prompt/)
assert.doesNotMatch(failure.error,/баланс|secret123/)
global.fetch=normalFetch
for(let i=0;i<2;i++)assert.equal((await (await run('/session',{...cfg,model:'live',sdp:'v=0'})).json()).sdp,'answer')
assert.equal(voices,1)
expectedLive='gpt-live-1.2'
for(const voice of ['alexander','ekaterina','ru','ekaterina','alexander']){
 const response=await run('/session',{...cfg,model:'live',liveVersion:'1.2',voice,sdp:'v=0'})
 assert.equal((await response.json()).sdp,'answer')
}
assert.equal(livePresets.length,48)
assert.equal(new Set(livePresets).size,48)
for(const voice of livePresets){
 expectedPreset=voice
 const response=await run('/session',{...cfg,model:'live',liveVersion:'1.2',voice,sdp:'v=0'})
 assert.equal((await response.json()).sdp,'answer',voice)
}
expectedPreset=undefined
for(const voice of ['unknown','constructor',{id:'arbitrary'}]){
 assert.equal((await run('/session',{...cfg,model:'live',liveVersion:'1.2',voice,sdp:'v=0'})).status,400)
}
assert.equal(voices,3)
for(const [voice,id] of [['alisaClassic','classic'],['alisaBusiness','business'],['alisaLively','lively']]){
 expectedAlisa=id
 for(let i=0;i<2;i++){
  const res=await run('/session',{...cfg,model:'live',liveVersion:'1.2',voice,sdp:'v=0'})
  assert.equal((await res.json()).sdp,'answer')
 }
 assert.equal(mem.get('voice:alisa-'+id+'-v1'),'voice_'+id)
}
expectedAlisa=undefined
assert.equal(voices,6)
assert.equal(designs.size,3)
console.log('PASS all 48 built-in voices + 6 saved profiles')
assert.equal(mem.get('voice:ekaterina-v1'),'voice_kat')
assert.equal(mem.get('voice:ru-male-v1'),'voice_test')
assert.equal(mem.get('voice:alexander-v1'),'voice_alex')
assert.throws(()=>session({...cfg,model:'live'}))
for(const [model,expected] of [['mini','gpt-realtime-2.1-mini'],['realtime','gpt-realtime-2.1']]){
 assert.equal((await run('/session',{...cfg,model,sdp:'v=0'})).status,200)
 assert.equal(selected,expected)
}
assert.equal((await run('/call',cfg)).status,200)
assert.equal((await run('/call',cfg)).status,409)
assert.equal((await room.hook({...cfg,action:'start'},'bad')).status,403)
assert.equal((await (await room.hook({...cfg,action:'start'},custom.token)).json()).session.model,'gpt-realtime-2.1-mini')
assert.equal((await room.hook({...cfg,action:'start'},custom.token)).status,403)
assert.equal((await room.hook({...cfg,action:'finish',connected:true,text:'Отказ',audio:'https://example.com'},custom.token)).status,200)
let result=await (await run('/result',cfg)).json()
assert.equal(result.stage,4);assert.equal(result.audio,'')
assert.equal((await room.hook({...cfg,action:'finish'},custom.token)).status,403)
console.log('PASS: подписанные запросы, повторы, согласие, WebRTC, телефония и анализ на заглушках')
assert.equal((await run('/ya-session',{voice:'sofia'})).status,400)
Object.assign(e,{YANDEX_API_KEY:'fake',YANDEX_FOLDER_ID:'test'})
s.delete=k=>mem.delete(k)
assert.equal((await run('/ya-session',{voice:'marin'})).status,400)
assert.equal((await run('/redeem',{})).status,403)
for(const voice of ['sofia','vera','denis']){
 const {ticket}=await (await run('/ya-session',{voice})).json()
 const redeem=()=>room.fetch(new Request('https://private.internal/redeem',{method:'POST',body:JSON.stringify({ticket})}))
 const config=await (await redeem()).json()
 assert.equal(config.session.audio.output.voice,voice)
 assert.equal(config.session.audio.output.role,'casual')
 assert.equal((await redeem()).status,403)
}
global.fetch=async()=>new Response('',{status:403})
assert.match((await (await run('/ya-check',{voice:'vera'})).json()).error,/ai.models.user/)
global.fetch=async(url,opts)=>{
 assert.match(url,/speech-realtime-max-tts-live/)
 assert.equal(opts.headers.Authorization,'Api-Key fake')
 const ws=new EventTarget()
 Object.assign(ws,{accept(){},close(){},send(s){assert.equal(JSON.parse(s).type,'session.update');ws.dispatchEvent(new MessageEvent('message',{data:'{"type":"session.updated"}'}))}})
 return {webSocket:ws}
}
assert.equal((await (await run('/ya-check',{voice:'sofia'})).json()).ready,true)
console.log('PASS Yandex')
await import('./test-site.mjs')
