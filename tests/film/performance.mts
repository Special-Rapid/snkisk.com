import assert from 'node:assert/strict';
import lighthouse from 'lighthouse';
import { chromium } from 'playwright';
import { launch } from 'puppeteer-core';
import { fixtures, type Site } from './fixture.mts';

export const budgets = {lcpMs:2500, cls:0.1, tbtMs:200, scriptBytes:65536} as const;
export async function sample({origin, scriptBytes, profileBytes}: Site) {
  // Ubuntu's Chrome sandbox profile applies to its packaged stable binary.
  // Use that installation only for Lighthouse on GitHub's Linux runner.
  const hosted = process.env['GITHUB_ACTIONS'] === 'true' && process.platform === 'linux';
  const binary = hosted ? {channel:'chrome' as const} : {executablePath:chromium.executablePath()};
  const browser = await launch({...binary, headless:true, pipe:true,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
  try {
    const page = await browser.newPage();
    const mock = fixtures();
    const errors:string[] = [];
    const requests = new Set<string>();
    await page.setRequestInterception(true);
    page.on('request', async request => {
      const url = new URL(request.url());
      if (url.origin === origin) {
        requests.add(url.pathname);
        await request.continue();
      } else {
        const reply = mock.respond(url.href);
        if (reply) await request.respond(reply);
        else await request.abort();
      }
    });
    page.on('pageerror', error => errors.push(String(error)));
    page.on('response', response => {
      if (response.status() >= 400) errors.push('HTTP '+response.status());
    });
    const run = await lighthouse(origin+'/', {onlyCategories:['performance'],logLevel:'error'},undefined,page);
    assert.ok(run);
    const {lhr} = run;
    assert.equal(lhr.runtimeError, undefined);
    assert.equal(lhr.finalDisplayedUrl, origin+'/');
    assert.equal(lhr.configSettings.formFactor,'mobile');
    assert.deepEqual(errors,[]);
    assert.deepEqual([...mock.unknown],[]);
    assert.equal(mock.seen.size,7);
    assert.ok(await page.$('[data-playback]'));
    function metric(id:string) {
      const value = lhr.audits[id]?.numericValue;
      assert.ok(typeof value === 'number' && Number.isFinite(value) && value >= 0, 'Missing '+id);
      return value;
    }
    const lcpMs = metric('largest-contentful-paint');
    assert.ok(lcpMs > 0);
    return {lcpMs, cls:metric('cumulative-layout-shift'), tbtMs:metric('total-blocking-time'),
      scriptBytes, profileBytes, combinedBytes:scriptBytes+profileBytes, requests:[...requests].sort(), media:mock.seen.size, version:lhr.lighthouseVersion, browser:await browser.version(),
      simulation:lhr.configSettings.throttlingMethod, warnings:lhr.runWarnings};
  } finally {
    await browser.close();
  }
}

export function summarize(samples: Awaited<ReturnType<typeof sample>>[]) {
  assert.equal(samples.length,3);
  function median(key:keyof typeof budgets) {
    const value = samples.map(s => s[key]).sort((a,b) => a-b)[1];
    assert.ok(value !== undefined && Number.isFinite(value));
    return value;
  }
  return {lcpMs:median('lcpMs'),cls:median('cls'),tbtMs:median('tbtMs'),scriptBytes:median('scriptBytes')};
}
