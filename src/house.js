import './house.css';
('use strict');

const paths = {
  today:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  supply:
    '<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10M7.5 5l9 4"/>',
  works: '<path d="M4 20h16M6 17v-4m6 4V8m6 9V4"/>',
  dispatch: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-12 0v11m4-7h5m-5 3h5"/>',
  project: '<path d="M4 4h16v16H4zM4 12h7m0-8v5m0 5v6m4-8h5"/>',
  docs: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  journal: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pilot:
    '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4m.1 3h.01"/>',
  mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"/>',
  send: '<path d="M4 11l16-7-7 16-2-7zM11 13l9-9"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  truck:
    '<path d="M2 5h13v12H2zM15 9h4l3 4v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
};
const icon = (name) =>
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
  paths[name] +
  '</svg>';
let project;
let works = [];
let workById = new Map();
let originalItems = new Map();
const queryParams = new URLSearchParams(location.search);
const houseId = queryParams.get('id') || 'xmue8ejnib6pxo';
const endpoint = '/api/house/' + encodeURIComponent(houseId);
let version = '';
let reading = false;
let writing = false;
let epoch = 0;
let activeSession = '';
let uncertain = null;
const gate = document.getElementById('gate');
const workspace = document.getElementById('workspace');
const labels = {
  today: 'Сегодня',
  supply: 'Снабжение',
  works: 'Производство',
  assistant: 'Помощник',
  dispatch: 'Диспетчерская',
  project: 'Проект',
  docs: 'Договор',
  journal: 'Журнал',
};
const filters = {
  need: 'Купить',
  waiting: 'Ждёт приёмки',
  accepted: 'Принято',
  ordered: 'Заказано',
  all: 'Все позиции',
};
const actions = {
  buy: 'Отметить покупку',
  receive: 'Принять на объекте',
  order: 'Отметить заказ',
  work: 'Отметить выполнение',
  note: 'Записать в журнал',
};
const samples = [
  'Что ещё купить?',
  'Купил 20 листов ОСП',
  'Что ждёт приёмки?',
  'Разводка электрики готова',
];
const doc = document;
const main = doc.querySelector('main');
const dialog = doc.querySelector('dialog');
const toast = doc.getElementById('toast');
const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const round = (n) => Number(n.toFixed(3));
const money = (n) => nf.format(Math.round(n)) + ' ₽';
const qty = (n) => nf.format(n);
const fmtName = (name) => name.replace(/^Элетрический /, 'Электрический ');
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (match) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        match
      ],
  );
const normalize = (text) =>
  text
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^а-яa-z0-9]+/g, ' ')
    .trim();
const delta = (a, b) => Math.max(0, round(a - b));
let state = { works: {}, events: [], speak: false };
let screen = pageFromHash();
const initialFilter = queryParams.get('filter');
let listFilter = Object.hasOwn(filters, initialFilter) ? initialFilter : 'need';
let stageFilter = '';
let storeFilter = '';
let term = '';
let grouping = 'stage';
let maxRows = 28;
let openStages = new Set([0]);
let workFilter = '';
const initialStage = queryParams.get('stage') || '';
let workStage = /^\d+$/.test(initialStage) ? initialStage : '';
let selectedMaterial = '';
let dispatcher = {};
let reply = null;
let draft = '';
let voiceStatus = '';
let listening = false;
let recognition = null;
let toastTimer;
let returnFocus;
const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

function pageFromHash() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(labels, hash) ? hash : 'today';
}
function itemNow(item) {
  return item;
}
function remainingCost(item) {
  return item.price * delta(item.want, item.bought);
}
function summary() {
  const entries = project.items.map(itemNow);
  const left = entries.filter((item) => item.bought < item.want);
  return {
    left: left.length,
    cost: left.reduce((sum, item) => sum + remainingCost(item), 0),
    waiting: entries.filter((item) => item.bought > item.got).length,
    accepted: entries.filter((item) => item.got >= item.want).length,
    ordered: entries.filter((item) => item.ordered > 0).length,
    done: works.filter((work) => state.works[work.id]).length,
    total: entries.length,
  };
}
function viewPage(view) {
  screen = view;
  if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  main.focus({ preventScroll: true });
}
function goStock(filter, stage = '') {
  listFilter = filter;
  stageFilter = stage;
  storeFilter = term = selectedMaterial = '';
  maxRows = 28;
  viewPage('supply');
}
const navButton = (view, label, extraClass = '') =>
  '<button type="button" class="nav-item ' + extraClass + '" data-view="' +
  view +
  '"' +
  (screen === view ? ' aria-current="page"' : '') +
  '>' +
  icon(view === 'assistant' ? 'mic' : view) +
  escape(label || labels[view]) +
  '</button>';
const head = (title, detail, tools = '') =>
  '<header class="section-header"><div><h1>' +
  title +
  '</h1><p class="quiet">' +
  detail +
  '</p></div>' + tools + '</header>';
const button = (label, attrs, primary = false, extraClass = '') =>
  '<button type="button" class="button' +
  (primary ? ' primary' : '') +
  (extraClass ? ' ' + extraClass : '') +
  '" ' +
  attrs +
  '>' +
  label +
  '</button>';
const titleBlock = (title, sub, buttonHtml = '') =>
  '<div class="panel-header"><div><h2>' +
  title +
  '</h2>' +
  (sub ? '<p class="sub">' + sub + '</p>' : '') +
  '</div>' +
  buttonHtml +
  '</div>';

function render() {
  doc.querySelector('#rail-nav').innerHTML = [
    'today',
    'supply',
    'works',
    'assistant',
    'dispatch',
    'project',
    'docs',
    'journal',
  ]
    .map((view) => navButton(view))
    .join('');
  doc.querySelector('#mobile-nav').innerHTML =
    navButton('today') +
    navButton('supply') +
    navButton('assistant', 'Сказать', 'mobile-mic') +
    navButton('works', 'Работы') +
    navButton('dispatch', 'Сводка');
  main.innerHTML = {
    today: todayPage,
    supply: supplyPage,
    works: worksPage,
    assistant: assistantPage,
    dispatch: dispatchPage,
    project: projectPage,
    docs: docsPage,
    journal: journalPage,
  }[screen]();
  renderAssistants();
  if (screen === 'dispatch') loadDispatch();
}

function metric(label, value, detail, action, symbol) {
  return (
    '<button class="metric" type="button" ' +
    action +
    '><span class="metric-label">' +
    icon(symbol) +
    escape(label) +
    '</span><strong>' +
    escape(value) +
    '</strong><small>' +
    escape(detail) +
    '</small></button>'
  );
}
function largeNeeds(limit) {
  return project.items
    .map(itemNow)
    .filter((item) => item.bought < item.want)
    .sort((a, b) => remainingCost(b) - remainingCost(a))
    .slice(0, limit);
}
function shortDate(value) {
  const date = /^\d{4}-(\d{2})-(\d{2})$/.exec(value || '');
  return date ? date[2] + '.' + date[1] : '';
}
function scheduleLabel(schedule) {
  if (!schedule) return '';
  if (schedule.state === 'overdue') return 'Просрочен на ' + schedule.days + ' раб. дн.';
  if (schedule.state === 'notStarted') return 'Этап не начат';
  if (schedule.state === 'lateDone') return 'Завершён с опозданием';
  if (schedule.fact?.allDone) return 'Завершён';
  const due = shortDate(schedule.plan?.end || schedule.due);
  return due ? 'План до ' + due : 'Срок не задан';
}
function workspaceLinks() {
  return '<div class="workspace-links" aria-label="Документы и история объекта">' +
    button('Проект', 'data-view="project"') +
    button('Договор', 'data-view="docs"') +
    button('Журнал', 'data-view="journal"') + '</div>';
}
function todayTasks(s, nextStage) {
  const stage = project.stages[nextStage];
  const work = stage?.works.find((row) => !row.done);
  const row = (name, subtitle, action) =>
    '<div class="today-task"><div><strong>' + escape(name) + '</strong><p class="sub">' +
    escape(subtitle) + '</p></div>' + action + '</div>';
  const tasks = [
    work && row(work.name, stage.name + ' · ' + scheduleLabel(stage.schedule),
      button('К этапу', 'data-work-stage="' + nextStage + '"')),
    project.supplyVisible && s.waiting > 0 && row('Принять купленные материалы', 'Позиций ждёт приёмки · ' + s.waiting,
      button('К приёмке', 'data-stock="waiting"')),
    project.supplyVisible && s.left > 0 && row('Закупить оставшиеся материалы', 'Позиций к покупке · ' + s.left,
      button('К закупке', 'data-stock="need"')),
    project.related.issues > 0 && row('Разобрать открытые вопросы', 'Вопросов по объекту · ' + project.related.issues,
      button('К вопросам', 'data-view="dispatch"')),
  ].filter(Boolean).join('');
  return '<section class="panel today-panel">' + titleBlock('На сегодня', '') +
    (tasks || '<p class="empty">Пока нет открытых работ, закупок или вопросов по объекту.</p>') + '</section>';
}
function todayPage() {
  const s = summary();
  const top = largeNeeds(4);
  const nextStage = project.stages.findIndex((stage) => stage.works.some((work) => !work.done));
  return (
    '<section class="welcome"><div class="welcome-copy"><h1>' +
    escape(project.name) +
    '</h1><p>' + (nextStage >= 0 ? 'Следующий по порядку этап · ' + escape(project.stages[nextStage].name) : 'Рабочее место объекта') + '</p>' +
    (nextStage >= 0
      ? button('Открыть этап', 'data-work-stage="' + nextStage + '"')
      : button(icon('project') + ' План и 3D', 'data-view="project"')) +
    '</div><div class="welcome-picture"><span class="caption">Пример дома КубрДом</span></div></section>' +
    '<section class="metrics" aria-label="Сводка по объекту">' +
    metric(
      'Купить',
      project.supplyVisible ? s.left : '—',
      project.supplyVisible ? money(s.cost) + ' по смете' : 'Доступ ограничен',
      'data-stock="need"',
      'supply',
    ) +
    metric(
      'Ждёт приёмки',
      project.supplyVisible ? s.waiting : '—',
      'купленные позиции',
      'data-stock="waiting"',
      'truck',
    ) +
    metric(
      'Работы',
      s.done + ' / ' + works.length,
      'отмечено выполненными',
      'data-view="works"',
      'works',
    ) +
    '</section>' +
    '<div class="mobile-launch"><div><strong>Работайте голосом</strong><div class="sub">«Что ещё купить?»</div></div>' +
    button(icon('mic') + ' Сказать', 'data-assistant data-mic-start', true) +
    '</div>' +
    workspaceLinks() +
    '<div class="desk"><div>' + todayTasks(s, nextStage) + '<section class="panel">' +
    titleBlock(
      'Крупные закупки',
      'Самые дорогие позиции по смете',
      '<button type="button" class="text-button" data-stock="need">Всё снабжение</button>',
    ) +
    (top.length
      ? top.map((item) => stockRow(item, true)).join('')
      : '<p class="empty">' +
        (project.supplyVisible
          ? 'Все позиции закуплены.'
          : 'Доступ к закупкам ограничен.') +
        '</p>') +
    '</section><section class="panel overview-stages">' +
    titleBlock(
      'Этапы работ',
      'Выполненные работы по этапам',
      '<button class="text-button" type="button" data-view="works">По работам</button>',
    ) +
    project.stages
      .map(
        (stage) =>
          '<div class="stage-mini"><span>' +
          escape(stage.name) +
          '</span><span>' +
          stage.works.filter((w) => state.works[w.id]).length +
          ' из ' +
          stage.works.length +
          '</span></div>',
      )
      .join('') +
    '</section></div><div class="assist-host" id="inline-assistant"></div></div>'
  );
}
function displayName(item) {
  return fmtName(item.name);
}
function statusTag(item) {
  if (item.got >= item.want) return ['Принято', ''];
  if (item.got > 0) return ['Принято частично', 'wait'];
  if (item.bought >= item.want) return ['Ждёт приёмки', 'wait'];
  if (item.bought > 0) return ['Куплено частично', 'open'];
  if (item.ordered > 0) return ['Заказано', 'wait'];
  return ['Купить', 'open'];
}
function stockRow(item, compact) {
  const [status, style] = statusTag(item);
  const left = delta(item.want, item.bought);
  const purchased = delta(item.bought, item.got);
  const name = escape(displayName(item));
  const cost = left ? money(remainingCost(item)) : '';
  const location =
    project.stages[item.stage].name + (item.store ? ' · ' + item.store : '');
  const description = compact
    ? location
    : workById.get(item.work).name + (item.store ? ' · ' + item.store : '');
  const fullInfo =
    'Нужно ' +
    qty(item.want) +
    ' ' +
    item.unit +
    ' · куплено ' +
    qty(item.bought) +
    ' · принято ' +
    qty(item.got) +
    (item.ordered ? ' · заказано ' + qty(item.ordered) : '');
  const tools = compact
    ? ''
    : '<div class="stock-actions">' +
      (left && project.actions.buy
        ? button(
            'Куплено',
            'data-item="' + escape(item.id) + '" data-action="buy"',
          )
        : '') +
      (purchased && project.actions.receive
        ? button(
            'Принять',
            'data-item="' + escape(item.id) + '" data-action="receive"',
          )
        : '') +
      (left > item.ordered && project.actions.order
        ? button(
            'Заказано',
            'data-item="' + escape(item.id) + '" data-action="order"',
          )
        : '') +
      '</div>';
  return (
    '<article class="stock-line"><div>' +
    (compact ? '<strong>' + name + '</strong>' :
      '<button type="button" class="material-name" data-material="' + escape(item.id) +
      '" aria-controls="material-detail"' + (item.id === selectedMaterial ? ' aria-current="true"' : '') + '>' + name + '</button>') +
    '<div class="sub">' +
    escape(description) +
    '</div>' +
    (compact ? '' : '<div class="sub">' + escape(fullInfo) + '</div>') +
    '</div><div class="stock-side">' +
    (cost ? '<strong>' + cost + '</strong>' : '') +
    '<span class="tag ' +
    style +
    '">' +
    status +
    '</span></div>' +
    tools +
    '</article>'
  );
}
const option = (value, label, selected) =>
  '<option value="' +
  escape(value) +
  '"' +
  (selected ? ' selected' : '') +
  '>' +
  escape(label) +
  '</option>';
function supplyPage() {
  if (!project.supplyVisible)
    return head('Снабжение', 'Доступ к закупкам ограничен вашей ролью.');
  const s = summary();
  const counts = {
    need: s.left,
    waiting: s.waiting,
    accepted: s.accepted,
    ordered: s.ordered,
    all: s.total,
  };
  const cards = Object.entries(filters)
    .map(([key, label]) =>
      button(
        escape(label + ' ' + counts[key]),
        'data-filter="' + key + '" aria-pressed="' + (listFilter === key) + '"',
      ),
    )
    .join('');
  const stores = [
    ...new Set(project.items.map((item) => item.store).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, 'ru'));
  const controls =
    '<div class="toolbar"><input id="stock-search" type="search" class="field search" placeholder="Найти материал или работу" aria-label="Поиск по снабжению" value="' +
    escape(term) +
    '">' +
    '<select class="field" id="stage-filter" aria-label="Фильтр по этапу">' +
    option('', 'Любой этап', stageFilter === '') +
    project.stages
      .map((stage, i) => option(i, stage.name, stageFilter === String(i)))
      .join('') +
    '</select>' +
    '<select class="field" id="store-filter" aria-label="Фильтр по поставщику">' +
    option('', 'Любой поставщик', storeFilter === '') +
    stores.map((name) => option(name, name, storeFilter === name)).join('') +
    '</select>' +
    '<select class="field" id="grouping" aria-label="Группировать снабжение">' +
    option('stage', 'По этапам', grouping === 'stage') +
    option('store', 'По поставщикам', grouping === 'store') +
    '</select></div>';
  return (
    head(
      'Снабжение',
      'Остаток к покупке, закупленные позиции и приёмка на объекте.',
      button(icon('mic') + ' Помощник', 'data-assistant'),
    ) +
    '<div class="filters" aria-label="Статус снабжения">' +
    cards +
    '</div>' +
    controls +
    '<div id="stock-results">' +
    stockResults() +
    '</div>'
  );
}
function materialCard(item, expanded) {
  if (!item) return '';
  const [status, style] = statusTag(item);
  const entry = (label, value) => '<div><dt>' + label + '</dt><dd>' + escape(value) + '</dd></div>';
  const amount = (value) => qty(value) + ' ' + item.unit;
  return '<aside class="panel material-detail' + (expanded ? ' is-open' : '') +
    '" id="material-detail" tabindex="-1" aria-label="Карточка материала"><div class="material-detail-top"><h2>' +
    escape(displayName(item)) + '</h2>' +
    '<button class="icon-button mobile-only" type="button" data-detail-close aria-label="Закрыть карточку материала">' + icon('close') + '</button></div>' +
    '<span class="tag ' + style + '">' + status + '</span><dl>' +
    entry('Этап', project.stages[item.stage].name) +
    entry('Работа', workById.get(item.work).name) +
    entry('Поставщик', item.store || 'Не указан') +
    entry('Нужно', amount(item.want)) + entry('Куплено', amount(item.bought)) +
    entry('Принято', amount(item.got)) +
    (item.ordered ? entry('Заказано', amount(item.ordered)) : '') +
    (item.bought < item.want ? entry('Остаток по смете', money(remainingCost(item))) : '') +
    '</dl></aside>';
}
function stockResults() {
  const query = normalize(term);
  const rows = project.items.map(itemNow).filter((item) => {
    if (listFilter === 'need' && item.bought >= item.want) return false;
    if (listFilter === 'waiting' && item.got >= item.bought) return false;
    if (listFilter === 'accepted' && item.got < item.want) return false;
    if (listFilter === 'ordered' && !item.ordered) return false;
    if (stageFilter !== '' && String(item.stage) !== stageFilter) return false;
    if (storeFilter !== '' && item.store !== storeFilter) return false;
    return (
      !query ||
      normalize(
        item.name +
          ' ' +
          workById.get(item.work).name +
          ' ' +
          (item.store || ''),
      ).includes(query) ||
      matchesEntity(item, query.split(' '))
    );
  });
  const groups = new Map();
  rows.forEach((item) => {
    const key =
      grouping === 'store'
        ? item.store || 'Поставщик не указан'
        : project.stages[item.stage].name;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  let visible = 0;
  let body = '';
  for (const [group, items] of groups) {
    if (visible >= maxRows) break;
    const showing = items.slice(0, maxRows - visible);
    body +=
      '<div class="group-title">' +
      escape(group) +
      ' · ' +
      items.length +
      '</div>' +
      showing.map((i) => stockRow(i, false)).join('');
    visible += showing.length;
  }
  const empty =
    listFilter === 'accepted' && !term && stageFilter === '' && !storeFilter
      ? 'Пока нет позиций, полностью принятых на объекте.'
      : 'По этим фильтрам позиций нет.';
  const selected = rows.slice(0, maxRows).find((item) => item.id === selectedMaterial);
  return (
    '<p class="result-count" aria-live="polite">Показано ' +
    visible +
    ' из ' +
    rows.length +
    (listFilter === 'need' && rows.length
      ? ' · ' +
        money(rows.reduce((sum, item) => sum + remainingCost(item), 0)) +
        ' по строкам'
      : '') +
    '</p><div class="supply-workbench' + (rows.length ? ' with-detail' : '') + '"><section class="panel all-list">' +
    (body
      ? '<div class="stock-head" aria-hidden="true"><span>Позиция и количество</span><span>Смета и статус</span><span>Действия</span></div>' +
        body
      : '<div class="empty">' + empty + '</div>') +
    (visible < rows.length
      ? '<div class="pagination">' +
        button('Показать ещё', 'data-more') +
        '</div>'
      : '') +
    '</section>' + materialCard(selected || rows[0], !!selected) + '</div>'
  );
}
function worksPage() {
  const s = summary();
  const selected = workStage === '' ? undefined : project.stages[Number(workStage)];
  const stageList = project.stages.map((stage, index) => {
    const done = stage.works.filter((work) => work.done).length;
    return '<button type="button" class="stage-choice" data-work-stage="' + index +
      '" aria-pressed="' + (workStage === String(index)) + '"><strong>' + escape(stage.name) +
      '</strong><span class="sub">' + done + ' из ' + stage.works.length + ' · ' + escape(scheduleLabel(stage.schedule)) + '</span></button>';
  }).join('');
  return (
    head(
      'Производство',
      'Выполнено работ · ' + s.done + ' из ' + works.length,
      button(icon('mic') + ' Помощник', 'data-assistant'),
    ) +
    workspaceLinks() +
    '<nav class="stage-choices" aria-label="Выбрать этап">' +
    button('Все этапы', 'data-work-stage="" aria-pressed="' + (workStage === '') + '"') + stageList + '</nav>' +
    (selected ? '<section class="panel production-stage">' +
      '<div><h2>' + escape(selected.name) + '</h2><p class="sub">' + escape(scheduleLabel(selected.schedule)) + '</p></div>' +
      '<div class="production-stage-links">' +
      (project.supplyVisible ? button('Материалы этапа', 'data-stock="all" data-stock-stage="' + escape(workStage) + '"') : '') +
      button('Чертежи и модель объекта', 'data-view="project"') + '</div></section>' : '') +
    '<div class="toolbar"><input class="field search" id="work-search" type="search" placeholder="Найти работу" aria-label="Поиск по работам" value="' +
    escape(workFilter) +
    '"></div><div id="work-results">' +
    workResults() +
    '</div>'
  );
}
function workResults() {
  const query = normalize(workFilter);
  let sections = '';
  project.stages.forEach((stage, i) => {
    if (workStage !== '' && workStage !== String(i)) return;
    const active = stage.works.filter(
      (w) => !query || normalize(w.name).includes(query),
    );
    if (!active.length) return;
    const done = stage.works.filter((w) => state.works[w.id]).length;
    sections +=
      '<details class="panel stage" data-stage="' +
      i +
      '"' +
      (query || workStage !== '' || openStages.has(i) ? ' open' : '') +
      '><summary><h3>' +
      escape(stage.name) +
      '</h3><span class="stage-info"><span class="sub">' +
      done +
      ' из ' +
      stage.works.length +
      '</span>' +
      icon('chevron') +
      '</span></summary><div class="stage-progress" aria-hidden="true"><span style="width:' +
      (100 * done) / stage.works.length +
      '%"></span></div>' +
      active
        .map(
          (w) =>
            '<div class="work-line"><div><strong>' +
            escape(fmtName(w.name)) +
            '</strong><div class="sub">' +
            (w.count ? w.count + ' поз. снабжения · ' : '') +
            (w.cost != null
              ? money(w.cost) + ' по смете'
              : 'Сметная сумма не указана') +
            '</div></div>' +
            (state.works[w.id]
              ? '<span class="tag">Выполнено</span>'
              : !project.actions.work
                ? ''
                : button('Готово', 'data-work="' + escape(w.id) + '"')) +
            '</div>',
        )
        .join('') +
      '</details>';
  });
  return sections
    ? '<div class="stages">' + sections + '</div>'
    : '<div class="panel empty">Работы по этому запросу не найдены.</div>';
}
function portalLink(params, label) {
  const go = new URLSearchParams(params).toString();
  return (
    '<a class="button workspace-link" href="/admin?go=' +
    encodeURIComponent(go) +
    '">' +
    escape(label) +
    '</a>'
  );
}
function houseLink(id, page, label, filters = {}) {
  const params = new URLSearchParams({ id, ...filters });
  return '<a class="button workspace-link" href="/house?' + escape(params.toString()) +
    '#' + page + '">' + escape(label) + '</a>';
}
function assistantPage() {
  return head('Голос и поручения', escape(project.name)) +
    '<div class="assistant-page" id="inline-assistant"></div>';
}
function dispatchPage() {
  const heading = head('Диспетчерская', 'Открытые вопросы, сроки этапов и снабжение по доступным объектам.',
    button('Обновить', 'data-dispatch-refresh'));
  const data = dispatcher.data;
  if (!data) return heading + '<div class="panel empty" role="status">' +
    escape(dispatcher.error || 'Загружаем сводку…') + '</div>';
  const statuses = { new: 'Новый', work: 'В работе', hold: 'Нужно решение' };
  return heading + (dispatcher.error ? '<p class="sub dispatch-warning" role="status">' + escape(dispatcher.error) + '</p>' : '') +
    '<div class="dispatch-grid"><div class="dispatch-main">' +
    '<section class="panel">' + titleBlock('Открытые вопросы', 'Всего · ' + data.questions.length,
      portalLink({ tab: 'issues' }, 'Вопросы в портале')) +
    (data.questions.length ? data.questions.map((issue) =>
      '<article class="dispatch-row"><div><span class="tag ' + (issue.status === 'hold' ? 'open' : 'neutral') + '">' +
      (statuses[issue.status] || 'Открыт') + '</span><h3>' + escape(issue.text) + '</h3><p class="sub">' +
      escape(issue.object) + (issue.days ? ' · ' + issue.days + ' раб. дн.' : issue.at ? ' · ' + escape(shortDate(issue.at)) : '') +
      '</p></div>' + houseLink(issue.objId, 'today', 'К объекту') + '</article>').join('') :
      '<p class="empty">Открытых вопросов нет.</p>') + '</section>' +
    '<section class="panel">' + titleBlock('Сроки этапов', 'Просрочка, не начатые этапы и ближайшие сроки') +
    (data.deadlineAlerts.length ? data.deadlineAlerts.map((row) =>
      '<article class="dispatch-row"><div><span class="tag open">' + escape(scheduleLabel(row)) + '</span><h3>' +
      escape(row.name) + '</h3><p class="sub">' + escape(row.object) + '</p></div>' +
      houseLink(row.objId, 'works', 'К этапу', { stage: row.stage }) + '</article>').join('') :
      '<p class="empty">Этапов, требующих внимания по срокам, нет.</p>') + '</section></div>' +
    '<section class="panel dispatch-objects">' + titleBlock('Объекты', 'Работы, закупки и приёмка') +
    data.objects.map((obj) => '<article class="dispatch-object"><h3>' + escape(obj.name) + '</h3><p class="sub">Работы · ' +
      obj.done + ' из ' + obj.total + '</p><div class="workspace-links">' +
      (obj.supply ? houseLink(obj.id, 'supply', 'Купить · ' + obj.supply.need, { filter: 'need' }) +
        houseLink(obj.id, 'supply', 'Принять · ' + obj.supply.waiting, { filter: 'waiting' }) :
        houseLink(obj.id, 'works', 'К работам')) + '</div></article>').join('') + '</section></div>';
}
async function loadDispatch(force = false) {
  const board = dispatcher;
  if (board.loading || (!force && board.requestedVersion === version)) return;
  const session = token();
  board.loading = true;
  board.requestedVersion = version;
  try {
    const data = await requestHouse(session, {}, '/dispatch');
    if (board !== dispatcher || token() !== session) return;
    board.data = data.dispatch;
    board.error = '';
  } catch (error) {
    if (board !== dispatcher || token() !== session) return;
    if ([401, 403, 404].includes(error.status)) board.data = null;
    board.error = 'Не удалось обновить сводку. ' + error.message;
  } finally {
    board.loading = false;
    if (board === dispatcher && token() === session && screen === 'dispatch' && project) render();
  }
}
function fileLinks(files) {
  return files
    .map((f) => {
      let url;
      try {
        url = new URL(f.url, location.origin);
      } catch {
        return '';
      }
      if (!f.url || !['https:', 'http:'].includes(url.protocol)) return '';
      return (
        '<a class="button workspace-link" target="_blank" rel="noopener" href="' +
        escape(url.href) +
        '">' +
        escape(f.name) +
        '</a>'
      );
    })
    .join('');
}
function projectPage() {
  const r = project.related;
  const card = (title, body) =>
    '<article class="panel manual-card"><h2>' +
    escape(title) +
    '</h2>' +
    body +
    '</article>';
  return (
    head('Проект', escape(project.name)) +
    '<div class="project-grid">' +
    card(
      'Работы и смета',
      (r.template ? '<p>Шаблон: ' + escape(r.template) + '</p>' : '') +
        '<p>Работ — ' +
        works.length +
        '. Связано со справочником смет — ' +
        r.estimates +
        ', с каталогом товаров — ' +
        r.catalog +
        '.</p>' +
        portalLink({ obj: houseId }, 'Карточка объекта'),
    ) +
    card(
      'Чертежи и модель',
      r.projects
        .map(
          (p) => '<strong>' + escape(p.name) + '</strong>' + fileLinks(p.plans),
        )
        .join('') +
        fileLinks(r.plans) +
        (!r.projects.length && !r.plans.length
          ? '<p>У объекта пока нет привязанного проекта или плана.</p>'
          : '') +
        '<a class="button" href="https://doma-12m.pages.dev/#d12-1/3d" target="_blank" rel="noopener">Пример 3D дома 12-1</a>',
    ) +
    card(
      'Снабжение и склад',
      '<p>Партии по объекту — ' +
        r.batches +
        '. Подходящие остатки склада — ' +
        r.stock.length +
        '.</p>' +
        r.stock
          .map(
            (x) =>
              '<p class="sub">' +
              escape(x.name) +
              ' · ' +
              qty(x.qty) +
              ' ' +
              escape(x.unit) +
              '</p>',
          )
          .join('') +
        button('Открыть снабжение', 'data-stock="all"'),
    ) +
    card(
      'Договоры и CRM',
      r.clients.map((c) => portalLink({ client: c.id }, c.name)).join('') +
        button('Договоры объекта', 'data-view="docs"'),
    ) +
    card(
      'Журнал объекта',
      '<p>Открытых вопросов — ' +
        r.issues +
        '.</p>' +
        button('Открыть журнал', 'data-view="journal"') +
        portalLink({ obj: houseId }, 'Работы, часы и фотографии'),
    ) +
    (r.finance
      ? card(
          'Финансы',
          '<p>Операции по объекту — ' +
            r.transactions +
            '. Привязанные чеки — ' +
            r.receipts +
            '.</p>' +
            portalLink({ obj: houseId, view: 'money' }, 'Деньги объекта'),
        )
      : '') +
    '</div>'
  );
}
function docsPage() {
  const contracts = project.related.contracts;
  return (
    head('Договоры', escape(project.name)) +
    '<div class="project-grid">' +
    (contracts.length
      ? contracts
          .map(
            (c) =>
              '<article class="panel manual-card"><h2>' +
              escape(c.name) +
              '</h2>' +
              fileLinks(c.files) +
              portalLink({ contract: c.id }, 'Открыть карточку договора') +
              '</article>',
          )
          .join('')
      : '<p class="panel empty">Связанные договоры отсутствуют или недоступны вашей роли.</p>') +
    '</div>'
  );
}
function canUndo(entry) {
  return (
    entry.canUndo &&
    !entry.undone &&
    !state.events.some(
      (other) =>
        other.seq > entry.seq && other.key === entry.key && !other.undone,
    )
  );
}
function journalPage() {
  return (
    head('Журнал', 'Последние 100 отметок и заметок рабочего места.') +
    '<div class="panel">' +
    (state.events.length
      ? state.events
          .map(
            (entry) =>
              '<div class="journal-line"><div><strong>' +
              escape(entry.title) +
              '</strong><div class="sub">' +
              escape(
                new Date(entry.time).toLocaleString('ru-RU', {
                  timeZone: 'Europe/Moscow',
                }),
              ) +
              (entry.undone ? ' · отменено' : '') +
              '</div></div>' +
              (canUndo(entry)
                ? button('Отменить', 'data-undo="' + entry.seq + '"')
                : '') +
              '</div>',
          )
          .join('')
      : '<p class="empty">Записей пока нет. Можно сказать «Заметка: завтра проверить окно».</p>') +
    '</div>' +
    '<div class="journal-tools">' +
    button(icon('mic') + ' Добавить заметку', 'data-assistant') +
    '</div>'
  );
}
function stageOf(id) {
  return project.stages[workById.get(id).stage].name;
}
function assistantHTML() {
  return (
    '<section class="panel assist"><h2 class="assist-title">' +
    icon('mic') +
    ' Сказать порталу</h2><p class="sub">Спросите о закупке или продиктуйте, что сделали. Перед записью появится карточка изменения.</p>' +
    '<div class="speak">' +
    button(
      icon('mic') + (listening ? ' Остановить' : ' Начать говорить'),
      'data-record' + (listening ? ' aria-pressed="true"' : ''),
      true,
    ) +
    button(
      state.speak ? 'Звук вкл.' : 'Звук выкл.',
      'data-voice-output aria-pressed="' +
        state.speak +
        '" aria-label="Озвучивать ответы"',
    ) +
    '</div>' +
    '<label class="sr-only" for="' +
    (dialog.open ? 'dialog-command' : 'inline-command') +
    '">Команда или вопрос</label>' +
    '<form class="command-form"><input class="field command-input" ' +
    (dialog.open ? 'id="dialog-command"' : 'id="inline-command"') +
    ' name="command" placeholder="Или напишите команду" value="' +
    escape(draft) +
    '" autocomplete="off"><button class="icon-button" type="submit" aria-label="Разобрать команду">' +
    icon('send') +
    '</button></form>' +
    (voiceStatus
      ? '<p id="voice-notice" role="status">' + escape(voiceStatus) + '</p>'
      : '') +
    '<div class="samples" aria-label="Примеры команд">' +
    samples
      .map(
        (s, i) =>
          '<button type="button" class="sample" data-sample="' +
          i +
          '">' +
          escape(s) +
          '</button>',
      )
      .join('') +
    '</div>' +
    resultHTML() +
    '</section>'
  );
}
function commandHosts() {
  return [
    doc.getElementById('inline-assistant'),
    doc.getElementById('mobile-assistant'),
  ].filter(Boolean);
}
function renderAssistants() {
  for (const host of commandHosts()) {
    const active = host.id === 'inline-assistant' ? !dialog.open : dialog.open;
    host.innerHTML = active ? assistantHTML() : '';
    const record = host.querySelector('[data-record]');
    if (record && listening) record.classList.add('recording');
  }
  doc.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
}
function amountLimit(item, action) {
  if (action === 'receive') return delta(item.bought, item.got);
  if (action === 'order')
    return delta(delta(item.want, item.bought), item.ordered);
  return delta(item.want, item.bought);
}
function resultHTML() {
  if (!reply) return '';
  const content = (heading, body, tools = '') =>
    '<div class="command-result" aria-live="polite"><h3>' +
    escape(heading) +
    '</h3>' +
    body +
    tools +
    '</div>';
  if (reply.kind === 'info') {
    const tools = reply.view
      ? '<div class="result-actions">' +
        button('Открыть список', 'data-reply-go') +
        '</div>'
      : '';
    return content(reply.heading, '<p>' + escape(reply.text) + '</p>', tools);
  }
  if (reply.kind === 'choices') {
    return content(
      'Какую позицию отметить?',
      '<p>Найдено несколько совпадений. Выберите нужную строку.</p>' +
        reply.choices
          .map((entity) =>
            button(
              escape(
                entity.name +
                  ' · ' +
                  (entity.work
                    ? workById.get(entity.work).name
                    : stageOf(entity.id)),
              ),
              'data-choice="' + escape(entity.id) + '"',
              false,
              'choice',
            ),
          )
          .join('') +
        '<div class="result-actions">' +
        button('Сбросить', 'data-cancel') +
        '</div>',
    );
  }
  const entity =
    reply.action === 'work'
      ? workById.get(reply.id)
      : reply.action === 'note'
        ? null
        : itemNow(originalItems.get(reply.id));
  const title = entity
    ? entity.work
      ? displayName(entity)
      : fmtName(entity.name)
    : reply.note;
  let detail = entity?.work
    ? workById.get(entity.work).name
    : entity
      ? stageOf(entity.id)
      : 'Заметка появится в журнале объекта.';
  let amount = '';
  if (entity?.work) {
    const max = amountLimit(entity, reply.action);
    detail += ' · доступно ' + qty(max) + ' ' + entity.unit;
    amount =
      '<label class="amount">Количество <input id="confirm-amount" class="field" inputmode="decimal" aria-label="Количество" value="' +
      escape(reply.amount ?? '') +
      '"><output>' +
      escape(entity.unit) +
      '</output></label>';
  }
  return content(
    actions[reply.action],
    '<p><strong>' +
      escape(title) +
      '</strong></p><p class="sub">' +
      escape(detail) +
      '</p>' +
      amount +
      (reply.error
        ? '<p class="status-message" role="alert">' +
          escape(reply.error) +
          '</p>'
        : ''),
    '<div class="result-actions">' +
      button('Подтвердить', 'data-confirm', true) +
      button('Сбросить', 'data-cancel') +
      '</div>',
  );
}
function inform(heading, text, view) {
  reply = { kind: 'info', heading, text, view };
  speak(heading + '. ' + text);
}
function speak(text) {
  if (
    !state.speak ||
    !('speechSynthesis' in window) ||
    !('SpeechSynthesisUtterance' in window)
  )
    return;
  const message = new SpeechSynthesisUtterance(text);
  message.lang = 'ru-RU';
  speechSynthesis.cancel();
  speechSynthesis.speak(message);
}
function statusQuery(t) {
  const ask =
    /^(что|какие|какая|какой|сколько|покажи|открой|есть ли|скажи|список|где)( |$)/.test(
      t,
    );
  if (!ask) return false;
  if (!project.supplyVisible && /куп|прием|приня|материал|заказ/.test(t)) {
    inform('Доступ ограничен', 'Ваша роль не видит закупки объекта.');
    return true;
  }
  const specific = t.match(/^(?:что с|сколько) (.+)$/);
  if (specific) {
    const tokens = specific[1]
      .split(' ')
      .filter(
        (word) =>
          !/^(осталось|еще|купить|куплено|закупить|докупить|принять|принято|заказано|нужно|надо|есть|на|объекте)$/.test(
            word,
          ),
      );
    const found = tokens.length
      ? project.items.filter((item) => matchesEntity(item, tokens)).map(itemNow)
      : [];
    if (found.length === 1) {
      const item = found[0];
      const text =
        'Нужно ' +
        qty(item.want) +
        ' ' +
        item.unit +
        ', куплено ' +
        qty(item.bought) +
        ', принято ' +
        qty(item.got) +
        '. Осталось купить ' +
        qty(delta(item.want, item.bought)) +
        '.';
      inform(displayName(item), text, 'all');
      reply.query = item.name;
      return true;
    }
    if (found.length > 1) {
      inform(
        'Найдено несколько позиций',
        'По этому названию в смете ' +
          found.length +
          ' строк. В списке видны размеры, работы и остатки.',
        'all',
      );
      reply.query = tokens.join(' ');
      return true;
    }
  }
  const s = summary();
  if (/закуп|куп|прием|приня|материал|приех|заказ/.test(t)) {
    if (/ждет|ждут|приемк|не принят|еще не привез/.test(t)) {
      inform(
        'Ждёт приёмки',
        s.waiting + ' поз. куплены и ещё не полностью приняты на объекте.',
        'waiting',
      );
    } else if (/не куп|купить|докуп|к закуп|надо|нужно/.test(t)) {
      const largest = largeNeeds(3).map(displayName);
      inform(
        'К закупке',
        s.left +
          ' поз. на ' +
          money(s.cost) +
          ' по смете.' +
          (largest.length
            ? ' Крупнейшие позиции: ' + largest.join(', ') + '.'
            : ''),
        'need',
      );
    } else if (/заказали|заказано/.test(t)) {
      inform(
        'Заказано',
        s.ordered + ' поз. отмечены как заказанные в портале.',
        'ordered',
      );
    } else if (/куплено|закуплено|купили/.test(t)) {
      inform(
        'Уже купили',
        s.waiting +
          ' поз. ожидают приёмку, ' +
          s.accepted +
          ' принято полностью.',
        'waiting',
      );
    } else if (/приня|приех/.test(t)) {
      inform('На объекте', s.accepted + ' поз. приняты полностью.', 'accepted');
    } else {
      inform(
        'Снабжение',
        s.left +
          ' поз. осталось купить, ' +
          s.waiting +
          ' ожидают приёмку, ' +
          s.accepted +
          ' принято полностью.',
        'all',
      );
    }
    return true;
  }
  if (/работ|этап|готов/.test(t)) {
    inform(
      'Работы объекта',
      s.done + ' из ' + works.length + ' работ выполнено.',
      'works',
    );
    return true;
  }
  if (/договор|чертеж|модел|3d|3д|план/.test(t)) {
    inform(
      'Документы объекта',
      'Откройте соответствующий раздел объекта.',
      /договор/.test(t) ? 'docs' : 'project',
    );
    return true;
  }
  return false;
}
const numberWords = {
  ноль: 0,
  один: 1,
  одна: 1,
  одно: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  одиннадцать: 11,
  двенадцать: 12,
  тринадцать: 13,
  четырнадцать: 14,
  пятнадцать: 15,
  шестнадцать: 16,
  семнадцать: 17,
  восемнадцать: 18,
  девятнадцать: 19,
  двадцать: 20,
  тридцать: 30,
  сорок: 40,
  пятьдесят: 50,
  шестьдесят: 60,
  семьдесят: 70,
  восемьдесят: 80,
  девяносто: 90,
  сто: 100,
  двести: 200,
  триста: 300,
  четыреста: 400,
  пятьсот: 500,
};
const actionPattern =
  /(?:^| )(купил[аи]?|закупил[аи]?|куплен[оы]?|покупка|заказал[аи]?|заказан[оы]?|принял[аи]?|принято|привезли|привез[ла]?|доставили|выполнил[аи]?|закончил[аи]?|завершил[аи]?|готов[аоы]?|сделал[аи]?|закрыл[аи]?)(?= |$)/;
const unitPattern =
  /^(лист(?:а|ов|ок|ки)?|штук[аи]?|шт|метр(?:а|ов)?|м|упаков(?:ка|ок|ки)|короб(?:ка|ок|ки)|комплект(?:а|ов)?|единиц(?:а|ы)?)$/;
const fillerPattern =
  /^(в|на|по|из|для|у|с|и|к|это|объекте|объект|дом|охотхозяйство|отметь|пометь|запиши|что|пожалуйста|как|сегодня|вчера|уже|весь|всю|все|закупку)$/;
function parseTarget(text, match) {
  const verb = match[1];
  const after = text.slice(match.index + match[0].length).trim();
  const before = text.slice(0, match.index).trim();
  const raw = (before + ' ' + after).trim().split(/\s+/).filter(Boolean);
  let amount = null;
  let all = false;
  function numberAt(i) {
    const token = raw[i];
    if (/^\d+(?:[.,]\d+)?$/.test(token))
      return { amount: Number(token.replace(',', '.')), length: 1 };
    if (!Object.hasOwn(numberWords, token)) return null;
    let amount = numberWords[token];
    let length = 1;
    if (
      amount >= 100 &&
      amount % 100 === 0 &&
      Object.hasOwn(numberWords, raw[i + length]) &&
      numberWords[raw[i + length]] < 100
    ) {
      amount += numberWords[raw[i + length]];
      length++;
    }
    if (
      amount % 10 === 0 &&
      amount >= 20 &&
      Object.hasOwn(numberWords, raw[i + length]) &&
      numberWords[raw[i + length]] < 10
    ) {
      amount += numberWords[raw[i + length]];
      length++;
    }
    return { amount, length };
  }
  const action = /^(куп|закуп|покуп)/.test(verb)
    ? 'buy'
    : /^(заказ)/.test(verb)
      ? 'order'
      : /^(прин|прив|достав)/.test(verb)
        ? 'receive'
        : 'work';
  if (action !== 'work') {
    for (let i = 0; i < raw.length; i++) {
      if (/^(все|весь|всю|полностью)$/.test(raw[i])) all = true;
      const n = numberAt(i);
      if (!n) continue;
      const next = raw[i + n.length] || '';
      if (/^(мм|см|x|х|на)$/.test(next)) continue;
      const withUnit = unitPattern.test(next);
      const firstAfterAction =
        raw.slice(0, i).every((x) => fillerPattern.test(x)) &&
        i < raw.length - n.length;
      if (!withUnit && !firstAfterAction) continue;
      amount = n.amount;
      raw.splice(i, n.length + (withUnit ? 1 : 0));
      break;
    }
  }
  const tokens = raw.filter((x) => !fillerPattern.test(x) && x !== 'полностью');
  return { action, amount, all, tokens };
}
const stems = [
  [/^фанер(?:[уыае]|ой)$/, 'фанера'],
  [/^плитк[уаеи]$/, 'плитка'],
  [/^контейнер[ауеы]$/, 'контейнер'],
  [/^кабел[ьяеи]$/, 'кабель'],
  [/^электрик[ауеи]$/, 'электрика'],
  [/^разводк[ауеи]$/, 'разводка'],
  [/^двер[ьи]$/, 'дверь'],
  [/^двер[ея]й$/, 'дверь'],
  [/^окн[оауе]$/, 'окна'],
  [/^окон$/, 'окна'],
  [/^брус(?:ок|ка|ки)$/, 'брусок'],
  [/^утеплени[ея]$/, 'утепление'],
  [/^электрику$/, 'электрика'],
  [/^водонагревател[ьяи]$/, 'водонагреватель'],
];
function canon(words) {
  const wordlist = normalize(words).split(' ');
  if (
    wordlist.includes('о') &&
    wordlist.includes('эс') &&
    wordlist.includes('пэ')
  )
    return canon(words.replace(/о\s+эс\s+пэ/gi, 'осп'));
  return wordlist.filter(Boolean).map((word) => {
    if (word === 'osb') return 'осп';
    if (word === 'бойлер') return 'водонагреватель';
    return stems.find(([re]) => re.test(word))?.[1] || word;
  });
}
function matchesEntity(entity, tokens) {
  const text = canon(
    entity.name +
      ' ' +
      (entity.work ? displayName(entity) + ' ' + (entity.store || '') : ''),
  );
  const wanted = canon(tokens.join(' '));
  return wanted.every((token) =>
    text.some(
      (word) =>
        word === token ||
        (token.length >= 5 && !/^\d/.test(token) && word.startsWith(token)),
    ),
  );
}
function prepare(action, id, amount = null, all = false) {
  if (!project.actions[action])
    return inform(
      'Доступ ограничен',
      'Ваша роль может просматривать эту позицию.',
    );
  if (action === 'work') {
    if (state.works[id]) {
      inform('Уже выполнено', 'По этой работе уже есть отметка.', 'works');
      return;
    }
  } else {
    const item = itemNow(originalItems.get(id));
    const maximum = amountLimit(item, action);
    if (!maximum) {
      inform(
        'Обновление не требуется',
        action === 'receive'
          ? 'По этой позиции нет купленного количества, которое ещё можно принять.'
          : 'По этой позиции больше нет доступного количества.',
        action === 'receive' ? 'waiting' : 'all',
      );
      return;
    }
    if (all || (amount === null && maximum === 1)) amount = maximum;
  }
  reply = {
    kind: 'confirm',
    action,
    id,
    amount,
    expected: expectedValue(action, id),
  };
  speak(
    actions[action] +
      '. ' +
      (action === 'work'
        ? workById.get(id).name
        : displayName(originalItems.get(id))) +
      '. ' +
      (amount === null && action !== 'work'
        ? 'Укажите количество и подтвердите.'
        : 'Подтвердите изменение.'),
  );
}
function command(input) {
  draft = input.trim();
  const text = normalize(draft);
  if (!text || writing || !project) return;
  if (
    /^(да|подтверждаю|подтверди|подтвердить)( изменение| запись)?$/.test(
      text,
    ) &&
    reply?.kind === 'confirm'
  ) {
    confirm();
    return;
  }
  if (/^(сбросить|отмена|отмени|отменить|нет)$/.test(text)) {
    reply = null;
    draft = '';
    return;
  }
  if (/^(отмени|отменить) последн/.test(text)) {
    const last = state.events.find(canUndo);
    if (last) undo(last.seq);
    else
      inform(
        'Журнал пуст',
        'Здесь появятся изменения, которые можно отменить.',
        'journal',
      );
    return;
  }
  const note = draft.match(
    /^(?:сделай заметку|запиши заметку|заметка)[\s:—,-]+(.+)/i,
  );
  if (note) {
    if (!project.actions.note)
      return inform(
        'Доступ ограничен',
        'Для записи нужна роль сотрудника объекта.',
      );
    reply = {
      kind: 'confirm',
      action: 'note',
      note: note[1].trim().slice(0, 500),
    };
    speak('Заметка готова к записи. Подтвердите.');
    return;
  }
  if (statusQuery(text)) return;
  if (
    reply?.kind === 'confirm' &&
    reply.action !== 'work' &&
    reply.action !== 'note'
  ) {
    const value = draft.match(
      /^\s*(\d+(?:[.,]\d+)?)\s*(?:лист(?:а|ов)?|штук[аи]?|метр(?:а|ов)?|упаков(?:ок|ки))?\s*$/i,
    );
    if (
      value ||
      Object.hasOwn(numberWords, text) ||
      /^(все|весь|полностью)$/.test(text)
    ) {
      const item = itemNow(originalItems.get(reply.id));
      const amount = value
        ? Number(value[1].replace(',', '.'))
        : (numberWords[text] ?? amountLimit(item, reply.action));
      prepare(reply.action, reply.id, amount);
      return;
    }
  }
  let textWithDecimals = draft
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^а-яa-z0-9 .,]+/g, ' ')
    .replace(/(^|[^0-9])[.,]|[.,](?=[^0-9]|$)/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  textWithDecimals = textWithDecimals
    .replace(/\bOSB\b/gi, 'осп')
    .replace(/о эс пэ/g, 'осп');
  const match = actionPattern.exec(textWithDecimals);
  if (!match) {
    inform(
      'Что хотите сделать?',
      'Попробуйте «Что ещё купить?», «Купил 20 листов ОСП» или «Разводка электрики готова».',
    );
    return;
  }
  const parsed = parseTarget(textWithDecimals, match);
  const { action, amount, all, tokens } = parsed;
  if (!tokens.length) {
    inform(
      'Уточните название',
      action === 'work'
        ? 'Назовите работу целиком или её отличительную часть.'
        : 'Назовите материал, а при необходимости укажите размер или поставщика.',
    );
    return;
  }
  const options = (action === 'work' ? works : project.items).filter((e) =>
    matchesEntity(e, tokens),
  );
  if (!options.length) {
    inform(
      'Строка не найдена',
      'Сократите название или добавьте признак из списка объекта.',
      action === 'work' ? 'works' : 'all',
    );
    return;
  }
  if (options.length > 1) {
    reply = {
      kind: 'choices',
      action,
      amount,
      all,
      choices: options.slice(0, 12),
    };
    speak(
      'Нашлось несколько совпадений. Уточните название или выберите строку.',
    );
    return;
  }
  prepare(action, options[0].id, amount, all);
}
function expectedValue(action, id) {
  if (action === 'work') return !!state.works[id];
  const m = originalItems.get(id);
  return m ? [m.want, m.bought, m.got, m.ordered] : null;
}
function token() {
  return localStorage.getItem('admin_token') || '';
}
function clearScreen(message) {
  if (dialog.open) closeAssistant();
  project = null;
  works = [];
  workById.clear();
  originalItems.clear();
  state.works = {};
  state.events = [];
  dispatcher = {};
  selectedMaterial = '';
  reply = null;
  draft = '';
  uncertain = null;
  version = '';
  main.replaceChildren();
  toast.hidden = true;
  doc.querySelectorAll('.rail-context strong,.crumb strong').forEach((el) => {
    el.textContent = 'Объект';
  });
  workspace.hidden = true;
  gate.hidden = false;
  const go = new URLSearchParams({ house: houseId, houseView: screen });
  if (screen === 'supply') go.set('houseFilter', listFilter);
  if (screen === 'works' && workStage !== '') go.set('houseStage', workStage);
  doc.getElementById('gate-message').innerHTML =
    '<h2>Рабочее место объекта</h2><p>' +
    escape(message) +
    '</p>' +
    '<a class="button primary" href="/admin?go=' +
    encodeURIComponent(go.toString()) +
    '">Войти через портал</a> <button class="button" id="retry-house">Обновить</button>';
  doc.getElementById('retry-house').onclick = () => refresh(true);
}
async function requestHouse(session, options = {}, suffix = '') {
  const response = await fetch(endpoint + suffix, {
    ...options,
    cache: 'no-store',
    headers: { 'X-Admin-Token': session, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  const json = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(json.error || 'Ошибка связи с порталом'), {
      status: response.status,
    });
  return json;
}
function install(data) {
  version = data.version;
  project = data.project;
  if (workStage !== '' && !project.stages[Number(workStage)]) workStage = '';
  works = project.stages.flatMap((s, stage) =>
    s.works.map((w) => ({ ...w, stage })),
  );
  workById = new Map(works.map((w) => [w.id, w]));
  originalItems = new Map(project.items.map((m) => [m.id, m]));
  state.works = Object.fromEntries(works.map((w) => [w.id, w.done]));
  state.events = project.events;
  if (
    reply?.id &&
    !sameExpected(reply.expected, expectedValue(reply.action, reply.id))
  )
    reply = null;
  if (reply?.kind === 'choices') reply = null;
  workspace.hidden = false;
  gate.hidden = true;
  doc.querySelectorAll('.rail-context strong,.crumb strong').forEach((el) => {
    el.textContent = project.name;
  });
  doc.querySelector('.snapshot').textContent =
    'Обновлено ' +
    new Date().toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
  render();
}
function sameExpected(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
async function refresh(force = false) {
  if (writing || (reading && !force)) return;
  const session = token();
  if (session !== activeSession) {
    epoch++;
    clearScreen('Вход в портал');
    activeSession = session;
  }
  if (!session) {
    clearScreen('Для работы войдите как сотрудник КубрДом.');
    return;
  }
  const generation = ++epoch;
  reading = true;
  try {
    const suffix =
      version && !force ? '?version=' + encodeURIComponent(version) : '';
    const data = await requestHouse(session, {}, suffix);
    if (generation !== epoch || token() !== session) return;
    if (!data.unchanged) install(data);
    else doc.querySelector('.snapshot').textContent = 'Синхронизировано';
  } catch (e) {
    if (generation !== epoch) return;
    if (e.status === 401 && token() === session)
      localStorage.removeItem('admin_token');
    if (!project || [401, 403, 404].includes(e.status))
      clearScreen(e.status === 401 ? 'Требуется вход сотрудника.' : e.message);
    else doc.querySelector('.snapshot').textContent = 'Нет связи · повторяем';
  } finally {
    if (generation === epoch) reading = false;
  }
}
async function submitCommand(command) {
  if (writing || !project) return;
  const session = token();
  if (!session || activeSession !== session) {
    clearScreen('Войдите в портал заново.');
    return;
  }
  // При потере ответа повторяем ту же операцию с тем же идентификатором.
  const signature = JSON.stringify(command);
  const requestId =
    uncertain?.signature === signature
      ? uncertain.requestId
      : crypto.randomUUID();
  uncertain = { signature, requestId };
  writing = true;
  reading = false;
  const generation = ++epoch;
  doc.querySelector('.snapshot').textContent = 'Сохраняю…';
  try {
    const saved = await requestHouse(session, {
      method: 'POST',
      body: JSON.stringify({ ...command, requestId }),
    });
    if (token() !== session || epoch !== generation) return;
    uncertain = null;
    reply = null;
    draft = '';
    inform('Записано в портале', saved.title, 'journal');
    const data = await requestHouse(session);
    if (token() !== session || epoch !== generation) return;
    install(data);
    showToast(saved.title);
  } catch (e) {
    if (epoch !== generation) return;
    if ([401, 403, 404].includes(e.status)) {
      if (e.status === 401 && token() === session)
        localStorage.removeItem('admin_token');
      clearScreen(e.message);
      return;
    }
    if (e.status && e.status < 500) {
      uncertain = null;
      inform('Проверьте команду', e.message);
    } else if (uncertain) {
      // Оставляем карточку для повторного подтверждения с тем же requestId.
      if (reply?.kind === 'confirm')
        reply.error = 'Нет ответа портала. Повторите подтверждение.';
      showToast('Проверяем результат. Повторное подтверждение безопасно.');
    }
    doc.querySelector('.snapshot').textContent = 'Обновляем данные…';
    renderAssistants();
  } finally {
    writing = false;
    if (uncertain === null || token() !== session || epoch !== generation)
      void refresh();
  }
}
function confirm() {
  if (reply?.kind !== 'confirm' || writing) return;
  const { action, id, note, expected } = reply;
  if (action === 'note') return submitCommand({ action, note });
  if (action === 'work') return submitCommand({ action, id, expected });
  const amount = Number(String(reply.amount ?? '').replace(',', '.'));
  const max = amountLimit(originalItems.get(id), action);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > max ||
    round(amount) !== amount
  ) {
    reply.error =
      'Укажите количество больше нуля и до ' + qty(max) + ' включительно.';
    return;
  }
  return submitCommand({ action, id, amount, expected });
}
function undo(seq) {
  const entry = state.events.find((e) => e.seq === Number(seq));
  if (entry && canUndo(entry))
    void submitCommand({ action: 'undo', seq: entry.seq });
}
function showToast(message, seq) {
  clearTimeout(toastTimer);
  toast.innerHTML =
    '<span>' +
    escape(message) +
    '</span>' +
    (seq
      ? '<button type="button" data-undo="' + seq + '">Отменить</button>'
      : '');
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 8500);
}
function openAssistant({ record = false, focus = false } = {}) {
  if (!dialog.open) {
    returnFocus = doc.activeElement;
    dialog.showModal();
  }
  renderAssistants();
  if (record) startVoice();
  else if (focus) dialog.querySelector('.command-input')?.focus();
}
function closeAssistant() {
  if (recognition) recognition.abort();
  dialog.close();
}
function startVoice() {
  if (listening) {
    recognition?.stop();
    return;
  }
  if (!SpeechRecognition) {
    voiceStatus =
      'Браузер не поддерживает распознавание. Напишите команду или используйте диктовку клавиатуры.';
    renderAssistants();
    (dialog.open ? dialog : main).querySelector('.command-input')?.focus();
    return;
  }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  const session = new SpeechRecognition();
  recognition = session;
  session.lang = 'ru-RU';
  session.interimResults = false;
  session.maxAlternatives = 1;
  session.onstart = () => {
    listening = true;
    voiceStatus = 'Слушаю. Скажите одну команду или вопрос.';
    renderAssistants();
  };
  session.onresult = (event) => {
    const words = event.results[0][0].transcript;
    voiceStatus = 'Распознано «' + words + '»';
    command(words);
    renderAssistants();
  };
  session.onerror = (event) => {
    if (event.error === 'aborted') return;
    const errors = {
      'not-allowed':
        'Микрофон недоступен. Разрешите доступ браузеру или введите команду.',
      'audio-capture': 'Браузер не нашёл микрофон. Введите команду текстом.',
      network: 'Служба распознавания недоступна. Можно ввести команду текстом.',
      'no-speech': 'Речь не распознана. Нажмите «Начать говорить» и повторите.',
    };
    voiceStatus =
      errors[event.error] ||
      'Распознавание недоступно. Попробуйте текстовый ввод.';
    renderAssistants();
  };
  session.onend = () => {
    if (recognition !== session) return;
    listening = false;
    recognition = null;
    if (voiceStatus.startsWith('Слушаю')) voiceStatus = 'Запись остановлена.';
    renderAssistants();
  };
  try {
    session.start();
  } catch {
    recognition = null;
    voiceStatus =
      'Не удалось запустить микрофон. Можно ввести команду текстом.';
    renderAssistants();
  }
}
function refreshStock() {
  const host = doc.getElementById('stock-results');
  if (host) host.innerHTML = stockResults();
}
doc.addEventListener('click', (event) => {
  const target = event.target.closest('button');
  if (!target || writing) return;
  const d = target.dataset;
  if (d.view) viewPage(d.view);
  else if (d.stock) goStock(d.stock, d.stockStage);
  else if (d.workStage !== undefined) {
    const onWorks = screen === 'works';
    workStage = d.workStage;
    workFilter = '';
    if (onWorks) {
      render();
      main.querySelector('.stage-choices [aria-pressed="true"]')?.focus();
    } else viewPage('works');
  } else if (d.material) {
    selectedMaterial = d.material;
    refreshStock();
    const details = doc.getElementById('material-detail');
    details?.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 1080px)').matches) details?.scrollIntoView({ block: 'nearest' });
  } else if (d.detailClose !== undefined) {
    const id = selectedMaterial;
    selectedMaterial = '';
    refreshStock();
    Array.from(main.querySelectorAll('[data-material]')).find((row) => row.dataset.material === id)?.focus();
  } else if (d.dispatchRefresh !== undefined) loadDispatch(true);
  else if (d.filter) {
    listFilter = d.filter;
    selectedMaterial = '';
    maxRows = 28;
    render();
    doc.querySelector('[data-filter="' + d.filter + '"]')?.focus();
  } else if (d.more !== undefined) {
    maxRows += 28;
    refreshStock();
  } else if (d.assistant !== undefined)
    openAssistant({
      record: d.micStart !== undefined,
      focus: d.micStart === undefined,
    });
  else if (d.close !== undefined) closeAssistant();
  else if (d.record !== undefined) startVoice();
  else if (d.voiceOutput !== undefined) {
    state.speak = !state.speak;

    if (!state.speak && 'speechSynthesis' in window) speechSynthesis.cancel();
    else speak('Озвучивание включено.');
    renderAssistants();
  } else if (d.sample !== undefined) {
    command(samples[Number(d.sample)]);
    renderAssistants();
  } else if (d.cancel !== undefined) {
    reply = null;
    draft = '';
    renderAssistants();
  } else if (d.confirm !== undefined) {
    confirm();
    renderAssistants();
  } else if (d.choice) {
    prepare(reply.action, d.choice, reply.amount, reply.all);
    renderAssistants();
  } else if (d.item) {
    prepare(d.action, d.item, null, true);
    openAssistant();
  } else if (d.work) {
    prepare('work', d.work);
    openAssistant();
  } else if (d.replyGo !== undefined) {
    const { view, query } = reply;
    if (dialog.open) closeAssistant();
    if (Object.hasOwn(filters, view)) {
      goStock(view);
      if (query) {
        term = query;
        doc.getElementById('stock-search').value = query;
        refreshStock();
      }
    } else if (Object.hasOwn(labels, view)) viewPage(view);
  } else if (d.undo) undo(d.undo);
});
doc.addEventListener('submit', (event) => {
  if (!event.target.matches('.command-form')) return;
  event.preventDefault();
  command(event.target.elements.command.value);
  renderAssistants();
});
doc.addEventListener('input', (event) => {
  const target = event.target;
  if (target.matches('.command-input')) draft = target.value;
  else if (target.id === 'confirm-amount' && reply?.kind === 'confirm')
    reply.amount = target.value;
  else if (target.id === 'stock-search') {
    term = target.value;
    selectedMaterial = '';
    maxRows = 28;
    refreshStock();
  } else if (target.id === 'work-search') {
    workFilter = target.value;
    doc.getElementById('work-results').innerHTML = workResults();
  }
});
doc.addEventListener('change', (event) => {
  const target = event.target;
  if (target.id === 'stage-filter') stageFilter = target.value;
  else if (target.id === 'store-filter') storeFilter = target.value;
  else if (target.id === 'grouping') grouping = target.value;
  else return;
  selectedMaterial = '';
  maxRows = 28;
  refreshStock();
});
doc.addEventListener(
  'toggle',
  (event) => {
    if (!event.target.matches('details[data-stage]') || workFilter) return;
    const index = Number(event.target.dataset.stage);
    if (event.target.open) openStages.add(index);
    else openStages.delete(index);
  },
  true,
);
dialog.addEventListener('close', () => {
  if (recognition) recognition.abort();
  renderAssistants();
  if (returnFocus?.isConnected) returnFocus.focus();
});
window.addEventListener('hashchange', () => {
  screen = pageFromHash();
  if (project) render();
});
refresh();
setInterval(() => {
  if (!document.hidden) refresh();
}, 15000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
window.addEventListener('storage', (e) => {
  if (e.key === 'admin_token' || e.key === null) {
    epoch++;
    reading = false;
    activeSession = '';
    clearScreen('Учётная запись изменилась');
    refresh();
  }
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) refresh();
});
