import { createCatalogDecoder } from '../src/catalog/index.ts';

const origin = 'https://motion-cdn.snkisk.com/v1/catalog.json';
const maxBytes = 262_144;
function escape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function languageFor(header: string | null): 'ja' | 'en' {
  const values = (header ?? '').split(',').map((entry, index) => {
    const [tag = '', ...params] = entry.trim().toLowerCase().split(';');
    const quality = params.find(p => p.trim().startsWith('q='))?.trim().slice(2);
    const weight = quality === undefined ? 1 : Number(quality);
    return { tag, weight, index };
  }).filter(v => Number.isFinite(v.weight) && v.weight > 0 && v.weight <= 1)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const value of values) {
    if (value.tag === 'ja' || value.tag.startsWith('ja-')) return 'ja';
    if (value.tag === 'en' || value.tag.startsWith('en-')) return 'en';
  }
  return 'ja';
}

function bounded<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error('catalog timeout'));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    promise.then(
      value => { signal.removeEventListener('abort', stop); resolve(value); },
      error => { signal.removeEventListener('abort', stop); reject(error); },
    );
  });
}

async function readCatalog(fetcher: typeof fetch, signal: AbortSignal) {
  signal.throwIfAborted();
  const request = fetcher(origin, { signal, redirect: 'manual', cache: 'no-store', credentials: 'omit' }).then(response => {
    if (signal.aborted) void response.body?.cancel().catch(() => {});
    return response;
  });
  const response = await bounded(request, signal);
  if (response.status !== 200 || response.redirected || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw Error('catalog unavailable');
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await bounded(reader.read(), signal);
      if (done) break;
      size += value.length;
      if (size > maxBytes) throw Error('catalog too large');
      parts.push(value);
    }
  } finally { void reader.cancel().catch(() => {}); reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const json: unknown = JSON.parse(text);
  return { text, value: createCatalogDecoder()(json) };
}

const style = `
:root{color-scheme:light;--paper:#efeee8;--ink:#172033;--link:#1247b8;--rule:#b4b7ba}
:root[data-theme=dark]{color-scheme:dark;--paper:#172033;--ink:#f4f6fc;--link:#a8c8ff;--rule:#596476}
@media(prefers-color-scheme:dark){:root[data-theme=system]{color-scheme:dark;--paper:#172033;--ink:#f4f6fc;--link:#a8c8ff;--rule:#596476}}
body{background:var(--paper);color:var(--ink);font:1.0625rem/1.65 system-ui,sans-serif;max-width:60rem;margin:auto;padding:clamp(1.25rem,5vw,4rem);overflow-wrap:anywhere}
nav,footer{display:flex;align-items:baseline;flex-wrap:wrap;gap:.5rem 1.5rem}
nav strong{margin-inline-end:auto;font-size:1.4rem}
h1{font-size:clamp(2.125rem,7vw,4.5rem);line-height:1.15;margin:1em 0 .6em;letter-spacing:-.035em}
ol{list-style:none;padding:0;margin:0}
li,footer{border-top:1px solid var(--rule);padding:1.5rem 0}
h2{font-size:clamp(1.375rem,3vw,2rem);margin:0;line-height:1.35}
p{max-width:65ch;margin:.625rem 0 1rem}
a{color:var(--link);text-underline-offset:.18em;text-decoration-thickness:.08em}
a:focus-visible{outline:3px solid currentColor;outline-offset:4px}
[aria-current]{color:inherit;font-weight:700;text-decoration:none}`;

export async function projects(request: Request, fetcher: typeof fetch = fetch) {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname !== '/projects') return new Response(null, { status: 404 });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  }
  const choice = searchParams.get('lang');
  const lang = choice === 'ja' || choice === 'en' ? choice : languageFor(request.headers.get('accept-language'));
  const preference = searchParams.get('theme');
  const theme = preference === 'dark' || preference === 'light' ? preference : 'system';
  const ja = lang === 'ja';
  const title = ja ? 'サービス一覧' : 'Services';
  const themes = { system: ja ? '端末に合わせる' : 'System', light: ja ? 'ライト' : 'Light', dark: ja ? 'ダーク' : 'Dark' };
  let list: string;
  let status = 200;
  try {
    const signal = AbortSignal.timeout(1500);
    const first = await readCatalog(fetcher, signal);
    const second = await readCatalog(fetcher, signal);
    if (first.text !== second.text) throw Error('catalog changed');
    list = first.value.items.length ? '<ol>' + first.value.items.map(item =>
      `<li><h2><a href="${escape(item.url)}" rel="noreferrer">${escape(item.name[lang])}</a></h2><p>${escape(item.description[lang])}</p></li>`
    ).join('') + '</ol>' : `<p>${ja ? '現在、掲載中のサービスはありません。' : 'No services are currently listed.'}</p>`;
  } catch {
    status = 503;
    list = `<p>${ja ? '一覧を取得できませんでした。' : 'The list is unavailable.'} <a href="/projects?lang=${lang}&amp;theme=${theme}">${ja ? '再読み込み' : 'Reload'}</a></p>`;
  }
  const other = ja ? 'en' : 'ja';
  const body = `<!doctype html><html lang="${lang}" data-theme="${theme}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — snkisk</title><style>${style}</style></head><body>
<nav><strong>snkisk</strong><a href="/">${ja ? 'トップ' : 'Home'}</a>
<a lang="${other}" href="/projects?lang=${other}&amp;theme=${theme}">${ja ? 'English' : '日本語'}</a></nav>
<main><h1>${title}</h1>${list}</main>
<footer>${Object.entries(themes).map(([key, text]) => `<a href="/projects?lang=${lang}&amp;theme=${key}"${key === theme ? ' aria-current="true"' : ''}>${text}</a>`).join(' ')}</footer>
</body></html>`;
  return new Response(request.method === 'HEAD' ? null : body, {
    status, headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Content-Language': lang,
      'Cache-Control': 'no-store', 'Vary': 'Accept-Language', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
