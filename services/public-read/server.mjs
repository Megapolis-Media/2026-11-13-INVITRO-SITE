import { monitor } from '../../lib/service-metrics.mjs';
import { createServer } from 'node:http';
import { activePhase, defaultConfig, updateSavedConfig } from '../../lib/event/config.ts';
import { isCounterId } from '../../lib/metrika/config.ts';

const publicQueries = {
  event: 'SELECT published, revision FROM invitro_public.event_snapshot',
  lottery: 'SELECT * FROM invitro_public.lottery_snapshot',
  metrika: 'SELECT counter_id, enabled, webvisor FROM invitro_public.metrika_snapshot',
};

function readCache(load, maxAge) {
  let current;
  let inFlight;
  return async () => {
    if (current && current.expiresAt > performance.now()) return current.value;
    inFlight ??= (async () => {
      try {
        const value = await load();
        current = { value, expiresAt: performance.now() + maxAge };
        return value;
      } finally {
        inFlight = undefined;
      }
    })();
    return inFlight;
  };
}

function lotteryPayload(row) {
  if (!row) throw new Error('Missing lottery snapshot');
  const totalTickets = Number(row.total_tickets);
  return {
    registeredTickets: Number(row.registered_tickets),
    registeredParticipants: Number(row.registered_participants),
    totalTickets,
    totalParticipants: Math.floor(totalTickets / 2),
    registrationOpen: row.registration_open,
    updatedAt: new Date().toISOString(),
  };
}

export function createPublicReadServer(pool, { logger = console } = {}) {
  const readEvent = readCache(async () => {
    const { rows: [row] } = await pool.query(publicQueries.event);
    const config = row ? updateSavedConfig(
      typeof row.published === 'string' ? JSON.parse(row.published) : row.published,
    ) : defaultConfig;
    return { config, revision: row ? Number(row.revision) : 0 };
  }, 2_000);
  const readLottery = readCache(async () => {
    const { rows: [row] } = await pool.query(publicQueries.lottery);
    return lotteryPayload(row);
  }, 5_000);
  const readMetrika = readCache(async () => {
    const { rows: [row] } = await pool.query(publicQueries.metrika);
    return { counter: row && row.enabled && isCounterId(row.counter_id)
      ? { counterId: row.counter_id, webvisor: row.webvisor }
      : null };
  }, 2_000);

  const reads = new Map([
    ['/api/event', async () => {
      const { config, revision } = await readEvent();
      const serverTime = Date.now();
      return { config, mode: activePhase(config, serverTime), revision, serverTime };
    }],
    ['/api/lottery/stats', readLottery],
    ['/api/metrika', readMetrika],
  ]);
  const health = new Set(['/healthz', '/readyz']);
  const nextFailureLog = new Map();
  const observe = monitor('public-read',pool,reads,()=>pool.query('SELECT 1 FROM invitro_public.event_snapshot,invitro_public.lottery_snapshot,invitro_public.metrika_snapshot LIMIT 0'));
  return createServer({ headersTimeout: 5_000, requestTimeout: 10_000 }, async (request, response) => {
    if (await observe(request,response)) return;
    response.setHeader('Cache-Control', 'no-store');
    const path = (request.url ?? '').split('?', 1)[0];
    if (!reads.has(path) && !health.has(path)) {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    try {
      if (path === '/readyz') {
        await pool.query(`
          SELECT 1
            FROM invitro_public.event_snapshot, invitro_public.lottery_snapshot, invitro_public.metrika_snapshot
           LIMIT 0
        `);
      }
      if (health.has(path)) {
        response.writeHead(204).end();
        return;
      }
      const result = await reads.get(path)();
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(request.method === 'HEAD' ? undefined : JSON.stringify(result));
    } catch (error) {
      const now = Date.now();
      if (now >= (nextFailureLog.get(path) ?? 0)) {
        nextFailureLog.set(path, now + 1000);
        logger.error(JSON.stringify({ service: 'public-read', event: 'read_failed', path,
          code: /^[0-9A-Z]{5}$/.test(error?.code ?? '') ? error.code : undefined }));
      }
      response.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(request.method === 'HEAD' ? undefined : JSON.stringify({
          error: 'Данные временно недоступны. Попробуйте ещё раз.',
        }));
    }
  });
}
