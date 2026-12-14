import { object } from '../server/profile/bindings.mts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, webkit, type Route } from 'playwright';
import { normalizeProfile, profileURL } from '../shared/profile/model.mts';
import { profileBrowserFixture } from './support/profile-fixture.mts';

declare global {
  interface Window {
    writes?: string[];
    finish?: (ok: boolean) => void;
  }
}

const engine = process.env['PROFILE_BROWSER'] === 'webkit' ? webkit : chromium;

test('profile editor publishes through preview, recovers on failure, and supports keyboard and pointer reorder', async (t) => {
  const fixture = await profileBrowserFixture(t.mock);
  t.after(() => fixture.close());
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(() => browser.close());
  const context = await browser.newContext({ locale: 'en-US', colorScheme: 'dark', viewport: { width: 360, height: 780 } });
  const page = await context.newPage();
  await page.route('https://images.snkisk.com/**', (route) => route.abort());

  await page.goto(fixture.origin + '/profile/admin');
  await page.getByLabel('Display name', { exact: true }).fill('Pat & Robin');
  await page.getByLabel('Short bio (optional)').fill('Weekend walks and good books');
  await page.getByRole('button', { name: 'Add link' }).click();
  await page.getByLabel('Link label').fill('Notes');
  await page.getByLabel('Destination URL').fill('https://example.com/notes');
  await page.getByRole('button', { name: 'Add link' }).click();
  await page.getByLabel('Link label').last().fill('Photos');
  await page.getByLabel('Destination URL').last().fill('https://example.com/photos');
  const moveUp = page.getByRole('button', { name: 'Move up · 2. Photos' });
  await moveUp.focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.locator('legend').allTextContents(), ['1. Photos', '2. Notes']);

  const drag = page.locator('[data-action="drag"]').first();
  await drag.scrollIntoViewIfNeeded();
  const handle = await drag.boundingBox();
  const target = await page.locator('#link-editor > li').last().boundingBox();
  assert.ok(target && handle);
  const y = Math.min(target.y + 20, 700);
  assert.ok(y > target.y && y < target.y + target.height);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 50, y, { steps: 8 });
  await page.mouse.up();
  assert.deepEqual(await page.locator('legend').allTextContents(), ['1. Notes', '2. Photos']);

  await page.getByRole('button', { name: 'Remove · 2. Photos' }).click();
  await page.getByRole('button', { name: 'Undo removal' }).click();
  await page.getByLabel('Show on profile').last().uncheck();
  assert.equal(await page.getByLabel('Display name', { exact: true }).inputValue(), 'Pat & Robin');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);

  await page.getByRole('button', { name: 'Preview publication' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Notes', { exact: true }).waitFor();
  assert.equal(await dialog.getByText('Photos', { exact: true }).count(), 0);
  assert.match(await (await fetch(fixture.origin + '/profile')).text(), /まだ公開されていません/);

  let endpointHits = 0;
  let resolveDelay: (() => void) | undefined;
  const delay = new Promise<void>((resolve) => { resolveDelay = resolve; });
  const routeOnce = async (route: Route) => {
    endpointHits += 1;
    await delay;
    await route.fulfill({ status: 503 });
  };
  await page.route('**/profile/admin/api', routeOnce);
  await dialog.getByRole('button', { name: 'Save and publish' }).click();
  await dialog.getByText('Publishing…', { exact: true }).first().waitFor();
  await dialog.locator('#confirm-publish').press('Enter');
  assert.ok(resolveDelay);
  resolveDelay();
  await dialog.getByText('Could not confirm publication.', { exact: false }).waitFor();
  assert.equal(endpointHits, 1);
  assert.equal(await dialog.getByText('Pat & Robin', { exact: true }).count(), 1);
  await page.unroute('**/profile/admin/api', routeOnce);
  await dialog.getByRole('button', { name: 'Save and publish' }).click();
  await page.getByText('Changes published', { exact: true }).waitFor();

  await page.reload();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await page.getByLabel('Display name', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Display name', { exact: true }).inputValue(), 'Pat & Robin');
  await page.getByRole('button', { name: 'Preview publication' }).click();
  assert.equal(await dialog.getByRole('button', { name: 'Save and publish' }).isDisabled(), true);
  await dialog.getByText('https://example.com/notes', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Back to editing' }).click();
  await page.getByLabel('Destination URL').first().fill('https://example.com/new-notes');
  await page.getByRole('button', { name: 'Preview publication' }).click();
  await dialog.getByText('https://example.com/new-notes', { exact: true }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Save and publish' }).isDisabled(), false);
  await dialog.getByRole('button', { name: 'Back to editing' }).click();

  const visitor = await browser.newContext({ locale: 'ja-JP', javaScriptEnabled: false });
  const publicPage = await visitor.newPage();
  await publicPage.route('https://images.snkisk.com/**', (route) => route.abort());
  await publicPage.goto(fixture.origin + '/profile');
  assert.equal(await publicPage.getByRole('heading', { name: 'Pat & Robin' }).count(), 1);
  assert.equal(await publicPage.getByRole('link', { name: 'Notes' }).count(), 1);
  assert.equal(await publicPage.getByText('Photos').count(), 0);
  const share = publicPage.locator('.share summary');
  assert.equal(await share.getAttribute('aria-label'), 'プロフィールを共有');
  await share.focus();
  await publicPage.keyboard.press('Enter');
  assert.equal(await publicPage.getByRole('link', { name: profileURL }).getAttribute('href'), profileURL);
  await visitor.route('https://**/*', route => route.fulfill({ contentType: 'text/html', body: 'Destination' }));
  for (const selector of ['.share-content a', '.public-links a', '.profile-footer a']) {
    const link = publicPage.locator(selector);
    const destination = await link.getAttribute('href');
    assert.equal(await link.getAttribute('title'), '新しいタブで開く');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    const [tab] = await Promise.all([publicPage.waitForEvent('popup'), link.press('Enter')]);
    assert.ok(destination);
    await tab.waitForURL(destination);
    assert.equal(await tab.evaluate(() => window.opener === null), true);
    assert.equal(publicPage.url(), fixture.origin + '/profile');
    await tab.close();
  }
  const qr = publicPage.getByRole('img', { name: 'プロフィールのURLを開くQRコード' });
  await qr.waitFor();
  assert.equal(await qr.evaluate((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0), true);
  if (process.env['PROFILE_EVIDENCE_DIR']) {
    await page.screenshot({ path: process.env['PROFILE_EVIDENCE_DIR'] + '/admin-mobile-dark.png', fullPage: true });
    await publicPage.screenshot({ path: process.env['PROFILE_EVIDENCE_DIR'] + '/public-desktop-light.png' });
    await qr.screenshot({ path: process.env['PROFILE_EVIDENCE_DIR'] + '/profile-qr.png' });
  }
});

test('profile uses the browser language and follows the OS appearance without selectors', async (t) => {
  const fixture = await profileBrowserFixture(t.mock);
  t.after(() => fixture.close());
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(() => browser.close());
  const context = await browser.newContext({ locale: 'fr-CA', viewport: { width: 320, height: 760 }, colorScheme: 'light' });
  const page = await context.newPage();
  for (const path of ['/profile', '/profile/admin']) {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(fixture.origin + path);
    const root = page.locator('html');
    assert.equal(await root.getAttribute('lang'), 'ja');
    assert.equal(await root.getAttribute('dir'), 'ltr');
    assert.deepEqual(await page.getByRole('combobox').evaluateAll(nodes => nodes.map(node => node.id)),
      path === '/profile/admin' ? ['githubDigestMode'] : []);
    assert.equal(await root.evaluate((node) => getComputedStyle(node).colorScheme), 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    assert.equal(await root.evaluate((node) => getComputedStyle(node).colorScheme), 'dark');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), []);
  }
});

test('preview and public rows show the same destinations at a compact scale', async (t) => {
  const fixture = await profileBrowserFixture(t.mock);
  t.after(() => fixture.close());
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 800 } });
  await page.route('https://images.snkisk.com/**', route => route.fulfill({
    path: 'public/profile-assets/profile-background.webp', contentType: 'image/webp',
  }));
  await page.goto(fixture.origin + '/profile/admin');
  await page.getByLabel('Display name', { exact: true }).fill('新快速');
  const titles = ['Note', 'X', 'GitHub', 'Facebook'];
  const urls = titles.map(title => 'https://example.com/' + title + '?a=1&b=2');
  for (const [i, title] of titles.entries()) {
    await page.getByRole('button', { name: 'Add link' }).click();
    await page.getByLabel('Link label').last().fill(title);
    const url = urls[i];
    assert.ok(url);
    await page.getByLabel('Destination URL').last().fill(url);
  }
  await page.getByRole('button', { name: 'Preview publication' }).click();
  const card = page.locator('.profile-card');
  const metrics = () => card.evaluate(node => [...node.querySelectorAll('.portrait, .identity > div > :first-child, .public-links li, .link-url, .outgoing-icon')]
    .map(el => [getComputedStyle(el).fontSize,
      'offsetWidth' in el ? el.offsetWidth : undefined, 'offsetHeight' in el ? el.offsetHeight : undefined]));
  const preview = await metrics();
  assert.deepEqual(await card.locator('.link-url').allTextContents(), urls);
  assert.equal(await card.locator('a').count(), 0);
  const evidence = process.env['PROFILE_EVIDENCE_DIR'];
  if (evidence) await page.screenshot({ path: evidence + '/preview.png' });
  await page.getByRole('button', { name: 'Save and publish' }).click();
  await page.getByText('Changes published', { exact: true }).waitFor();
  await page.goto(fixture.origin + '/profile');
  assert.deepEqual(await metrics(), preview);
  assert.deepEqual(await card.locator('.link-url').allTextContents(), urls);
  assert.deepEqual(await card.locator('a').evaluateAll(rows => rows.map(a => a instanceof HTMLAnchorElement ? a.href : null)), urls);
  assert.ok(await card.evaluate(node => node.getBoundingClientRect().bottom <= innerHeight));
  if (evidence) await page.screenshot({ path: evidence + '/public.png' });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark' });
  if (evidence) await page.screenshot({ path: evidence + '/narrow.png', fullPage: true });
  await card.locator('.link-url').first().evaluate(el => {
    el.textContent += 'a'.repeat(256);
    document.documentElement.style.fontSize = '200%';
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});

test('publish an announcement and a linked post, filter the timeline and measure a digest once', async t => {
  const fixture = await profileBrowserFixture(t.mock);
  t.after(() => fixture.close());
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(() => browser.close());
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await context.route('https://**/*', route => route.fulfill({ path: 'public/profile-assets/profile-background.webp', contentType: 'image/webp' }));
  const page = await context.newPage();
  await page.goto(fixture.origin + '/profile/admin');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.getByLabel('Display name', { exact: true }).fill('新快速');
  await click('Add link');
  await page.getByLabel('Link label').fill('GitHub');
  await page.getByLabel('Destination URL').fill('https://github.com/Special-Rapid');
  await click('Add announcement');
  await page.getByLabel('Headline').fill('週末のお知らせ');
  const body = '<SCRIPT>example</SCRIPT> & <b>文字</b>';
  await page.getByLabel('Body (optional)').fill(body);
  await page.getByLabel('Post date').fill('2026-12-12T12:00');
  await click('Add post');
  await page.getByLabel('Service name').fill('Instagram');
  await page.getByLabel('Headline').last().fill('京都を散歩');
  await page.getByLabel('Post URL').fill('https://example.org/walk');
  await page.getByLabel('Cover URL').last().fill('https://example.org/picture');
  await page.getByLabel('Post date').last().fill('2026-12-11T14:00');
  await click('Preview publication');
  const dialog = page.getByRole('dialog');
  await dialog.getByText('週末のお知らせ').waitFor();
  assert.equal(await dialog.locator('[data-source="notice"] p').textContent(), body);
  assert.equal(await dialog.locator('.post script, .post b').count(), 0);
  assert.equal(await dialog.locator('a').count(), 0);
  await click('Save and publish');
  await page.getByText('Changes published', { exact: true }).waitFor();
  await page.reload();
  assert.equal(await page.getByLabel('Headline').first().inputValue(), '週末のお知らせ');
  const db = fixture.env.PROFILE_DB;
  const digest = { title: 'プロフィールのリンクを見やすく', summary: 'リンク先を表示しました。',
    repos: [{ repo: 'Special-Rapid/snkisk.com', url: 'https://github.com/Special-Rapid/snkisk.com/pull/41', detail: 'URLを表示' }] };
  await db.prepare("INSERT INTO profile_digests VALUES ('2026-12-12','test',0,?)").bind(JSON.stringify(digest)).run();
  const view = page.waitForResponse(res => res.url().endsWith('/measure/view'));
  await page.goto(fixture.origin + '/profile');
  assert.equal((await view).status(), 200);
  assert.deepEqual(await page.locator('.post h4').allTextContents(), [digest.title, '週末のお知らせ', '京都を散歩']);
  assert.equal(await page.locator('[data-source="notice"] p').textContent(), body);
  assert.equal(await page.locator('[data-source="notice"] :is(script,b,a)').count(), 0);
  await click('Announcement');
  assert.equal(await page.locator('.post-day:visible').count(), 1);
  await click('All');
  const follow = page.waitForResponse(res => res.url().endsWith('/measure/click'));
  const [tab] = await Promise.all([page.waitForEvent('popup'), page.locator('[data-digest] a').first().click()]);
  await tab.close();
  assert.equal((await follow).status(), 200);
  assert.deepEqual({ ...await db.prepare('SELECT count(*) AS n,sum(clicked) AS c FROM profile_exposures').first() }, { n: 1, c: 1 });
  for (const width of [1440, 390, 382, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
    const assertSingleRow = () => page.waitForFunction(() => {
      const bar = document.querySelector('.filters');
      if (!bar) return false;
      const visible = [...bar.children].filter(el => !('hidden' in el && el.hidden));
      const rects = visible.map(el => el.getBoundingClientRect());
      const first = rects[0];
      return !!first && document.documentElement.scrollWidth <= innerWidth && bar.scrollWidth <= bar.clientWidth
        && rects.every(rect => rect.height >= 44 && Math.abs(rect.y - first.y) < 1);
    });
    await assertSingleRow();
    if (await page.locator('.filters select').isVisible()) {
      await page.locator('.filters select').selectOption('GitHub');
    } else {
      await click('GitHub');
    }
    await assertSingleRow();
    assert.deepEqual(await page.locator('.post:visible h4').allTextContents(), [digest.title]);
    await click('All');
    if (process.env['PROFILE_EVIDENCE_DIR']) await page.screenshot({ path: process.env['PROFILE_EVIDENCE_DIR'] + '/feed-' + width + '.png', fullPage: true });
  }
});

test('recent posts switches preserve independent preferences and preview visibility', async t => {
  const fixture = await profileBrowserFixture(t.mock);
  t.after(() => fixture.close());
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(() => browser.close());
  const profile = { name: '新快速', bio: '', image: '', links: [],
    posts: [{ source: 'notice', title: 'お知らせ本文', date: '2026-12-11T14:00', url: '', image: '', summary: '' }] };
  await fixture.env.PROFILE_DB.prepare('UPDATE personal_profile SET document=? WHERE id=1').bind(JSON.stringify(normalizeProfile(profile))).run();
  for (const [locale, colorScheme, width] of [['ja-JP','light',320], ['en-US','dark',1440]] as const) {
    const page = await browser.newPage({ locale, colorScheme, viewport: { width, height: 800 } });
    await page.goto(fixture.origin + '/profile/admin');
    const master = page.getByRole('switch', { name: /最近の投稿を表示|Show recent posts/ });
    const digest = page.getByRole('switch', { name: /GitHub/ });
    const preview = () => page.locator('#show-preview').click();
    const save = async () => {
      await page.locator('#confirm-publish').click();
      await page.locator('dialog').waitFor({ state: 'hidden' });
      await page.reload();
      await master.waitFor();
    };
    await master.waitFor();
    assert.equal(await master.isChecked(), true);
    assert.equal(await digest.isChecked(), true);
    await preview();
    assert.ok(await page.locator('#confirm-publish').isDisabled());
    await page.locator('#close-preview').click();
    const ai = page.getByRole('switch', { name: /AI/ });
    const mode = page.getByRole('combobox', { name: /GitHub/ });
    assert.equal(await ai.isChecked(), true);
    assert.equal(await mode.inputValue(), 'ab');
    await ai.press('Space');
    const bounds = await mode.boundingBox();
    assert.ok(bounds && bounds.height >= 44);
    await mode.selectOption('B');
    await preview();
    assert.match(await page.locator('#feed-preview').textContent() ?? '', /OpenAI.*B固定|OpenAI.*B only/);
    await page.locator('#close-preview').click();
    await digest.press('Space');
    await preview();
    assert.equal(await page.locator('#preview-card .post').count(), 1);
    await page.locator('#close-preview').click();
    await page.locator('.feed-settings label').first().click();
    await preview();
    assert.equal(await page.locator('#preview-card .post').count(), 0);
    await save();
    assert.equal(await master.isChecked(), false);
    assert.equal(await digest.isChecked(), false);
    assert.equal(await page.locator('[data-post-field="title"]').inputValue(), 'お知らせ本文');
    assert.equal(await ai.isChecked(), false);
    assert.equal(await mode.inputValue(), 'B');
    await master.press('Space');
    assert.equal(await digest.isChecked(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (process.env['PROFILE_EVIDENCE_DIR']) await page.locator('.feed-settings').screenshot({
      path: process.env['PROFILE_EVIDENCE_DIR'] + '/switch-' + width + '.png' });
    await preview();
    await save();
    assert.equal(await digest.isChecked(), false);
    await digest.press('Space');
    await mode.selectOption('A');
    await preview();
    await save();
    assert.equal(await digest.isChecked(), true);
    assert.equal(await ai.isChecked(), false);
    assert.equal(await mode.inputValue(), 'A');
    await mode.selectOption('ab');
    await ai.press('Space');
    await preview();
    await save();
    assert.equal(await ai.isChecked(), true);
    assert.equal(await mode.inputValue(), 'ab');
    await page.close();
  }
});

test('fixed digest layouts preserve repository links and do not count disclosure or navigation', async t => {
  const fixture = await profileBrowserFixture(t.mock);
  t.after(() => fixture.close());
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(() => browser.close());
  const db = fixture.env.PROFILE_DB;
  const repos = ['Special-Rapid/demo', 'other/demo', 'Special-Rapid/site', 'other/long-name', 'Special-Rapid/test']
    .map(repo => ({ repo, url: 'https://github.com/' + repo + '/issues/1', detail: repo + '：変更を確認' }));
  const digest = { title: '見出しを調整', summary: '見出しを短くしました。', repos };
  await db.prepare("INSERT INTO profile_digests VALUES ('2026-12-12','test',0,?)").bind(JSON.stringify(digest)).run();
  const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 320, height: 800 } });
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/measure/')) requests.push(request.url()); });
  await page.context().route('https://github.com/**', route => route.fulfill({ body: 'fixture' }));
  for (const githubDigestMode of ['A', 'B']) {
    const profile = normalizeProfile({ name: 'Example', image: '', bio: '', githubAiEnabled: false, githubDigestMode,
      links: [{ label: 'GitHub', url: 'https://github.com/Special-Rapid', icon: '', visible: true }] });
    await db.prepare('UPDATE personal_profile SET document=? WHERE id=1').bind(JSON.stringify(profile)).run();
    await page.goto(fixture.origin + '/profile');
    await page.locator('[data-digest]').waitFor({ timeout: 3000 });
    assert.equal(await page.locator('.activity-art').count(), Number(githubDigestMode === 'A'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  }
  const links = page.locator('.repo-list a:visible');
  assert.equal(await links.count(), 3);
  assert.deepEqual(await links.locator('strong').allTextContents(), ['demo', 'other/demo', 'site']);
  assert.equal(await links.first().locator('span').first().textContent(), '変更を確認');
  const more = page.locator('.repo-list summary');
  await more.press('Enter');
  assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a instanceof HTMLAnchorElement ? a.href : null)), repos.map(r => r.url));
  const [tab] = await Promise.all([page.waitForEvent('popup'), links.last().click()]);
  await tab.close();
  await more.press('Space');
  assert.equal(await links.count(), 3);
  assert.deepEqual(requests, []);
});

test('copy by keyboard reports success and denial without duplicating pending writes', async t => {
  const fixture = await profileBrowserFixture(t.mock);
  t.after(() => fixture.close());
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(() => browser.close());
  const profile = normalizeProfile({ name: 'Example', bio: '', image: '', links: [], posts: [] });
  await fixture.env.PROFILE_DB.prepare('UPDATE personal_profile SET document=? WHERE id=1').bind(JSON.stringify(profile)).run();
  for (const [locale, success, failure] of [
    ['ja-JP', 'URLをコピーしました', 'URLを選択してコピーしてください'],
    ['en-US', 'URL copied', 'Select and copy the URL'],
  ] as const) {
    const page = await browser.newPage({ locale });
    await page.addInitScript(() => {
      window.writes = [];
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText(value: string) {
          if (!window.writes) throw new Error("Missing clipboard fixture");
          window.writes.push(value);
          return new Promise<void>((resolve, reject) => { window.finish = ok => ok ? resolve() : reject(new Error('denied')); });
        },
      } });
    });
    await page.goto(fixture.origin + '/profile');
    await page.locator('.share summary').press('Enter');
    const button = page.locator('#copy-url');
    for (const ok of [true, false]) {
      await button.press('Enter');
      await button.press('Enter');
      assert.equal(await button.getAttribute('aria-busy'), 'true');
      assert.deepEqual(await page.evaluate(() => window.writes), ok ? [profileURL] : [profileURL, profileURL]);
      await page.evaluate(value => {
        if (!window.finish) throw new Error('Missing clipboard operation');
        window.finish(value);
      }, ok);
      await page.locator('#copy-url:not([aria-busy])').waitFor();
      assert.equal(await page.locator('#copy-status').textContent(), ok ? success : failure);
    }
    await page.close();
  }
});

test('invalid responses keep the editor closed or preserve the pending preview', async t => {
  const fixture = await profileBrowserFixture(t.mock);
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(async () => {
    await browser.close();
    await fixture.close();
  });
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(6000);
  await page.route('https://**/*', route => route.abort());
  const pattern = '**/profile/admin/api*';
  await page.route(pattern, route => route.fulfill({ json: { revision: 2, profile: null } }));
  await page.goto(fixture.origin + '/profile/admin');
  await page.locator('#retry-load').waitFor();
  assert.equal(await page.locator('#editor').isVisible(), false);
  await page.unroute(pattern);
  await page.locator('#retry-load').click();
  const name = page.getByLabel('Display name', { exact: true });
  await name.fill('Pending example');
  await page.getByRole('button', { name: 'Preview publication' }).click();
  const confirm = page.locator('#confirm-publish');
  for (const mismatch of ['revision', 'document']) {
    await page.route(pattern, route => {
      const request: unknown = route.request().postDataJSON();
      assert.ok(object(request));
      const { profile, revision } = request;
      assert.ok(object(profile));
      assert.equal(revision, 0);
      assert.equal(profile['name'], 'Pending example');
      if (mismatch === 'document') profile['name'] = 'Wrong example';
      return route.fulfill({ json: { revision: mismatch === 'revision' ? 2 : 1, profile } });
    });
    await confirm.click();
    await page.locator('#publication-status').filter({ hasText: 'Could not confirm publication.' }).waitFor();
    assert.equal(await name.inputValue(), 'Pending example');
    assert.equal(await page.getByRole('dialog').isVisible(), true);
    await page.unroute(pattern);
  }
  await confirm.click();
  await page.getByText('Changes published', { exact: true }).waitFor();
});

test('changing only the digest mode marks edits and stale recovery cannot clear the draft', async t => {
  const fixture = await profileBrowserFixture(t.mock);
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  t.after(async () => {
    await browser.close();
    await fixture.close();
  });
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(6000);
  await page.route('https://**/*', route => route.abort());
  const original = normalizeProfile({ name: 'Original', image: '', bio: '', links: [] });
  assert.ok(original);
  let snapshot: { revision: number; profile: ReturnType<typeof normalizeProfile> } = { revision: 5, profile: original };
  await page.route('**/profile/admin/api*', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 409 }) : route.fulfill({ json: snapshot }));
  await page.goto(fixture.origin + '/profile/admin');
  await page.locator('#githubDigestMode').selectOption('A');
  assert.equal(await page.locator('#edit-status').textContent(), 'Unpublished changes');
  const name = page.getByLabel('Display name', { exact: true });
  await name.fill('Draft');
  await page.locator('#show-preview').click();
  await page.locator('#confirm-publish').click();
  const latest = page.locator('#load-latest');
  await latest.waitFor();
  for (const revision of [0, 4, 5]) {
    snapshot = { revision, profile: revision ? { ...original, name: 'Stale' } : null };
    const received = page.waitForResponse(r => r.url().endsWith('?report'));
    await latest.click();
    await received;
    await page.locator('#publication-status').filter({ hasText: 'Could not load' }).waitFor();
    assert.equal(await name.inputValue(), 'Draft');
    assert.equal(await page.getByRole('dialog').isVisible(), true);
  }
  snapshot = { revision: 6, profile: { ...original, name: 'Newer' } };
  await latest.click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(await name.inputValue(), 'Newer');
});
