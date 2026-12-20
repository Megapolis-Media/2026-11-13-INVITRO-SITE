const buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30];
let currentService = 'web';
const operations = new Map();
const operationLogUntil = new Map();

export function recordOperation(operation, outcome) {
  const key = `${operation}|${outcome}`;
  operations.set(key, (operations.get(key) ?? 0) + 1);
  const now = Date.now();
  if (outcome === 'failed' && now >= (operationLogUntil.get(operation) ?? 0)) {
    operationLogUntil.set(operation, now + 1000);
    console.error(JSON.stringify({
      time: new Date(now).toISOString(), event: 'operation_failed', service: currentService, stage:operation, reason:'operation_failed', operation, outcome,
    }));
  }
}

export function createHttpMetrics(service) {
  currentService = service;
  const delivery = {broadcast:['postcard_mail'],participation:['otp_mail','ticket_mail']};
  for (const stage of delivery[service] ?? []) {
    for (const outcome of ['accepted','failed']) operations.set(stage+'|'+outcome,0);
  }
  const requests = new Map();
  const errorLogUntil = new Map();
  let inflight = 0;

  function start() {
    inflight++;
    return performance.now();
  }

  function finish(started, route, method, status, requestId) {
    inflight--;
    const seconds = (performance.now() - started) / 1000;
    const key = `${route}|${method}|${status}`;
    const labels = `service="${service}",route="${route}",method="${method}",status="${status}"`;
    let metric = requests.get(key);
    if (!metric) {
      metric = { labels, count: 0, sum: 0, buckets: Array(buckets.length).fill(0) };
      requests.set(key, metric);
    }
    metric.count++;
    metric.sum += seconds;
    for (let i = 0; i < buckets.length; i++) {
      if (seconds <= buckets[i]) metric.buckets[i]++;
    }

    // Keep repeated errors visible in counters even when logs are rate limited.
    const now = Date.now();
    const failure = status >= 400;
    if (failure ? now >= (errorLogUntil.get(key) ?? 0) : method === 'POST' && metric.count % 20 === 1) {
      if (failure) errorLogUntil.set(key, now + 1000);
      console[status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info'](JSON.stringify({
        time: new Date(now).toISOString(), event: 'http_request', service,
        stage:'http', reason:'http_'+status, route, method, status, requestId, durationMs: Math.round(seconds * 1000),
      }));
    }
  }

  function render() {
    const lines = [
      '# HELP invitro_http_requests_total Completed HTTP requests.',
      '# TYPE invitro_http_requests_total counter',
    ];
    for (const data of requests.values()) {
      lines.push(`invitro_http_requests_total{${data.labels}} ${data.count}`);
    }
    lines.push('# HELP invitro_http_request_duration_seconds Time to return response headers.',
      '# TYPE invitro_http_request_duration_seconds histogram');
    for (const data of requests.values()) {
      for (let i = 0; i < buckets.length; i++) {
        lines.push(`invitro_http_request_duration_seconds_bucket{${data.labels},le="${buckets[i]}"} ${data.buckets[i]}`);
      }
      lines.push(`invitro_http_request_duration_seconds_bucket{${data.labels},le="+Inf"} ${data.count}`,
        `invitro_http_request_duration_seconds_sum{${data.labels}} ${data.sum}`,
        `invitro_http_request_duration_seconds_count{${data.labels}} ${data.count}`);
    }
    lines.push('# HELP invitro_http_inflight Requests currently being handled.',
      '# TYPE invitro_http_inflight gauge', `invitro_http_inflight{service="${service}"} ${inflight}`);
    lines.push('# HELP invitro_operations_total Completed application operations by outcome.',
      '# TYPE invitro_operations_total counter');
    for (const [key, count] of operations) {
      const [operation, outcome] = key.split('|');
      lines.push(`invitro_operations_total{service="${service}",operation="${operation}",outcome="${outcome}"} ${count}`);
    }
    return `${lines.join('\n')}\n`;
  }

  return { start, finish, render };
}

export const metricsContentType = 'text/plain; version=0.0.4; charset=utf-8';
