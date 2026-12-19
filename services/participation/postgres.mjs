import pg from 'pg';

// Keep the statement API shared with the web fallback. This list covers the D1 constructs
// used by the participation handlers and the deployed PostgreSQL compatibility schema.
const tokens = /--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|\?\d*|[A-Za-z_][\w$]*|\d+|\s+|./g;

function postgresSql(source) {
  let parameter = 0;
  let sql = source.match(tokens).map(token => {
    if (token[0] === '?') {
      const position = token.length === 1 ? parameter + 1 : Number(token.slice(1));
      parameter = Math.max(parameter, position);
      return '$' + position;
    }
    return token.toLowerCase() === 'user' ? '"user"' : token;
  }).join('');
  if (/\bINSERT OR IGNORE\b/.test(sql)) {
    sql = sql.replace('INSERT OR IGNORE', 'INSERT');
    const boundary = sql.indexOf(' RETURNING ');
    const end = boundary < 0 ? sql.length : boundary;
    sql = sql.slice(0, end) + ' ON CONFLICT DO NOTHING' + sql.slice(end);
  }
  return sql
    .replace(/\bJOIN\s+json_each\(required\.value\)/gi, 'CROSS JOIN LATERAL json_each(required.value)')
    .replace(/\bIN owned\b/g, 'IN (SELECT id FROM owned)')
    .replace(/json_extract\(w\.value,'\$\.ticket'\)/g, "json_extract(w.value,'$.ticket')::bigint")
    .replace('(c.question IS NOT NULL OR COALESCE(h.solved,0)=1)', '(CASE WHEN c.question IS NOT NULL OR COALESCE(h.solved,0)=1 THEN 1 ELSE 0 END)')
    .replace(/ORDER BY last_issued, CASE WHEN (\$\d+)='pelsh' THEN track_order ELSE random\(\) END/g,
      "ORDER BY last_issued NULLS FIRST, CASE WHEN $1='pelsh' THEN track_order::double precision ELSE random() END");
}

export function createParticipationPool(connectionString) {
  return new pg.Pool({
    connectionString, application_name: 'invitro-participation', max: 8,
    connectionTimeoutMillis: 2500, statement_timeout: 8000, idle_in_transaction_session_timeout: 10000,
    types: { getTypeParser(oid, format) {
      if (format !== 'binary' && (oid === 20 || oid === 1700)) {
        return value => {
          const parsed = Number(value);
          if (!Number.isSafeInteger(parsed)) throw new Error('Value outside the application integer range');
          return parsed;
        };
      }
      return pg.types.getTypeParser(oid, format);
    } },
  });
}

export function participationDatabase(pool) {
  function prepare(sql, values = []) {
    const query = { text: postgresSql(sql), values, queryMode: 'extended' };
    const run = () => /^\s*SELECT\s/i.test(query.text)
      ? pool.query(query).then(result)
      : execute([query]).then(results => results[0]);
    return {
      query,
      bind: (...parameters) => prepare(sql, parameters),
      run,
      all: run,
      async first(column) {
        const row = (await run()).results[0];
        return row ? (column === undefined ? row : row[column]) : null;
      },
    };
  }
  const result = rowset => ({ results: rowset.rows, success: true, meta: { changes: rowset.rowCount ?? 0 } });

  async function execute(queries) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Share the existing gateway's lock during a rolling switch. The allocation query
      // and the batch that saves the final answer continue to see serialized writes.
      await client.query('SELECT pg_advisory_xact_lock(62722061)');
      const results = [];
      for (const query of queries) results.push(result(await client.query(query)));
      await client.query('COMMIT');
      return results;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(JSON.stringify({ service: 'participation', event: 'transaction_failed',
        sqlstate: /^[0-9A-Z]{5}$/.test(error?.code ?? '') ? error.code : undefined }));
      throw error;
    } finally {
      client.release();
    }
  }

  return { prepare, batch: statements => execute(statements.map(statement => statement.query)) };
}
