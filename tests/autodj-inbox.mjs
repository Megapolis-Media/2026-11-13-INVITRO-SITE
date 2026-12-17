import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { allowed, selection, sql, cacheHeaders } from '../lib/autodj/inbox.ts';

test('service auth fails closed and never accepts editor Basic auth', async () => {
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  assert.equal(await allowed('Bearer ' + token, hash), true);
  assert.equal(await allowed('Bearer ' + token, undefined), false);
  assert.equal(await allowed('Bearer ' + token, 'x'.repeat(64)), false);
  assert.equal(await allowed('Bearer ' + randomBytes(32).toString('base64url'), hash), false);
  assert.equal(await allowed('Basic ' + token, hash), false);
  assert.equal(await allowed(null, hash), false);
  assert.match(cacheHeaders['Cache-Control'], /no-store/);
});

test('accept only the two sections, bounded limits and typed cursors', () => {
  const now = 1760000000000;
  assert.equal(selection(new URLSearchParams('section=orders'), now).afterMs, now - 86400000);
  assert.deepEqual(selection(new URLSearchParams('section=greetings&after_ms=42&after_id=post:x&limit=1'), now),
    {section:'greetings',afterMs:42,afterId:'post:x',limit:1});
  for (const q of ['section=postcards','section=orders&limit=101','section=orders&limit=0',
    'section=orders&after_ms=4&after_ms=5','section=orders&after_ms=-1',
    'section=orders&token=secret','section=orders&after_ms=4&after_id=x',
    'section=orders&after_ms=9999999999999999','section=orders&after_id=post:x']) {
    assert.equal(selection(new URLSearchParams(q), now), null, q);
  }
});

test('actual SQLite queries exclude other records and paginate ties without duplicate rows', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE broadcast_posts (id TEXT, created INT, sender_name TEXT, recipient TEXT,
      body TEXT, kind TEXT, state TEXT, track TEXT, media_id TEXT, recipient_email TEXT);
    CREATE TABLE messages (id TEXT, created INT, user TEXT, recipient TEXT, body TEXT, kind TEXT, media_id TEXT);
    CREATE TABLE participants (id TEXT,first TEXT,last TEXT,email TEXT);
    INSERT INTO participants VALUES ('u','A','B','hidden@example.com');
    INSERT INTO broadcast_posts VALUES
      ('same',10,'Sender','Colleague','Greeting','greeting','saved','',NULL,'hidden@example.com'),
      ('o1',11,'Sender','Editor','Dedication','greeting','saved','Song One',NULL,NULL),
      ('o2',12,'Sender','Editor','Заказ песни','order','saved','Song Two',NULL,NULL),
      ('private',13,'Sender','Colleague','Private','postcard','saved','',NULL,NULL),
      ('saving',14,'Sender','Colleague','Draft','greeting','saving','',NULL,NULL),
      ('media',15,'Sender','Colleague','Audio file','greeting','saved','','asset',NULL);
    INSERT INTO messages VALUES ('same',10,'u','Colleague','Greeting two','greeting',NULL),
      ('support',15,'u','Support','Private support','support',NULL);
  `);
  const greeting = db.prepare(sql.greetings);
  const a = greeting.all(0,'',1);
  assert.equal(a[0].cursor_id,'message:same');
  const b = greeting.all(a[0].created,a[0].cursor_id,3);
  assert.deepEqual(b.map(r=>r.cursor_id),['post:same']);
  assert.deepEqual(Object.keys(b[0]),['id','created','cursor_id','sender','recipient','body']);
  const orders = db.prepare(sql.orders).all(0,'',10);
  assert.deepEqual(orders.map(r=>[r.track,r.dedication]),[['Song One','Dedication'],['Song Two',null]]);
  assert.ok(!JSON.stringify([...a,...b,...orders]).includes('hidden@example.com'));
  db.close();
});
