import { mkdir, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export async function openDatabase({ url, directory }) {
  if (url) {
    const pool = new pg.Pool({ connectionString: url });
    return {
      query: (sql, values) => pool.query(sql, values),
      close: () => pool.end(),
      async transaction(work) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await work(client);
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
    };
  }
  await mkdir(directory, { recursive: true });
  return new PGlite(directory);
}

export async function migrate(db) {
  const directory = resolve('db');
  const files = (await readdir(directory)).filter(file => /^\d+_.*\.sql$/.test(file)).sort();
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
  await db.transaction(async tx => {
    await tx.query('LOCK TABLE schema_migrations IN EXCLUSIVE MODE');
    for (const file of files) {
      if (await one(tx, 'SELECT name FROM schema_migrations WHERE name=$1', [file])) continue;
      const sql = await readFile(resolve(directory, file), 'utf8');
      if (tx.exec) await tx.exec(sql);
      else await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations VALUES ($1)', [file]);
    }
  });
}

export async function all(db, sql, params = []) {
  return (await db.query(sql, params)).rows;
}

export async function one(db, sql, params) {
  return (await all(db, sql, params))[0];
}

export function audit(db, actor, action, type, target, details = {}) {
  return db.query(
    'INSERT INTO audit_log (actor_id, action, target_type, target_id, details) VALUES ($1,$2,$3,$4,$5)',
    [actor, action, type, target, JSON.stringify(details)],
  );
}
