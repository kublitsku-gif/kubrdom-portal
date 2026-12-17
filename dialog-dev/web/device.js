'use strict'
const Device=(()=>{
 const encoder=new TextEncoder()
 const base64=buf=>btoa(String.fromCharCode(...new Uint8Array(buf)))
 const algo={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'}
 const requestResult=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)})
 let fingerprint='Подготовка…',wake,desired=false
 async function init(){
  const db=indexedDB.open('zvonilka',1)
  db.onupgradeneeded=()=>db.result.createObjectStore('identity')
  const conn=await requestResult(db)
  const read=()=>requestResult(conn.transaction('identity').objectStore('identity').get('key'))
  let keys=await read()
  if(!keys){
   const pair=await crypto.subtle.generateKey({...algo,modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},false,['sign','verify'])
   try{await requestResult(conn.transaction('identity','readwrite').objectStore('identity').add(pair,'key'))}catch(e){if(e.name!=='ConstraintError')throw e}
   keys=await read()
  }
  conn.close()
  const pub=await crypto.subtle.exportKey('spki',keys.publicKey)
  fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pub)),x=>x.toString(16).padStart(2,'0')).join('').match(/.{8}/g).join(' ')
  return {pub:base64(pub),key:keys.privateKey}
 }
 const ready=init()
 async function request(id,host,path,body){
  let result
  try{
   if(host!==location.origin||!/^\/[a-z-]+$/.test(path))throw Error()
   const {pub,key}=await ready,time=String(Date.now()),nonce=crypto.randomUUID()
   const sig=await crypto.subtle.sign(algo,key,encoder.encode([time,nonce,path,body].join('\n')))
   const r=await fetch(path,{method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(45000),body,headers:{'content-type':'application/json','x-device':pub,'x-time':time,'x-nonce':nonce,'x-sig':base64(sig)}})
   result=await r.json()
   if(r.status===403)result={error:'Браузер не привязан. Открой раздел «Сервер».'}
  }catch{result={error:'Нет ответа сервера. Если звонили, проверь журнал перед повтором.'}}
  receive(id,JSON.stringify(result))
 }
 async function awake(on){
  desired=on
  try{if(!on){await wake?.release();return}
   const lock=await navigator.wakeLock.request('screen')
   if(desired)wake=lock;else await lock.release()
  }catch{}
 }
 function pick(){
  const input=document.createElement('input');input.type='file';input.accept='.xlsx,.csv,.tsv,.txt'
  input.onchange=async()=>{
   const file=input.files[0];if(!file)return
   if(file.size>8388608)return toast('Файл больше 8 МБ')
   try{preview(/\.xlsx$/i.test(file.name)?await workbook(await file.arrayBuffer()):await file.text())}
   catch{toast('Не удалось открыть таблицу. Сохрани её в CSV и повтори.')}
  }
  input.click()
 }
 function write(text){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\uFEFF',text],{type:'text/csv;charset=utf-8'}));a.download='Звонилка.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
 async function checkUpdate(){
  try{const r=await fetch('/version',{cache:'no-store'})
   if(r.ok&&(await r.text())!==window.webVersion&&page==='clients'&&!active&&!busy&&!q&&!document.hidden)location.reload()
  }catch{}
 }
 return {ready,request,awake,pick,write,checkUpdate,id:()=>fingerprint,close:()=>history.back(),
  load:()=>JSON.stringify({...JSON.parse(localStorage.getItem('zvonilka')||'{}'),host:location.origin}),
  save:data=>{try{localStorage.setItem('zvonilka',data)}catch{toast('Не удалось сохранить данные. Проверь свободное место.');throw Error('Данные не сохранены')}},
  dial:n=>{if(/^\+79\d{9}$/.test(n))location.href='tel:'+n},
  audio:u=>{if(/^https:\/\/([a-z0-9-]+\.)+(voximplant\.com|voximplant\.ru|voxstorage\.com)\//i.test(u))window.open(u,'_blank','noopener,noreferrer');else toast('Проверь запись в кабинете Voximplant')}
 }
})()
// Read only the shared string table and first worksheet. Bound expanded bytes.
async function workbook(buf){
 const view=new DataView(buf),u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true)
 const decoder=new TextDecoder(),parts={}
 let end=buf.byteLength-22
 while(end>=0&&u32(end)!==0x06054b50)end--
 if(end<0)throw Error()
 let offset=u32(end+16)
 for(let i=0;i<u16(end+10);i++){
  if(u32(offset)!==0x02014b50)throw Error()
  const length=u16(offset+28),name=decoder.decode(buf.slice(offset+46,offset+46+length))
  const method=u16(offset+10),size=u32(offset+20),local=u32(offset+42)
  offset+=46+length+u16(offset+30)+u16(offset+32)
  if(!['xl/sharedStrings.xml','xl/worksheets/sheet1.xml'].includes(name)||parts[name])continue
  const start=local+30+u16(local+26)+u16(local+28)
  let stream=new Blob([buf.slice(start,start+size)]).stream()
  if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))
  else if(method!==0)throw Error()
  let bytes=0
  const xml=await new Response(stream.pipeThrough(new TransformStream({transform(chunk,out){
   if((bytes+=chunk.length)>16000000)throw Error()
   out.enqueue(chunk)
  }}))).text()
  if(/<!DOCTYPE/i.test(xml))throw Error()
  parts[name]=new DOMParser().parseFromString(xml,'application/xml')
 }
 const strings=Array.from(parts['xl/sharedStrings.xml']?.querySelectorAll('si')||[],el=>el.textContent)
 const rows=[]
 for(const tr of parts['xl/worksheets/sheet1.xml'].querySelectorAll('row')){
  if(rows.length>5000)throw Error()
  const row=[]
  for(const c of tr.querySelectorAll('c')){
   const letters=c.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
   const col=letters?[...letters].reduce((a,x)=>26*a+x.charCodeAt(0)-64,0)-1:row.length
   if(col>255)continue
   const value=c.querySelector('v,is')?.textContent||''
   row[col]=String(c.getAttribute('t')==='s'?strings[+value]??'':value).slice(0,1000)
  }
  rows.push(row)
 }
 if(!rows.length)throw Error()
 return JSON.stringify(rows)
}
