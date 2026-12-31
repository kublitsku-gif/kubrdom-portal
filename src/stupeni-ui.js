// This view owns its DOM and its in-memory state. Nothing is appended to the
// KubrDom customer list, generic sync snapshot, chat search or dashboard.
const target = 'https://remont-biznes-klass.ru/stupeni-api.php';
const stages = {new:'Новые', contact:'На связи', visit:'Встреча', estimate:'Смета', won:'Договор', lost:'Отказ'};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rub = n => Number(n).toLocaleString('ru-RU')+' ₽';
const date = iso => new Date(iso).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'});
const statusText = 'Не удалось открыть воронку. Обновите список или войдите в CRM заново.';
export async function stupeniRequest(grant, op, fields = {}) {
  const code = await grant(op);
  if (!/^[a-f0-9]{64}$/.test(code)) throw Error(statusText);
  const reply = await fetch(target, {
    method:'POST', mode:'cors', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
    cache:'no-store', headers:{'Content-Type':'application/json','X-Stupeni-Grant':code},
    body:JSON.stringify({...fields,op}), signal:AbortSignal.timeout(16000)
  });
  if (reply.status===409) throw Error('Карточку уже изменили. Скопируйте свою заметку и обновите список.');
  if (!reply.ok) throw Error(statusText);
  const data = await reply.json();
  if (!data.ok) throw Error(statusText);
  return data;
}

const style = `
:host{display:block;color:#192e39;font:14px/1.48 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding-bottom:80px;--teal:#126259}
*{box-sizing:border-box;min-width:0}
button,input,textarea,select{font:inherit; color:inherit;background:white;border:1px solid #d2dfe5;border-radius:11px;padding:10px 12px}
button{cursor:pointer;font-weight:600}
button:disabled{opacity:.58;cursor:wait}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,a:focus-visible{outline:3px solid #54ada3}
h2{font-size:25px;line-height:1.18;margin:0;letter-spacing:-.8px}
header,.row{display:flex;gap:10px;align-items:center;justify-content:space-between}
header{margin:19px 0 6px}
small,.muted,label{font-size:12px;color:#536974}
#stages{display:grid;gap:6px;grid-template-columns:repeat(3,minmax(0,1fr));margin:15px 0}
#stages button{text-align:left;font-size:12px;font-weight:500;padding:9px 11px}
#stages b{display:block;font-size:20px}
button[aria-pressed=true],.save{background:var(--teal);border-color:var(--teal);color:white}
input,textarea,select{font-size:16px;width:100%;display:block;margin:4px 0}
textarea{resize:vertical}
#status{color:#44616d;font-size:12px;margin:9px 0;min-height:18px}
#status[data-error=true],.late{color:#a32919}
article,.empty{background:white;border:1px solid #dbe4e8;padding:15px;border-radius:16px;margin-bottom:10px;overflow-wrap:anywhere}
.empty{text-align:center;padding:26px 16px;color:#536974}
.empty strong{display:block;font-size:16px;color:#244552;margin:0 0 6px}
.tag{color:#126259;font-size:12px;background:#e2f3ed;padding:3px 9px;border-radius:7px}
a{color:var(--teal);font-size:18px;font-weight:600}
h3{font-size:17px;margin:9px 0 5px;line-height:1.3}
p{margin:5px 0}
details{margin-top:10px;border-top:1px solid #e3e9ec;padding-top:10px}
summary{color:#21596e;font-weight:600;cursor:pointer}
label{display:block;margin-top:12px}
.save{width:100%;margin-top:9px}
#more{width:100%}
@media(min-width:660px){#stages{grid-template-columns:repeat(6,minmax(0,1fr))}}
`;
function card(c, now) {
  const d=c.lead;
  const channel=({call:'Звонок',max:'MAX',telegram:'Telegram'})[d.messenger] || 'Звонок';
  const layout=({keep:'Оставить планировку',new:'Новая планировка'})[d.layout];
  const details=[d.condition,layout,d.interest,d.preparationOnly && 'Только подготовка',
    d.services?.join(', '),d.servicesTotal && 'Услуги отдельно на '+rub(d.servicesTotal),d.day && [d.day,d.time].join(', '),
    d.keys && 'Ключи · '+d.keys,d.own,d.creative && 'Авито · '+(d.creative==='bedroom'?'спальня':'кухня')].filter(Boolean);
  const due = c.next && !['won','lost'].includes(c.stage);
  return `<article data-id="${esc(c.id)}">
    <div class="row"><span class="tag">${esc(stages[c.stage])}</span><small>${esc(date(c.created))} · МСК</small></div>
    <h3>${esc(d.purpose)}</h3>
    <div class="row"><a href="tel:${esc(d.phone)}">${esc(d.phone)}</a><b>${esc(channel)}</b></div>
    <p>${[d.residence,d.area+' м²',d.package && (d.package==='light'?'Light':'Classic'),d.total && '≈ '+rub(d.total)].filter(Boolean).map(esc).join(' · ')}</p>
    ${details.map(v=>' <p class="muted">'+esc(v)+'</p>').join('')}
    ${due ? `<p class="${Date.parse(c.next+'+03:00')<now?'late':''}">Связаться ${esc(date(c.next+'+03:00'))} МСК</p>` : ''}
    ${c.note?'<p style="white-space:pre-wrap">'+esc(c.note)+'</p>':''}
    <small>${d.type==='landing'?'Посадочная страница':'Главная'} · № ${esc(c.id)}</small>
    <details><summary>Изменить этап и заметку</summary>
      <form><label>Этап<select name="stage">${Object.entries(stages).map(([k,v])=>`<option value="${k}" ${k===c.stage?'selected':''}>${v}</option>`).join('')}</select></label>
      <label>Следующий контакт по Москве<input type="datetime-local" name="next" value="${esc(c.next)}"></label>
      <label>Заметка<textarea name="note" rows="3" maxlength="1500">${esc(c.note)}</textarea></label>
      <button class="save">Сохранить</button><p role="alert" class="late"></p></form>
    </details></article>`;
}

export function createStupeniView(grant) {
  const host=document.createElement('section');
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>${style}</style>
    <header><h2>Ступени</h2><button id="reload">Обновить</button></header>
    <div class="muted">Ремонт квартир · Заявки с сайта</div>
    <div id="stages" aria-label="Этапы"></div>
    <div class="row"><input type="search" aria-label="Поиск в Ступенях" placeholder="Телефон, ЖК или номер"><button id="all">Все</button></div>
    <div id="status" role="status"></div><div id="cards"></div><button id="more" hidden>Показать ещё</button>`;
  const get = selector=>root.querySelector(selector);
  // The bot points to an opaque request ID. Never include the customer's number in the URL.
  const link=new URL(location.href);
  const leadId=link.searchParams.get('lead');
  if (link.searchParams.get('pipeline')==='stupeni' && /^[A-F0-9]{12}$/.test(leadId || '')) {
    get('input').value=leadId;
    link.searchParams.delete('lead');
    history.replaceState(history.state,'',link);
  }
  let rows=[], stage='', limit=20, busy=false, available=false, loaded=false;
  const status=(msg,error=false)=>{get('#status').textContent=msg;get('#status').dataset.error=String(error);};
  function render(message='') {
    const q=get('input').value.trim().toLowerCase();
    const digits=q.replace(/\D/g,'');
    const filtered=rows.filter(c=>/^[a-f0-9]{12}$/.test(q) ? c.id.toLowerCase()===q : [c.id,c.lead.residence,c.lead.phone,c.lead.purpose,c.note].join(' ').toLowerCase().includes(q) ||
      (digits.length>=3 && c.lead.phone.includes(digits)));
    get('#stages').innerHTML=Object.entries(stages).map(([k,v])=>`<button data-stage="${k}" aria-pressed="${k===stage}"><b>${filtered.filter(c=>c.stage===k).length}</b>${v}</button>`).join('');
    get('#all').setAttribute('aria-pressed',String(!stage));
    const shown=filtered.filter(c=>!stage || c.stage===stage);
    get('#cards').innerHTML=shown.slice(0,limit).map(c=>card(c,Date.now())).join('') ||
      (loaded?`<div class="empty"><strong>${rows.length?'Заявок по фильтру нет':'Заявок пока нет'}</strong>${rows.length?'Измените запрос или выберите другой этап.':available?'Первое обращение с сайта появится в разделе «Новые».':'Автоматический приём с сайта пока выключен.'}</div>`:'');
    get('#more').hidden=shown.length<=limit;
    if (loaded) status([message, (stages[stage]||'Все заявки')+' · '+shown.length, !available && 'Приём с сайта выключен'].filter(Boolean).join('  ·  '));
  }
  function lock(value){
    busy=value;
    root.querySelectorAll('button,input,textarea,select').forEach(el=>{el.disabled=value;});
  }
  async function refresh(){
    if(busy) return;
    lock(true); status('Загружаем заявки…');
    try{
      const data=await stupeniRequest(grant,'list');
      rows=data.rows; available=data.available; loaded=true; render();
    }catch{status(statusText,true);}
    finally{lock(false);}
  }
  get('#reload').onclick=refresh;
  get('#all').onclick=()=>{stage='';get('input').value='';limit=20;render();};
  get('#more').onclick=()=>{limit+=20;render();};
  get('#stages').onclick=e=>{
    const b=e.target.closest('button');
    if(!b || busy) return;
    stage=b.dataset.stage===stage?'':b.dataset.stage;limit=20;render();
  };
  get('input').oninput=()=>{limit=20;render();};
  get('#cards').onsubmit=async e=>{
    e.preventDefault();
    if (busy) return;
    const f=e.target, id=f.closest('article').dataset.id, c=rows.find(r=>r.id===id);
    const values=Object.fromEntries(new FormData(f));
    lock(true);
    try{
      const data=await stupeniRequest(grant,'save',{id, version:c.version,...values});
      rows=rows.map(r=>r.id===id?data.row:r);
      render('Сохранено · '+stages[data.row.stage]);
    }catch(err){f.querySelector('[role="alert"]').textContent=err.message.startsWith('Карточку')?err.message:'Сохранить не удалось. Проверьте подключение и повторите.';}
    finally{lock(false);}
  };
  // Keep edits intact on background renders. Stop when the tab or user changes.
  const timer=setInterval(()=>{
    if (!host.isConnected) return clearInterval(timer);
    if (!document.hidden && !get('details[open]') && !root.activeElement) refresh();
  },60000);
  refresh();
  return host;
}
