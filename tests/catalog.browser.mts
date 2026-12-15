import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, firefox, webkit } from 'playwright';
import { preview } from 'vite';

const feed = 'https://motion-cdn.snkisk.com/v1/catalog.json';
const work = {
  id: 'hello',
  name: { ja: 'まちの図書館', en: 'Community library' },
  description: {
    ja: '地図から近くの図書館を探し、今日の開館時間を調べられます。',
    en: 'Find a library on the map and check when it closes today.',
  },
  accent: '#3199b3',
  featured: false,
  url: 'https://library.snkisk.com/',
  motion: null,
  preview: null,
};
const second = {
  ...work,
  id: 'studio',
  name: { ja: '音の標本室', en: 'Sound archive' },
  description: {
    ja: '街で録音した音を、季節や場所からたどれます。',
    en: 'Browse field recordings by season and place.',
  },
  url: 'https://studio.snkisk.com/',
  accent: null,
};
const catalog = {
  schemaVersion: 1,
  epoch: 1,
  items: [second, work],
  reel: ['hello', 'studio'],
  transitions: [],
};

test('catalog build follows public state, independent ordering and display preferences', async (t) => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } });
  t.after(() => {
    server.httpServer.close();
  });
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const engine =
    process.env['CATALOG_BROWSER'] === 'webkit'
      ? webkit
      : process.env['CATALOG_BROWSER'] === 'firefox'
        ? firefox
        : chromium;
  const browser = await engine.launch(engine === chromium ? { channel: 'chromium' } : {});
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({
        locale: 'ja-JP',
        viewport: { width, height: 800 },
        colorScheme: 'light',
        reducedMotion: width === 320 ? 'reduce' : 'no-preference',
        serviceWorkers: 'block',
      });
      page.setDefaultTimeout(8000);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4AWMAAQAABQABNtCI3QAAAABJRU5ErkJggg==',
        'base64',
      );
      const preview = {
        service: 'hello',
        revision: 'a'.repeat(64),
        engine: '1.0.0',
        version: '1.0.0',
        sha256: createHash('sha256').update(png).digest('hex'),
        file: 'preview.png',
      };
      const imageUrl =
        'https://motion-cdn.snkisk.com/motion/hello/1.0.0/' + preview.revision + '/preview.png';
      let snapshot: unknown = catalog;
      let images = 0;
      let reads = 0;
      let hold: Promise<void> | undefined;
      await page.route('**/*', async (route) => {
        const request = route.request();
        if (new URL(request.url()).origin === origin) return route.continue();
        if (request.url() !== feed && request.url() !== imageUrl) return route.abort();
        const headers = await request.allHeaders();
        if (headers['referer'] || headers['cookie'] || request.method() !== 'GET')
          errors.push('unexpected metadata');
        if (request.url() === imageUrl) {
          images++;
          return route.fulfill({
            body: png,
            contentType: 'image/png',
            headers: { 'Access-Control-Allow-Origin': '*' },
          });
        }
        reads++;
        if (hold) await hold;
        return route.fulfill({
          status: snapshot ? 200 : 503,
          json: snapshot ?? {},
          headers: { 'Access-Control-Allow-Origin': '*' },
        });
      });
      await page.goto(origin + '/#hello-title');
      const links = page.locator('ol a');
      const check = async (state: string) => {
        assert.ok(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              [...document.querySelectorAll('h1, h2, a, p, select')].every(
                (el) => el.getBoundingClientRect().right <= innerWidth + 1,
              ),
          ),
        );
        const dir = process.env['CATALOG_EVIDENCE'];
        if (dir)
          await page.screenshot({
            path: dir + '/' + engine.name() + '-' + width + '-' + state + '.png',
            fullPage: true,
          });
      };
      await links.first().waitFor();
      assert.equal(await links.first().getAttribute('href'), second.url);
      assert.equal(await page.locator('h1').textContent(), '作品一覧 (2)');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'hello-title');
      await check('ja');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.locator('main[data-theme="dark"]').waitFor();
      await page.getByLabel('言語').selectOption('en');
      await page.getByLabel('Theme').selectOption('light');
      await page.reload();
      await page.getByRole('link', { name: 'Community library' }).waitFor();
      await page.locator('main[data-theme="light"]').waitFor();
      await page.getByLabel('Theme').selectOption('dark');
      await check('en');
      const refresh = () =>
        page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
      await links.first().focus();
      await page.keyboard.press(engine === webkit && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
      assert.ok(await links.last().evaluate((el) => el === document.activeElement));
      snapshot = { ...catalog, epoch: 2, items: [], reel: [] };
      await refresh();
      await page.getByText('No projects are currently published.').waitFor();
      assert.ok(await page.locator('h1').evaluate((el) => el === document.activeElement));
      assert.equal(await links.count(), 0);
      snapshot = catalog;
      await refresh();
      const retry = page.getByRole('button', { name: 'Try again' });
      await retry.waitFor();
      assert.equal(await links.count(), 0);
      snapshot = null;
      const before = reads;
      let resume: (() => void) | undefined;
      hold = new Promise<void>(resolve => { resume = resolve; });
      const request = page.waitForRequest(feed);
      await retry.click();
      await request;
      await page.getByText('Loading projects…').waitFor();
      assert.equal(await retry.count(), 0);
      await page.keyboard.press('Enter');
      await check('pending');
      assert.equal(reads, before + 1);
      assert.ok(resume);
      resume();
      hold = undefined;
      await retry.waitFor();
      await check('offline');
      snapshot = { ...catalog, epoch: 3 };
      await retry.click();
      await links.first().waitFor();
      snapshot = { ...catalog, epoch: 4, items: [{ ...work, preview }], reel: ['hello'] };
      await refresh();
      const image = page.locator('ol img');
      await image.evaluate((el) => {
        if (!(el instanceof HTMLImageElement)) throw new Error('missing preview');
        return el.decode();
      });
      assert.equal(images, 1);
      snapshot = {
        ...catalog,
        epoch: 5,
        items: [{ ...work, preview: { ...preview, sha256: '0'.repeat(64) } }],
        reel: ['hello'],
      };
      const fetched = page.waitForResponse(imageUrl);
      await refresh();
      await fetched;
      await image.waitFor({ state: 'detached' });
      assert.equal(images, 2);
      await page.addStyleTag({ content: 'html {font-size:200% !important}' });
      snapshot = {
        ...catalog,
        epoch: 6,
        items: [{ ...work, name: { ja: '作品', en: 'W'.repeat(160) } }],
        reel: [],
      };
      await refresh();
      await page.getByText(/W{160}/).waitFor();
      await check('expanded');
      assert.ok(await links.first().evaluate(link => {
        const row = link.closest('li')?.getBoundingClientRect();
        const rect = link.getBoundingClientRect();
        return row && rect.top >= row.top && rect.bottom <= row.bottom &&
          rect.left >= row.left && rect.right <= row.right;
      }), 'expanded link must remain inside its row');
      assert.equal(await image.count(), 0);
      assert.deepEqual(errors, []);
      await page.close();
    }
    const plain = await browser.newPage({ javaScriptEnabled: false });
    await plain.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    await plain.goto(origin);
    assert.equal(await plain.locator('a[href="/profile"]').count(), 1);
    assert.equal(await plain.locator('a[href="' + feed + '"]').count(), 1);
    assert.equal(await plain.locator('a[href*="go.snkisk.com"]').count(), 0);
  } finally {
    await browser.close();
  }
});
