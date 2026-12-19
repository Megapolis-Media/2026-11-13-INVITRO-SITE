// Offline only. Work on a snapshot of the old R2 state or a fresh export directory.
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { transaction, writeObject } from './blobs.mjs';
import { validType } from './types.mjs';

export function migrationPool(connectionString) {
  return new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000,
    application_name: 'invitro-media-transfer', statement_timeout: 30000,
    types: { getTypeParser(oid, format) {
      if (oid === 20 && format !== 'binary') return Number;
      return pg.types.getTypeParser(oid, format);
    } },
  });
}

export async function withLocalBucket(directory, fn) {
  const require = createRequire(import.meta.url);
  const { Miniflare } = createRequire(require.resolve('wrangler/package.json'))('miniflare');
  const runtime = new Miniflare({
    script: 'export default { fetch() { return new Response(null, {status:404}) } }',
    modules: true, host: '127.0.0.1', cf: false, r2Persist: directory,
    r2Buckets: { MEDIA: 'site-creator-r2' },
  });
  try {
    return await fn(await runtime.getR2Bucket('MEDIA'));
  } finally {
    await runtime.dispose();
  }
}

async function readObject(db, key) {
  const { rows } = await db.query('SELECT data FROM invitro_media.chunks WHERE key=$1 ORDER BY part', [key]);
  return Buffer.concat(rows.map(row => row.data));
}

async function inventory(bucket) {
  const objects = [];
  let cursor;
  do {
    const page = await bucket.list({ cursor });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return objects;
}

export async function transfer(pool, bucket, mode, count, bytes) {
  if (!['import','export'].includes(mode)) throw new Error('Invalid mode');
  const importing = mode === 'import';
  const files = await inventory(bucket);
  return transaction(pool, async db => {
    await db.query('LOCK TABLE invitro_media.objects, media, media_upload_usage IN EXCLUSIVE MODE NOWAIT');
    const { rows } = await db.query('SELECT key,size,mime FROM invitro_media.objects');
    const source = importing ? files : rows;
    if ((importing ? rows : files).length) throw new Error('Destination must be empty');
    if (source.length !== count || source.reduce((sum,item) => sum + item.size,0) !== bytes) {
      throw new Error('Source inventory mismatch');
    }
    const records = await db.query('SELECT key,size,type,"user" FROM media');
    const metadata = new Map(records.rows.map(row => [row.key,row]));
    if (records.rows.length !== metadata.size) throw new Error('Ambiguous metadata');
    for (const item of source) {
      const { key,size } = item;
      const event = /^event\/[0-9a-f-]{36}$/.test(key);
      const record = metadata.get(key);
      if (event === Boolean(record) || (!event && !/^(participants|broadcast)\//.test(key)) ||
          (record && record.size !== size) || size <= 0 || size > 30 * 1024 ** 2) throw new Error('Unmatched object');
      const object = importing ? await bucket.get(key) : null;
      const mime = importing ? (object.httpMetadata?.contentType ?? record?.type) : item.mime;
      const data = importing ? Buffer.from(await object.arrayBuffer()) : await readObject(db, key);
      if (data.length !== size || (record && record.type !== mime) || !validType(data, mime, event)) {
        throw new Error('Invalid object');
      }
      if (importing) {
        await writeObject(db, key, new Blob([data]), mime);
        await db.query('INSERT INTO media_upload_usage VALUES($1,$2,$3) ON CONFLICT (object_key) DO NOTHING',
          [key, size, record?.user ?? null]);
        if (!data.equals(await readObject(db, key))) throw new Error('Import verification failed');
      } else {
        await bucket.put(key, data, { httpMetadata: { contentType: mime } });
        const copy = await bucket.get(key);
        if (copy?.httpMetadata?.contentType !== mime || !data.equals(Buffer.from(await copy.arrayBuffer()))) {
          throw new Error('Export verification failed');
        }
      }
      metadata.delete(key);
    }
    if (metadata.size) throw new Error('Missing media');
    if (importing) {
      // The former aggregate reservation is now represented by individual objects.
      await db.query("DELETE FROM media_upload_usage WHERE object_key=''");
      await db.query("INSERT INTO media_upload_usage VALUES('',0,NULL)");
    }
    const mismatch = await db.query(`SELECT 1 FROM invitro_media.objects o
      FULL JOIN media_upload_usage u ON u.object_key=o.key LEFT JOIN media m ON m.key=o.key
      WHERE u.object_key IS DISTINCT FROM '' AND
        (o.size IS DISTINCT FROM u.bytes OR u.owner IS DISTINCT FROM m."user") LIMIT 1`);
    if (mismatch.rowCount) throw new Error('Quota mismatch');
    return { count, bytes };
  });
}

async function main() {
  const [mode, directory, count, bytes] = process.argv.slice(2);
  if (!directory || !isAbsolute(directory) || ![count,bytes].every(n => /^\d+$/.test(n) && Number.isSafeInteger(Number(n))) ||
      !['import','export'].includes(mode) || (mode === 'export' && (await readdir(directory)).length)) {
    throw new Error('Expected mode, absolute snapshot path, object count and total bytes');
  }
  const url = (await readFile(process.env.INVITRO_MEDIA_DB_URL_FILE, 'utf8')).trim();
  if (!url) throw new Error('Missing database');
  const pool = migrationPool(url);
  try {
    console.log(await withLocalBucket(directory, bucket => transfer(pool,bucket,mode,Number(count),Number(bytes))));
  } finally {
    await pool.end();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('Media transfer failed. Check source, counts, metadata and access before switching.');
    process.exitCode = 1;
  });
}
