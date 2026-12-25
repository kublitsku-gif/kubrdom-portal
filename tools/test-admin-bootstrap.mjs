import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';

const bootstrap = await fs.readFile(new URL('../public/admin-bootstrap.js', import.meta.url), 'utf8');
const bundle = Buffer.from('window.kubrdomLoaded = true;\n');
const sha256 = createHash('sha256').update(bundle).digest('hex');
const packed = gzipSync(bundle);
const pieces = [packed.subarray(0, 12), packed.subarray(12)];

async function simulate(serve, hostname = '', path = '/admin.js') {
  const message = { setAttribute() {} };
  const calls = [];
  const scripts = [];
  let contents;
  let finished;
  const boot = new Promise(resolve => { finished = resolve; });
  const document = {
    currentScript: { dataset: { bundle: path, parts: String(pieces.length), sha256 } },
    getElementById: () => ({ firstElementChild: message }),
    createElement: () => ({}),
    head: {
      appendChild(script) {
        scripts.push(script.src);
        fetch(script.src).then(response => response.text()).then(text => {
          contents = text;
          script.onload();
          finished();
        }, script.onerror);
      },
    },
  };
  const context = {
    window: { crypto: webcrypto }, document, crypto: webcrypto, AbortController, Blob,
    DecompressionStream, Response, URL, setTimeout, clearTimeout,
    fetch(url) { calls.push(url); return Promise.resolve(serve(url)); },
    location: { hostname, reload() {} },
  };
  vm.runInNewContext(bootstrap, context);
  let deadline;
  try {
    await Promise.race([boot, new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error(message.textContent || 'No script loaded')), 2000); })]);
  } finally {
    clearTimeout(deadline);
  }
  assert.equal(scripts.length, 1);
  assert.equal(contents, bundle.toString());
  return calls;
}

assert.deepEqual(await simulate(() => new Response(bundle)), ['/admin.js']);

let firstPartRequests = 0;
const recovered = await simulate(url => {
  if (url === '/admin.js') return new Response(bundle.subarray(0, 5));
  if (url.split('?')[0].endsWith('/0.bin')) {
    if (++firstPartRequests === 1) return new Response(null, { status: 502 });
    return new Response(pieces[0]);
  }
  assert.ok(url.endsWith('/1.bin'));
  return new Response(pieces[1]);
});
assert.equal(firstPartRequests, 2);
assert.ok(recovered.every(url => url === '/admin.js' || url.startsWith('/admin-parts/' + sha256.slice(0, 16) + '/')));
console.log('Admin boot verifies the complete bundle and retries a failed recovery part');

const attempts = await simulate(url => {
  if (url === '/admin.js') throw new Error('Disconnected');
  if (url.endsWith('/1.bin')) return new Response(pieces[1]);
  if (url.endsWith('/0.bin?retry=2')) return new Response(pieces[0]);
  return new Response(null, { status: 200 });
});
assert.equal(attempts.filter(url => url.includes('/1.bin')).length, 1);
assert.ok(attempts.at(-1).endsWith('/0.bin?retry=2'));

const path = '/admin.' + sha256.slice(0, 16) + '.js';
const mirror = 'https://kubrdom-portal.pages.dev' + path;
for (const valid of [true, false]) {
  const calls = await simulate(url => {
    if (url === path) return new Response(null, { status: 503 });
    if (url === mirror) return new Response(valid ? bundle : 'truncated');
    return new Response(pieces[url.endsWith('/0.bin') ? 0 : 1]);
  }, 'portal.kubrdom.ru', path);
  assert.deepEqual(calls.slice(0, 2), [path, mirror]);
  assert.equal(calls.length, valid ? 2 : 4);
}
