import { config, serve } from '../shared/http.mjs';
import { env } from './environment.mjs';
import * as metrika from '../../app/api/admin/metrika/route.ts';
import * as control from '../../app/api/control/route.ts';
import { GET as overlay } from '../../app/api/overlay/route.ts';

const draw = URL.parse(config('INVITRO_DRAW_URL') ?? '');
const drawToken = config('INVITRO_DRAW_TOKEN');
const token = config('INVITRO_EVENT_TOKEN');
if (!draw || !['https:', 'http:'].includes(draw.protocol) || draw.username || draw.password ||
    !/^[a-f0-9]{64}$/.test(drawToken ?? '') || drawToken === token) {
  throw new Error('Event control needs a separate draw credential and the participation service');
}
Object.assign(env, {
  INVITRO_PUBLIC_ORIGIN: config('INVITRO_PUBLIC_ORIGIN'),
  INVITRO_DRAW_URL: draw.origin,
  INVITRO_DRAW_TOKEN: drawToken,
  STUDIO_ACCESS_TOKEN: config('STUDIO_ACCESS_TOKEN'),
  STUDIO_LOGIN: config('STUDIO_LOGIN'),
  STUDIO_PASSWORD: config('STUDIO_PASSWORD'),
});
if (!env.STUDIO_ACCESS_TOKEN) throw new Error('Existing overlay signing credential is required');

serve({
  service: 'event', env, token,
  dbUrl: config('INVITRO_EVENT_DB_URL'), bind: process.env.INVITRO_EVENT_BIND, port: 8095,
  // The form allows up to 100 winners with individual prizes and image links.
  requestLimit: 2 * 1024 * 1024,
  ready: 'SELECT 1 FROM event_control, event_audit, overlay_state, metrika_settings LIMIT 0',
  routes: new Map([
    ['/api/admin/metrika', { GET: metrika.GET, POST: metrika.POST }],
    ['/api/control', { GET: control.GET, POST: control.POST }],
    ['/api/overlay', { GET: overlay }],
  ]),
  accepts: () => true,
});
