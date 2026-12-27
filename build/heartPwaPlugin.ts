import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { transformWithEsbuild, type Plugin } from 'vite';
import type { HeartSwManifest } from '../services/pwa/sw';

/** The one backdrop a first launch shows. The rest are stored when a theme is first used. */
export const DEFAULT_BACKDROP = 'themes/redwood_hearth.webp';

const PRECACHED_PUBLIC = [
  /^fonts\/.+\.(woff2|ttf)$/,
  /^icons\/(icon-\d+|maskable-\d+|apple-touch-icon-\d+)\.png$/,
  /^icons\/favicon\.svg$/,
  /^manifest\.webmanifest$/
];
const STORED_ON_FIRST_USE = /^(audio|themes|heart)\/.+\.(mp3|ogg|wav|m4a|webp|avif|png|jpg|bin)$/;

/** A voice has hundreds of small clips: one revision for the folder keeps sw.js small. */
const REVISED_AS_FOLDER = /^audio\/voices\/[^/]+\//;

export interface ShellFile {
  /** URL relative to the app's scope. */
  path: string;
  content: string | Uint8Array;
}

const hashOf = (content: string | Uint8Array): string => createHash('sha256').update(content).digest('hex');

export function buildSwManifest(bundled: ShellFile[], publicFiles: ShellFile[], sha: string): HeartSwManifest {
  const index = bundled.find((file) => file.path === 'index.html');
  if (!index) throw new Error('heart-pwa: index.html is missing from the bundle');
  const shell = [
    ...bundled.filter((file) => /\.(js|css|html)$/.test(file.path)),
    ...publicFiles.filter(
      (file) => file.path === DEFAULT_BACKDROP || PRECACHED_PUBLIC.some((pattern) => pattern.test(file.path))
    )
  ].sort((a, b) => (a.path < b.path ? -1 : 1));
  const precache = shell.map((file) => file.path);
  const media: Record<string, string> = {};
  const folders: Record<string, string> = {};
  for (const file of [...publicFiles].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    if (STORED_ON_FIRST_USE.test(file.path) && !precache.includes(file.path)) {
      const folder = REVISED_AS_FOLDER.exec(file.path)?.[0];
      if (folder) folders[folder] = `${folders[folder] ?? ''}${file.path}:${hashOf(file.content)}\n`;
      else media[file.path] = hashOf(file.content).slice(0, 10);
    }
  }
  for (const [folder, list] of Object.entries(folders)) media[folder] = hashOf(list).slice(0, 10);
  const listHash = hashOf(shell.map((file) => `${file.path}:${hashOf(file.content)}`).join('\n'));
  return { buildId: `${sha}-${listHash.slice(0, 10)}`, sha, indexHash: hashOf(index.content), precache, media };
}

function readPublicFiles(dir: string): ShellFile[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return { path: path.relative(dir, file).split(path.sep).join('/'), content: readFileSync(file) };
    });
}

/** Emits dist/sw.js: services/pwa/sw.ts plus the exact file list of this build. */
export function heartPwa({ sha }: { sha: string }): Plugin {
  let root = '';
  let publicDir = '';
  return {
    name: 'heart-pwa',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      root = config.root;
      publicDir = config.publicDir;
    },
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const bundled = Object.values(bundle).map((item) => ({
          path: item.fileName,
          content: item.type === 'chunk' ? item.code : item.source
        }));
        const manifest = buildSwManifest(bundled, readPublicFiles(publicDir), sha);
        const swPath = path.join(root, 'services/pwa/sw.ts');
        const { code } = await transformWithEsbuild(readFileSync(swPath, 'utf8'), swPath, {
          loader: 'ts',
          format: 'iife',
          target: 'es2022',
          minify: true,
          sourcemap: false,
          define: { __HEART_SW_MANIFEST__: JSON.stringify(manifest) }
        });
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: code });
      }
    }
  };
}
