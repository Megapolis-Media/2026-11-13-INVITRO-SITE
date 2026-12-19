import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomToken } from '../services/local-postgres.mjs';

// No real platform access. Each account has a stable history across different browser sessions.
export async function platform(t, key, origin, port = 0) {
  const guest = { kind: 'guest', id: 1, name: 'Гость' };
  const sessions = new Map(), history = new Map(), calls = [];
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const ticket = id => ({ id, ticketId: 'T-' + id, subject: 'Общий вопрос', status: 'NEW', createdAt: expiresAt });
  const message = (id, body) => ({
    id, body, thread: 'client', authorType: 'client', authorName: 'Тест', createdAt: expiresAt,
  });
  const issue = visitor => {
    const visitorToken = randomToken();
    sessions.set(visitorToken, visitor);
    return { visitorToken, visitor: { ...visitor, email: 'private@example.invalid' } };
  };
  let ticketId = 0;
  const server = createServer(async (req, res) => {
    const reply = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (req.headers.authorization !== 'Bearer ' + key || req.headers['x-support-origin'] !== origin ||
        req.headers.cookie || req.headers['x-invitro-service-token']) return reply({code:'INTEGRATION_UNAUTHORIZED'},401);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
    const token = req.headers['x-support-session'];
    const visitor = sessions.get(token);
    const url = new URL(req.url, origin);
    const route = url.pathname.slice('/api/v1'.length);
    calls.push({route, input, query: url.search});
    const invalid = () => reply({code:'SESSION_INVALID'},401);
    if (route === '/sessions') {
      if (token && !visitor) return invalid();
      const next = input.kind === 'guest' ? guest :
        { kind:'account', id: input.externalUserId === 'first' ? 2 : 3, name:input.name };
      return reply(issue(next));
    }
    if (route === '/sessions/resume') {
      const guestSession = sessions.get(input.token);
      if (guestSession?.kind !== 'guest') return invalid();
      return reply({visitor:guestSession,visitorToken:input.token});
    }
    if (route === '/sessions/recover') return input.recoveryCode === 'ST23'
      ? reply(issue(guest)) : reply({code:'RECOVERY_INVALID'},401);
    if (!visitor) return invalid();
    if (route === '/sessions/recovery-code') return reply({ recoveryCode:'ST23', expiresAt });
    if (!history.has(visitor.id)) history.set(visitor.id, []);
    const records = history.get(visitor.id);
    if (route === '/tickets') {
      if (!input) return reply({tickets:records.map(row => row.ticket),hasMore:false,nextCursor:null});
      const data = { ticket:ticket(++ticketId), messages:[message(1,input.body)] };
      records.push(data);
      return reply(data,201);
    }
    const row = records.find(r => route === '/tickets/' + r.ticket.id + '/messages');
    if (!row) return reply({},404);
    if (!input) return reply({...row,hasMore:false,nextCursor:row.messages.length});
    const sent = message(row.messages.length+1,input.body);
    row.messages.push(sent);
    return reply({message:sent},201);
  }).listen(port,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  return { calls, sessions, expiresAt, url:'http://127.0.0.1:' + server.address().port + '/api/v1' };
}
