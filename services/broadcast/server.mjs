import { followReceipts } from '../shared/receipts.mjs';
import { config, serve } from '../shared/http.mjs';
import { env } from './environment.mjs';
import { submitBroadcast } from '../../lib/broadcast/submit.ts';
import { saveLegacyMessage } from '../../lib/broadcast/legacy.ts';
import { readAutoDJ } from '../../lib/autodj/read.ts';
import { responseError, fail } from '../../lib/participant/server.ts';
import * as studio from '../../app/api/studio/route.ts';

for (const name of ['MAIL_SERVICE', 'INVITRO_IDENTITY_SERVICE']) {
  const url = URL.parse(config(name + '_URL') ?? '');
  const token = config(name + '_TOKEN');
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      !/^[a-f0-9]{64}$/.test(token ?? '')) throw new Error('Missing service configuration for ' + name);
  env[name + '_URL'] = url.origin;
  env[name + '_TOKEN'] = token;
}
for (const name of ['STUDIO_ACCESS_TOKEN', 'STUDIO_LOGIN', 'STUDIO_PASSWORD']) env[name] = config(name);

async function submit(request) {
  try {
    const input = await request.json();
    if (new URL(request.url).pathname === '/api/participant') return await saveLegacyMessage(request, input);
    const form = new FormData();
    for (const [name, value] of Object.entries(input)) {
      if (typeof value !== 'string') throw fail('Проверьте поля формы.');
      form.set(name, value);
    }
    return await submitBroadcast(request, form);
  } catch (error) {
    return responseError(error);
  }
}

serve({
  onPool: pool => { if (process.env.INVITRO_DELIVERY_REPORTS==='1') followReceipts('broadcast',pool,env); },
  service: 'broadcast', env,
  dbUrl: config('INVITRO_BROADCAST_DB_URL'), token: config('INVITRO_BROADCAST_TOKEN'),
  bind: process.env.INVITRO_BROADCAST_BIND, port: 8094,
  ready: 'SELECT b.id, m.id, f.id, p.id FROM broadcast_posts b, messages m, media f, participants p LIMIT 0',
  routes: new Map([
    ['/api/messages', { POST: submit }],
    ['/api/participant', { POST: submit }],
    ['/api/studio', { GET: studio.GET, POST: studio.POST }],
    // Only the authenticated web gateway can call this route after enforcing the shared AutoDJ budget.
    ['/api/autodj/v1/inbox', { GET: readAutoDJ }],
  ]),
  accepts(url, method, body) {
    if (url.pathname === '/api/participant') return ['message', 'contact'].includes(body.action);
    if (url.pathname === '/api/studio' && method === 'GET') return !url.searchParams.get('media');
    return true;
  },
});
