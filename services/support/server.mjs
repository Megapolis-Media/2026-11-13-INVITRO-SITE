import { config, serve } from '../shared/http.mjs';
import { env } from './environment.mjs';
import { handleSupport, supportConfig, supportProof } from '../../lib/support/bridge.ts';

const identity = URL.parse(config('INVITRO_IDENTITY_SERVICE_URL') ?? '');
const identityToken = config('INVITRO_IDENTITY_SERVICE_TOKEN');
const serviceToken = config('INVITRO_SUPPORT_SERVICE_TOKEN');
const origin = config('INVITRO_PUBLIC_ORIGIN');
if (!identity || !['http:', 'https:'].includes(identity.protocol) || identity.username || identity.password ||
    !/^[a-f0-9]{64}$/.test(identityToken ?? '') || identityToken === serviceToken) {
  throw new Error('Invalid identity service configuration');
}
Object.assign(env, {
  INVITRO_IDENTITY_SERVICE_URL: identity.origin,
  INVITRO_IDENTITY_SERVICE_TOKEN: identityToken,
  INVITRO_SUPPORT_API_URL: config('INVITRO_SUPPORT_API_URL'),
  INVITRO_SUPPORT_API_KEY: config('INVITRO_SUPPORT_API_KEY'),
  INVITRO_SUPPORT_SITE_ORIGIN: origin,
  INVITRO_SUPPORT_LOCAL_TEST: config('INVITRO_SUPPORT_LOCAL_TEST'),
});
const settings = supportConfig();
if (settings.origin !== origin || [identityToken,serviceToken].includes(settings.key)) {
  throw new Error('Support needs a separate platform key and the public origin');
}
if (env.INVITRO_SUPPORT_LOCAL_TEST === '1' &&
    !['127.0.0.1','localhost','[::1]'].includes(new URL(settings.url).hostname)) {
  throw new Error('The local test requires a loopback support API');
}

function chat(request, pool) {
  const path = new URL(request.url).searchParams.get('path') ?? '';
  return handleSupport(request, path.split('/'), async (client, maximum) => {
    const { rows: [row] } = await pool.query('SELECT invitro_support.consume($1,$2) AS allowed', [client, maximum]);
    return row.allowed === true;
  });
}

serve({
  service: 'support', env, token: serviceToken,
  dbUrl: config('INVITRO_SUPPORT_DB_URL'), bind: process.env.INVITRO_SUPPORT_BIND, port: 8097,
  ready: "SELECT invitro_support.consume('',12), 'public.support_guest_rate'::regclass",
  requestLimit: 80 * 1024,
  routes: new Map([
    ['/v1/proof', { GET: supportProof }],
    ['/v1/chat', { GET: chat, POST: chat }],
  ]),
  accepts: () => true,
});
