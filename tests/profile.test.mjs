import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeProfile, profileURL } from '../public/profile-assets/model.mjs';
import { onProfile } from '../server/profile/handler.mjs';
import { profileFixture } from './support/profile-fixture.mjs';

test('profile publication is explicit, ordered, private until saved, and revision-checked', async (t) => {
  const { env, assertion, close } = await profileFixture(t.mock);
  t.after(close);
  const origin = new URL(profileURL).origin;
  const path = '/profile/admin/api';
  const options = { 'Cf-Access-Jwt-Assertion': assertion };
  const request = (pathname, init) => onProfile({ request: new Request(origin + pathname, init), env });
  const put = (revision, profile) => request(path, {
    method: 'PUT', headers: { ...options, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision, profile }),
  });
  const initial = (await request('/profile')).text();
  assert.match(await initial, /まだ公開されていません/);
  assert.equal((await request('/profile/admin')).status, 403);
  assert.equal((await request(path)).status, 403);
  assert.equal((await request('/profile/admin', { headers: options })).status, 200);
  assert.deepEqual(await (await request(path, { headers: options })).json(), { revision: 0, profile: null });

  const profile = {
    name: 'Pat & Robin', bio: 'A short introduction', image: '',
    links: [
      { label: 'First', url: 'https://example.com/first', icon: '', visible: true },
      { label: 'Private choice', url: 'https://example.com/private', icon: '', visible: false },
      { label: 'Last', url: 'https://example.com/last', icon: '', visible: true },
    ],
  };
  assert.equal((await put(0, { ...profile, name: ' ' })).status, 400);
  assert.deepEqual(await (await put(0, profile)).json(), { revision: 1, profile });
  assert.deepEqual(await (await put(0, profile)).json(), { revision: 1, profile });

  const response = await request('/profile', { headers: { 'Accept-Language': 'en-US' } });
  const publicPage = await response.text();
  assert.match(publicPage, /Pat &amp; Robin/);
  assert.match(publicPage, /lang="en"/);
  assert.match(publicPage, /First[\s\S]+Last/);
  assert.match(publicPage, /data:image\/svg\+xml/);
  assert.ok(publicPage.includes(profileURL));
  assert.doesNotMatch(publicPage, /Private choice|\/private|admin\.mjs/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');

  const results = await Promise.all([
    put(1, { ...profile, name: 'One editor' }),
    put(1, { ...profile, name: 'Second editor' }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.equal((await (await request(path, { headers: options })).json()).revision, 2);
});

test('profile validation keeps only accepted field values and normalized HTTPS URLs', () => {
  const profile = {
    name: '  Example  ', bio: '', image: '', links: [
      { label: 'Example site', url: 'https://example.com', icon: '', visible: true, notes: 'ignored' },
    ],
  };
  assert.deepEqual(normalizeProfile(profile), {
    name: 'Example', bio: '', image: '',
    links: [{ label: 'Example site', url: 'https://example.com/', icon: '', visible: true }],
  });
  assert.equal(normalizeProfile({ ...profile, bio: 'Two\nlines' }), null);
  assert.equal(normalizeProfile({ ...profile, image: 'http://example.com/avatar.jpg' }), null);
});
