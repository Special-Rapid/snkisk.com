import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright';
import type { Site } from './fixture.mts';
import { open, audit } from './record.mts';

const labels = { ja:'snkisk ページ先頭へ', en:'snkisk Back to top' };
const colors = {light:'#efeee8', dark:'#171919'};
const brand = 'header a[href="#top"]';
const layouts = [
  {width:320, height:740, locale:'ja', colorScheme:'light'},
  {width:390, height:844, locale:'en-GB', colorScheme:'dark'},
  {width:768, height:900, locale:'fr-FR', colorScheme:'dark'},
  {width:1440, height:900, locale:'en', colorScheme:'light'},
] as const;

async function state(page:Page, locale:keyof typeof labels, theme:keyof typeof colors) {
  const html = 'html[lang="'+locale+'"][dir="ltr"][data-portfolio-theme="'+theme+'"]';
  await page.locator(html+' main[data-theme="'+theme+'"] [data-playback="reduced"]').waitFor();
  assert.equal(await page.locator('html').evaluate(e => getComputedStyle(e).colorScheme),theme);
  assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'),colors[theme]);
  const link = page.getByRole('link',{name:labels[locale],exact:true});
  assert.equal(await link.innerText(),'snkisk');
  assert.equal(await link.getAttribute('href'),'#top');
  return link;
}

export async function homeChecks(browser:Browser, site:Site, out:string) {
  const checks = [];
  for (const layout of layouts) {
    const {page,context,verify} = await open(browser,site,layout);
    try {
      const {width,locale,colorScheme} = layout;
      const lang = locale.startsWith('en') ? 'en' : 'ja';
      const other = lang === 'ja' ? 'en' : 'ja';
      const changed = colorScheme === 'dark' ? 'light' : 'dark';
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.goto(site.origin);
      const link = await state(page,lang,colorScheme);
      const first = await link.elementHandle();
      assert.ok(first);
      const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      for (let i=0; i<3; i++) await page.keyboard.press(tab);
      assert.equal(await page.locator(brand+':focus-visible').count(),1);
      const focus = await link.evaluate(e => {
        const rect = e.getBoundingClientRect();
        const style = getComputedStyle(e);
        const x = rect.x + rect.width/2, y = rect.y + rect.height/2;
        const spaced = [...document.querySelectorAll('a,button,summary,select')].every(other => {
          if (e === other) return true;
          // Chrome can report boxes for descendants of a collapsed details
          // element. Only the summary remains an actionable target.
          if (other.closest('details:not([open])') && !other.closest('summary')) return true;
          const b = other.getBoundingClientRect();
          if (!b.width || !b.height) return true;
          const dx = Math.max(b.left-x,0,x-b.right), dy = Math.max(b.top-y,0,y-b.bottom);
          return Math.hypot(dx,dy) >= 12 && Math.hypot(x-b.x-b.width/2,y-b.y-b.height/2) >= 24;
        });
        return {width:rect.width,height:rect.height,outline:style.outlineStyle,spaced,
          reachable:e.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
      });
      assert.ok(focus.reachable && focus.outline !== 'none' && focus.width >= 24);
      assert.ok(focus.height >= 24 || focus.spaced);
      const before = await link.ariaSnapshot();
      await page.screenshot({path:join(out,'focus-'+width+'.png')});
      await page.keyboard.press('Enter');
      await page.waitForURL(site.origin+'/#top');
      const menu = page.locator('summary');
      await menu.click();
      const [theme,language] = await page.locator('details select').all();
      assert.ok(theme && language);
      await page.emulateMedia({colorScheme:changed});
      await state(page,lang,changed);
      await theme.selectOption(colorScheme);
      await state(page,lang,colorScheme);
      await language.focus();
      await language.selectOption(other);
      await state(page,other,colorScheme);
      assert.equal(page.url(),site.origin+'/#top');
      assert.equal(await first.evaluate(e => e === document.querySelector('header a')),true);
      assert.equal(await language.evaluate(e => document.activeElement === e),true);
      await menu.click();
      await page.evaluate(() => scrollTo(0,0));
      await page.addStyleTag({content:'html{font-size:200% !important}'});
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const geometry = await page.locator(brand).evaluate(e => {
        const {left,right,width,height} = e.getBoundingClientRect();
        const next = e.nextElementSibling?.getBoundingClientRect();
        return {left,right,width,height, viewport:innerWidth, page:document.documentElement.scrollWidth,
          peer:next && {left:next.left,top:next.top,right:next.right},
          overlap:!!next && next.top < e.getBoundingClientRect().bottom && next.left < right};
      });
      assert.ok(geometry.left >= 0 && geometry.right <= width && geometry.page === width && !geometry.overlap,
        JSON.stringify(geometry));
      await page.screenshot({path:join(out,'large-'+width+'.png')});
      const accessibility = await audit(page);
      await page.reload();
      const restored = await state(page,other,colorScheme);
      const after = await restored.ariaSnapshot();
      await menu.click();
      const options = page.locator('details select');
      await options.first().selectOption('system');
      await options.last().selectOption('system');
      await state(page,lang,changed);
      await page.emulateMedia({colorScheme});
      await state(page,lang,colorScheme);
      verify();
      checks.push({layout,lang,before,after,focus,geometry,accessibility});
    } finally { await context.close(); }
  }
  return checks;
}
