import { defineConfig, transformWithEsbuild } from 'vite';
import react from '@vitejs/plugin-react';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

const publishedFiles = [
  '404.html',
  '_redirects',
  '_routes.json',
  'profile-assets/profile.css',
  'profile-assets/profile-background.webp',
  'profile-assets/share-2.svg',
  'profile-assets/github.svg',
  'profile-assets/activity.svg',
  'profile-assets/arrow-up-right.svg',
  'profile-assets/timeline.mjs',
  'profile-assets/copy.mjs',
  'profile-assets/share.mjs',
  'profile-assets/admin.mjs',
  'llms.txt',
  'media/sources.json',
  'robots.txt',
  'sitemap.xml',
];

const modelURL = 'profile-assets/model.mjs';

async function compileModel(root: string) {
  const file = resolve(root, 'shared/profile/model.mts');
  if (!lstatSync(file).isFile() || realpathSync(file) !== resolve(realpathSync(root), 'shared/profile/model.mts')) {
    throw new Error('Profile model must be a regular project file.');
  }
  const { code } = await transformWithEsbuild(readFileSync(file, 'utf8'), file, {
    loader: 'ts', format: 'esm', target: 'es2022', sourcemap: false,
  });
  return code;
}

let projectRoot = '';

export default defineConfig({
  build: { copyPublicDir: false },
  plugins: [react(), {
    name: 'profile-model',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== '/' + modelURL) return next();
        compileModel(server.config.root).then((code) => {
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
      this.emitFile({ type: 'asset', fileName: modelURL, source: await compileModel(projectRoot) });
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
