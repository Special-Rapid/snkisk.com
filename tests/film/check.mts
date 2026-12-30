import assert from 'node:assert/strict';
import { realpath, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { site, type Site } from './fixture.mts';
import { chromeArgs, realtime, layouts } from './record.mts';
import { homeChecks } from './home.mts';
import { compare, videoDetails } from './compare.mts';
import { budgets, sample, summarize } from './performance.mts';

const [reference] = process.argv.slice(2);
assert.ok(reference, 'Pass a separate base dist directory');
assert.notEqual(await realpath(reference),await realpath('dist'));
const revisions = {
  base:process.env['FILM_BASE_SHA'] ?? 'local-base',
  head:process.env['FILM_HEAD_SHA'] ?? 'local-candidate',
};
if (process.env['GITHUB_ACTIONS'] === 'true') {
  for (const id of Object.values(revisions)) assert.match(id,/^[0-9a-f]{40}$/);
  assert.notEqual(revisions.base,revisions.head);
}
await mkdir('output/film',{recursive:true});
const out = await mkdtemp('output/film/run-');
console.log('Film comparison',out,revisions);

async function observe(base:Site, head:Site) {
  const browser = await chromium.launch({channel:'chromium',args:chromeArgs});
  try {
    const frames = await compare(browser,base,head,out);
    const motion = [];
    for (const layout of layouts) {
      for (const [name,build] of [['base',base],['head',head]] as const) {
        const stem = name+'-'+layout.width;
        const live = await realtime(browser,build,out,stem,layout);
        const video = await videoDetails(join(out,stem+'.webm'),layout);
        motion.push({name,layout,file:stem+'.webm',...live,video});
      }
    }
    const home = await homeChecks(browser,head,out);
    const changed = frames.filter(frame => frame.pixels > 0).length;
    const report = {revisions, browser:browser.version(),frames,changed,motion,home};
    await writeFile(join(out,'comparison.json'),JSON.stringify(report,null,2)+'\n');
    console.log('Frames',frames.length,'with differences',changed);
    return report;
  } finally { await browser.close(); }
}

async function measure(base:Site, head:Site) {
  const first:Awaited<ReturnType<typeof sample>>[] = [];
  const last:Awaited<ReturnType<typeof sample>>[] = [];
  for (let i=0; i<3; i++) {
    first.push(await sample(base));
    last.push(await sample(head));
  }
  const median = {base:summarize(first),head:summarize(last)};
  const report = {revisions,runs:{base:first,head:last},median,budgets};
  await writeFile(join(out,'performance.json'),JSON.stringify(report,null,2)+'\n');
  console.log('Mobile simulation',median);
  return report;
}

const base = await site(reference);
try {
  const head = await site('dist');
  try {
    const {motion,home} = await observe(base,head);
    const {median} = await measure(base,head);
    for (const key of ['cls','lcpMs','tbtMs','scriptBytes'] as const)
      assert.ok(median.head[key] <= budgets[key], key+' exceeds budget');
    assert.equal(motion.length,2*layouts.length);
    for (const recording of motion) {
      if (recording.name === 'head') assert.deepEqual(recording.accessibility,[]);
    }
    for (const view of home) assert.deepEqual(view.accessibility,[]);
  } finally {head.close();}
} finally {base.close();}
