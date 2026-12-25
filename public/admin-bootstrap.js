(function () {
  'use strict';

  const entry = document.currentScript.dataset;
  const app = document.getElementById('app');
  if (!entry.bundle || !app) return;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  async function download(url, timeout) {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, timeout);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: 'force-cache', credentials: 'same-origin', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      // fetch завершается по заголовкам. Таймер нужен до окончания тела ответа.
      return await response.arrayBuffer();
    } finally {
      clearTimeout(timer);
    }
  }

  async function verify(bytes) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(hash, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
    if (hex !== entry.sha256) throw new Error('Invalid admin bundle checksum');
    return bytes;
  }

  async function downloadParts() {
    const parts = new Array(Number(entry.parts));
    const pending = Array.from(parts.keys());
    let loaded = 0;
    const message = app.firstElementChild;
    // Retry missing pieces in a new round so one stalled connection cannot
    // discard the rest of the download. Reduce concurrency on slow links.
    for (const [attempt, timeout] of [4500, 9000, 15000].entries()) {
      const queue = pending.splice(0);
      async function run() {
        while (queue.length) {
          const part = queue.shift();
          const url = '/admin-parts/' + entry.sha256.slice(0, 16) + '/' + part + '.bin';
          try {
            const bytes = await download(url + (attempt ? '?retry=' + attempt : ''), timeout);
            if (!bytes.byteLength) throw new Error('Empty part');
            parts[part] = bytes;
            message.textContent = 'Загрузка портала… ' + Math.round(++loaded * 100 / parts.length) + '%';
          } catch (error) {
            pending.push(part);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min([6, 3, 2][attempt], queue.length) }, run));
      if (!pending.length) break;
      message.textContent = 'Повторная загрузка… Осталось частей: ' + pending.length;
    }
    if (pending.length) throw new Error('Incomplete download');
    const unpacked = new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'));
    return verify(await new Response(unpacked).arrayBuffer());
  }

  function showError() {
    const message = app.firstElementChild;
    message.textContent = 'Не удалось загрузить портал. Нажмите, чтобы повторить.';
    message.setAttribute('role', 'button');
    message.tabIndex = 0;
    message.onclick = function () { location.reload(); };
    message.onkeydown = function (event) {
      if (event.key === 'Enter' || event.key === ' ') location.reload();
    };
  }

  async function start() {
    if (typeof AbortController === 'undefined' || typeof DecompressionStream === 'undefined' || !window.crypto || !crypto.subtle) {
      await loadScript(entry.bundle);
      return;
    }
    let cache;
    let bytes;
    try {
      cache = await window.caches.open('kubrdom-admin-bundle');
      const previous = await cache.match('/admin-cached-bundle');
      if (previous && previous.headers.get('ETag') === entry.sha256) bytes = await verify(await previous.arrayBuffer());
    } catch (error) { /* Cache Storage can be disabled by the browser. */ }
    if (!bytes) {
      try {
        bytes = await verify(await download(entry.bundle, 8000));
      } catch (error) {
        // Same Pages deployment. Only fetch the public, content-addressed
        // script. Keep authentication, API calls and storage on the portal.
        if (location.hostname === 'portal.kubrdom.ru' &&
            entry.bundle === '/admin.' + entry.sha256.slice(0, 16) + '.js') {
          try {
            bytes = await verify(await download('https://kubrdom-portal.pages.dev' + entry.bundle, 20000));
          } catch (mirrorError) { /* Recover from the original host below. */ }
        }
        if (!bytes) bytes = await downloadParts();
      }
      if (cache) cache.put('/admin-cached-bundle', new Response(bytes, { headers: { ETag: entry.sha256 } })).catch(function () {});
    }
    const src = URL.createObjectURL(new Blob([bytes], { type: 'application/javascript' }));
    try {
      await loadScript(src);
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  start().catch(showError);
})();
