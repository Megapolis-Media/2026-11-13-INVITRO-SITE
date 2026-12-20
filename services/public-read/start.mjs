import { readFileSync } from 'node:fs';
import pg from 'pg';
import { createPublicReadServer } from './server.mjs';

const configPath = process.env.INVITRO_PUBLIC_READ_DB_URL_FILE;
const connectionString = configPath
  ? readFileSync(configPath, 'utf8').trim()
  : process.env.INVITRO_PUBLIC_READ_DB_URL;
if (!connectionString) throw new Error('The public-read database connection is missing');

const pool = new pg.Pool({
  connectionString,
  max: 8,
  application_name: 'invitro-public-read',
  connectionTimeoutMillis: 2_000,
  statement_timeout: 2_000,
  query_timeout: 3_000,
});
pool.on('error', () => console.error(JSON.stringify({ service: 'public-read', event: 'pool_error' })));
const server = createPublicReadServer(pool);
server.listen(8091, process.env.INVITRO_PUBLIC_READ_BIND || '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(async () => {
    await pool.end();
  }));
}
