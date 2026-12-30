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
      const photos = Array.from({ length: 4 }, (_, i) => ({
        ...preview, file: 'frame' + i + '.png', alt: { ja: '画面' + i, en: 'Screen ' + i },
      }));
      const listing = { ...catalog, epoch: 7, items: [work], reel: [] };
      const galleryUrl = feed.replace('/v1/', '/v2/');
      const photoUrls = photos.map((item) => imageUrl.replace('preview.png', item.file));
      let frameHold: Promise<void> | undefined;
      let galleryHold: Promise<void> | undefined;
      let images = 0;
      let reads = 0;
      let hold: Promise<void> | undefined;
      await page.route('**/*', async (route) => {
        const request = route.request();
        if (new URL(request.url()).origin === origin) return route.continue();
        if (request.url() === galleryUrl) {
          const valid = snapshot === listing;
          const epoch = listing.epoch;
          if (galleryHold) await galleryHold;
          return route.fulfill({
            status: valid ? 200 : 503,
            body: JSON.stringify({ ...listing, epoch, schemaVersion: 2, items: [{ ...work, gallery: photos }] }),
            contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
          });
        }
        if (![feed, imageUrl, ...photoUrls].includes(request.url())) return route.abort();
        const headers = await request.allHeaders();
        if (headers['referer'] || headers['cookie'] || request.method() !== 'GET')
          errors.push('unexpected metadata');
        if (request.url() === imageUrl || photoUrls.includes(request.url())) {
          images++;
          if (frameHold) await frameHold;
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
      hold = new Promise<void>((resolve) => {
        resume = resolve;
      });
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
      await page.locator('ol li > div > div').waitFor({ state: 'detached' });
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
      assert.ok(
        await links.first().evaluate((link) => {
          const row = link.closest('li')?.getBoundingClientRect();
          const rect = link.getBoundingClientRect();
          return (
            row &&
            rect.top >= row.top &&
            rect.bottom <= row.bottom &&
            rect.left >= row.left &&
            rect.right <= row.right
          );
        }),
        'expanded link must remain inside its row',
      );
      assert.equal(await image.count(), 0);
      // The text and link must be usable before either the gallery or its images arrive.
      let sendMetadata: (() => void) | undefined;
      let sendPixels: (() => void) | undefined;
      galleryHold = new Promise<void>((resolve) => { sendMetadata = resolve; });
      frameHold = new Promise<void>((resolve) => { sendPixels = resolve; });
      const metadataRequest = page.waitForRequest(galleryUrl);
      snapshot = listing;
      await refresh();
      await metadataRequest;
      await page.getByRole('link', { name: work.name.en }).waitFor();
      const rowHeight = () => page.locator('ol li').first().evaluate((row) => row.getBoundingClientRect().height);
      const reserved = await rowHeight();
      const imageRequest = page.waitForRequest((req) => photoUrls.includes(req.url()));
      sendMetadata?.();
      galleryHold = undefined;
      await page.locator('ol li > div > div > div').last().scrollIntoViewIfNeeded();
      await imageRequest;
      assert.equal(await rowHeight(), reserved);
      sendPixels?.();
      frameHold = undefined;
      await image.nth(3).waitFor({ state: 'visible' });
      assert.equal(await rowHeight(), reserved);
      assert.deepEqual(await image.evaluateAll((nodes) => nodes.map((el) => el.getAttribute('alt'))),
        photos.map((photo) => photo.alt.en));
      await check('gallery');
      await page.getByLabel('Language').selectOption('ja');
      await page.getByAltText('画面3').waitFor({ state: 'attached' });
      assert.equal(images, 6);
      let releaseGallery: (() => void) | undefined;
      galleryHold = new Promise<void>((resolve) => { releaseGallery = resolve; });
      const pendingGallery = page.waitForRequest(galleryUrl);
      await refresh();
      await pendingGallery;
      snapshot = { ...listing, epoch: 8, items: [] };
      await refresh();
      await links.first().waitFor({ state: 'detached' });
      releaseGallery?.();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await image.count(), 0);
      assert.equal(images, 6);
      galleryHold = undefined;
      let releaseFrames: (() => void) | undefined;
      frameHold = new Promise<void>((resolve) => { releaseFrames = resolve; });
      listing.epoch = 9;
      snapshot = listing;
      const pendingFrame = page.waitForRequest((req) => photoUrls.includes(req.url()));
      await refresh();
      await page.locator('ol li > div > div > div').last().scrollIntoViewIfNeeded();
      await pendingFrame;
      snapshot = { ...listing, epoch: 10, items: [second] };
      await refresh();
      await page.getByRole('link', { name: second.name.ja }).waitFor();
      releaseFrames?.();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await image.count(), 0);

      // A publication above the focused link must not leave keyboard users off screen.
      const studio = page.locator('#studio-title a');
      await studio.focus();
      const tall = { ...work, description: { ...work.description, ja: work.description.ja.repeat(48) } };
      snapshot = { ...listing, epoch: 11, items: [tall, second] };
      await refresh();
      await page.locator('#hello-title').waitFor();
      const inView = () => studio.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return el === document.activeElement && rect.top >= 0 && rect.bottom <= innerHeight;
      });
      assert.ok(await inView());
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      assert.equal(await inView(), false);
      snapshot = { ...listing, epoch: 12, items: [{ ...tall, name: second.name }, second] };
      await refresh();
      await page.locator('#hello-title').getByText(second.name.ja).waitFor();
      assert.ok(await studio.evaluate((el) => el === document.activeElement && scrollY === 0));
      assert.deepEqual(errors, []);
      await page.close();
    }
    const page = await browser.newPage({
      locale: 'ja-JP',
      reducedMotion: 'no-preference',
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const longName = '長い作品名'.repeat(64);
    const longWork = {
      ...second,
      name: { ...second.name, ja: longName },
      description: { ...second.description, ja: '説明'.repeat(2000) },
    };
    let live: unknown = { ...catalog, items: [longWork, work] };
    let reads = 0;
    let hold: Promise<void> | undefined;
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (new URL(url).origin === origin) return route.continue();
      if (url !== feed) return route.abort();
      reads++;
      const value = live;
      if (hold) await hold;
      await route.fulfill({
        status: value ? 200 : 503,
        json: value ?? {},
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    });
    await page.goto(origin);
    const stage = page.locator('[data-phase]');
    const pause = page.getByRole('button', { name: '一時停止' });
    const replay = page.getByRole('button', { name: 'もう一度再生' });
    const refresh = () =>
      page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    const evidence = async (name: string) => {
      const dir = process.env['CATALOG_EVIDENCE'];
      if (dir)
        await page.screenshot({
          path: dir + '/' + engine.name() + '-reel-' + name + '.png',
          fullPage: false,
        });
    };
    await page.locator('[data-scene="hello"][data-phase="playing"] svg').waitFor();
    assert.equal(await page.locator('ol a').first().getAttribute('href'), second.url);
    await pause.click();
    const svg = stage.locator('svg');
    const still = await svg.innerHTML();
    await refresh();
    await evidence('paused');
    assert.equal(await svg.innerHTML(), still);
    await page.getByRole('button', { name: '再開' }).click();
    const caption = page.locator('section[aria-label=作品映像] a');
    const checkTarget = async (url: string) => {
      await caption.focus();
      await page.waitForTimeout(3500);
      assert.equal(await caption.evaluate((el) => el === document.activeElement), true);
      await caption.evaluate((el) =>
        el.addEventListener(
          'click',
          (event) => {
            event.preventDefault();
            el.setAttribute('data-target', el.getAttribute('href') ?? '');
          },
          { once: true },
        ),
      );
      await page.keyboard.press('Enter');
      assert.equal(await caption.getAttribute('data-target'), url);
      await pause.focus();
    };
    const listTop = () => page.locator('h1').evaluate((el) => el.getBoundingClientRect().top + scrollY);
    const beforeEnd = await listTop();
    await checkTarget(work.url);
    await page.locator('[data-phase="joining"]').waitFor();
    await evidence('joining');
    await page.locator('[data-scene="studio"][data-phase="playing"]').waitFor();
    assert.equal(await listTop(), beforeEnd);
    assert.equal(await page.locator('ol a').first().textContent(), longName + ' ↗');
    await evidence('long');
    await checkTarget(second.url);
    await caption.waitFor({ state: 'detached' });
    assert.equal(await pause.evaluate((el) => el === document.activeElement), true);
    await replay.waitFor();
    await evidence('end');
    assert.equal(await svg.count(), 0);
    assert.equal(await listTop(), beforeEnd);
    live = { ...catalog, epoch: 2, items: [work], reel: ['hello'] };
    await refresh();
    const play = page.getByRole('button', { name: '作品映像を再生' });
    await play.waitFor();
    assert.equal(await page.locator('ol a').count(), 1);
    assert.equal(await svg.count(), 0);
    assert.equal(await page.locator('a[href="' + second.url + '"]').count(), 0);
    assert.ok(await page.locator('h1').evaluate((el) => el === document.activeElement));
    let resume: (() => void) | undefined;
    hold = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const started = page.waitForRequest(feed);
    await play.click();
    await started;
    await page.getByText('映像を準備しています…').waitFor();
    await page.getByRole('button', { name: '一覧へ移動' }).click();
    assert.ok(resume);
    resume();
    hold = undefined;
    await replay.waitFor();
    await evidence('skip');
    assert.equal(await svg.count(), 0);
    await replay.click();
    await svg.waitFor();
    await pause.focus();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stage.waitFor({ state: 'detached' });
    assert.equal(await page.locator('#projects:focus').count(), 1);
    assert.equal(await page.locator('ol a').count(), 1);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await play.click();
    await svg.waitFor();
    live = null;
    await refresh();
    await page.getByRole('button', { name: '再読み込み' }).waitFor();
    assert.equal(await svg.count(), 0);
    live = { ...catalog, epoch: 3, reel: [] };
    await page.getByRole('button', { name: '再読み込み' }).click();
    await page.locator('ol').waitFor();
    assert.equal(await stage.count(), 0);
    assert.ok(reads >= 8);
    const bridge = {
      service: 'bridge',
      revision: 'a'.repeat(64),
      sha256: 'b'.repeat(64),
      version: '1.0.0',
      engine: '1.0.0',
    };
    live = { ...catalog, epoch: 4, transitions: [{ from: 'hello', to: 'studio', motion: bridge }] };
    let retired = false;
    await page.route('**/motion.json', async (route) => {
      await page.evaluate(() => {
        const stage = document.querySelector('[data-phase]');
        if (!stage) throw new Error('Missing stage');
        new MutationObserver(() => {
          if (stage.getAttribute('data-phase') === 'joining') document.body.dataset['stale'] = 'yes';
        }).observe(stage, { attributes: true, attributeFilter: ['data-phase'] });
      });
      live = { ...catalog, epoch: 5, items: [], reel: [] };
      retired = true;
      await route.abort();
    });
    await refresh();
    await play.click();
    await stage.waitFor();
    await stage.waitFor({ state: 'detached' });
    assert.ok(retired);
    assert.equal(await page.locator('body').getAttribute('data-stale'), null);
    assert.equal(await page.locator('ol a').count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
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
