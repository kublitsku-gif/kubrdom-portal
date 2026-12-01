// Проверка после выкладки: сравнивает рабочее место с панелью. Только GET.
import assert from 'node:assert/strict';
import { buyMats, needStatus } from '../src/supply.js';
const origin = 'https://portal.kubrdom.ru';
const token = process.env.ADMIN_TOKEN;
if (!token) throw new Error('Missing portal deployment credential');
async function get(path) {
  const r = await fetch(origin + path, {
    headers: { 'X-Admin-Token': token },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error('Portal verification HTTP ' + r.status);
  return r.json();
}
async function check() {
  const snapshot = await get('/api/state/admin_panel');
  const db = Object.fromEntries(
    snapshot.items.map((row) => [row.work_id, row.data]),
  );
  const house =
    db.objects.find((o) => o.id === 'xmue8ejnib6pxo') || db.objects[0];
  if (!house) {
    console.log('Portal has no houses to verify');
    return;
  }
  const path = '/api/house/' + encodeURIComponent(house.id);
  const { project, version } = await get(path);
  const works = house.stages.flatMap((s) => s.works || []);
  const mats = works.flatMap(buyMats);
  const index = new Map(project.items.map((m) => [m.id, m]));
  if (
    project.id !== house.id ||
    project.stages.flatMap((s) => s.works).length !== works.length ||
    index.size !== mats.length
  )
    throw new Error('Portal object projection differs');
  for (const m of mats) {
    const row = index.get(m.id),
      status = needStatus(m.id, m, db.purchases, db.purchased, db.arrived);
    if (
      !row ||
      row.want !== status.want ||
      row.got !== status.got ||
      row.bought !== Math.max(status.bought, status.got)
    )
      throw new Error('Procurement rows differ');
  }
  assert.equal(
    project.related.contracts.length,
    db.contractDocs.filter((c) => c.objId === house.id).length,
    'Contract linkage differs',
  );
  assert.equal(
    (await get(path + '?version=' + encodeURIComponent(version))).unchanged,
    true,
    'Version changed during verification',
  );
  console.log(
    'Authenticated house read verified against portal. Works ' +
      works.length +
      ', procurement rows ' +
      mats.length +
      ', contracts ' +
      project.related.contracts.length +
      '.',
  );
}
for (let attempt = 1; ; attempt++) {
  try {
    await check();
    break;
  } catch (e) {
    if (attempt >= 4) throw e;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
