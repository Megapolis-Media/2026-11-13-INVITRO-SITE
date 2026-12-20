import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { siteFonts } from '../../scripts/site-fonts.mjs';

const root = resolve(import.meta.dirname, '../..');
const pages = ['/', '/admin', '/admin/guide', '/studio', '/overlay', '/kv-editor', '/kv-editor/frame'];
const output = resolve(import.meta.dirname, 'dist/site');
const name = path => path.slice(1).replaceAll('/', '-') || 'home';
const input = Object.fromEntries(pages.map(path => [name(path), 'page:' + path]));

function options(ssr) {
  return {
    root, configFile: false, envFile: false, logLevel: 'warn',
    resolve: { alias: { '@': root } },
    plugins: [siteFonts(root, false), react(), {
      name: 'invitro-static-pages', enforce: 'pre',
      resolveId(id) {
        if (ssr && id.endsWith('.css')) return '\0no-styles';
        if (id.startsWith('page:') || id === 'next/link') return '\0' + id;
      },
      load(id) {
        if (id === '\0no-styles') return 'export {}';
        if (id === '\0next/link') return "export default 'a'";
        if (!id.startsWith('\0page:')) return;
        const path = id.slice(6);
        const imports = `
          import {createElement as h} from 'react';
          import Layout, {metadata} from '/app/layout.tsx';
          import Page from '/app${path === '/' ? '' : path}/page.tsx';
        `;
        if (!ssr) return imports + `
          import {hydrateRoot} from 'react-dom/client';
          hydrateRoot(document.body, h(Page));
        `;
        return imports + `
          import {renderToString, renderToStaticMarkup} from 'react-dom/server';
          export function render() {
            const shell = renderToStaticMarkup(h(Layout, null, '__PAGE_BODY__'));
            const meta = renderToStaticMarkup(h('title', null, metadata.title)) +
              renderToStaticMarkup(h('meta', {name:'description', content:metadata.description})) +
              renderToStaticMarkup(h('link', {rel:'icon', href:metadata.icons.icon}));
            return '<!doctype html>' + shell.replace('<head>', '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + meta)
              .replace('__PAGE_BODY__', () => renderToString(h(Page)));
          }
        `;
      },
    }],
    build: {
      ssr, outDir: ssr ? resolve(import.meta.dirname, 'dist/render') : output,
      copyPublicDir: !ssr, emptyOutDir: true, target: ssr ? 'node24' : 'es2020',
      rolldownOptions: { input, output: ssr ? { entryFileNames:'[name].mjs' } : {} },
    },
  };
}

export async function buildSite() {
  const built = await build(options(false));
  const chunks = new Map(built.output.filter(item => item.type === 'chunk').map(item => [item.fileName,item]));
  await build(options(true));
  for (const path of pages) {
    const entry = [...chunks.values()].find(c => c.isEntry && c.name === name(path));
    const links = new Set(), visited = new Set();
    function collect(chunk) {
      if (!chunk || visited.has(chunk)) return;
      visited.add(chunk);
      for (const dep of chunk.imports) collect(chunks.get(dep));
      for (const css of chunk.viteMetadata.importedCss) links.add('<link rel="stylesheet" href="/' + css + '">');
    }
    collect(entry);
    if (!entry || !links.size) throw new Error('Missing client entry for ' + path);
    const { render } = await import(new URL('./dist/render/' + name(path) + '.mjs', import.meta.url));
    const html = render().replace('</head>', [...links].join('') +
      '<script type="module" src="/' + entry.fileName + '"></script></head>');
    const dir = resolve(output, '.' + path);
    await mkdir(dir,{recursive:true});
    await writeFile(resolve(dir,'index.html'),html);
  }
  console.log('Built ' + pages.length + ' static pages');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await buildSite();
