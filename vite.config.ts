import { defineConfig, transformWithEsbuild } from 'vite';
import react from '@vitejs/plugin-react';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const publishedFiles = [
  '404.html',
  'status/NOTICE.txt',
  '_redirects',
  '_routes.json',
  'profile-assets/profile.css',
  'profile-assets/profile-background.webp',
  'profile-assets/share-2.svg',
  'profile-assets/github.svg',
  'profile-assets/activity.svg',
  'profile-assets/arrow-up-right.svg',
  'llms.txt',
  'media/sources.json',
  'robots.txt',
  'sitemap.xml',
];

const modules = new Map(['model', 'copy', 'share', 'timeline', 'admin'].map(name =>
  ['profile-assets/' + name + '.mjs', 'shared/profile/' + name + '.mts'] as const));

async function compileProfile(root: string, source: string) {
  const file = resolve(root, source);
  if (!lstatSync(file).isFile() || realpathSync(file) !== resolve(realpathSync(root), source)) {
    throw new Error('Profile module must be a regular project file.');
  }
  const { code } = await transformWithEsbuild(readFileSync(file, 'utf8'), file, {
    loader: 'ts', format: 'esm', target: 'es2022', sourcemap: false,
  });
  return code;
}

let catalogBuild = false;
let projectRoot = '';

export default defineConfig({
  build: {
    // Keep the previous JavaScript and CSS compatibility targets across the Vite upgrade.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    copyPublicDir: false,
  },
  plugins: [react(), {
    name: 'catalog-build',
    apply: (_config, env) => env.command === 'build' && env.mode === 'catalog',
    transformIndexHtml: {
      order: 'pre',
      handler() { return readFileSync(resolve('src/catalog/shell.html'), 'utf8'); },
    },
    resolveId(id) {
      if (id === 'virtual:portfolio-transition') return '\0portfolio-transition';
      return id === 'virtual:portfolio-motion' ? '\0portfolio-motion' : null;
    },
    async load(id) {
      const transition = id === '\0portfolio-transition';
      if (!transition && id !== '\0portfolio-motion') return null;
      const sha = transition ? 'c32915428ea1feee3c08c44357d45c02f743bf8dbc736f227cf433f7c4ce48aa' :
        'b9719c1fdfc39b12b48b78a976672f79a177ea33352b1b897b0b01e6548170c8';
      const path = transition ? 'transitions/1.0.0/' + sha + '/transition.mjs' : '1.0.0/' + sha + '/motion.mjs';
      const response = await fetch('https://motion-cdn.snkisk.com/sdk/' + path, {
        credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if (response.status !== 200 || !response.body) throw new Error('Motion SDK unavailable');
      const bytes = new Uint8Array(transition ? 21681 : 25374);
      const reader = response.body.getReader();
      let size = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        if (size + part.value.byteLength > bytes.length) {
          await reader.cancel();
          throw new Error('Oversized Motion SDK');
        }
        bytes.set(part.value, size);
        size += part.value.byteLength;
      }
      if (size !== bytes.length) throw new Error('Truncated Motion SDK');
      if (createHash('sha256').update(bytes).digest('hex') !== sha) throw new Error('Unexpected Motion SDK');
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    },
  }, {
    name: 'profile-model',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        const source = path?.startsWith('/') && modules.get(path.slice(1));
        if (!source) return next();
        compileProfile(server.config.root, source).then((code) => {
          response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          response.end(code);
        }, next);
      });
    },
  }, {
    name: 'explicit-public-files',
    apply: 'build',
    configResolved(config) {
      projectRoot = config.root;
      catalogBuild = config.mode === 'catalog';
    },
    async generateBundle() {
      for (const [fileName, source] of modules) {
        this.emitFile({ type: 'asset', fileName, source: await compileProfile(projectRoot, source) });
      }
      const publicDirectory = resolve(projectRoot, 'public');
      const publicRoot = resolve(realpathSync(projectRoot), 'public');
      if (!lstatSync(publicDirectory).isDirectory() || realpathSync(publicDirectory) !== publicRoot) {
        throw new Error('公開ファイルの起点はproject配下の通常のpublicディレクトリである必要があります。');
      }
      for (const fileName of publishedFiles) {
        const sourcePath = resolve(projectRoot, 'public', fileName);
        if (!lstatSync(sourcePath).isFile() || realpathSync(sourcePath) !== resolve(publicRoot, fileName)) {
          throw new Error(`公開ファイルは通常のファイルである必要があります: ${fileName}`);
        }
        this.emitFile({ type: 'asset', fileName, source: catalogBuild && fileName === 'llms.txt'
          ? '# snkisk\n\n[Portfolio](https://snkisk.com/)\n\n[Current public projects](https://motion-cdn.snkisk.com/v1/catalog.json)\n\nThis guide does not grant additional permission for model training.\n'
          : readFileSync(sourcePath) });
      }
    },
  }],
});
