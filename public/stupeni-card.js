// No Telegram SDK or analytics on a page that displays a client's phone.
(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const fill=(id,value)=>{byId(id).textContent=value};
  const leadId=new URLSearchParams(location.search).get('lead');
  const initData=new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
  try { history.replaceState(null,'',location.pathname); } catch {}
  function signal(eventType) {
    const data=JSON.stringify({eventType,eventData:{}});
    try {
      if(window.TelegramWebviewProxy?.postEvent)window.TelegramWebviewProxy.postEvent(eventType,'{}');
      else if(window.external?.notify)window.external.notify(data);
      else if(window.parent!==window)window.parent.postMessage(data,'https://web.telegram.org');
    } catch {}
  }
  signal('web_app_ready');
  signal('web_app_expand');
  const controller=new AbortController();
  async function post(url,body,headers={}) {
    const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},
      body:JSON.stringify(body),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
      redirect:'error',signal:controller.signal});
    if(!res.ok)throw new Error('Access denied');
    const data=await res.json();
    if(!data.ok)throw new Error('Card unavailable');
    return data;
  }
  function detail(name,value) {
    if(!value)return;
    const row=document.createElement('div');
    const dt=document.createElement('dt'),dd=document.createElement('dd');
    dt.textContent=name;dd.textContent=value;
    row.append(dt,dd);
    byId('details').append(row);
  }
  function render({id,created,lead:d,test}) {
    if(id!==leadId || !/^\+[1-9]\d{9,14}$/.test(d.phone))throw new Error('Invalid record');
    const when=new Date(created);
    const rub=n=>n.toLocaleString('ru-RU')+' ₽';
    const amount=n=>Number.isSafeInteger(n) && n>0;
    const pack=({classic:'Business Classic',light:'Business Light'})[d.package];
    fill('number','№ '+id);
    fill('title',d.purpose);
    byId('test').hidden=!test;
    byId('date').dateTime=created;
    fill('date',when.toLocaleString('ru-RU',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})+' МСК');
    fill('channel',({telegram:'Ответить в Telegram',max:'Ответить в MAX',call:'Клиент просит перезвонить'})[d.messenger]||'Телефон');
    fill('phone',d.phone.replace(/^\+7(\d{3})(\d{3})(\d\d)(\d\d)$/,'+7 $1 $2-$3-$4'));
    if(!test)byId('phone').href='tel:'+d.phone;
    byId('copy').onclick=async()=>{
      try {await navigator.clipboard.writeText(d.phone);fill('copied','Номер скопирован');}
      catch {
        const range=document.createRange();range.selectNodeContents(byId('phone'));
        const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
        fill('copied','Номер выделен. Нажмите «Копировать».');
      }
    };
    fill('summary',[String(d.area).replace('.',',')+' м²',pack].filter(Boolean).join(' · '));
    if(amount(d.total))fill('price','≈ '+rub(d.total));
    else if(!pack && amount(d.servicesTotal))fill('price',rub(d.servicesTotal));
    if(pack && !amount(d.total))fill('extras','Нужен индивидуальный расчёт');
    if(pack && amount(d.servicesTotal))detail('Подготовка',rub(d.servicesTotal)+' отдельно');
    detail('ЖК или район',d.residence);
    detail('Просмотр',[d.day,d.time?.toLowerCase()].filter(Boolean).join(', '));
    detail('Ключи',d.keys);
    detail('Комплект',d.own);
    detail('Состояние',d.condition);
    detail('Планировка',({keep:'Оставить существующую',new:'Разработать новую'})[d.layout]);
    detail('Интересует',d.interest);
    detail('Услуги',d.services?.join(', '));
    detail('Объявление',({bedroom:'Спальня',kitchen:'Кухня'})[d.creative]);
    byId('status').hidden=true;
    byId('card').hidden=false;
  }
  async function load() {
    if(!initData || !/^[A-F0-9]{12}$/.test(leadId)) {
      fill('status','Откройте заявку кнопкой в личном чате с @PortalKubrdom_bot.');
      return;
    }
    const timer=setTimeout(()=>controller.abort(),18000);
    try {
      const {ticket}=await post('/api/stupeni/card',{id:leadId,initData});
      if(!/^[a-f0-9]{64}$/.test(ticket))throw new Error('No grant');
      render(await post('https://remont-biznes-klass.ru/stupeni-api.php',{op:'card-'+leadId},{'X-Stupeni-Grant':ticket}));
    } catch {
      fill('status','Не удалось открыть заявку. Закройте окно и снова нажмите «Телефон и вся заявка» в личном чате с ботом.');
    } finally { clearTimeout(timer); }
  }
  window.addEventListener('pagehide',()=>{controller.abort();byId('card').replaceChildren();byId('card').hidden=true;});
  load();
})();
