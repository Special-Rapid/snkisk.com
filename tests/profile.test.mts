import { object } from '../server/profile/bindings.mts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeProfile, profileURL, type Profile } from '../shared/profile/model.mts';
import { onProfile } from '../server/profile/handler.mts';
import { profileFixture } from './support/profile-fixture.mts';

test('profile publication is explicit, ordered, private until saved, and revision-checked', async (t) => {
  const { env, assertion, close } = await profileFixture(t.mock);
  t.after(close);
  const origin = new URL(profileURL).origin;
  const path = '/profile/admin/api';
  const options = { 'Cf-Access-Jwt-Assertion': assertion };
  const request = (pathname: string, init?: RequestInit) => onProfile({ request: new Request(origin + pathname, init), env });
  const put = (revision: number, profile: unknown) => request(path, {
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
  const responseBody: unknown = await (await request(path, { headers: options })).json();
  assert.ok(object(responseBody));
  assert.equal(responseBody['revision'], 2);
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

import { runDaily } from '../workers/profile-digest/index.mts';
import { assignment, record, totals } from '../server/profile/experiment.mts';
import { automaticPosts, digestPosts, notePosts } from '../server/profile/feeds.mts';
import { publishSnapshot, readSnapshot } from '../server/profile/storage.mts';
import { timeline } from '../shared/profile/timeline.mts';
import { copy } from '../shared/profile/copy.mts';

const account = { label: 'Github', url: 'https://github.com/Special-Rapid', visible: true, icon: '' };
const manual = { source: 'notice', date: '2026-12-12T12:00', title: '更新', url: '', image: '', summary: '<script>alert(1)</script>' };
const base = { name: '新快速', image: '', bio: '', links: [account] };

test('announcements allow empty links, reject invalid data and survive legacy clients', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  const db = env.PROFILE_DB;
  const profile = normalizeProfile({ ...base, posts: [manual, manual] });
  assert.ok(profile);
  assert.equal(profile.posts?.length, 2);
  assert.equal(await publishSnapshot(db, 0, profile), 1);
  assert.equal(await publishSnapshot(db, 1, base), null);
  assert.equal((await readSnapshot(db)).profile?.posts?.length, 2);
  for (const change of [{ url: 'http://example.com' }, { source: 'X' }, { date: '2026-02-30T09:30' }]) {
    assert.equal(normalizeProfile({ ...base, posts: [{ ...manual, ...change }] }), null);
  }
  const markup = timeline([manual], copy.ja);
  assert.ok(markup.includes('&#60;script&#62;alert(1)&#60;/script&#62;'));
  assert.doesNotMatch(markup, /<a\s/i);
  assert.equal(await publishSnapshot(db, 1, { ...base, posts: [] }), 2);
});

test('daily worker paginates, verifies evidence, uses one low effort response and deduplicates concurrent runs', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  env.OPENAI_API_KEY = 'fixture';
  const db = env.PROFILE_DB;
  const now = Date.parse('2026-12-12T15:25:00Z');
  let calls = 0;
  let pages = 0;
  const request = async (url: string, options: RequestInit) => {
    assert.equal(options.redirect, 'manual');
    if (url.startsWith('https://api.github.com/search/issues')) return Response.json({ total_count: 0, items: [] });
    if (url.startsWith('https://api.github.com/search/commits')) {
      pages++;
      const author = { login: 'Special-Rapid', id: 159123579 };
      const item = { author, repository: { private: false, fork: false, owner: author, full_name: 'Special-Rapid/example' },
        commit: { author: { date: '2026-12-11T15:01:00Z' }, message: 'Update profile\nnever send this body' },
        html_url: 'https://github.com/Special-Rapid/example/commit/' + 'a'.repeat(40) };
      const page = Number(new URL(url).searchParams.get('page'));
      const other = { ...item, repository: { ...item.repository, full_name: 'other/example', owner: { login: 'other', id: 1 } },
        html_url: item.html_url.replace('Special-Rapid', 'other'), commit: { ...item.commit, message: 'untrusted' } };
      const restricted = { ...item, repository: { ...item.repository, private: true }, commit: { ...item.commit, message: 'private' } };
      return Response.json({ total_count: 201, items: page === 3 ? [item] : Array(100).fill(page === 1 ? other : restricted) });
    }
    calls++;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.ok(typeof options.body === 'string');
    const body: unknown = JSON.parse(options.body);
    assert.ok(object(body) && typeof body['instructions'] === 'string' && typeof body['input'] === 'string' && object(body['reasoning']));
    assert.match(body['instructions'], /利用者の変化/);
    assert.match(body['instructions'], /公開・完了・効果を推測しない/);
    assert.equal(body['model'], 'gpt-6-luna');
    assert.equal(body['reasoning']['effort'], 'low');
    assert.deepEqual(JSON.parse(body['input']), [{ repo: 'Special-Rapid/example', titles: ['Update profile'] }]);
    const text = JSON.stringify({ title: '更新', summary: '紹介文を更新', details: ['説明を追加'] });
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
  };
  assert.equal(await runDaily(env, now, request), 'hidden');
  await publishSnapshot(db, 0, base);
  const run = () => runDaily(env, now, request);
  assert.deepEqual((await Promise.all([run(),run()])).sort(), ['already processed','published']);
  assert.equal(pages, 3);
  assert.equal(calls, 1);
  const posts = await digestPosts(db, base.links);
  assert.equal(posts[0]?.date, '2026-12-12T23:59');
  assert.equal((await digestPosts(db, [])).length, 0);
  assert.match(timeline(posts, copy.ja, 'A'), /activity-art/);
  assert.match(timeline(posts, copy.ja, 'B'), /説明を追加/);
  await assert.rejects(runDaily(env, now + 86400000, async () => Response.json({ incomplete_results: true })));
  assert.equal((await digestPosts(db, base.links)).length, 1);
});

test('measurement handles replay and out of order events, rejects forged tickets', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  const db = env.PROFILE_DB;
  const { variant, ticket } = await assignment(db);
  assert.ok(ticket);
  assert.equal(await record(db, (variant === 'A' ? 'B' : 'A') + ticket.slice(1), 'click'), false);
  for (const action of ['click','view','click']) assert.equal(await record(db, ticket, action), true);
  assert.deepEqual({ ...(await totals(db))[0] }, { variant, views: 1, clicks: 1 });
});

test('RSS accepts only owner articles, using JST and a bounded excerpt', () => {
  const xml = '<item><link>https://note.com/sinkaisoku_/n/n123</link><title>Post</title><description><![CDATA[<b>Text</b>]]></description><pubDate>Fri, 11 Dec 2026 15:00:00 GMT</pubDate></item>';
  const [post] = notePosts(xml);
  assert.ok(post);
  assert.equal(post.summary, 'Text');
  assert.equal(post.date, '2026-12-12T00:00');
  assert.equal(notePosts(xml.replace('sinkaisoku_', 'other')).length, 0);
});

test('note ignores redirects without following them in Workers', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.redirect('https://example.org/'));
  assert.deepEqual(await automaticPosts([{ label: 'note', icon: '', visible: true, url: 'https://note.com/sinkaisoku_' }]), []);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0]?.arguments[1]?.redirect, 'manual');
});

test('timeline and digest switches gate automatic and manual content without erasing it', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  const db = env.PROFILE_DB;
  const note = { ...account, label: 'note', url: 'https://note.com/sinkaisoku_' };
  const saved = { ...base, links: [account, note], posts: [manual] };
  const rss = t.mock.method(globalThis, 'fetch', async () => new Response('<rss/>'));
  const digest = { title: 'Daily', summary: 'Summary', repos: [{ repo: 'Special-Rapid/demo',
    url: 'https://github.com/Special-Rapid/demo/pull/1', detail: 'Published' }] };
  await db.prepare("INSERT INTO profile_digests VALUES ('2026-12-12','test',0,?)").bind(JSON.stringify(digest)).run();
  let revision = 0;
  for (const timelineEnabled of [false, true]) {
    for (const githubDigestEnabled of [false, true]) {
      const profile = normalizeProfile({ ...saved, timelineEnabled, githubDigestEnabled });
      assert.ok(profile);
      assert.equal(await publishSnapshot(db, revision, profile), ++revision);
      const before = rss.mock.callCount();
      const response = await onProfile({ request: new Request(profileURL), env });
      const html = await response.text();
      assert.equal(rss.mock.callCount() - before, Number(timelineEnabled));
      assert.ok(html.includes(account.url));
      assert.equal(html.includes('data-source="notice"'), timelineEnabled);
      assert.equal(html.includes('data-digest'), timelineEnabled && githubDigestEnabled);
      assert.equal(html.includes('with-feed'), timelineEnabled);
      if (!timelineEnabled || !githubDigestEnabled) {
        assert.equal(await runDaily(env, Date.now(), () => assert.fail('unexpected fetch')), 'hidden');
      }
      for (const key of ['timelineEnabled', 'githubDigestEnabled'] as const) {
        const legacy: Profile = { ...profile };
        delete legacy[key];
        assert.equal(await publishSnapshot(db, revision, legacy), null);
        assert.equal(normalizeProfile({ ...profile, [key]: 'false' }), null);
      }
    }
  }
  for (const githubDigestMode of ['A', 'B', 'ab']) {
    const profile = normalizeProfile({ ...saved, timelineEnabled: true, githubDigestEnabled: true,
      githubAiEnabled: false, githubDigestMode });
    assert.ok(profile);
    assert.equal(await publishSnapshot(db, revision, profile), ++revision);
    assert.equal(await runDaily(env, Date.now(), () => assert.fail('unexpected fetch')), 'hidden');
    const html = await (await onProfile({ request: new Request(profileURL), env })).text();
    assert.match(html, /data-digest/);
    if (githubDigestMode === 'ab') assert.match(html, /data-ticket="[AB]\./);
    else {
      assert.match(html, /data-ticket=""/);
      assert.equal(html.includes('activity-art'), githubDigestMode === 'A');
      assert.equal(html.includes('Published'), githubDigestMode === 'B');
    }
    for (const key of ['githubAiEnabled', 'githubDigestMode'] as const) {
      const legacy: Profile = { ...profile };
      delete legacy[key];
      assert.equal(await publishSnapshot(db, revision, legacy), null);
      assert.equal(normalizeProfile({ ...profile, [key]: 'false' }), null);
    }
  }
  assert.deepEqual((await readSnapshot(db)).profile?.posts, [manual]);
});

test('turning off during search prevents inference and stopping during inference prevents publication', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  env.OPENAI_API_KEY = 'fixture';
  const db = env.PROFILE_DB;
  let revision = 0;
  const now = Date.parse('2026-12-12T15:25:00Z');
  for (const stage of ['search', 'ai', 'inference']) {
    assert.equal(await publishSnapshot(db, revision, { ...base, timelineEnabled: true, githubDigestEnabled: true, githubAiEnabled: true }), ++revision);
    const stop = async () => {
      const profile = { ...base, timelineEnabled: stage !== 'inference', githubDigestEnabled: stage !== 'search', githubAiEnabled: stage !== 'ai' };
      assert.ok(profile);
      assert.equal(await publishSnapshot(db, revision, profile), ++revision);
    };
    const result = await runDaily(env, now + revision * 1000000, async url => {
      if (url.includes('/issues')) return Response.json({ total_count: 1, items: [{
        user: { login: 'Special-Rapid', id: 159123579 }, created_at: '2026-12-12T03:00:00Z',
        title: 'Activity', html_url: 'https://github.com/Special-Rapid/demo/issues/1' }] });
      if (url.includes('/commits')) {
        if (stage !== 'inference') await stop();
        return Response.json({ total_count: 0, items: [] });
      }
      assert.equal(stage, 'inference');
      await stop();
      const text = JSON.stringify({ title: 'Daily', summary: 'Summary', details: ['Detail'] });
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
    });
    assert.equal(result, 'hidden');
    assert.deepEqual(await digestPosts(db, base.links), []);
  }
});

test('shared model preserves missing fields, explicit false and empty lists', () => {
  const basic = { name: 'A', image: '', bio: '', links: [] };
  assert.deepEqual(normalizeProfile(basic), basic);
  const explicit = { ...basic, githubAiEnabled: false, posts: [] };
  assert.deepEqual(normalizeProfile(explicit), explicit);
  for (const bad of [null, [], { ...basic, posts: [null] }, { ...basic, links: [false] },
    { ...basic, githubAiEnabled: 0 }, { ...basic, githubDigestMode: 'C' }]) {
    assert.equal(normalizeProfile(bad), null);
  }
});

test('the scheduled digest rejects inconsistent result counts before inference', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  env.OPENAI_API_KEY = 'fixture';
  const db = env.PROFILE_DB;
  await publishSnapshot(db, 0, base);
  const cases = [
    { total_count: 1, items: [] },
    { total_count: 0, items: [{}] },
    { total_count: -1, items: [] },
    { total_count: 0, incomplete_results: 'false', items: [] },
  ];
  for (const [i, result] of cases.entries()) {
    await assert.rejects(runDaily(env, Date.UTC(2026, 11, 13 + i), async url => {
      assert.ok(url.startsWith('https://api.github.com/search/issues'));
      return Response.json(result);
    }), /Incomplete search/);
  }
  assert.deepEqual(await digestPosts(db, base.links), []);
});

test('a malformed summary cannot be published', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  env.OPENAI_API_KEY = 'fixture';
  const db = env.PROFILE_DB;
  await publishSnapshot(db, 0, base);
  const now = Date.parse('2026-12-12T15:25:00Z');
  await assert.rejects(runDaily(env, now, async url => {
    if (url.includes('/issues')) return Response.json({ total_count: 1, items: [{
      user: { login: 'Special-Rapid', id: 159123579 }, created_at: '2026-12-12T03:00:00Z',
      title: 'Activity', html_url: 'https://github.com/Special-Rapid/demo/issues/1',
    }] });
    if (url.includes('/commits')) return Response.json({ total_count: 0, items: [] });
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const text = JSON.stringify({ title: 'Title', summary: 'Summary', details: [false] });
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
  }), /Invalid detail/);
  assert.deepEqual(await digestPosts(db, base.links), []);
});

test('normalizing a stored URL must not enable a hidden digest', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  await publishSnapshot(env.PROFILE_DB, 0, { ...base, links: [{ ...account, url: 'https://github.com/x/../Special-Rapid' }] });
  assert.equal(await runDaily(env, Date.now(), () => assert.fail('unexpected search')), 'hidden');
});

test('a partial activity list does not reach inference', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  env.OPENAI_API_KEY = 'fixture';
  await publishSnapshot(env.PROFILE_DB, 0, base);
  const item = { user: { login: 'Special-Rapid', id: 159123579 }, created_at: '2026-12-12T03:00:00Z',
    title: 'Activity', html_url: 'https://github.com/Special-Rapid/demo/issues/1' };
  const cases = [{ title: null }, { title: '' }, { html_url: 'broken' }, { html_url: '' }];
  for (const [i, change] of cases.entries()) {
    await assert.rejects(runDaily(env, Date.parse('2026-12-12T15:25:00Z') + i * 1000000, async url => {
      assert.ok(url.includes('/issues'));
      return Response.json({ total_count: 2, items: [item, { ...item, ...change }] });
    }), /Incomplete activity|Invalid source link/);
  }
});

test('invalid write counts fail closed at reservation and publication', async () => {
  for (const stage of ['reserve', 'publish']) {
    for (const changes of ['0', 2, null]) {
      let requests = 0;
      const db = { prepare: (sql: string) => ({
        first: async () => ({ revision: 1, document: JSON.stringify(base) }),
        bind: () => ({ run: async () => ({
          meta: { changes: sql.startsWith(stage === 'reserve' ? 'INSERT' : 'UPDATE') ? changes : 1 },
        }) }),
      }) };
      const env = { PROFILE_DB: db, OPENAI_API_KEY: 'fixture' };
      await assert.rejects(runDaily(env, Date.parse('2026-12-12T15:25:00Z'), async url => {
        requests++;
        if (url.includes('/issues')) return Response.json({ total_count: 1, items: [{
          user: { login: 'Special-Rapid', id: 159123579 }, created_at: '2026-12-12T03:00:00Z',
          title: 'Activity', html_url: 'https://github.com/Special-Rapid/demo/issues/1',
        }] });
        if (url.includes('/commits')) return Response.json({ total_count: 0, items: [] });
        const text = JSON.stringify({ title: 'Title', summary: 'Summary', details: ['Detail'] });
        return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
      }), /Invalid write count/);
      assert.equal(requests, stage === 'reserve' ? 0 : 3);
    }
  }
});

test('corrupt non-null documents block reads and updates without looking unpublished', async t => {
  const { env, assertion, close } = await profileFixture(t.mock);
  t.after(close);
  const db = env.PROFILE_DB;
  const update = (document: string) => db.prepare('UPDATE personal_profile SET revision=1, document=? WHERE id=1').bind(document).run();
  await update('{"name":42}');
  const get = (suffix: string, init?: RequestInit) => onProfile({ request: new Request(profileURL + suffix, init), env });
  const headers = { Origin: new URL(profileURL).origin, 'Cf-Access-Jwt-Assertion': assertion, 'Content-Type': 'application/json' };
  assert.equal((await get('')).status, 503);
  assert.equal((await get('/admin/api', { headers })).status, 503);
  assert.equal((await get('/admin/api', { method: 'PUT', headers, body: JSON.stringify({ revision: 1, profile: base }) })).status, 503);
  assert.equal((await db.prepare('SELECT document FROM personal_profile WHERE id=1').first())?.['document'], '{"name":42}');
  await update(JSON.stringify({ ...base, extra: 'keep' }));
  assert.equal(await publishSnapshot(db, 0, base), null);
  await update(JSON.stringify(base));
  assert.equal(await publishSnapshot(db, 0, base), 1);
});

test('a malformed digest does not hide other valid days or reach either timeline layout', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  const db = env.PROFILE_DB;
  const repo = { repo: 'Special-Rapid/demo', detail: 'Ready', url: 'https://github.com/Special-Rapid/demo/issues/1' };
  for (const [i, entry] of [repo, null, { ...repo, detail: 123 }, { ...repo, repo: 'wrong' }, { ...repo, url: 'https://example.org/' }].entries()) {
    await db.prepare("INSERT INTO profile_digests VALUES(?, 'fixture', 1, ?)").bind('2026-12-0' + (i + 1),
      JSON.stringify({ title: 'Valid day', summary: 'Details', repos: [entry] })).run();
  }
  const posts = await digestPosts(db, base.links);
  assert.equal(posts.length, 1);
  for (const variant of ['A', 'B'] as const) assert.match(timeline(posts, copy.en, variant), /Valid day/);
});

test('saved dot segments cannot opt in to external feeds during rendering', async t => {
  const { env, close } = await profileFixture(t.mock);
  t.after(close);
  const links = ['https://note.com/x/../sinkaisoku_', 'https://github.com/x/../Special-Rapid'].map(url => ({ ...account, url }));
  await publishSnapshot(env.PROFILE_DB, 0, { ...base, links });
  const saved = (await readSnapshot(env.PROFILE_DB)).profile;
  assert.ok(saved);
  assert.deepEqual(saved.links, links);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('unexpected feed'); });
  assert.equal((await onProfile({ request: new Request(profileURL), env })).status, 200);
  assert.equal(calls, 0);
  assert.deepEqual(await digestPosts({ prepare() { throw new Error('unexpected query'); } }, saved.links), []);
});

test('invalid success flags never confirm D1 reads or writes', async () => {
  const { changes, rows } = await import('../server/profile/bindings.mts');
  for (const success of [false, 'false', 0, null]) {
    assert.throws(() => changes({ success, meta: { changes: 1 } }));
    assert.throws(() => rows({ success, results: [] }));
  }
});

test('an out-of-range Japan timestamp only drops the affected item', () => {
  const item = (time: string) => '<item><title>News</title><pubDate>' + time + '</pubDate><link>https://note.com/sinkaisoku_/n/n123</link></item>';
  assert.equal(notePosts(item('+275760-09-13T00:00:00.000Z') + item('2026-12-01T00:00:00Z')).length, 1);
});
