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
      const response = await fetch(url, { signal: controller.signal, cache: 'force-cache' });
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
    let next = 0;
    let loaded = 0;
    let cancelled = false;
    async function run() {
      while (!cancelled && next < parts.length) {
        const part = next++;
        const url = '/admin-parts/' + entry.sha256.slice(0, 16) + '/' + part + '.bin';
        for (let attempt = 0; !cancelled; attempt++) {
          try {
            parts[part] = await download(url, 4500);
            if (!cancelled) app.firstElementChild.textContent = 'Загрузка портала… ' + Math.round(++loaded * 100 / parts.length) + '%';
            break;
          } catch (error) {
            if (attempt < 2) continue;
            cancelled = true;
            throw error;
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, parts.length) }, run));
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
        bytes = await downloadParts();
        if (cache) cache.put('/admin-cached-bundle', new Response(bytes, { headers: { ETag: entry.sha256 } })).catch(function () {});
      }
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
