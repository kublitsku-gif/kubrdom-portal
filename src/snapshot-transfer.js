// Запасная доставка больших GET снимка при обрывах длинного ответа.
const PART_BYTES = 8 * 1024;
const PART_PARAM = 'snapshotPart';
const TAG_PARAM = 'snapshotTag';
const SIZE_HEADER = 'X-Snapshot-Size';

async function gzipTag(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

// Права уже применены к data. Каждая часть заново проходит обычную авторизацию маршрута.
// Если данные изменились между запросами, тег не даст клиенту смешать две версии.
export async function snapshotPartResponse(data, query, corsHeaders) {
  const raw = query.get(PART_PARAM);
  if (!/^\d{1,6}$/.test(raw)) return new Response(null, { status: 400 });
  const part = Number(raw);
  const expected = query.get(TAG_PARAM);
  if (part > 0 && !/^[a-f0-9]{64}$/.test(expected)) return new Response(null, { status: 400 });

  const compressed = new Response(JSON.stringify(data)).body.pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
  const tag = await gzipTag(bytes);
  if (expected && expected !== tag) return new Response(null, { status: 412 });
  const start = part * PART_BYTES;
  if (start >= bytes.length) return new Response(null, { status: 416 });
  return new Response(bytes.subarray(start, start + PART_BYTES), {
    headers: {
      ...corsHeaders,
      'Access-Control-Expose-Headers': SIZE_HEADER + ', ETag',
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/octet-stream',
      [SIZE_HEADER]: String(bytes.length),
      ETag: '"' + tag + '"',
    },
  });
}

async function readResponse(url, headers, read, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const response = await fetch(url, { headers, signal: ctrl.signal });
    return { response, data: response.ok ? await read(response) : null };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPart(url, headers, part, tag) {
  const target = new URL(url, location.href);
  target.searchParams.set(PART_PARAM, part);
  if (tag) target.searchParams.set(TAG_PARAM, tag);
  for (let attempt = 0; ; attempt++) {
    try {
      const { response, data } = await readResponse(target.href, headers, r => r.arrayBuffer(), 6500);
      if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { status: response.status });
      return { tag: (response.headers.get('ETag') || '').slice(1, -1), size: Number(response.headers.get(SIZE_HEADER)), data };
    } catch (error) {
      if (error.status || attempt === 2) throw error;
    }
  }
}

async function fetchParts(url, headers) {
  const first = await fetchPart(url, headers, 0);
  const { tag, size } = first;
  if (!/^[a-f0-9]{64}$/.test(tag) || !Number.isSafeInteger(size) || size <= 0 || size > 16 * 1024 * 1024) {
    throw new Error('Некорректный размер снимка');
  }
  const bytes = new Uint8Array(size);
  function add(part, chunk) {
    const offset = part * PART_BYTES;
    if (chunk.tag !== tag || chunk.size !== size || chunk.data.byteLength !== Math.min(size - offset, PART_BYTES)) {
      throw new Error('Неполная часть снимка');
    }
    bytes.set(new Uint8Array(chunk.data), offset);
  }
  add(0, first);
  let next = 1;
  const parts = Math.ceil(size / PART_BYTES);
  let stopped = false;
  async function readMore() {
    while (!stopped && next < parts) {
      const part = next++;
      try {
        add(part, await fetchPart(url, headers, part, tag));
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, parts - 1) }, readMore));
  if (await gzipTag(bytes) !== tag) throw new Error('Не совпала контрольная сумма снимка');
  const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return { status: 200, data: await new Response(unpacked).json() };
}

export async function fetchStateSnapshot(url, headers) {
  try {
    const { response, data } = await readResponse(url, headers, r => r.json(), 9000);
    return { status: response.status, data };
  } catch (error) {
    if (typeof DecompressionStream === 'undefined' || !globalThis.crypto || !crypto.subtle) throw error;
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchParts(url, headers);
    } catch (error) {
      if (error.status === 401) return { status: 401, data: null };
      if (error.status !== 412 || attempt > 0) throw error;
    }
  }
}
