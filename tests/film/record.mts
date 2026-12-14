import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import axe from 'axe-core';
import type { Browser, Page } from 'playwright';
import { fixtures, type Site } from './fixture.mts';

export const layouts = [
  {width:390, height:844, locale:'ja-JP', colorScheme:'light'},
  {width:844, height:390, locale:'en-US', colorScheme:'dark'},
] as const;
export type Layout = {width:number; height:number; locale:string; colorScheme:'light'|'dark'};
const checkpoints = [0, 928, 2176, 3456, 4608, 5040, 6176, 7136, 8000, 8496, 8704, 8720, 9008, 9279];
const home = 'main[data-view="home"]';
const end = '[data-playback="finished"][data-elapsed="9279"]';
const flags = {hostResolver:'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'};
export const chromeArgs = [flags.hostResolver];

export async function open(browser:Browser, site:Site, layout:Layout, videos?:string) {
  const {width,height,locale,colorScheme} = layout;
  const viewport = {width,height};
  const context = await browser.newContext({viewport, locale, colorScheme, deviceScaleFactor:1,
    reducedMotion:'no-preference',serviceWorkers:'block',
    ...(videos ? {recordVideo:{dir:videos,size:viewport}} : {})});
  context.setDefaultTimeout(6000);
  const mock = fixtures();
  const errors:string[] = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === site.origin) return route.continue();
    const result = mock.respond(url.href);
    return result ? route.fulfill(result) : route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => {if (r.status() >= 400) errors.push('HTTP '+r.status());});
  page.on('requestfailed', r => errors.push(r.failure()?.errorText ?? 'Network error'));
  function verify() {
    assert.equal(mock.seen.size, 7);
    assert.deepEqual([...mock.unknown], []);
    assert.deepEqual(errors, []);
  }
  return {page,context,verify};
}

async function checkHome(page:Page) {
  await page.locator(home+' #projects').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-handoff-plane]').count(),0);
  assert.equal(await page.locator('#projects ~ section a').count(),4);
  assert.equal(await page.evaluate(() => scrollY),0);
  assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth &&
    document.images.length === 7 && [...document.images].every(i => i.complete && i.naturalWidth > 0)));
}

export async function audit(page:Page) {
  await page.addScriptTag({content:axe.source});
  return page.evaluate(async () => {
    const result = await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
    return result.violations.map(v => ({rule:v.id,impact:v.impact,targets:v.nodes.map(n => n.target)}));
  });
}

// Capture naturally progressing playback before navigation. No clock fixture,
// pauses or screenshots run during the measured part of the film.
export async function realtime(browser:Browser, site:Site, out:string, side:string, layout:Layout) {
  const {page,context,verify} = await open(browser,site,layout,out);
  const video = page.video();
  assert.ok(video);
  try {
    await page.goto(site.origin);
    await page.locator('[data-playback="playing"]').waitFor();
    const timeline = await page.evaluate(() => new Promise<number[]>((resolve,reject) => {
      const start = performance.now();
      const points:number[] = [];
      function read() {
        const node = document.querySelector('[data-playback]');
        const value = Number(node?.getAttribute('data-elapsed'));
        const previous = points.at(-1) ?? -1;
        if (!node || !Number.isFinite(value) || value < previous || performance.now()-start > 20000)
          return reject(new Error('No monotonic playback'));
        if (value !== previous) points.push(value);
        if (node.getAttribute('data-playback') === 'finished') return resolve(points);
        requestAnimationFrame(read);
      }
      read();
    }));
    assert.ok(timeline.length > 1 && timeline.at(-1) === 9279);
    // A real display can skip an individual 16 ms frame. Check all reading
    // holds here and inspect exact handoff frames in the clocked run.
    for (const [from,to] of [[758,1192],[3232,3699],[5986,6435],[7829,8279],[8279,9279]] as const)
      assert.ok(timeline.some(v => v >= from && v <= to), 'Skipped interval at '+from);
    await checkHome(page);
    verify();
    const deltas = timeline.slice(1).map((ms,i) => ms - (timeline[i] ?? 0)).sort((a,b) => a-b);
    return {samples:timeline.length, p95Ms:deltas[Math.ceil(.95*deltas.length)-1], maxMs:deltas.at(-1),
      timeline, accessibility:await audit(page)};
  } finally {
    await context.close();
    const file = join(out, side+'.webm');
    await video.saveAs(file);
    await video.delete();
    assert.ok((await stat(file)).size > 1000);
  }
}

export async function stills(browser:Browser,site:Site,layout:Layout) {
  const {page,context,verify} = await open(browser,site,layout);
  try {
    const epoch = new Date('2025-01-01T12:00:00Z');
    await page.clock.install({time:epoch});
    await page.clock.pauseAt(new Date(epoch.getTime()+1024));
    await page.goto(site.origin);
    await page.locator('main[data-view="film"][data-theme="'+layout.colorScheme+'"]').waitFor();
    await page.locator('html[lang="'+layout.locale.slice(0,2)+'"]').waitFor({state:'attached'});
    await page.waitForFunction(() => {
      const node = document.querySelector('svg[data-film-art]');
      if (!(node instanceof SVGSVGElement)) return false;
      const {height,width} = node.getBoundingClientRect();
      return width > 0 && height > 0 && Math.abs(node.viewBox.baseVal.height - 1000*height/width) < .1;
    });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    // Trigger just the first rAF at a known instant. runFor would also add
    // a variable partial interval before the next fast-forward.
    await page.clock.fastForward(32);
    const frames = new Map<number,Buffer>();
    let elapsed = 0;
    for (const ms of checkpoints) {
      if (ms) await page.clock.fastForward(ms-elapsed);
      const selector = '[data-elapsed="'+ms+'"]';
      await page.locator(selector).waitFor();
      if (ms < 9279) {
        assert.equal(await page.locator(selector).getAttribute('data-playback'),'playing');
        await page.locator(ms < 8719 ? 'main[data-view="film"]' : home).waitFor();
        assert.equal(await page.locator('[data-handoff-plane]').count(),ms >= 8279 ? 1 : 0);
        assert.equal(await page.locator('[data-carrier-part]').count(),4);
      } else {
        await page.locator(end).waitFor();
        await checkHome(page);
      }
      frames.set(ms,await page.screenshot());
      assert.equal(await page.locator(selector).count(),1);
      elapsed = ms;
    }
    verify();
    return frames;
  } finally { await context.close(); }
}
