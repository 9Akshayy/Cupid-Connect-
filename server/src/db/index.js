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

export function getDbMode() {
  return mode;
}

export async function initDb() {
  if (driver) return driver;

  if (config.databaseUrl) {
    const pool = new pg.Pool({ connectionString: config.databaseUrl });
    await pool.query('SELECT 1');
    driver = {
      query: (text, params) => pool.query(text, params),
      exec: (sql) => pool.query(sql),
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

export async function withTransaction(fn) {
  await query('BEGIN');
  try {
    const result = await fn({ query });
    await query('COMMIT');
    return result;
  } catch (err) {
    await query('ROLLBACK');
    throw err;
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
