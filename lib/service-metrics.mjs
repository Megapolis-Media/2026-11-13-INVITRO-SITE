import { readFileSync } from 'node:fs';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createHttpMetrics, metricsContentType } from './observability.mjs';

// Each service uses its own existing grants. No recipient or participant fields leave PostgreSQL.
const reports = {
  participation: `SELECT
    (SELECT numbackends FROM pg_stat_database WHERE datname=current_database()) AS postgres_connections,
    current_setting('max_connections')::int AS postgres_limit,
    (SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()) AS postgres_deadlocks_total,
    pg_database_size(current_database()) AS postgres_bytes,
    count(*) AS tickets, count(*) FILTER(WHERE kind='registration') AS registrations,
    count(*) FILTER(WHERE kind='activity') AS rewards,
    count(*) FILTER(WHERE m.state IN ('pending','sending')) AS ticket_backlog,
    count(*) FILTER(WHERE m.state='undelivered') AS ticket_undelivered,
    coalesce(max(extract(epoch from now())-t.created/1000) FILTER(WHERE m.state IN ('pending','sending')),0)::bigint AS ticket_oldest_seconds,
    count(*) FILTER(WHERE m.ticket IS NULL) AS missing_ticket_mail
    FROM tickets t LEFT JOIN ticket_mail m ON m.ticket=t.id`,
  broadcast: `SELECT count(*) FILTER(WHERE kind='greeting') AS greetings,
    count(*) FILTER(WHERE kind='postcard') AS postcards,
    count(*) FILTER(WHERE kind='postcard' AND delivery IN ('queued','sending')) AS postcard_backlog,
    count(*) FILTER(WHERE kind='postcard' AND delivery='undelivered') AS postcard_undelivered,
    coalesce(max(extract(epoch from now())-created/1000) FILTER(WHERE kind='postcard' AND delivery IN ('queued','sending')),0)::bigint AS postcard_oldest_seconds
    FROM broadcast_posts`,
  media: 'SELECT count(*) AS objects,coalesce(sum(size),0) AS bytes FROM invitro_media.objects',
};

export function runtime(service, ready, pool) {
  const {rss,heapUsed,external} = process.memoryUsage();
  const metrics = {
    ready: Number(ready), process_resident_bytes:rss, process_heap_used_bytes:heapUsed,
    process_external_bytes:external, process_uptime_seconds:Math.floor(process.uptime()),
    process_cpu_seconds_total:(process.cpuUsage().user+process.cpuUsage().system)/1e6,
  };
  if (process.platform === 'linux') {
    try {
      const current = Number(readFileSync('/sys/fs/cgroup/memory.current','utf8'));
      const events = readFileSync('/sys/fs/cgroup/memory.events','utf8');
      if (Number.isFinite(current)) metrics.container_memory_bytes = current;
      const kills = /^oom_kill (\d+)$/m.exec(events);
      if (kills) metrics.container_oom_kills_total = Number(kills[1]);
    } catch { /* Optional outside a cgroup v2 container. */ }
  }
  if (pool) Object.assign(metrics,{pool_connections:pool.totalCount, pool_idle:pool.idleCount, pool_waiting:pool.waitingCount});
  return lines(service,metrics);
}

function lines(service, metrics) {
  return Object.entries(metrics).map(([key,v])=>'invitro_'+key+'{service="'+service+'"} '+Number(v)+'\n').join('');
}

export function monitor(service, pool, paths, check, token = process.env.INVITRO_METRICS_TOKEN) {
  const metrics = createHttpMetrics(service);
  const expected = /^[0-9a-f]{64}$/.test(token ?? '') ? Buffer.from('Bearer '+token) : null;
  let pending;
  async function collect() {
    try {
      await check();
      const report = reports[service] ? (await pool.query(reports[service])).rows[0] : {};
      return runtime(service,true,pool) + lines(service,report);
    } catch {
      return runtime(service,false,pool);
    }
  }
  return async (req,res) => {
    const path = req.url?.split('?',1)[0];
    if (path === '/metrics') {
      const provided = Buffer.from(req.headers.authorization ?? '');
      if (req.method !== 'GET' || !expected || expected.length !== provided.length || !timingSafeEqual(expected,provided)) {
        res.writeHead(401).end();
      } else {
        pending ??= collect().finally(()=>{pending=undefined;});
        const snapshot = await pending;
        res.writeHead(200,{'Content-Type':metricsContentType,'Cache-Control':'no-store'}).end(metrics.render()+snapshot);
      }
      return true;
    }
    const route = paths.has(path) || path === '/readyz' || path === '/healthz' ? path : 'unknown';
    const method = ['GET','HEAD','POST'].includes(req.method) ? req.method : 'OTHER';
    const started = metrics.start();
    res.once('close',()=>metrics.finish(started,route,method,res.writableFinished ? res.statusCode : 499,randomUUID()));
    return false;
  };
}
