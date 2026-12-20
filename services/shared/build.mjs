import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { siteFonts } from '../../scripts/site-fonts.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
export async function buildService(entry, outfile, dependencies = entry) {
  const { build } = createRequire(dependencies)('esbuild');
  const service = dirname(fileURLToPath(entry));
  const fonts = siteFonts(root, false);

  await build({
    absWorkingDir: root,
    entryPoints: [fileURLToPath(entry)],
    outfile: outfile ?? resolve(service, 'dist/server.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    packages: 'external',
    plugins: [{
      name: 'application-bindings',
      setup(plugin) {
        plugin.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: resolve(service, 'environment.mjs') }));
        plugin.onResolve({ filter: /^virtual:invitro-typography$/ }, args => ({
          path: args.path, namespace: 'ticket-font',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'ticket-font' }, () => ({
          contents: fonts.load('\0virtual:invitro-typography'), loader: 'js',
        }));
        // Reuse the standalone ticket artwork without pulling in the web build.
        plugin.onResolve({ filter: /\.(svg|jpg)\?inline$/ }, args => ({
          path: resolve(args.resolveDir, args.path.slice(0, -7)), namespace: 'ticket-image',
        }));
        plugin.onLoad({ filter: /.*/, namespace: 'ticket-image' }, async ({path}) => {
          const type = path.endsWith('.svg') ? 'image/svg+xml' : 'image/jpeg';
          return { contents: `data:${type};base64,${(await readFile(path)).toString('base64')}`, loader: 'text' };
        });
      },
    }],
  });
}
