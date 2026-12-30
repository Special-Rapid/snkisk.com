import { projects } from '../server/projects.mts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogDecoder } from '../src/catalog/index.ts';

const clip = { service: 'demo', revision: 'a'.repeat(64), version: '1.0.0', engine: '1.0.0', sha256: 'f'.repeat(64) };
const image = { ...clip, file: 'preview.png' };
const name = { ja: '見本', en: 'Example' };
const work = { id: 'demo', name, description: name, accent: '#123abc', featured: true,
  url: 'https://demo.snkisk.com/app', motion: clip, preview: image };
const other = { ...work, id: 'plain', motion: null, preview: null, accent: null, url: 'https://plain.snkisk.com/' };
const bridge = { from: 'demo', to: 'plain', motion: { ...clip, service: 'bridge' } };
const data = { schemaVersion: 1, epoch: 1, items: [other, work], reel: ['demo', 'plain'], transitions: [bridge] };
const empty = { schemaVersion: 1, epoch: 0, items: [], reel: [], transitions: [] };

test('keeps localized copy, independent orders, optional media and bridge references', () => {
  const decode = createCatalogDecoder();
  assert.deepEqual(decode(empty), empty);
  const result = decode(data);
  assert.deepEqual(result, data);
  assert.notEqual(result.items[1]?.name, name);
  assert.deepEqual(decode(structuredClone(data)), data);
  const still = { ...empty, epoch: 2, items: [{ ...work, motion: null }] };
  assert.deepEqual(decode(still), still);
  const stopped = { ...empty, epoch: 3 };
  assert.deepEqual(decode(stopped), stopped);
  assert.throws(() => decode(data));
  assert.throws(() => decode({ ...data, epoch: 3 }));
  assert.deepEqual(decode(stopped), stopped);
});

test('rejects unsupported or inconsistent snapshots without installing them', () => {
  const decode = createCatalogDecoder();
  for (const patch of [
    { schemaVersion: 2 }, { extra: true }, { epoch: -1 }, { epoch: 0.5 }, { epoch: 2 ** 53 },
    { items: null }, { items: [work, work] }, { reel: ['demo','demo'] }, { reel: ['unknown'] },
    { transitions: [bridge, bridge] }, { transitions: [{ ...bridge, from: 'missing' }] },
    { transitions: [{ ...bridge, motion: clip }] }, { transitions: [{ ...bridge, to: 'demo' }] },
  ]) assert.throws(() => decode({ ...data, ...patch }));
  for (const patch of [
    { name: { ja: '見本' } }, { description: { ...name, en: 'a\u202eb' } },
    { name: { ...name, ja: '<link>' } }, { accent: 'var(--x)' }, { featured: 1 },
    { preview: { ...image, file: '../a.png' } }, { preview: { ...image, revision: 'b'.repeat(64) } },
    { motion: { ...clip, service: 'plain' } }, { motion: { ...clip, version: '01.0.0' } },
    { motion: { ...clip, engine: '2.0.0' } }, { motion: { ...clip, sha256: '0' } },
    ...['javascript:alert(1)', 'https://demo.snkisk.com@other.test/', 'https://demo.snkisk.com.evil/',
      'https://.snkisk.com', 'https://demo.snkisk.com:8080/', 'https://demo.snkisk.com/\\other'].map(url => ({ url })),
  ]) assert.throws(() => decode({ ...data, items: [other, { ...work, ...patch }] }));
  const long = { ja: '人'.repeat(4000), en: 'a'.repeat(4000) };
  const items = Array.from({ length: 64 }, (_, n) => ({ ...other, id: 'a' + n, description: long }));
  assert.throws(() => decode({ ...empty, epoch: 100, items }));
  assert.deepEqual(decode(data), data);
});

test('the budget applies to the published URL text before browser percent encoding', () => {
  const url = 'https://demo.snkisk.com/' + '見'.repeat(1900);
  const items = Array.from({ length: 16 }, (_, n) => ({ ...other, id: 'work' + n, url }));
  const input = { ...empty, epoch: 1, items };
  assert.ok(Buffer.byteLength(JSON.stringify(input)) < 262_144);
  assert.ok(Buffer.byteLength(JSON.stringify(items.map(() => new URL(url).href))) > 262_144);
  assert.deepEqual(createCatalogDecoder()(input), input);
});

test('gallery metadata must describe the exact current listing, order and revision', async () => {
  const { galleriesFor } = await import('../src/catalog/index.ts');
  const demo = { ...work, preview: null };
  const current = createCatalogDecoder()({ ...data, items: [other, demo] });
  const frame = { ...image, service: 'plain', alt: name };
  const frames = Array.from({ length: 4 }, (_, index) => ({ ...frame, file: index + '.webp' }));
  const plain = { ...other, gallery: frames };
  const animated = { ...demo, gallery: [{ ...image, alt: name }] };
  const v2 = { ...data, schemaVersion: 2, items: [plain, animated] };
  const images = galleriesFor(current, v2);
  assert.deepEqual(images.get('plain'), frames);
  assert.deepEqual(images.get('demo'), animated.gallery);
  for (const patch of [
    { epoch: 2 }, { schemaVersion: 1 }, { items: [animated, plain] }, { reel: [] }, { transitions: [] },
    { items: [plain, { ...animated, url: 'https://demo.snkisk.com/other' }] },
    { items: [plain, { ...animated, preview: image }] },
    { items: [plain, { ...animated, gallery: [{ ...image, alt: name, revision: 'b'.repeat(64) }] }] },
  ]) assert.throws(() => galleriesFor(current, { ...v2, ...patch }));
  for (const gallery of [
    [...frames, frame], [frame, frame], [{ ...frame, service: 'demo' }], [{ ...frame, alt: { ja: '一' } }],
    [{ ...frame, file: '../escape.png' }], [{ ...frame, alt: { ...name, en: ' ' } }],
    [frame, { ...frame, file: 'two.png', revision: 'b'.repeat(64) }],
  ]) assert.throws(() => galleriesFor(current, { ...v2, items: [{ ...plain, gallery }, animated] }));
});

test('the script-free service list reads only the public feed and escapes the rendered values', async () => {
  let calls = 0;
  const request = new Request('https://example.invalid/projects?theme=dark', {
    headers: { 'accept-language': 'fr, en-GB;q=0.9, ja;q=0.5' },
  });
  const response = await projects(request, async (url, init) => {
    calls++;
    assert.equal(url, 'https://motion-cdn.snkisk.com/v1/catalog.json');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.redirect, 'manual');
    assert.equal(init?.headers, undefined);
    return Response.json({ ...data, items: [other, { ...work, name: { ja: '例', en: 'A & "B"' } }] });
  });
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-language'), 'en');
  const html = await response.text();
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /A &amp; &quot;B&quot;/);
  assert.ok(html.indexOf(other.url) >= 0 && html.indexOf(other.url) < html.indexOf(work.url));
  assert.doesNotMatch(html, /<script/i);
});

test('withdrawn, invalid or inconsistent publications leave no stale links', async () => {
  const request = new Request('https://example.invalid/projects?lang=ja');
  const empty = { ...data, epoch: 2, items: [], reel: [], transitions: [] };
  const withdrawn = await projects(request, async () => Response.json(empty));
  assert.equal(withdrawn.status, 200);
  assert.match(await withdrawn.text(), /掲載中のサービスはありません/);
  for (const second of [
    () => Response.json(empty),
    () => Response.json({ ...data, items: [{ ...other, url: 'javascript:invalid' }, work] }),
    () => new Response('x'.repeat(262145), { headers: { 'content-type': 'application/json' } }),
    () => Response.redirect('https://example.invalid/'),
    () => new Response(null, { status: 503 }),
    () => { throw Error('offline'); },
  ]) {
    let calls = 0;
    const result = await projects(request, async () => ++calls === 1 ? Response.json(data) : second());
    assert.equal(result.status, 503);
    const body = await result.text();
    assert.match(body, /再読み込み/);
    assert.doesNotMatch(body, /href="https:|<ol>/);
  }
});

test('only GET and HEAD on the exact projects path may query the catalog', async () => {
  let calls = 0;
  const read = async () => { calls++; return Response.json(data); };
  for (const [path, method, status] of [['/projects/', 'GET', 404], ['/projects', 'POST', 405], ['/projects', 'HEAD', 200]] as const) {
    const result = await projects(new Request('https://example.invalid' + path, { method }), read);
    assert.equal(result.status, status);
    assert.equal(await result.text(), '');
  }
  assert.equal(calls, 2);
});
