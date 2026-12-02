// Карточка объекта для рабочего места. В браузер попадают только связанные записи.
import { buyMats, needStatus, factPrice } from './supply.js';
import { accessFor, permissionsFor } from './access.js';
import { credentialVersion } from './credentials.js';
import { validateStateItems } from './state-schema.js';
import { commitState } from './state-store.js';
import { recordSnapshotDiff } from './audit.js';
import { bizDaysBetween, stageSchedule, STAGE_SEVERITY } from './stages.js';

const keys = [
  'objects',
  'purchases',
  'purchased',
  'arrived',
  'users',
  'rolePermissions',
  'contractDocs',
  'expProducts',
  'stock',
  'projects',
  'specSheets',
  'specSheets2',
  'templates',
  'estimates',
  'crmClients',
  'finTxns',
  'receipts',
  'issues',
  'dbPlans',
];
const dispatchKeys = ['objects', 'purchases', 'purchased', 'arrived', 'users', 'rolePermissions', 'contractDocs', 'issues'];
const store = 'admin_panel';
const number = (v) => Number(v) || 0;
const rounded = (n) => Number(n.toFixed(3));
const units = {
  piece: 'шт.',
  mp: 'м',
  m2: 'м²',
  m3: 'м³',
  sheet: 'лист.',
  pack: 'уп.',
  kg: 'кг',
  l: 'л',
};
const names = {
  buy: 'Куплено',
  receive: 'Принято на объекте',
  order: 'Заказано',
  work: 'Выполнено',
  note: 'Заметка',
};
const result = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const stamp = (rows, day) =>
  [day, ...keys.map((k) => rows.find((r) => r.work_id === k)?.updated_at || 0)].join('.');
const journalDDL =
  'CREATE TABLE IF NOT EXISTS house_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT UNIQUE NOT NULL, object_id TEXT NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL, command TEXT NOT NULL, title TEXT NOT NULL, changes TEXT NOT NULL, reversed INTEGER UNIQUE)';

function allowed(auth, policy) {
  const role = auth.user?.roles || [];
  const supply = policy.write('purchased') && policy.write('purchases');
  return {
    buy: supply,
    order: supply,
    receive: policy.write('arrived') && policy.write('purchases'),
    work:
      auth.adm ||
      role.some((r) => ['worker', 'brigadier', 'prod_head'].includes(r)),
    note: policy.write('objects'),
  };
}
function materialStatus(m, db, purchases = db.purchases) {
  const status = needStatus(m.id, m, purchases, db.purchased, db.arrived);
  // Старые отметки приёмки иногда существуют без флага закупки.
  status.bought = Math.max(status.bought, status.got);
  return status;
}
function ordered(m, status) {
  if (!m.ordAt) return 0;
  const left = Math.max(0, status.want - status.bought);
  return m.orderedQty == null
    ? left
    : Math.min(left, Math.max(0, number(m.orderedQty)));
}
const destinations = new Set(['supply', 'client_mgr', 'brigadier', 'prod_head', 'financier', 'admin']);
const destinationByKind = new Map([['supply', 'supply'], ['change', 'client_mgr'], ['question', 'brigadier'], ['money', 'financier'], ['matchg', 'financier']]);

function openQuestions(db, policy, auth) {
  const roles = auth.user?.roles || [];
  const supervisor = auth.adm || roles.some((role) => role === 'financier' || role === 'prod_head');
  return policy.project('issues', db.issues || []).filter((issue) => {
    if (['done', 'rejected', 'closed'].includes(issue.status)) return false;
    if (supervisor || issue.by === auth.uid) return true;
    if (issue.toUid) return issue.toUid === auth.uid;
    const role = destinations.has(issue.to) ? issue.to : destinationByKind.get(issue.kind) || 'admin';
    return roles.includes(role);
  });
}

function dispatchBoard(db, policy, auth, day) {
  const objects = policy.project('objects', db.objects || []);
  const byId = new Map(objects.map((obj) => [obj.id, obj]));
  const purchaseItems = new Map();
  const supplyVisible = policy.read('purchases');
  if (supplyVisible) {
    for (const batch of db.purchases || []) {
      for (const item of batch.items || []) {
        if (!purchaseItems.has(item.needId)) purchaseItems.set(item.needId, [{ items: [] }]);
        purchaseItems.get(item.needId)[0].items.push(item);
      }
    }
  }
  const deadlineAlerts = [];
  const projectRows = objects.map((obj) => {
    let need = 0, waiting = 0, done = 0, total = 0;
    (obj.stages || []).forEach((stage, index) => {
      const schedule = stageSchedule(stage, day);
      done += schedule.fact.done;
      total += schedule.fact.total;
      if (STAGE_SEVERITY[schedule.state] >= 2 && schedule.fact.total) {
        deadlineAlerts.push({ objId: obj.id, object: obj.name, stage: index, name: stage.n || 'Этап', state: schedule.state, days: schedule.days, due: schedule.plan.end });
      }
      if (!supplyVisible) return;
      for (const work of stage.works || []) {
        for (const mat of buyMats(work)) {
          const current = materialStatus(mat, db, purchaseItems.get(mat.id) || []);
          if (current.bought < current.want) need++;
          if (current.bought > current.got) waiting++;
        }
      }
    });
    return { id: obj.id, name: obj.name, done, total, supply: supplyVisible ? { need, waiting } : null };
  });
  const questions = openQuestions(db, policy, auth)
    .filter((issue) => byId.has(issue.objId))
    .map((issue) => ({
      id: issue.id, objId: issue.objId, object: byId.get(issue.objId).name,
      text: String(issue.text || 'Вопрос по объекту'), status: issue.status,
      at: String(issue.at || '').slice(0, 10),
    }))
    .map((issue) => ({ ...issue, days: bizDaysBetween(issue.at, day) }))
    .sort((a, b) => b.days - a.days || a.at.localeCompare(b.at));
  deadlineAlerts.sort((a, b) => STAGE_SEVERITY[b.state] - STAGE_SEVERITY[a.state] || b.days - a.days || a.due.localeCompare(b.due));
  return { objects: projectRows, questions, deadlineAlerts };
}

function references(state, o, policy, auth) {
  const visible = (k) => policy.project(k, state[k] || []);
  const contracts = visible('contractDocs').filter((c) => c.objId === o.id);
  const cids = new Set(contracts.map((c) => c.id));
  const sources = ['projects', 'specSheets2', 'specSheets']
    .flatMap((k) => visible(k))
    .filter(
      (p) => p.objId === o.id || p.id === o.specId || cids.has(p.contractId),
    );
  const products = new Set(),
    estimates = new Set();
  for (const s of o.stages || [])
    for (const w of s.works || []) {
      if (w.estId) estimates.add(w.estId);
      for (const m of w.mats || []) if (m.pid) products.add(m.pid);
    }
  const clientIds = new Set(
    contracts.map((c) => c.crmClientId).filter(Boolean),
  );
  const clients = visible('crmClients').filter((c) => clientIds.has(c.id));
  const planIds = new Set(
    [...clients, ...contracts].flatMap((c) => c.planIds || []),
  );
  const file = (f) => ({ name: f.name || 'Файл', url: f.data || f.url || '' });
  return {
    finance: policy.read('finTxns'),
    plans: visible('dbPlans')
      .filter((p) => planIds.has(p.id))
      .map((p) => ({ name: p.name, url: p.img }))
      .concat(
        contracts.flatMap((c) =>
          (c.files || []).filter((f) => f.kind === 'plan').map(file),
        ),
      ),
    contracts: contracts.map((c) => ({
      id: c.id,
      name: c.name || 'Договор',
      status: c.status,
      files: (c.files || []).map(file),
    })),
    projects: sources.map((p) => ({
      id: p.id,
      name: p.name || p.n || 'Проект',
      plans: (p.plans?.length ? p.plans : p.plan ? [p.plan] : []).map(file),
    })),
    template:
      visible('templates').find((t) => t.id === o.templateId)?.name || '',
    catalog: visible('expProducts').filter((p) => products.has(p.id)).length,
    estimates: visible('estimates').filter((e) => estimates.has(e.id)).length,
    clients: clients.map((c) => ({ id: c.id, name: c.name || 'Клиент' })),
    stock: visible('stock')
      .filter((s) => s.srcObjId === o.id || (s.pid && products.has(s.pid)))
      .map((s) => ({ name: s.n, qty: s.qty, unit: units[s.mode] || 'ед.' })),
    transactions: visible('finTxns').filter(
      (t) => t.objId === o.id || cids.has(t.contractId),
    ).length,
    receipts: visible('receipts').filter(
      (r) => r.objId === o.id || cids.has(r.contractId),
    ).length,
    issues: openQuestions(state, policy, auth).filter((i) => i.objId === o.id).length,
    batches: visible('purchases').filter((p) => p.objId === o.id).length,
  };
}
function projectHouse(db, o, policy, auth, events, day) {
  const supplyVisible = policy.read('purchases');
  const catalog = new Map(
    policy.project('expProducts', db.expProducts || []).map((p) => [p.id, p]),
  );
  const items = [];
  const stages = (o.stages || []).map((s, stage) => ({
    name: s.n || 'Этап',
    schedule: stageSchedule(s, day),
    works: (s.works || []).map((w) => {
      const mats = supplyVisible ? buyMats(w) : [];
      for (const m of mats) {
        const status = materialStatus(m, db);
        const product = catalog.get(m.pid);
        items.push({
          id: m.id,
          name: m.n || product?.name || 'Материал',
          work: w.id,
          stage,
          want: status.want,
          bought: status.bought,
          got: status.got,
          ordered: ordered(m, status),
          unit: m.unit || units[m.mode || product?.mode] || 'ед.',
          price: number(m.cost),
          store: m.store || product?.store || '',
        });
      }
      return {
        id: w.id,
        name: w.n || 'Работа',
        done: !!w.done,
        cost: w.cost,
        count: mats.length,
      };
    }),
  }));
  return {
    id: o.id,
    name: o.name,
    stages,
    items,
    supplyVisible,
    actions: allowed(auth, policy),
    related: references(db, o, policy, auth),
    events,
  };
}

function entityContext(db, o, id) {
  for (const stage of o.stages || [])
    for (const work of stage.works || []) {
      if (work.id === id) return { work };
      const material = buyMats(work).find((m) => m.id === id);
      if (material) return { work, material };
    }
  fail('Позиция больше не входит в объект', 409);
}
// Записываем только затронутые поля. Эти же изменения позволяют отменить ровно одну операцию.
function applyCommand(db, o, cmd, auth) {
  if (cmd.action === 'note') {
    if (
      typeof cmd.note !== 'string' ||
      !cmd.note.trim() ||
      cmd.note.length > 500
    )
      fail('Введите заметку до 500 символов');
    return { title: 'Заметка · ' + cmd.note.trim(), changes: [] };
  }
  const { work, material: m } = entityContext(db, o, cmd.id);
  const changes = [];
  function set(section, entity, fields, locator = {}) {
    const before = {},
      after = {};
    for (const [key, value] of Object.entries(fields)) {
      if (Object.hasOwn(entity, key)) before[key] = entity[key];
      after[key] = value;
      if (value === null) delete entity[key];
      else entity[key] = value;
    }
    if (!same(before, after))
      changes.push({ section, ...locator, before, after });
  }
  const iso = new Date().toISOString();
  const day = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  if (cmd.action === 'work') {
    if (m || work.done || cmd.expected !== false)
      fail('Статус работы изменился', 409);
    if (
      !auth.adm &&
      !auth.user?.roles?.includes('financier') &&
      !work.timeLogs?.length
    )
      fail('Сначала отметьте часы по работе в портале');
    set(
      'objects',
      work,
      { done: true, doneBy: auth.uid, doneAt: iso },
      { work: work.id },
    );
    return { title: 'Выполнено · ' + work.n, changes };
  }
  if (!m) fail('Выберите материал');
  const status = materialStatus(m, db);
  const ord = ordered(m, status);
  if (!same(cmd.expected, [status.want, status.bought, status.got, ord]))
    fail('Количество изменилось. Обновите команду', 409);
  const amount = cmd.amount;
  const left = rounded(status.want - status.bought);
  const max =
    cmd.action === 'buy'
      ? left
      : cmd.action === 'order'
        ? rounded(left - ord)
        : rounded(status.bought - status.got);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    rounded(amount) !== amount ||
    amount > max
  )
    fail('Проверьте количество. Доступно ' + Math.max(0, max));
  const locator = { material: m.id };
  function batch(qty, gotQty) {
    const p = {
      id: 'house_' + cmd.requestId,
      date: day,
      store: m.store || '',
      objId: o.id,
      by: auth.uid,
      items: [
        {
          id: 'item_' + cmd.requestId,
          needId: m.id,
          name: m.n,
          price: factPrice(m) ?? number(m.cost),
          qty,
          gotQty,
          gotAt: gotQty ? iso : null,
          gotBy: gotQty ? auth.uid : '',
        },
      ],
    };
    db.purchases.push(p);
    changes.push({ section: 'purchases', batch: p.id, added: p });
  }
  if (cmd.action === 'order')
    set(
      'objects',
      m,
      { ordAt: m.ordAt || day, orderedQty: rounded(ord + amount) },
      locator,
    );
  if (cmd.action === 'buy') {
    batch(amount, 0);
    if (amount === left) set('purchased', db.purchased, { [m.id]: true });
    if (ord || m.ordAt) {
      const next = Math.max(0, rounded(ord - amount));
      set(
        'objects',
        m,
        { orderedQty: next || null, ordAt: next ? m.ordAt : null },
        locator,
      );
    }
  }
  if (cmd.action === 'receive') {
    if (status.legacy) batch(status.bought, rounded(status.got + amount));
    else {
      let remaining = amount;
      for (const p of db.purchases.filter((p) => p.objId === o.id))
        for (const it of p.items || []) {
          if (!remaining || it.needId !== m.id) continue;
          const take = Math.min(
            remaining,
            Math.max(0, rounded(it.qty - number(it.gotQty))),
          );
          if (take)
            set(
              'purchases',
              it,
              {
                gotQty: rounded(number(it.gotQty) + take),
                gotAt: iso,
                gotBy: auth.uid,
              },
              { batch: p.id, item: it.id },
            );
          remaining = rounded(remaining - take);
        }
      if (remaining) fail('Партия приёмки изменилась', 409);
    }
    if (rounded(status.got + amount) >= status.want)
      set('arrived', db.arrived, { [m.id]: true });
  }
  return {
    title:
      names[cmd.action] +
      ' · ' +
      m.n +
      ' · ' +
      amount +
      ' ' +
      (m.unit || units[m.mode] || 'ед.'),
    changes,
  };
}

function revert(db, o, changes) {
  for (const ch of [...changes].reverse()) {
    let target = db[ch.section];
    if (ch.material || ch.work) {
      const ctx = entityContext(db, o, ch.material || ch.work);
      target = ch.material ? ctx.material : ctx.work;
    } else if (ch.batch) {
      const batch = db.purchases.find(
        (p) => p.id === ch.batch && p.objId === o.id,
      );
      if (!batch) fail('Партия уже изменилась', 409);
      if (ch.added) {
        if (!same(batch, ch.added))
          fail('Партия уже изменена или проведена по кассе', 409);
        db.purchases = db.purchases.filter((p) => p.id !== batch.id);
        continue;
      }
      target = batch.items?.find((i) => i.id === ch.item);
    }
    if (
      !target ||
      !Object.keys(ch.after).every((k) => same(target[k] ?? null, ch.after[k]))
    )
      fail('Запись уже изменена в портале', 409);
    for (const key of Object.keys(ch.after)) {
      if (Object.hasOwn(ch.before, key)) target[key] = ch.before[key];
      else delete target[key];
    }
  }
}

export async function houseWorkspace(env, request, auth, objId, ctx, dispatch = false) {
  try {
    if (auth.client) fail('Требуется вход сотрудника', 403);
    if (dispatch && request.method !== 'GET') fail('Метод недоступен', 405);
    const sql = (q, ...params) => env.DB.prepare(q).bind(...params);
    const sectionKeys = dispatch ? dispatchKeys : keys;
    const filter = ' FROM work_states WHERE storage_key=? AND work_id IN (' + sectionKeys.map(() => '?').join(',') + ')';
    const getRows = async (cols) =>
      (await sql('SELECT ' + cols + filter, store, ...sectionKeys).all()).results;
    const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
    const knownVersion = new URL(request.url).searchParams.get('version');
    if (
      !dispatch &&
      request.method === 'GET' &&
      knownVersion &&
      knownVersion === stamp(await getRows('work_id,updated_at'), day)
    )
      return result({ unchanged: true });
    const rows = await getRows('work_id,updated_at,data');
    const data = Object.fromEntries(
      rows.map((r) => [r.work_id, JSON.parse(r.data)]),
    );
    if (auth.kind === 'user') {
      const u = data.users?.find((u) => u.id === auth.uid);
      if (
        !u ||
        u.disabled ||
        credentialVersion(u) !== credentialVersion(auth.user)
      )
        fail('Войдите снова', 401);
      auth = {
        ...auth,
        user: u,
        adm: u.roles.includes('admin'),
        permissions: permissionsFor(u, data.rolePermissions),
      };
    }
    const policy = accessFor(auth, data);
    const o = (data.objects || []).find(
      (o) => o.id === objId && policy.ids.has(o.id),
    );
    if (!o) fail('Объект недоступен для этой учётной записи', 404);
    if (dispatch) return result({ dispatch: dispatchBoard(data, policy, auth, day) });
    await env.DB.prepare(journalDDL).run();

    if (request.method === 'GET') {
      const events = (
        await sql(
          'SELECT e.seq,e.actor,e.at,e.title,e.command, EXISTS(SELECT 1 FROM house_events u WHERE u.reversed=e.seq) undone FROM house_events e WHERE e.object_id=? AND e.reversed IS NULL ORDER BY e.seq DESC LIMIT 100',
          objId,
        ).all()
      ).results;
      const actions = allowed(auth, policy);
      const visibleEvents = events.filter(
        (e) =>
          policy.read('purchases') ||
          ['note', 'work'].includes(JSON.parse(e.command).action),
      );
      return result({
        version: stamp(rows, day),
        project: projectHouse(
          data,
          o,
          policy,
          auth,
          visibleEvents.map((e) => {
            const cmd = JSON.parse(e.command);
            return {
              seq: e.seq,
              key: cmd.id || e.seq,
              title: e.title,
              time: e.at,
              undone: !!e.undone,
              canUndo:
                !!actions[cmd.action] && (auth.adm || auth.uid === e.actor),
            };
          }),
          day,
        ),
      });
    }
    if (request.method !== 'POST') fail('Метод недоступен', 405);
    if (Number(request.headers.get('content-length')) > 8192)
      fail('Слишком длинная команда', 413);
    const raw = await request.text();
    if (raw.length > 8192) fail('Слишком длинная команда', 413);
    let cmd;
    try {
      cmd = JSON.parse(raw);
    } catch {
      fail('Неверная команда');
    }
    if (
      !cmd ||
      typeof cmd.requestId !== 'string' ||
      !/^[a-z0-9-]{16,64}$/i.test(cmd.requestId)
    )
      fail('Нужен идентификатор команды');
    const replay = async () => {
      const row = await sql(
        'SELECT actor,object_id,command,title FROM house_events WHERE request_id=?',
        cmd.requestId,
      ).first();
      if (!row) return null;
      if (
        row.object_id !== objId ||
        row.actor !== auth.uid ||
        !same(JSON.parse(row.command), cmd)
      )
        fail('Идентификатор команды уже использован', 409);
      return result({ success: true, title: row.title });
    };
    const previous = await replay();
    if (previous) return previous;
    const actions = allowed(auth, policy);
    for (const key of ['purchased', 'arrived']) data[key] ||= {};
    data.purchases ||= [];
    let update;
    if (cmd.action === 'undo') {
      const row = await sql(
        'SELECT * FROM house_events WHERE seq=? AND object_id=? AND reversed IS NULL',
        cmd.seq,
        objId,
      ).first();
      if (!row) fail('Запись не найдена', 404);
      const old = JSON.parse(row.command);
      if (!actions[old.action] || (!auth.adm && auth.uid !== row.actor))
        fail('Нет права отменять эту отметку', 403);
      if (
        await sql(
          'SELECT seq FROM house_events WHERE reversed=?',
          row.seq,
        ).first()
      )
        fail('Отметка уже отменена', 409);
      if (
        old.id &&
        (await sql(
          "SELECT seq FROM house_events e WHERE object_id=? AND seq>? AND reversed IS NULL AND json_extract(command,'$.id')=? AND NOT EXISTS(SELECT 1 FROM house_events r WHERE r.reversed=e.seq) LIMIT 1",
          objId,
          row.seq,
          old.id,
        ).first())
      )
        fail('Сначала отмените более позднюю отметку по этой строке', 409);
      const changes = JSON.parse(row.changes);
      revert(data, o, changes);
      update = { title: 'Отменено · ' + row.title, changes };
    } else {
      if (!Object.hasOwn(names, cmd.action) || !actions[cmd.action])
        fail('Нет права на это действие', 403);
      update = applyCommand(data, o, cmd, auth);
    }
    // Любая запись, включая заметку, двигает версию объекта для обычного опроса панели.
    o.workspaceActivityAt = new Date().toISOString();
    const touched = [
      ...new Set(['objects', ...update.changes.map((c) => c.section)]),
    ];
    const items = touched.map((work_id) => ({ work_id, data: data[work_id] }));
    const error = validateStateItems(items);
    if (error) fail(error);
    const versions = Object.fromEntries(
      rows.map((r) => [r.work_id, r.updated_at]),
    );
    const bases = Object.fromEntries(
      [
        'objects',
        'purchases',
        'purchased',
        'arrived',
        'users',
        'contractDocs',
        'rolePermissions',
      ].map((k) => [k, versions[k] || 0]),
    );
    const record = sql(
      'INSERT INTO house_events(request_id,object_id,actor,at,command,title,changes,reversed) VALUES (?,?,?,?,?,?,?,?)',
      cmd.requestId,
      objId,
      auth.uid,
      o.workspaceActivityAt,
      JSON.stringify(cmd),
      update.title,
      JSON.stringify(cmd.action === 'undo' ? [] : update.changes),
      cmd.action === 'undo' ? cmd.seq : null,
    );
    const saved = await commitState(env, store, items, bases, [record]);
    if (!saved.ok) {
      const retry = await replay();
      if (retry) return retry;
      fail('Данные изменились. Обновите команду', 409);
    }
    const audit = recordSnapshotDiff(
      env,
      auth,
      new Map(rows.map((r) => [r.work_id, r.data])),
      items,
    ).catch((e) => console.error('house audit', e.message));
    if (ctx?.waitUntil) ctx.waitUntil(audit);
    else await audit;
    return result({ success: true, title: update.title });
  } catch (e) {
    if (!e.status) console.error('house workspace', e.message);
    return result(
      {
        error: e.status
          ? e.message
          : 'Не удалось загрузить или сохранить данные объекта',
      },
      e.status || 500,
    );
  }
}
