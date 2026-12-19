import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { byteRange } from '../shared/range.mjs';

const types = {
  '.html':'text/html; charset=utf-8', '.txt':'text/plain; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.mp3':'audio/mpeg', '.mp4':'video/mp4', '.svg':'image/svg+xml',
  '.jpg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.woff2':'font/woff2', '.pdf':'application/pdf',
};

// Index only build outputs at startup. Never join a request path to the host filesystem.
export async function siteFiles(root) {
  const files = new Map();
  for (const entry of await readdir(root, { recursive:true, withFileTypes:true })) {
    const type = types[extname(entry.name)];
    if (!type || !entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const path = '/' + relative(root,file).split(sep).join('/');
    const {size,mtimeMs} = await stat(file);
    const asset = {file,type,size,etag:'W/"' + size + '-' + Math.floor(mtimeMs) + '"'};
    files.set(path,asset);
    if (path.endsWith('/index.html')) {
      files.set(path.slice(0,-10),asset);
      files.set(path.slice(0,-11) || '/',asset);
    }
  }
  if (!files.has('/')) throw new Error('Missing built site');
  return (path, method, headers) => {
    const asset = files.get(path);
    if (!asset || !['GET','HEAD'].includes(method)) return;
    const {file,type,size,etag} = asset;
    const result = new Headers({
      'Content-Type':type, 'Accept-Ranges':'bytes', ETag:etag,
      'Cache-Control':path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (headers['if-none-match'] === etag) return new Response(null,{status:304,headers:result});
    const range = method === 'GET' && !headers['if-range'] && headers.range;
    const interval = range ? byteRange(range,size) : {start:0,end:size-1};
    if (!interval) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
    const {start,end} = interval;
    result.set('Content-Length',String(end-start+1));
    if (range) result.set('Content-Range',`bytes ${start}-${end}/${size}`);
    const body = method === 'HEAD' || !size ? null : Readable.toWeb(createReadStream(file,{start,end}));
    return new Response(body,{status:range ? 206 : 200,headers:result});
  };
}
