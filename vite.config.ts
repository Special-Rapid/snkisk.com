import { defineConfig, transformWithEsbuild } from 'vite';
import react from '@vitejs/plugin-react';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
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

let projectRoot = '';

export default defineConfig({
  build: {
    // Keep the previous JavaScript and CSS compatibility targets across the Vite upgrade.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    copyPublicDir: false,
  },
  plugins: [react(), {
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
        this.emitFile({ type: 'asset', fileName, source: readFileSync(sourcePath) });
      }
    },
  }],
});
