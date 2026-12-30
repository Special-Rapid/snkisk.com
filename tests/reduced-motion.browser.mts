import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, webkit, type Browser, type Locator } from 'playwright';
import { preview } from 'vite';

const useWebKit = process.env['TEST_BROWSER'] === 'webkit';
const engine = useWebKit ? webkit : chromium;
const forwardTab = useWebKit && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
let browser: Browser;
let server: Awaited<ReturnType<typeof preview>>;
let origin: string;

before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } });
  const address = server.httpServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = 'http://127.0.0.1:' + address.port;
  browser = await engine.launch(useWebKit ? {} : { channel: 'chromium' });
}, { timeout: 20000 });

after(async () => {
  await browser?.close();
  if (server) await new Promise<void>((resolve, reject) => {
    server.httpServer.close(error => error ? reject(error) : resolve());
  });
});

const scenarios = [
  'initial-reduced', 'normal-skip', 'playback-focused', 'skip-focused', 'menu-focused',
  'paused-replay', 'open-preferences',
];

for (const width of [390, 1280]) {
  for (const locale of ['ja-JP', 'en-US']) {
    for (const scenario of scenarios) {
      test(`${scenario} at ${width}px in ${locale}`, { timeout: 18000 }, async () => {
        const context = await browser.newContext({
          viewport: { width, height: 820 },
          locale,
          reducedMotion: scenario === 'initial-reduced' ? 'reduce' : 'no-preference',
          serviceWorkers: 'block',
        });
        context.setDefaultTimeout(5000);
        try {
          const page = await context.newPage();
          await page.route('**/*', route =>
            new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
          );
          await page.goto(origin);

          const player = page.locator('[data-playback]');
          const playback = player.locator('button').first();
          const skip = player.locator('button', { hasText: '↓' });
          const menu = player.locator('summary');
          const projects = page.locator('#projects');
          const assertFocus = async (locator: Locator, label: string) => {
            assert.equal(await locator.evaluate(node => document.activeElement === node), true, label);
          };
          const tab = () => page.keyboard.press(forwardTab);
          const state = async (view: string, mode: string) => {
            await page.locator(`main[data-view="${view}"]`).waitFor();
            await page.locator(`[data-playback="${mode}"]`).waitFor();
          };
          const reduceMotion = async () => {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            try {
              await state('home', 'reduced');
            } catch (error) {
              const actualMode = await page.evaluate(() => ({
                reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
                hidden: document.hidden,
                playback: document.querySelector('[data-playback]')?.getAttribute('data-playback'),
                view: document.querySelector('main')?.getAttribute('data-view'),
              }));
              throw new Error('Reduced-motion transition did not settle: ' + JSON.stringify(actualMode), { cause: error });
            }
            await projects.waitFor();
            assert.equal(await player.locator('button').count(), 1);
          };
          await page.locator(`html[lang="${locale.slice(0, 2)}"]`).waitFor({state: 'attached'});

          if (scenario === 'paused-replay') {
            await state('film', 'playing');
            await tab();
            await assertFocus(playback, 'Pause should receive keyboard focus');
            await page.keyboard.press('Enter');
            await state('film', 'paused');
            await reduceMotion();
            await assertFocus(skip, 'Skip should receive focus from the removed Resume button');
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await state('home', 'finished');
            await assertFocus(skip, 'Restoring normal motion should retain focus on Skip');
            await page.keyboard.press('Shift+' + forwardTab);
            await assertFocus(playback, 'Replay should be available from Skip');
            await page.keyboard.press('Enter');
            await state('film', 'playing');
            await reduceMotion();
            await assertFocus(skip, 'Focus should transfer again after a replay');
            return;
          }

          if (scenario === 'open-preferences') {
            await state('film', 'playing');
            await skip.click();
            await state('home', 'finished');
            await menu.click();
            const theme = player.getByRole('combobox', { name: locale === 'ja-JP' ? 'テーマ' : 'Theme' });
            await theme.focus();
            await theme.selectOption('dark');
            await reduceMotion();
            await assertFocus(theme, 'Open preferences should keep focus when motion is reduced');
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await state('home', 'finished');
            await assertFocus(theme, 'Restoring normal motion should retain preferences focus');
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await page.reload();
            await state('home', 'reduced');
            assert.equal(await page.locator('main').getAttribute('data-theme'), 'dark');
            assert.equal(await page.locator('#projects ~ section a').count(), 4);
            return;
          }

          if (scenario === 'menu-focused') {
            await state('film', 'playing');
            await skip.click();
            await state('home', 'finished');
            await menu.focus();
            await reduceMotion();
            await assertFocus(menu, 'Menu should retain focus when motion is reduced');
            return;
          }

          if (scenario === 'initial-reduced') {
            await state('home', 'reduced');
            assert.equal(await player.locator('button').count(), 1);
            await tab();
          } else {
            await state('film', 'playing');
            await tab();
            await assertFocus(playback, 'Playback should be the first keyboard stop');
            if (scenario !== 'playback-focused') await tab();
            if (scenario.endsWith('-focused')) {
              await reduceMotion();
              await assertFocus(skip, 'Reducing motion should move or retain focus on Skip');
              await tab();
              await assertFocus(menu, 'The next keyboard stop should be the menu');
              await page.keyboard.press('Shift+' + forwardTab);
            }
          }

          await assertFocus(skip, 'Skip should be keyboard-accessible');
          await page.keyboard.press('Enter');
          await projects.waitFor();
          await assertFocus(projects, 'Activating Skip should focus the project index');
          await tab();
          assert.equal(await page.locator('#projects ~ section a:focus').count(), 1);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth), true);
        } finally {
          await context.close();
        }
      });
    }
  }
}
