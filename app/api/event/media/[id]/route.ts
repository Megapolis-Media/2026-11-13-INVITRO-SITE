import { forwardMedia } from '@/lib/participant/forward-media';
import { settings } from '@/lib/participant/server';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response(null, { status: 404 });
  const media = await forwardMedia(req, '/event', id);
  if (media) return media;
  const obj = await settings().MEDIA.get('event/' + id, { range: req.headers });
  if (!obj) return new Response(null, { status: 404 });
  const headers = new Headers({
    'Cache-Control': 'public,max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes',
  });
  obj.writeHttpMetadata(headers);
  const range = obj.range;
  headers.set('Content-Length', String(range && 'length' in range ? range.length : obj.size));
  if (range && 'offset' in range && 'length' in range &&
      typeof range.offset === 'number' && typeof range.length === 'number') {
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${obj.size}`);
    return new Response(obj.body, { status: 206, headers });
  }
  return new Response(obj.body, { headers });
}
