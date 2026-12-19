import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const local = '127.0.0.1';
export const randomToken = () => randomBytes(32).toString('hex');

export async function freePort() {
  const server = createServer().listen(0, local);
  await once(server, 'listening');
  const port = String(server.address().port);
  server.close();
  await once(server, 'close');
  return port;
}

// Never accept an existing database or use the caller's PG credentials.
export async function temporaryDatabase(t) {
  const executable = tool => join(process.env.PG_BIN ?? '', tool + (process.platform === 'win32' ? '.exe' : ''));
  const port = await freePort();
  await mkdir('work', { recursive: true });
  const dir = await mkdtemp(resolve('work', 'test-postgres-'));
  const data = join(dir, 'data');
  const password = randomToken();
  const pwfile = join(dir, 'init.pw');
  const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
  const options = { encoding: 'utf8', windowsHide: true, timeout: 60000, env: base };
  const ctl = (...args) => execFileSync(executable('pg_ctl'), ['-D', data, '-w', ...args], { ...options, stdio: 'ignore' });
  await writeFile(pwfile, password, { mode: 0o600, flag: 'wx' });
  try {
    execFileSync(executable('initdb'), ['-D', data, '-E', 'UTF8', '--locale=C', '-U', 'test_owner',
      '-A', 'scram-sha-256', '--pwfile', pwfile, '--no-sync'], options);
  } finally {
    await unlink(pwfile);
  }
  ctl('-l', join(dir, 'test.log'), '-o', "-h 127.0.0.1 -p " + port + " -c unix_socket_directories= -c shared_buffers=16MB", 'start');
  const stops = [];
  const byPort = new Map();
  t.after(async () => {
    for (const stop of stops.reverse()) await stop();
    ctl('-m', 'fast', 'stop');
    await rm(dir, { recursive: true });
  });
  const sql = input => execFileSync(executable('psql'), [
    '-XAtqw', '-v', 'ON_ERROR_STOP=1', '-h', local, '-p', port, '-U', 'test_owner', '-d', 'postgres',
  ], { ...options, input, env: { ...base, PGPASSWORD: password, PGCLIENTENCODING: 'UTF8' } }).trim();
  sql(await readFile('tests/participation/schema.sql', 'utf8'));
  return {
    sql,
    stop: async port => {
      const stop = byPort.get(port);
      if (!stop) throw new Error('Missing local service');
      await stop();
    },
    start: (...args) => startService(stops, byPort, ...args),
    login(role) {
      if (!/^invitro_[a-z_]+$/.test(role)) throw new Error('Invalid role');
      const secret = randomToken();
      sql("CREATE ROLE test_" + role + " LOGIN PASSWORD '" + secret + "' IN ROLE " + role);
      return 'postgres://test_' + role + ':' + secret + '@' + local + ':' + port + '/postgres';
    },
  };
}

async function startService(stops, byPort, script, port, variables, ready = '/readyz') {
  const origin = 'http://' + local + ':' + port;
  const child = spawn(process.execPath, [script], {
    windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'],
    env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, ...variables },
  });
  stops.push(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  byPort.set(port, stops.at(-1));
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw new Error(script + ' stopped during startup');
    const status = await fetch(origin + ready, { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (status?.ok) return origin;
    await sleep(100);
  }
  throw new Error(script + ' was not ready');
}
