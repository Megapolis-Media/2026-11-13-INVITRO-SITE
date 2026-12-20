import { forwardBroadcast } from '@/lib/broadcast/forward';
import { readAutoDJ } from '@/lib/autodj/read';
import { settings } from '@/lib/participant/server';
import { allowed, cacheHeaders } from '@/lib/autodj/inbox';

export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const { AUTODJ_READ_TOKEN_SHA256, AUTODJ_RATE_LIMIT } = settings() as ReturnType<typeof settings> & {
    AUTODJ_READ_TOKEN_SHA256?: string;
    AUTODJ_RATE_LIMIT: RateLimit;
  };
  if (!await allowed(req.headers.get('authorization'), AUTODJ_READ_TOKEN_SHA256)) {
    return Response.json({ error: 'unauthorized' }, {
      status: 401, headers: { ...cacheHeaders, 'WWW-Authenticate': 'Bearer' },
    });
  }
  try {
    // Both sections use the budget of the single service credential.
    const { success } = await AUTODJ_RATE_LIMIT.limit({ key: 'inbox' });
    if (!success) {
      return Response.json({ error: 'rate_limited' }, {
        status: 429, headers: { ...cacheHeaders, 'Retry-After': '60' },
      });
    }
    const result = await forwardBroadcast(req, '/api/autodj/v1/inbox');
    return result ?? await readAutoDJ(req);
  } catch {
    return Response.json({ error: 'temporarily_unavailable' }, { status: 503, headers: cacheHeaders });
  }
}
