import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteDB } from './harness/sqlite-db.js';

const person = { id: 'a', roles: ['admin'], pin: '172830' };
const o = {
  id: 'h',
  name: 'Тестовый дом',
  stages: [
    {
      id: 's',
      n: 'Монтаж',
      planEnd: '2000-01-01',
      works: [
        {
          id: 'w',
          n: 'Пол',
          mats: [
            { id: 'm', n: 'ОСП', qty: 30, cost: 710, mode: 'sheet', pid: 'p' },
            { id: 'legacy', n: 'Крепёж', qty: 10, cost: 3 },
            { id: 'lab', own: true, n: 'Монтаж', qty: 1, cost: 1000 },
          ],
        },
      ],
    },
  ],
};
const s = sqliteDB({
  objects: [o, { id: 'other', name: 'Другой объект', stages: [] }],
  users: [
    person,
    {
      id: 'f',
      roles: ['worker'],
      objs: ['h'],
      phone: '79991112233',
      pin: '123456',
    },
  ],
  purchased: { legacy: true },
  expProducts: [{ id: 'p', name: 'ОСП' }],
  contractDocs: [
    {
      id: 'c',
      objId: 'h',
      name: 'Договор',
      crmClientId: 'client',
      files: [{ id: 'f1', name: 'Скан', data: '/api/file/scan' }],
    },
  ],
  crmClients: [{ id: 'client', name: 'Клиент' }],
  issues: [
    { id: 'personal', objId: 'h', text: 'Вопрос для сотрудника', toUid: 'f', by: 'a', status: 'new' },
    { id: 'admin-only', objId: 'h', text: 'Вопрос администратору', to: 'admin', by: 'a', status: 'hold' },
    { id: 'closed', objId: 'h', text: 'Решённый вопрос', by: 'f', status: 'done' },
    { id: 'other-question', objId: 'other', text: 'Вопрос другого объекта', toUid: 'f', by: 'a', status: 'new' },
  ],
});
const tasks = [];
const env = { DB: s.db, ADMIN_TOKEN: 'test-only' };
const context = {
  waitUntil(job) {
    tasks.push(job);
  },
};
async function call(path, command, token = env.ADMIN_TOKEN) {
  const res = await worker.fetch(
    new Request('https://test.invalid/api/' + path, {
      method: command ? 'POST' : 'GET',
      headers: { 'X-Admin-Token': token, 'Content-Type': 'application/json' },
      body: command ? JSON.stringify(command) : undefined,
    }),
    env,
    context,
  );
  return { status: res.status, ...(await res.json()) };
}
const read = () => call('house/h');
const post = (action, body = {}, token) =>
  call('house/h', { action, requestId: crypto.randomUUID(), ...body }, token);
try {
  assert.equal((await call('house/h', null, '')).status, 401);
  assert.equal((await call('house/h/dispatch', null, '')).status, 401);
  assert.equal((await call('house/h/dispatch', { action: 'work' })).status, 405);
  const board = await call('house/h/dispatch');
  assert.equal(board.status, 200);
  assert.deepEqual(board.dispatch.objects[0].supply, { need: 1, waiting: 1 });
  assert.equal(board.dispatch.deadlineAlerts[0].state, 'overdue');
  assert.deepEqual(board.dispatch.questions.map((row) => row.id), ['personal', 'admin-only', 'other-question']);
  let r = await read();
  assert.equal(r.status, 200);
  assert.equal(r.project.stages[0].schedule.state, 'overdue');
  assert.equal(r.project.related.issues, 2);
  assert.deepEqual(
    r.project.items.map((m) => [m.id, m.want, m.bought]),
    [
      ['m', 30, 0],
      ['legacy', 10, 10],
    ],
  );
  assert.equal(r.project.related.contracts[0].files[0].url, '/api/file/scan');
  assert.equal(r.project.related.catalog, 1);
  assert.ok((await call('house/h?version=' + r.version)).unchanged);
  const oldVersion = r.version;
  const buy = {
    action: 'buy',
    id: 'm',
    amount: 20,
    expected: [30, 0, 0, 0],
    requestId: crypto.randomUUID(),
  };
  assert.equal((await call('house/h', buy)).status, 200);
  assert.equal((await call('house/h', buy)).status, 200);
  assert.equal(s.get('purchases').data.length, 1);
  assert.equal(
    (await post('buy', { id: 'm', amount: 20, expected: buy.expected })).status,
    409,
  );
  assert.equal(
    (await post('receive', { id: 'm', amount: 21, expected: [30, 20, 0, 0] }))
      .status,
    400,
  );
  assert.equal(
    (await post('receive', { id: 'm', amount: 9, expected: [30, 20, 0, 0] }))
      .status,
    200,
  );
  assert.equal(s.get('purchases').data[0].items[0].gotQty, 9);
  r = await read();
  assert.notEqual(r.version, oldVersion);
  const original = r.project.events.find((e) => e.title.startsWith('Куплено'));
  assert.equal((await post('undo', { seq: original.seq })).status, 409);
  assert.equal(
    (await post('undo', { seq: r.project.events[0].seq })).status,
    200,
  );
  assert.equal((await post('undo', { seq: original.seq })).status, 200);
  assert.equal(s.get('purchases').data.length, 0);
  assert.equal(
    (
      await post('receive', {
        id: 'legacy',
        amount: 3,
        expected: [10, 10, 0, 0],
      })
    ).status,
    200,
  );
  assert.equal(s.get('purchases').data[0].items[0].qty, 10);
  assert.equal(
    (await post('order', { id: 'm', amount: 25, expected: [30, 0, 0, 0] }))
      .status,
    200,
  );
  assert.equal(
    (await post('buy', { id: 'm', amount: 30, expected: [30, 0, 0, 25] }))
      .status,
    200,
  );
  assert.ok(s.get('purchased').data.m);
  assert.equal(
    (await post('receive', { id: 'm', amount: 30, expected: [30, 30, 0, 0] }))
      .status,
    200,
  );
  assert.ok(s.get('arrived').data.m);
  assert.equal((await post('work', { id: 'w', expected: false })).status, 200);
  assert.ok(s.get('objects').data[0].stages[0].works[0].done);
  assert.equal((await post('note', { note: 'Проверить окно' })).status, 200);
  const login = await call(
    'login',
    { phone: '79991112233', pin: '123456' },
    '',
  );
  assert.ok(login.token);
  assert.equal((await call('house/other', null, login.token)).status, 404);
  assert.equal((await call('house/other/dispatch', null, login.token)).status, 404);
  const staffBoard = await call('house/h/dispatch', null, login.token);
  assert.deepEqual(staffBoard.dispatch.objects.map((obj) => obj.id), ['h']);
  assert.deepEqual(staffBoard.dispatch.questions.map((issue) => issue.id), ['personal']);
  assert.equal(
    (await post('buy', { id: 'm', amount: 1 }, login.token)).status,
    403,
  );
  const field = await call('house/h', null, login.token);
  assert.equal(field.project.related.issues, 1);
  assert.equal(field.project.related.contracts[0].files.length, 0);
  assert.equal(
    (await post('undo', { seq: original.seq }, login.token)).status,
    403,
  );
  s.set(
    'objects',
    [
      { ...o, name: 'Новое имя' },
      { id: 'other', stages: [] },
    ],
    Date.now() + 1,
  );
  assert.equal((await read()).project.name, 'Новое имя');
  console.log(
    '✓ Рабочее место: общая база, роли, партии, подтверждения, повтор, отмена и чтение внешних правок',
  );
} finally {
  await Promise.all(tasks);
  s.close();
}
