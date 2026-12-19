'use strict'
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const paths={users:'M15 21v-2a5 5 0 00-5-5H7a5 5 0 00-5 5v2M8.5 3a4 4 0 110 8 4 4 0 010-8M17 4a4 4 0 010 7M18 14q4 1 4 7',phone:'M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4q0 2-3 2C10 21 3 14 2 6q0-3 2-3',mic:'M9 5a3 3 0 016 0v7a3 3 0 01-6 0ZM5 11a7 7 0 0014 0M12 18v4M9 22h6',stats:'M4 20V12M11 20V4M18 20V8',gear:'M3 6h4m4 0h10M9 4a2 2 0 100 4 2 2 0 000-4M3 17h10m4 0h4M15 15a2 2 0 100 4 2 2 0 000-4',plus:'M12 4v16M4 12h16',up:'M12 16V3M6 9l6-6 6 6M4 15v6h16v-6',back:'M20 12H4M11 5l-7 7 7 7',edit:'M4 16L17 3l4 4L8 20l-5 1Z',go:'M9 6l6 6-6 6',check:'M4 12l5 5L20 6'}
const icon=n=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[n]+'"/></svg>'
const wave=live=>'<div class="wave '+(live?'live':'')+'">'+[9,16,29,19,38,51,29,17,34,57,42,23,13,29,19,10].map((h,i)=>'<i style="height:'+h+'px;animation-delay:-'+i*.17+'s"></i>').join('')+'</div>'
const B=(text,act,cl='',ic='')=>'<button type="button" class="'+cl+'" data-a="'+esc(act)+'">'+(ic?icon(ic):'')+text+'</button>'
const fields=(text,id,v='',type='text')=>'<label>'+text+'<input id="'+id+'" type="'+type+'" value="'+esc(v)+'"></label>'
const area=(label,id,x,n=4)=>'<label>'+label+'<textarea id="'+id+'" rows="'+n+'">'+esc(x)+'</textarea></label>'
const check=(label,id,v)=>'<label class="check"><input type="checkbox" id="'+id+'" '+(v?'checked':'')+'>'+label+'</label>'
const select=(title,id,options,value)=>'<label>'+title+'<select id="'+id+'">'+Object.entries(options).map(([k,x])=>'<option value="'+k+'" '+(k==value?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>'
const tabs=['clients','log','agent','stats','settings'],labels=['Клиенты','Журнал','Ассистент','Отчёт','Сервер'],stages=['Новый','Перезвон','Интерес','Встреча','Не звонить']
const models={mini:'OpenAI Realtime 2.1 Mini',realtime:'OpenAI Realtime 2.1',gpt:'GPT-4o mini',claude:'Claude Sonnet',yandex:'Яндекс GPT',deepseek:'DeepSeek',kimi:'Kimi'}
const voices={marin:'Marin',cedar:'Cedar',coral:'Coral',ash:'Ash',sage:'Sage',alloy:'Alloy'}
const seed='Выясни, какой ремонт в ЖК Шагал планирует клиент, площадь квартиры и сроки получения ключей. Задавай по одному короткому вопросу. Не выдумывай цены и сроки. Предложи обсудить смету со специалистом и уточни удобное время. При отказе сразу попрощайся.'
let db={people:[],calls:[],model:'mini',voice:'marin',script:seed,title:'ЖК Шагал',host:'',...JSON.parse(Device.load())}
let page='clients',current=0,stage=-1,q='',draft=[],recId=0,chat=[],state=null,serial=0,timer,pc,stream,busy=false
const jobs={},save=()=>Device.save(JSON.stringify(db)),person=()=>db.people.find(p=>p.id===current),time=t=>new Date(t).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),val=id=>$(id).value.trim()
function toast(t){clearTimeout(timer);$('toast').textContent=t;timer=setTimeout(()=>$('toast').textContent='',4100)}
function api(route,payload={}){
 if(!db.host)return Promise.reject(Error('Сначала подключи Worker в разделе «Сервер»'))
 return new Promise((resolve,reject)=>{jobs[++serial]={resolve,reject};Device.request(serial,db.host,'/'+route,JSON.stringify(payload))})
}
function receive(id,s){let j=jobs[id];if(!j)return;delete jobs[id];let r=JSON.parse(s);r.error?j.reject(Error(r.error)):j.resolve(r)}
const cfg=()=>({title:db.title,script:db.script,voice:db.voice,model:db.model})
function pageHead(title,to='clients'){return '<div class="bar">'+B('Назад',to,'link','back')+'<b>'+esc(title)+'</b></div>'}
function empty(ic,t,n,b=''){return '<div class="panel empty"><div class="square">'+icon(ic)+'</div><h3>'+t+'</h3><p class="note">'+n+'</p>'+b+'</div>'}
function go(p,id){
 if(active)stopVoice()
 if(id!==undefined)current=Number(id)
 page=p;window.scrollTo(0,0)
 const tab=tabs.indexOf(p)
 $('nav').hidden=tab<0
 $('nav').innerHTML=tabs.map((a,i)=>B(labels[i],a,tab===i?'on':'',['users','phone','mic','stats','gear'][i])).join('')
 $('main').innerHTML=views[p]()
 if(p==='clients')list()
}
function back(){if(active){stopVoice();return}if(page==='clients')Device.close();else go(({edit:current?'card':'clients',note:'card',confirm:'card',test:'agent',detail:'log'})[page]||'clients')}
const due=p=>p.next&&Date.parse(p.next)<=Date.now()&&p.stage!==4
function clients(){
 let total=db.people.length
 return '<div class="row spread brand"><span class="row">'+icon('mic')+' ЗВОНИЛКА</span><span class="tag">'+esc(db.title)+'</span></div><div class="bar"><h1>Клиенты</h1>'+B('Добавить','new','main','plus')+'</div><div class="hero">'+wave(false)+'<p>Всего в базе</p><div class="big">'+total+'</div><div class="metric">'+['Перезвонить','С интересом','Встречи'].map((x,i)=>'<p><b style="color:white">'+db.people.filter(p=>i===0?due(p)||p.stage===1:p.stage===i+1).length+'</b>'+x+'</p>').join('')+'</div></div>'+B('Репетиция звонка','rehearsal','main wide rehearse','mic')+'<div class="actions">'+B('Импорт базы','import','','up')+B('Экспорт CSV','export')+'</div><input class="search" type="search" id="query" placeholder="Имя, номер или заметка" value="'+esc(q)+'"><div class="chips">'+['Все',...stages].map((s,i)=>B(s,'filter:'+ (i-1),i-1===stage?'chosen':'')).join('')+'</div><div id="list"></div>'
}
let limit=60
function list(){
 let arr=db.people.filter(p=>(stage<0||stage===p.stage)&&[p.name,p.phone,p.memo].join(' ').toLowerCase().includes(q.toLowerCase())).sort((a,b)=>Number(!!due(b))-Number(!!due(a)))
 $('list').innerHTML=arr.length?arr.slice(0,limit).map(p=>B('<span class="avatar '+(p.id%2?'alt':'')+'">'+esc(p.name[0].toUpperCase())+'</span><span class="fill">'+esc(p.name)+'<small>'+esc(p.phone)+'</small>'+(p.next&&p.stage!==4?'<small style="color:#986219">'+time(p.next)+'</small>':'')+'</span><span class="tag s'+p.stage+'">'+stages[p.stage]+'</span>','card:'+p.id,'item')).join('')+(arr.length>limit?B('Ещё','more','wide'):''):db.people.length?empty('users','Совпадений нет','Измени фильтр или запрос.'):empty('users','Добавь первого клиента','Введи номер вручную или загрузи таблицу Excel или CSV.',B('Выбрать файл','import','main','up'))
}
function norm(s){let t=String(s||'').trim();if(/^\d+(\.\d+)?e\+?\d+$/i.test(t))t=String(Number(t));if(!/^[+()\s\d.-]+$/.test(t))return '';let n=t.replace(/\D/g,'');if(n.length===11&&/^[78]/.test(n))n=n.slice(1);return /^9\d{9}$/.test(n)?'+7'+n:''}
function edit(){let p=person()||{};return pageHead(p.name?'Карточка':'Новый клиент',current?'card':'clients')+fields('Имя','name',p.name)+fields('Мобильный номер РФ','phone',p.phone,'tel')+select('Статус','stage',stages,p.stage||0)+fields('Следующий контакт','next',p.next,'datetime-local')+area('Заметки','memo',p.memo,3)+check('Клиент попросил перезвонить по этой заявке','consent',p.consent)+fields('Источник и дата заявки','source',p.source)+'<div class="actions">'+B('Сохранить','save','main','check')+'</div>'}
function savePerson(){
 const phone=norm(val('phone')),name=val('name'),status=Number(val('stage')),source=val('source')
 if(!phone||!name)return toast('Укажи имя и мобильный номер +7 9…')
 if(db.people.some(p=>p.phone===phone&&p.id!==current))return toast('Такой номер уже есть')
 if(person()&&person().phone!==phone)return toast('Другой номер добавь отдельной карточкой для сохранения истории')
 let consent=$('consent').checked&&status!==4
 if(consent&&!source)return toast('Укажи источник и дату заявки')
 let p=person()||{id:Date.now()};if(!current)db.people.unshift(p)
 Object.assign(p,{phone,name,stage:status,memo:val('memo'),next:status===4?'':val('next'),source,consent})
 stage=-1;q='';save();go('card',p.id)
}
function card(){
 let p=person(),can=p.consent&&p.stage!==4
 return pageHead('Клиент')+'<div class="panel"><div class="bar"><div class="fill"><h1>'+esc(p.name)+'</h1>'+p.phone+'</div>'+B('Изменить','edit','link','edit')+'</div><span class="tag s'+p.stage+'">'+stages[p.stage]+'</span><p class="note">'+esc(p.memo)+'</p>'+(p.next?'Следующий контакт · '+time(p.next):'')+'<small>'+esc(p.source)+'</small></div>'+(can?'<div class="actions">'+B('Телефон','dial','','phone')+B('Звонок ИИ','confirm','main','mic')+'</div>':'<p class="note">'+(p.stage===4?'Клиент отказался от звонков.':'Для звонка отметь в карточке запрос клиента на обратную связь и его источник.')+'</p>')+B('Добавить итог разговора','note','wide','plus')+'<h2>История</h2>'+logs(db.calls.filter(r=>r.pid===p.id))
}
function csv(s){
 s=s.replace(/^\uFEFF/,'');let sep=[';',',','\t'].sort((a,b)=>s.split('\n')[0].split(b).length-s.split('\n')[0].split(a).length)[0],a=[],r=[],v='',quoted=false
 for(let i=0;i<=s.length;i++){let c=s[i]||'\n';if(c==='"'){if(quoted&&s[i+1]==='"'){v+='"';i++}else quoted=!quoted}
 else if(!quoted&&(c===sep||c==='\n')){r.push(v.trim());v='';if(c==='\n'){if(r.some(Boolean))a.push(r);r=[];if(a.length>5001)throw Error()}}
 else if(c!=='\r')v+=c}
 if(quoted)throw Error();return a
}
function preview(raw){
 try{
 let a=raw.startsWith('[[')?JSON.parse(raw):csv(raw);if(!a.length)throw Error()
 let h=a[0].map(x=>String(x??'').trim().toLowerCase()),i=h.findIndex(x=>/телефон|мобильн|phone|номер/.test(x)),j=h.findIndex(x=>/имя|фио|name|клиент/.test(x)),k=h.findIndex(x=>/замет|коммент|note/.test(x))
 if(i>=0)a.shift()
 let seen=new Set(db.people.map(p=>p.phone)),skip=0;draft=[]
 for(let row of a){let idx=i>=0?i:row.findIndex(norm),phone=norm(row[idx]);if(!phone||seen.has(phone)){skip++;continue}
 seen.add(phone);let name=String(row[j>=0?j:idx===0?1:0]||'Клиент').slice(0,100)
 draft.push({id:Date.now()+draft.length,name,phone,memo:String(row[k]||'').slice(0,1000),stage:0,consent:false,source:''})}
 if(!draft.length||draft.length>5000)return toast('Нет новых мобильных номеров РФ или превышен лимит 5000')
 go('preview');$('skipped').textContent=skip
 }catch(e){toast('Проверь столбцы Имя и Телефон в таблице')}
}
function download(){
 let rows=[['Имя','Телефон','Статус','Заметки','Следующий контакт','Источник','Последний итог'],...db.people.map(p=>[p.name,p.phone,stages[p.stage],p.memo,p.next,p.source,db.calls.find(r=>r.pid===p.id)?.summary])]
 if(rows.length===1)return toast('База пока пустая')
 Device.write(rows.map(r=>r.map(v=>'"'+String(v??'').replace(/^\+7(?=\d{10}$)/,'7').replace(/^([\s]*[=+@-])/,"'$1").replace(/"/g,'""')+'"').join(';')).join('\r\n'))
}
const record=()=>db.calls.find(r=>r.id===recId)
function logs(arr){return arr.map(r=>B('<span class="avatar">'+icon('phone')+'</span><div class="fill">'+esc(db.people.find(p=>p.id===r.pid)?.name)+'<small>'+time(r.at)+' · '+esc(r.status)+'</small><small>'+esc((r.summary||r.text).slice(0,90))+'</small></div>'+icon('go'),'detail:'+r.id,'item')).join('')||empty('phone','Нет разговоров','Здесь появятся итоги звонков и записи встреч.')}
function detail(){
 let r=record()
 return pageHead('Разговор','log')+B(esc(person().name)+' · '+person().phone,'card:'+current,'wide','users')+'<p class="note">'+time(r.at)+' · '+esc(r.status)+'</p>'+(r.remote?B('Обновить результат','refresh','wide'):'')+(r.audio?B('Открыть запись','play','wide main','mic'):'')+(r.summary?'<h2>Итог</h2><article>'+esc(r.summary)+'</article>':'')+(r.text?'<h2>Разговор</h2><article>'+esc(r.text)+'</article>'+B('Оценить интерес','analyze','wide main')+'<small class="note">Текст разговора будет отправлен модели '+esc(models[analysisModel()])+'.</small>':'')
}
function stats(){return '<h1>Отчёт</h1><div class="hero" style="margin-top:16px">'+wave(false)+'<p>Разговоры и попытки</p><div class="big">'+db.calls.length+'</div><p>За сегодня · '+db.calls.filter(r=>new Date(r.at).toDateString()===new Date().toDateString()).length+'</p></div><h2>Статусы клиентов</h2><div class="panel">'+stages.map((s,i)=>{let n=db.people.filter(p=>p.stage===i).length;return '<div class="row spread"><span>'+s+'</span><b>'+n+'</b></div><div class="line"><div style="width:'+100*n/(db.people.length||1)+'%"></div></div>'}).join('')+'</div><h2>Пора связаться</h2>'+ (db.people.filter(due).map(p=>B(esc(p.name)+' · '+time(p.next),'card:'+p.id,'item','phone')).join('')||'<p class="note">Просроченных контактов нет</p>')}
function agent(){
 return '<h1>Ассистент</h1><p class="note">Голосовой тест и звонки используют OpenAI Realtime 2.1 или 2.1 Mini. Для текстового теста и разбора выбирай любую из пяти моделей.</p>'+fields('Проект','title',db.title)+select('Режим диалога','model',models,db.model)+select('Голос Realtime','voice',voices,db.voice)+area('Сценарий','script',db.script,8)+'<p class="note">Ассистент представится как ИИ. Для звонков требуется заявка на обратную связь.</p><div class="actions">'+B('Сохранить','config')+B('Протестировать','trial','main','mic')+'</div>'
}
function config(){if(!val('title')||!val('script')||val('script').length>4000){toast('Нужно название и сценарий до 4000 символов');return false}
 Object.assign(db,{title:val('title').slice(0,90),script:val('script'),voice:val('voice'),model:val('model')});save();chat=[];return true}
const isRT=()=>['mini','realtime'].includes(db.model)
const analysisModel=()=>isRT()?'gpt':db.model
const scenes=[
 ['Первая заявка','«Да, удобно. У меня 60 метров, ключи в мае. С чего лучше начать?»','Спроси, удобно ли говорить. Уточни задачу и веди к следующему шагу.'],
 ['Дороговато','«Мне уже предложили дешевле. Почему стоит выбрать вас?»','После представления спроси, с чем клиент сравнивает стоимость. Спокойно обсуди состав сметы. Никаких вымышленных преимуществ.'],
 ['Перебить ассистента','Посреди приветствия скажи «Секунду, у меня всего полминуты».','После представления коротко объясни, какие сведения нужны для расчёта. Если тебя перебили, сразу перейди к последнему вопросу.']
]
let voiceGeneration=0,active=false,clock,deadline,startedAt=0,muted=false,meter=null
const yaVoices={sofia:'Софья',vera:'Вера',denis:'Денис'}
const testModels={live:'GPT-Live 1.2',ya:'Яндекс LiveTTS',mini:'OpenAI 2.1 Mini',realtime:'OpenAI 2.1'}
const yaNotice='Скажи «Алло» первым. Голос передаётся в Яндекс через Cloudflare. Расходуется баланс Yandex Cloud. Для проверки перебиваний лучше использовать наушники.'
const openNotice='Ты — клиент. ИИ начнёт первым. Голос передаётся OpenAI, расходуются API-кредиты. Звонков и записей в CRM нет.'
let yaCleanup=null
const liveLabel='Екатерина · глубокий бархатистый голос, мягкая хрипотца и уверенная подача'
const alexLabel='Александр · спокойный эксперт по ремонту, тёплый голос с лёгкой улыбкой'
const standardLabel='Мужской голос · нейтральное русское произношение, спокойный темп'
const liveNotice='При первом запуске OpenAI создаст и сохранит ИИ-голос по описанию. '+openNotice
const customNames={
 ekaterina:'Екатерина',alexander:'Александр',ru:'Мужской',
 alisaClassic:'Алиса — классическая',alisaBusiness:'Алиса — деловая',alisaLively:'Алиса — живая'
}
const customLabels={ekaterina:liveLabel,alexander:alexLabel,ru:standardLabel,
 alisaClassic:'Алиса — классическая · звонкий голос, чёткая речь и дружелюбная интонация',
 alisaBusiness:'Алиса — деловая · голос пониже, размеренный темп и уверенная подача',
 alisaLively:'Алиса — живая · мягкий голос, выразительная интонация и лёгкая улыбка'
}
const liveNames={...customNames,...Object.fromEntries(livePresets.map(id=>[id,id[0].toUpperCase()+id.slice(1)]))}
const currentLive=()=>Object.hasOwn(liveNames,db.liveVoice)?db.liveVoice:'ekaterina'
const voiceInfo=id=>customLabels[id]||liveNames[id]+' · Встроенный голос OpenAI'
const voiceNotice=id=>livePresets.includes(id)?openNotice:liveNotice
function voiceSelect(ya,live){
 if(!live)return select('Голос','testVoice',ya?yaVoices:voices,ya?'sofia':db.voice)
 const selected=currentLive()
 const group=(name,ids)=>'<optgroup label="'+name+'">'+ids.map(id=>'<option value="'+id+'"'+(id===selected?' selected':'')+'>'+liveNames[id]+'</option>').join('')+'</optgroup>'
 return '<label>Голос · '+Object.keys(liveNames).length+'<select id="testVoice">'+group('Свои голоса',Object.keys(customNames))+group('OpenAI · '+livePresets.length,livePresets)+'</select></label>'
}
function studio(preferLive=false){
 const mode=preferLive?'live':isRT()?db.model:'mini'
 return '<section id="studio"><div class="hero studioHero">'+wave(false)+'<p>'+esc(db.title)+'</p><h2 id="voiceState" aria-live="polite">Готов к разговору</h2><p id="clock">03:00</p></div>'+
 '<div id="setup">'+select('Сюжет','scene',scenes.map(x=>x[0]),0)+'<p id="hint">'+esc(scenes[0][1])+'</p><div class="row"><div style="flex:1.12;min-width:0">'+select('Модель','testModel',testModels,mode)+'</div><div class="fill" id="voiceBox">'+voiceSelect(false,preferLive)+'</div></div><small id="fullName">'+(preferLive?voiceInfo(currentLive()):models[mode])+'</small></div>'+
 '<div id="voiceError" role="alert" hidden></div><div class="actions">'+B('Начать разговор','talk','main','mic')+'<button data-a="mute" hidden>Микрофон вкл.</button></div>'+
 '<small id="terms">'+(preferLive?voiceNotice(currentLive()):openNotice)+'</small><div id="probeBox" hidden>'+B('Проверить доступ к Яндексу','yacheck','link wide','check')+'<small id="yaStatus" aria-live="polite"></small></div>'+
 B('Проверить микрофон · 5 сек без API','miccheck','wide link','mic')+'<div id="lines" aria-live="polite"></div></section>'
}
function rehearsal(){return pageHead('Репетиция звонка')+studio(true)}
async function checkYandex(){
 const status=$('yaStatus'),voice=val('testVoice')
 status.textContent='Проверяю соединение без микрофона…'
 $('testVoice').disabled=$('testModel').disabled=true
 try{
  const result=await api('ya-check',{voice,title:'Проверка',script:'Проверка конфигурации'})
  status.textContent=result.ready?'Яндекс подтвердил доступ · '+yaVoices[voice]:'Нет подтверждения'
 }catch(e){status.textContent=e.message}
 finally{if($('yaStatus')===status)$('testVoice').disabled=$('testModel').disabled=false}
}
function clockStart(valid){
 clearTimeout(deadline);startedAt=Date.now();updateVoiceUI()
 clock=setInterval(()=>{if(!valid())return;const left=180-Math.floor((Date.now()-startedAt)/1000);if(left<=0)return stopVoice('Три минуты прошли. Можно попробовать другой сюжет.');$('clock').textContent='0'+Math.floor(left/60)+':'+String(left%60).padStart(2,'0')},500)
}
function pcmEncoder(rate){
 let pos=0
 return samples=>{
  const step=rate/44100,bytes=new ArrayBuffer(Math.ceil(samples.length/step+1)*2),view=new DataView(bytes)
  let offset=0
  for(;pos<samples.length;pos+=step){
   const i=Math.floor(pos),v=samples[i]+((samples[i+1]??samples[i])-samples[i])*(pos-i)
   view.setInt16(offset,Math.max(-32768,Math.min(32767,Math.round(v*32768))),true);offset+=2
  }
  pos-=samples.length
  return bytes.slice(0,offset)
 }
}
async function yaTalk(options,media,line,valid){
 line.textContent='Подключаю Яндекс…';updateVoiceUI()
 deadline=setTimeout(()=>{if(valid())stopVoice('Нет ответа от Яндекса. Проверь доступ и сеть.')},35000)
 const ctx=meter=new AudioContext({latencyHint:'interactive'})
 await ctx.resume()
 if(!valid())return
 const {ticket}=await api('ya-session',options)
 if(!valid())return
 const ws=new WebSocket(db.host.replace(/^https:/,'wss:')+'/ya-stream','dialog-'+ticket)
 const sources=new Set()
 let next=0,ignore=false,partial='',input,processor
 function drain(){
  next=0
  for(const src of sources){src.onended=null;try{src.stop()}catch{}src.disconnect()}
  sources.clear()
 }
 function finishText(){
  if(partial.trim())sayLine(false,partial)
  partial=''
 }
 yaCleanup=()=>{
  if(processor){processor.onaudioprocess=null;processor.disconnect()}
  if(input)input.disconnect()
  drain()
  ws.onmessage=ws.onclose=ws.onerror=null
  ws.close()
 }
 media.getAudioTracks()[0].onended=()=>{if(valid())stopVoice('Микрофон отключён системой.')}
 ws.onclose=()=>{if(valid())stopVoice('Яндекс завершил подключение. Проверь доступ.')}
 ws.onerror=()=>{if(valid())stopVoice('Не удалось открыть голосовой канал Яндекса. Проверь сеть.')}
 ws.onmessage=ev=>{
  if(!valid())return
  try{
   const x=JSON.parse(ev.data)
   switch(x.type){
    case 'error':stopVoice(x.message||'Ошибка Яндекса');break
    case 'ready':
     input=ctx.createMediaStreamSource(media)
     processor=ctx.createScriptProcessor(2048,1,1)
     const encode=pcmEncoder(ctx.sampleRate)
     processor.onaudioprocess=e=>{
      if(!valid()||ws.readyState!==1)return
      if(ws.bufferedAmount>200000)return stopVoice('Сеть слишком медленная для голосового разговора.')
      const samples=e.inputBuffer.getChannelData(0)
      ws.send(encode(muted?new Float32Array(samples.length):samples))
     }
     input.connect(processor);processor.connect(ctx.destination)
     clockStart(valid);line.textContent='Скажи «Алло»';break
    case 'input_audio_buffer.speech_started':
     ignore=true;drain();finishText();line.textContent='Слышу тебя';break
    case 'input_audio_buffer.speech_stopped':line.textContent='Готовлю ответ…';break
    case 'conversation.item.input_audio_transcription.completed':sayLine(true,x.transcript);break
    case 'response.created':ignore=false;partial='';break
    case 'response.output_text.delta':if(!ignore)partial+=x.delta||'';break
    case 'response.output_audio_transcript.done':if(!ignore&&!partial)partial=x.transcript||'';break
    case 'response.output_text.done':if(!ignore&&!partial)partial=x.text||'';break
    case 'response.done':finishText();break
    case 'response.output_audio.delta':{
     if(ignore||!x.delta)break
     const raw=atob(x.delta),n=Math.floor(raw.length/2)
     if(!n)break
     const buf=ctx.createBuffer(1,n,44100),ch=buf.getChannelData(0)
     for(let i=0;i<n;i++){const v=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);ch[i]=(v>32767?v-65536:v)/32768}
     const src=ctx.createBufferSource();src.buffer=buf;src.connect(ctx.destination)
     sources.add(src)
     if(!muted)line.textContent='Говорит '+yaVoices[options.voice]
     src.onended=()=>{src.disconnect();sources.delete(src);if(valid()&&!sources.size&&!muted)line.textContent='Слушаю'}
     next=Math.max(ctx.currentTime+.025,next);src.start(next);next+=buf.duration
     break
    }
   }
  }catch{stopVoice('Ошибка обработки звука Яндекса.')}
 }
}
function test(){
 return pageHead('Тест без звонка','agent')+(isRT()?studio():'')+
 '<div id="textTest"><h2>Текстовый тест</h2><small>'+models[analysisModel()]+'</small><div id="chat">'+chat.map(m=>'<div class="bubble '+(m.role==='user'?'mine':'')+'">'+esc(m.content)+'</div>').join('')+'</div>'+area('Реплика клиента','msg','',2)+'<div class="actions">'+B('Сбросить','clear')+B('Отправить','send','main')+'</div></div>'
}
document.addEventListener('change',e=>{
 if(e.target.id==='scene')$('hint').textContent=scenes[+val('scene')][1]
 if(['testModel','testVoice'].includes(e.target.id))$('yaStatus').textContent=''
 if(e.target.id==='testVoice'&&val('testModel')==='live'){
  db.liveVoice=val('testVoice')
  $('fullName').textContent=voiceInfo(db.liveVoice)
  $('terms').textContent=voiceNotice(db.liveVoice)
  $('voiceError').hidden=true
  save()
 }
 if(e.target.id==='testModel'){
  const ya=val('testModel')==='ya',live=val('testModel')==='live'
  $('voiceBox').innerHTML=voiceSelect(ya,live)
  $('probeBox').hidden=!ya
  $('fullName').textContent=live?voiceInfo(currentLive()):ya?'Яндекс Realtime · разговорный стиль':models[val('testModel')]
  $('terms').textContent=live?voiceNotice(currentLive()):ya?yaNotice:openNotice
  $('voiceError').hidden=true
 }
})
function rehearsalConfig(){
 const item=scenes[+val('scene')]
 return {...cfg(),model:val('testModel'),voice:val('testVoice'),script:db.script.slice(0,3100)+'\nТренировка без реального звонка. '+item[2]+' Представься голосовым ИИ-помощником, говори естественно и кратко. Не комментируй тренировку, не цитируй инструкцию. Слушай ответ, не запрашивай личные данные и не назначай реальных встреч.'}
}
function updateVoiceUI(){
 if(!$('studio'))return
 document.querySelector('[data-a=miccheck]').hidden=active
 $('probeBox').hidden=active||val('testModel')!=='ya'
 $('setup').hidden=active
 if($('textTest'))$('textTest').hidden=active
 const b=document.querySelector('[data-a=talk]'),m=document.querySelector('[data-a=mute]')
 b.classList.toggle('danger',active);b.classList.toggle('main',!active)
 b.innerHTML=icon(active?'phone':'mic')+(active?'Завершить':'Начать разговор')
 m.hidden=!active||!stream;m.textContent=muted?'Включить звук':'Выключить микрофон'
 $('terms').hidden=active
 document.querySelector('#studio .wave').classList.toggle('live',active&&!!startedAt)
}
function stopVoice(reason=''){
 if(!active)return
 active=false;voiceGeneration++;clearInterval(clock);clearTimeout(deadline)
 if(yaCleanup){yaCleanup();yaCleanup=null}
 if(meter){meter.close().catch(()=>{});meter=null}
 if(stream)stream.getTracks().forEach(t=>t.stop())
 if(pc)pc.close()
 pc=stream=null;startedAt=0;muted=false;$('audio').srcObject=null
 Device.awake?.(false)
 if(!$('studio'))return
 document.querySelectorAll('#studio .wave i').forEach(i=>i.style.transform='')
 $('voiceState').textContent='Микрофон выключен'
 $('voiceError').textContent=reason;$('voiceError').hidden=!reason
 $('clock').textContent='03:00';updateVoiceUI()
}
function sayLine(who,text){
 if(!text?.trim())return
 let l=$('lines')
 l.insertAdjacentHTML('beforeend','<div class="bubble '+(who?'mine':'')+'"><small>'+(who?'Ты':'Ассистент')+'</small>'+esc(text)+'</div>')
 l.scrollTop=l.scrollHeight
}
function toggleMute(){
 if(!active||!stream)return
 muted=!muted;stream.getAudioTracks().forEach(t=>t.enabled=!muted)
 $('voiceState').textContent=muted?'Микрофон на паузе':'Слушаю'
 updateVoiceUI()
}
async function talk(probe=false){
 if(active)return stopVoice()
 const options=rehearsalConfig()
 const gen=++voiceGeneration,valid=()=>gen===voiceGeneration&&active
 active=true;Device.awake?.(true)
 const line=$('voiceState')
 $('voiceError').hidden=true;$('lines').textContent='';line.textContent='Доступ к микрофону…'
 updateVoiceUI();window.scrollTo(0,0)
 try{
 if(!db.host&&!probe)throw Error('Укажи адрес в разделе «Сервер».')
 if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error('Для разговора обнови браузер.')
 let media
 try{media=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})}
 catch(err){
  if(!valid()||err.name!=='NotReadableError')throw err
  await new Promise(resolve=>setTimeout(resolve,450))
  if(!valid())return
  media=await navigator.mediaDevices.getUserMedia({audio:true})
 }
 if(!valid()){media.getTracks().forEach(t=>t.stop());return}
 stream=media
 if(probe){
  line.textContent='Скажи пару слов'
  meter=new AudioContext()
  const analyser=meter.createAnalyser(),data=new Uint8Array(512)
  analyser.fftSize=512;meter.createMediaStreamSource(media).connect(analyser)
  meter.resume().catch(()=>{})
  let peak=0,ts=Date.now()
  clock=setInterval(()=>{
   if(!valid())return
   analyser.getByteTimeDomainData(data)
   const level=data.reduce((a,n)=>Math.max(a,Math.abs(n-128)),0)
   peak=Math.max(level,peak)
   document.querySelectorAll('#studio .wave i').forEach(i=>i.style.transform='scaleY('+Math.min(1.2,.12+level/26)+')')
   $('clock').textContent='00:0'+Math.max(0,5-Math.floor((Date.now()-ts)/1000))
  },80)
  deadline=setTimeout(()=>{if(valid()){stopVoice();line.textContent=peak>2?'Звук есть · микрофон выключен':'Тишина · микрофон выключен'}},5000)
  return
 }
 if(options.model==='ya')return await yaTalk(options,media,line,valid)
 const conn=pc=new RTCPeerConnection()
 line.textContent='Соединяюсь…';updateVoiceUI()
 deadline=setTimeout(()=>{if(valid())stopVoice('Соединение не установлено. Проверь сеть и доступ к API.')},38000)
 const track=media.getAudioTracks()[0];track.onended=()=>{if(valid())stopVoice('Микрофон отключён системой.')}
 conn.addTrack(track,media)
 conn.ontrack=e=>{if(valid()){$('audio').srcObject=e.streams[0]||new MediaStream([e.track]);$('audio').play().catch(()=>{if(valid())stopVoice('Не удалось включить звук. Проверь вывод звука на телефоне.')})}}
 conn.onconnectionstatechange=()=>{if(valid()&&['failed','disconnected','closed'].includes(conn.connectionState))stopVoice('Связь прервалась. Проверь интернет.')}
 const live=options.model==='live',captions={}
 const channel=conn.createDataChannel('oai-events')
 channel.onclose=()=>{if(valid())stopVoice('Голосовой сеанс закрыт.')}
 channel.onopen=()=>{
   if(!valid())return
   if(live)return
   clockStart(valid);line.textContent='На связи'
   channel.send(JSON.stringify({type:'response.create'}))
 }
 channel.onmessage=e=>{
  if(!valid())return
  let x;try{x=JSON.parse(e.data)}catch{return}
  if(live){
   if(x.type==='session.started'){clockStart(valid);line.textContent='На связи';return}
   if(x.type==='session.closed')return stopVoice('Сеанс GPT-Live завершён.')
   if(['session.input_transcript.delta','session.output_transcript.delta'].includes(x.type)&&typeof x.delta==='string'){
    const mine=x.type==='session.input_transcript.delta',prev=captions[x.type]
    if(!prev||x.start_ms-prev.end>950){
     if(!x.delta.trim())return
     sayLine(mine,x.delta)
     captions[x.type]={node:$('lines').lastElementChild}
    }else prev.node.append(x.delta)
    captions[x.type].end=x.end_ms
    $('lines').scrollTop=$('lines').scrollHeight
    return
   }
  }
  if(x.type==='error'||(x.type==='response.done'&&x.response?.status==='failed')){
   const code=x.error?.code||x.response?.status_details?.error?.code||''
   if(code==='conversation_already_has_active_response')return
   return stopVoice('Ошибка голосового сеанса. '+String(code).slice(0,80))
  }
  if(x.type==='response.output_audio_transcript.done')sayLine(false,x.transcript)
  if(x.type==='conversation.item.input_audio_transcription.completed')sayLine(true,x.transcript)
  if(!muted){
   const state={'input_audio_buffer.speech_started':'Слышу тебя','input_audio_buffer.speech_stopped':'Готовлю ответ…','output_audio_buffer.started':'Говорит ассистент','output_audio_buffer.stopped':'Слушаю','output_audio_buffer.cleared':'Слышу тебя'}
   if(state[x.type])line.textContent=state[x.type]
  }
 }
 await conn.setLocalDescription(await conn.createOffer())
 if(!valid())return
 const r=await api('session',{...options,...(live?{liveVersion:'1.2'}:{}),sdp:conn.localDescription.sdp})
 if(valid())await conn.setRemoteDescription({type:'answer',sdp:r.sdp})
 }catch(e){if(valid())stopVoice(e.name==='NotReadableError'?'Микрофон не запустился. Проверь доступ к микрофону в Android, закрой другие приложения с записью голоса и повтори проверку.':e.name==='NotAllowedError'?'Разреши доступ к микрофону в настройках сайта.':e.message.includes('429')?'OpenAI вернул 429. Проверь лимит и остаток кредитов организации, которой принадлежит ключ.':e.message)}
}
function settings(){return '<h1>Сервер</h1><p class="note">Контакты и журнал хранятся только в этом браузере. Очистка данных сайта удалит их и привязку. Перед очисткой экспортируй контакты.</p>'+B('Проверить подключение','check','wide main')+'<div id="status">'+(state?health():'')+'</div><h2>Ключ браузера</h2><article class="mono" id="fingerprint">'+esc(Device.id())+'</article><small>Открытый отпечаток для привязки к серверу. Ключи API хранятся на сервере.</small>'}
function health(){return '<h2>Настройки на сервере</h2>'+Object.entries({...models,vox:'Исходящие Voximplant'}).map(([k,v])=>'<div class="item spread"><span class="fill">'+v+'</span><span class="tag '+(state[k]?'s2':'s1')+'">'+(state[k]?'Настроено':'Нет ключей')+'</span></div>').join('')+'<small>Проверено наличие параметров, без платных запросов к провайдерам.</small>'}
const views={rehearsal,clients,edit,card,agent,stats,settings,test,detail,log:()=>'<h1>Журнал</h1>'+(db.calls.some(r=>r.remote)?B('Обновить результаты','sync','wide'):'')+logs(db.calls),preview:()=>pageHead('Импорт')+'<h1>Новых клиентов · '+draft.length+'</h1><p class="note">Пропущено повторов и неверных строк · <span id="skipped"></span>. Проверь первые строки. Разрешения на звонки не импортируются.</p>'+draft.slice(0,5).map(p=>'<article>'+esc(p.name)+' · '+p.phone+'</article>').join('')+B('Добавить в CRM','accept','main wide'),note:()=>pageHead('Итог разговора','card')+area('Заметка или расшифровка','text','',7)+select('Статус клиента','stage',stages,person().stage)+fields('Следующий контакт','next',person().next,'datetime-local')+B('Записать итог','commit','main wide'),confirm:()=>pageHead('Один обратный звонок','card')+'<h1>'+esc(person().name)+'</h1><article>'+person().phone+'\n'+esc(db.title)+' · '+models[db.model]+'\n'+esc(db.script)+'</article><p class="note">Платный вызов через Voximplant. Номер поступит оператору, аудио и расшифровка — провайдеру ИИ. Только ответ на конкретную заявку, без рекламного автодозвона.</p>'+check('Подтверждаю запрос клиента и разрешение на обработку разговора','allow',false)+check('Есть предварительное согласие на аудиозапись. Записать звонок','record',false)+B('Позвонить '+person().phone,'call','wide main','phone')}
function statusChange(p,s){p.stage=s;if(s===4){p.consent=false;p.next=''}}
function updateCall(r,x){
 r.status=x.status;r.audio=x.audio||r.audio;r.text=x.text||r.text;r.summary=x.summary||r.summary
 const p=db.people.find(p=>p.id===r.pid)
 if(x.stage===4||p.stage!==4&&[1,2,3].includes(x.stage)&&!r.applied){statusChange(p,x.stage);r.applied=true}
 save()
}
async function refresh(r){let x=await api('result',{id:r.id});updateCall(r,x);if(page==='detail'&&r.id===recId)go('detail')}
async function call(){
 let p=person();if(!p.consent||p.stage===4||!$('allow').checked)return toast('Сначала подтверди заявку')
 if(!isRT())return toast('Выбери голосовой режим OpenAI Realtime')
 const checkedRecord=$('record').checked;let status=await api('status');if(page!=='confirm'||p!==person()||!$('allow').checked||checkedRecord!==$('record').checked)return;if(!status.vox||!status[db.model])return toast('На сервере не настроены Voximplant и OpenAI')
 const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
 const req={...cfg(),id,phone:p.phone,record:$('record').checked,requested:true}
 let r={id,pid:p.id,at:Date.now(),text:'',summary:'',status:'Статус неизвестен, проверь журнал',remote:true}
 db.calls.unshift(r);save();recId=id;go('detail')
 updateCall(r,await api('call',req));go('detail')
}
async function act(a,x){
 if(tabs.includes(a)){go(a);return}
 if(a==='back')return back()
 if(a==='filter'){stage=+x;limit=60;go('clients');return}
 if(a==='more'){limit+=60;list();return}
 if(a==='new')return go('edit',0)
 if(a==='card')return go('card',Number(x||current))
 if(a==='detail'){recId=x;return go('detail',record().pid)}
 if(a==='save')return savePerson()
 if(a==='import')return Device.pick()
 if(a==='accept'){db.people=draft.concat(db.people);save();draft=[];q='';stage=-1;go('clients');return}
 if(a==='export')return download()
 if(a==='dial'&&person().consent&&person().stage!==4)return Device.dial(person().phone)
 if(a==='commit'){if(!val('text'))return toast('Добавь итог');let p=person();p.next=val('next');statusChange(p,+val('stage'));db.calls.unshift({pid:p.id,id:String(Date.now()),at:Date.now(),text:val('text'),summary:'',status:'Вручную'});save();return go('card')}
 if(a==='config'||a==='trial'){if(config())a==='trial'?go('test'):toast('Сценарий сохранён');return}
 if(a==='yacheck')return checkYandex()
 if(a==='mute')return toggleMute()
 if(a==='clear'){chat=[];go('test');return}
 if(a==='play')return Device.audio(record().audio)
 if(a==='call')return call()
 if(a==='sync'){let items=db.calls.filter(r=>r.remote&&!['Завершён','Нет соединения','Оператор отклонил вызов'].includes(r.status));for(const r of items.slice(0,20))await refresh(r);go('log');toast('Статусы обновлены');return}
 if(a==='refresh')return refresh(record())
 if(a==='analyze'){const r=record(),out=await api('analyze',{model:analysisModel(),text:r.text});r.summary=out.summary;if(out.stage===4)statusChange(db.people.find(p=>p.id===r.pid),4);save();if(page==='detail')go('detail');return}
 if(a==='check'){state=null;$('status').textContent='Проверяем…';state=await api('status');go('settings');return}
 if(a==='send'){let m=val('msg');if(!m)return;let next=[...chat,{role:'user',content:m}];const r=await api('chat',{...cfg(),model:analysisModel(),messages:next.slice(-12)});chat=[...next,{role:'assistant',content:r.reply}];go('test');window.scrollTo(0,document.body.scrollHeight);return}
 if(views[a])go(a)
}
document.addEventListener('input',e=>{if(e.target.id==='query'){q=e.target.value.trim();limit=60;list()}})
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b||busy)return;let [a,x]=b.dataset.a.split(':')
 if(a==='talk'||a==='miccheck'){try{await talk(a==='miccheck')}catch(e){toast(e.message)}return}
 busy=true;b.disabled=true
 try{await act(a,x)}catch(err){if(a==='check'&&$('status'))$('status').textContent='Не подключено';toast(err.message)}finally{busy=false;b.disabled=false}
})
go('clients')
Device.ready.then(()=>{if(page==='settings')$('fingerprint').textContent=Device.id()}).catch(()=>toast('Для привязки открой сайт в обычном режиме браузера'))
window.addEventListener('pagehide',()=>{if(active)stopVoice()})
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&active)stopVoice()
 if(!document.hidden&&page==='clients'&&!busy&&!q)Device.checkUpdate()
})
