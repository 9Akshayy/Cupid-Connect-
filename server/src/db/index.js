import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(__dirname, 'schema.sql');

let driver = null;
let mode = 'pglite';
let txQueue = Promise.resolve();

export function getDbMode() {
  return mode;
}

export async function closeDb() {
  if (driver) {
    try { await driver.close(); } catch {}
    driver = null;
  }
}

export async function initDb() {
  if (driver) return driver;

  if (config.databaseUrl) {
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: Number(process.env.PG_POOL_MAX || 20),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on('error', (err) => {
      console.error('[DB Pool Error]', err?.message || err);
    });
    await pool.query('SELECT 1');
    driver = {
      query: (text, params) => pool.query(text, params),
      exec: (sql) => pool.query(sql),
      pool,
      close: () => pool.end(),
    };
    mode = 'postgres';
    console.log('[DB] Connected to external PostgreSQL via DATABASE_URL');
  } else {
    fs.mkdirSync(config.pgDataDir, { recursive: true });
    const pglite = new PGlite(config.pgDataDir);
    await pglite.waitReady;
    driver = {
      query: (text, params = []) => pglite.query(text, params),
      exec: (sql) => pglite.exec(sql),
      pool: null,
      close: () => pglite.close(),
    };
    mode = 'pglite';
    console.log(`[DB] Running embedded PostgreSQL (PGlite) persisted at ${config.pgDataDir}`);
  }

  const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
  await driver.exec(schemaSql);
  return driver;
}

export async function query(text, params = []) {
  if (!driver) {
    await initDb();
  }
  return driver.query(text, params);
}

/**
 * Atomic transaction helper:
 * - External PostgreSQL: acquires a dedicated PoolClient so BEGIN/COMMIT/ROLLBACK stay on ONE connection
 * - Embedded PGlite: serializes transactions through a promise queue so concurrent requests never interleave
 */
export async function withTransaction(fn) {
  if (!driver) {
    await initDb();
  }

  if (mode === 'postgres' && driver.pool) {
    const client = await driver.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn({ query: (text, params = []) => client.query(text, params) });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // Serialized PGlite transaction queue
  let release;
  const prev = txQueue;
  txQueue = new Promise((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    await driver.query('BEGIN');
    const result = await fn({ query: (text, params = []) => driver.query(text, params) });
    await driver.query('COMMIT');
    return result;
  } catch (err) {
    await driver.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    release();
  }
}

export async function generatePublicId(role) {
  if (role === 'male') {
    const res = await query("SELECT nextval('male_id_seq') AS num");
    return `M${res.rows[0].num}`;
  }
  if (role === 'female') {
    const res = await query("SELECT nextval('female_id_seq') AS num");
    return `F${res.rows[0].num}`;
  }
  const res = await query("SELECT nextval('admin_id_seq') AS num");
  return `A${res.rows[0].num}`;
}
