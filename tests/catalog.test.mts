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
