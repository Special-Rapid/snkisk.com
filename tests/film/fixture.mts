import assert from 'node:assert/strict';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { projectMedia, screens } from '../../src/components/motion-led/media.ts';

// The same inputs are used for both revisions in a run. Different colours and
// asymmetric marks make a swap, flip or crop observable even without the CDN.
function image(index: number) {
  const width = index < 3 ? 320 : 201;
  const height = index < 3 ? 200 : 437;
  const png = new PNG({width, height});
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const mark = x > 12 && x < 40 + index * 11 && y > 14 && y < 56;
      const rgb = mark ? [250, 246, 222] : [40 + 29 * index, 191 - 19 * index, 220 - 21 * index];
      png.data.set([...rgb, 255], (y * width + x) * 4);
    }
  }
  return PNG.sync.write(png);
}

const media = new Map<string,Buffer>([...projectMedia, ...screens].map((url,i) => [url, image(i)]));
assert.equal(media.size, 7);
export function fixtures() {
  const seen = new Set<string>();
  const unknown = new Set<string>();
  function respond(url: string) {
    if (url === 'https://status.snkisk.com/widget/v1.json') {
      const generated = Date.now();
      const checks = [{id:'home', service:'home', label:'healthy', ja:'ホーム', en:'Home',
        observed:generated, incident:null, maintenanceUntil:0}];
      return {contentType:'application/json',headers:{'access-control-allow-origin':'*'},
        body:Buffer.from(JSON.stringify({generated,checks}))};
    }
    const png = media.get(url);
    if (png) {
      seen.add(url);
      return {contentType:'image/png', body:png};
    }
    const {origin,pathname} = new URL(url);
    if (origin === 'https://fonts.googleapis.com' && pathname === '/css2')
      return {contentType:'text/css', body:Buffer.from('/* platform fonts */')};
    if (origin === 'https://images.snkisk.com' && pathname.endsWith('.ico'))
      return {contentType:'image/png', body:image(0)};
    unknown.add(origin);
    return undefined;
  }
  return {respond, seen, unknown};
}

export async function site(dist: string) {
  // Only serve the entry page and built JS/CSS, never arbitrary request paths.
  const root = await realpath(dist);
  const assets = join(root,'assets');
  assert.equal(await realpath(assets), assets);
  const files = new Map<string,{body:Buffer; type:string}>();
  let scriptBytes = 0;
  async function load(key:string, file:string, type:string) {
    assert.equal(await realpath(file), file);
    const body = gzipSync(await readFile(file));
    files.set(key,{body,type});
    if (type === 'text/javascript') scriptBytes += body.length;
  }
  await load('/',join(root,'index.html'),'text/html');
  for (const entry of await readdir(assets,{withFileTypes:true})) {
    if (!entry.isFile() || !/\.(css|js)$/.test(entry.name)) continue;
    await load('/assets/'+entry.name,join(assets,entry.name),
      entry.name.endsWith('.css') ? 'text/css' : 'text/javascript');
  }
  if ((await readdir(root)).includes('status')) {
    for (const name of ['widget-1.1.0.js', 'widget-1.0.0.js', 'widget-1.0.0.css']) {
      await load('/status/'+name, join(root,'status',name), name.endsWith('.js') ? 'text/javascript' : 'text/css');
    }
  }
  assert.ok(scriptBytes > 0);
  // Other routes ship standalone modules. Report them separately without
  // making them available to the opening page or counting them as its load.
  let profileBytes = 0;
  if ((await readdir(root)).includes('profile-assets')) {
    const profile = join(root,'profile-assets');
    assert.equal(await realpath(profile), profile);
    for (const entry of await readdir(profile,{withFileTypes:true})) {
      if (!entry.isFile() || !/\.m?js$/.test(entry.name)) continue;
      profileBytes += gzipSync(await readFile(join(profile,entry.name))).length;
    }
  }
  const server = createServer((request,response) => {
    const file = files.get(request.url ?? '');
    if (!file || request.method !== 'GET') {response.writeHead(404).end();return;}
    response.writeHead(200,{'Content-Type': file.type+'; charset=utf-8', 'Content-Encoding':'gzip',
      'Cache-Control':'no-store', 'Content-Length':file.body.length}).end(file.body);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {origin:'http://127.0.0.1:'+address.port, scriptBytes, profileBytes, close() {
    server.close();
    server.closeAllConnections();
  }};
}

export type Site = Awaited<ReturnType<typeof site>>;
