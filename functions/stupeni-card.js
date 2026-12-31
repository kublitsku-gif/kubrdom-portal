// No lead data is rendered by Pages. Only the logged-in owner's webview
// exchanges the one-card permission directly with the Russian receiver.
const html=`<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>Ступени · Заявка</title>
<link rel="stylesheet" href="/stupeni-card.css">
<script src="/stupeni-card.js" defer></script>
</head><body>
<main>
  <header>
    <span class="brand"><svg width="25" height="22" viewBox="0 0 25 22" aria-hidden="true"><path fill="currentColor" d="M1 21v-6h7V8h7V1h9v5h-4v7h-7v7H6v1Z"/></svg>Ступени</span>
    <span id="number"></span>
  </header>
  <p id="status" role="status">Открываем заявку…</p>
  <article id="card" hidden>
    <p class="test" id="test" hidden>Тестовая заявка. Связываться с клиентом не нужно.</p>
    <h1 id="title"></h1>
    <time id="date"></time>
    <section class="contact" aria-label="Контакт">
      <span id="channel"></span>
      <div class="phone-row">
        <a id="phone"></a>
        <button id="copy" aria-label="Скопировать телефон">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1"/></svg>
        </button>
      </div>
      <span id="copied" role="status"></span>
    </section>
    <div class="quote"><p id="summary"></p><p id="price"></p><p id="extras"></p></div>
    <dl id="details"></dl>
  </article>
</main></body></html>`;

export function onRequestGet() {
  return new Response(html,{headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
    'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self' https://remont-biznes-klass.ru; frame-ancestors https://web.telegram.org https://*.web.telegram.org; base-uri 'none'; form-action 'none'"
  }});
}
