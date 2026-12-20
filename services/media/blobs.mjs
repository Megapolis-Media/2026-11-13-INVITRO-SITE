export const chunkSize = 256 * 1024;

export async function transaction(pool, fn) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

export async function writeObject(db, key, file, mime) {
  await db.query('INSERT INTO invitro_media.objects(key,size,mime) VALUES($1,$2,$3)', [key, file.size, mime]);
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const bytes = Buffer.from(await file.slice(offset, offset + chunkSize).arrayBuffer());
    await db.query('INSERT INTO invitro_media.chunks(key,part,data) VALUES($1,$2,$3)',
      [key, offset / chunkSize, bytes]);
  }
}
