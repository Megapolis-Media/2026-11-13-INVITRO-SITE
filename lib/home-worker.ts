import handler from 'vinext/server/fetch-handler';

const HOME_CACHE_TTL = 5 * 60_000;
const MAX_HTML_BYTES = 256 * 1024;
const renderVariants = [
  'rsc', 'next-router-state-tree', 'next-router-prefetch', 'next-router-segment-prefetch', 'next-url',
  'x-vinext-interception-context', 'x-vinext-mounted-slots', 'x-vinext-rsc-render-mode',
];
const bypassHeaders = [
  ...renderVariants,
  'authorization', 'cookie', 'range', 'upgrade',
  'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since', 'if-range',
  'next-action', 'next-hmr-refresh', 'x-middleware-prefetch', 'x-nextjs-data',
];
const supportedVary = new Set(['accept-encoding', ...renderVariants]);

let cachedHome: {
  origin: string;
  body: Uint8Array<ArrayBuffer>;
  headers: [string, string][];
  expiresAt: number;
} | undefined;
let fillingHomeCache = false;

function isAnonymousHtml(request: Request, url: URL) {
  if (request.method !== 'GET' || url.pathname !== '/' || url.search) return false;
  const { headers } = request;
  if (bypassHeaders.some(name => headers.has(name))) return false;
  if (headers.has('cache-control') || headers.has('pragma')) return false;

  const accept = (headers.get('accept') ?? '*/*').toLowerCase().split(',');
  for (const mediaType of ['text/html', 'text/*', '*/*']) {
    const preference = accept.find(entry => entry.split(';', 1)[0].trim() === mediaType);
    if (preference) return !/;\s*q\s*=\s*0(?:\.0*)?\s*(?:;|$)/.test(preference);
  }
  return false;
}

function canStoreHome(response: Response) {
  const { headers } = response;
  return response.status === 200 && !!response.body && !response.bodyUsed &&
    /^text\/html(?:;|$)/i.test(headers.get('content-type') ?? '') &&
    !headers.has('set-cookie') && !headers.has('content-encoding') &&
    !headers.has('cache-control') && !headers.has('expires') &&
    (headers.get('vary') ?? '').split(',').every(field => !field || supportedVary.has(field.trim().toLowerCase()));
}

async function storeHome(response: Response, origin: string) {
  const copy = response.clone();
  const reader = copy.body?.getReader();
  if (!reader) return;
  const body = new Uint8Array(MAX_HTML_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > body.byteLength) {
        void reader.cancel().catch(() => {});
        return;
      }
      body.set(value, length);
      length += value.byteLength;
    }
    const headers = new Headers(copy.headers);
    headers.set('X-Home-Cache', 'HIT');
    cachedHome = { origin, body: body.slice(0, length), headers: Array.from(headers), expiresAt: Date.now() + HOME_CACHE_TTL };
  } finally {
    reader.releaseLock();
  }
}

const worker: ExportedHandler<Cloudflare.Env> = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!isAnonymousHtml(request, url)) return handler.fetch(request, env, ctx);

    if (cachedHome && cachedHome.expiresAt <= Date.now()) cachedHome = undefined;
    if (cachedHome?.origin === url.origin) {
      return new Response(cachedHome.body, { headers: cachedHome.headers });
    }

    const response: Response = await handler.fetch(request, env, ctx);
    if (!fillingHomeCache && canStoreHome(response)) {
      // Share only buffered data. Each request owns its response stream.
      fillingHomeCache = true;
      ctx.waitUntil(storeHome(response, url.origin).catch(() => {}).finally(() => {
        fillingHomeCache = false;
      }));
    }
    return response;
  },
};

export default worker;
