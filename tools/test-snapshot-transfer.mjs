import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fetchStateSnapshot, snapshotPartResponse } from '../src/snapshot-transfer.js';

const data = { success: true, items: [{ work_id: 'objects', data: randomBytes(24000).toString('base64') }] };
const updated = { ...data, writable: ['objects'] };
const origin = 'https://portal.test/admin';
const url = '/api/state/admin_panel';
const headers = { 'X-Admin-Token': 'test' };
const originalFetch = globalThis.fetch;
globalThis.location = new URL(origin);

try {
  globalThis.fetch = async () => Response.json(data);
  assert.deepEqual(await fetchStateSnapshot(url, headers), { status: 200, data });

  let startRequests = 0;
  let lostPart = false;
  globalThis.fetch = async (input, init) => {
    assert.deepEqual(init.headers, headers);
    const query = new URL(input, origin).searchParams;
    const part = query.get('snapshotPart');
    if (part === null) return new Response('{"success":true,"items":[');
    if (part === '0') startRequests++;
    if (startRequests > 1 && part === '1' && !lostPart) {
      lostPart = true;
      throw new TypeError('Connection closed');
    }
    return snapshotPartResponse(startRequests === 1 && part === '0' ? data : updated, query, {});
  };
  assert.deepEqual(await fetchStateSnapshot(url, headers), { status: 200, data: updated });
  assert.equal(startRequests, 2, 'snapshot changed during transfer, so the entire read restarted');
  assert.equal(lostPart, true, 'a failed segment was retried');
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.location;
}
console.log('Snapshot transfer recovers a truncated body and never mixes revisions');
