import { followReceipts } from '../shared/receipts.mjs';
import { config, serve } from '../shared/http.mjs';
import * as participant from '../../app/api/participant/route.ts';
import * as admin from '../../app/api/admin/route.ts';
import { GET as registry } from '../../app/api/control/export/route.ts';
import { readDraw, validDrawQuery } from '../../lib/participant/draw.ts';
import * as games from '../../app/api/games/route.ts';
import { POST as reset } from '../../app/api/control/reset-registration/route.ts';
import { isParticipationAction, isParticipationRead } from '../../lib/participant/service-contract.ts';
import { env } from './environment.mjs';

const mailUrl = config('MAIL_SERVICE_URL');
const mailToken = config('MAIL_SERVICE_TOKEN');
const otpSecret = config('MAIL_OTP_SECRET');
const validToken = value => /^[a-f0-9]{64}$/.test(value ?? '');
if (!mailUrl || !validToken(mailToken) || !otpSecret) throw new Error('Mail credentials required');
Object.assign(env, {
  MAIL_SERVICE_URL: mailUrl,
  MAIL_SERVICE_TOKEN: mailToken,
  MAIL_OTP_SECRET: otpSecret,
  STUDIO_ACCESS_TOKEN: config('STUDIO_ACCESS_TOKEN'),
  STUDIO_LOGIN: config('STUDIO_LOGIN'),
  STUDIO_PASSWORD: config('STUDIO_PASSWORD'),
});

const routes = new Map([
  ['/api/participant', { GET: participant.GET, POST: participant.POST }],
  ['/api/admin', { GET: admin.GET, POST: admin.POST }],
  ['/api/control/export', { GET: registry }],
  ['/api/games', { GET: games.GET, POST: games.POST }],
  ['/api/control/reset-registration', { POST: reset }],
]);
const drawToken = config('INVITRO_DRAW_TOKEN');
const scopedTokens = new Map();
if (drawToken) {
  scopedTokens.set('/internal/v1/draw', drawToken);
  routes.set('/internal/v1/draw', { POST: async request => {
    const query = await request.json();
    if (!validDrawQuery(query)) return Response.json({ error: 'invalid_query' }, { status: 400 });
    return Response.json(await readDraw(query));
  } });
}
serve({
  onPool: pool => { if (process.env.INVITRO_DELIVERY_REPORTS==='1') followReceipts('participation',pool,env); },
  service: 'participation', env, routes, scopedTokens,
  dbUrl: config('INVITRO_PARTICIPATION_DB_URL'), token: config('INVITRO_PARTICIPATION_TOKEN'),
  bind: process.env.INVITRO_PARTICIPATION_BIND, port: 8093,
  ready: `SELECT 1 FROM lottery_settings, participants, sessions, codes, tickets, ticket_mail,
          cancelled_tickets, game_rounds, game_completions LIMIT 0`,
  accepts: (url, method, body) => url.pathname !== '/api/participant' ||
    (method === 'POST' ? isParticipationAction(body.action) : isParticipationRead(url)),
});
