const key = process.env.INVITRO_SUPPORT_API_KEY?.trim() ?? '';
const base = new URL(process.env.INVITRO_SUPPORT_API_URL || 'https://help.megapolis.media/websites/api/v1');
const site = new URL(process.env.INVITRO_SUPPORT_SITE_ORIGIN || 'https://invitrotv.ru');

for (const url of [base, site]) {
  const local = process.env.INVITRO_SUPPORT_LOCAL_TEST === '1' && url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
    throw new Error('Проверьте серверные адреса поддержки.');
  }
}
if (!/^[A-Za-z0-9_-]{20,512}$/.test(key) || !/\/api\/v1\/?$/.test(base.pathname) || site.pathname !== '/') {
  throw new Error('Проверьте серверную конфигурацию подключения поддержки.');
}

const reply = await fetch(base.href.replace(/\/$/, '') + '/register', {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
  headers: { Authorization: `Bearer ${key}`, 'X-Support-Origin': site.origin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ origin: site.origin, name: 'ИНВИТРО ТВ' }),
});

if (!reply.ok) throw new Error(`Платформа вернула HTTP ${reply.status}. Проверьте конфигурацию и доступ интеграции.`);
const { domain } = await reply.json();
if (domain?.status !== 'healthy' || !domain.verifiedAt) {
  throw new Error('Платформа пока не подтвердила мост. Проверьте origin и ответ маршрута /.well-known/support-bridge.json.');
}
console.log(`Поддержка подтверждена для ${site.origin}.`);
