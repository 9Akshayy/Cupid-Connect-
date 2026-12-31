import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRequire = createRequire(path.resolve(__dirname, '../server/package.json'));
const { PGlite } = serverRequire('@electric-sql/pglite');

const backupsDir = path.resolve(__dirname, '../backups');
const schemaPath = path.resolve(__dirname, '../server/src/db/schema.sql');

const ORDER = [
  'platform_settings',
  'subscription_plans',
  'users',
  'female_profiles',
  'subscriptions',
  'payments',
  'wallet_transactions',
  'call_sessions',
  'ledger_entries',
  'withdrawals',
  'reports',
  'blocks',
  'audit_logs',
  'push_tokens',
  'user_sessions',
  'notifications',
];

async function run() {
  const target = process.argv[2]
    ? path.resolve(process.argv[2])
    : (() => {
        const files = fs.readdirSync(backupsDir).filter((f) => f.endsWith('.json')).sort();
        if (!files.length) throw new Error('No backup JSON found');
        return path.join(backupsDir, files[files.length - 1]);
      })();

  const snap = JSON.parse(fs.readFileSync(target, 'utf-8'));
  const schema = fs.readFileSync(schemaPath, 'utf-8');

  // Restore into a completely isolated IN-MEMORY PGlite instance (never touches live DB!)
  const db = new PGlite();
  await db.waitReady;
  await db.exec(schema);

  let totalRestored = 0;
  for (const table of ORDER) {
    const rows = snap.tables[table] || [];
    for (const row of rows) {
      const cols = Object.keys(row);
      const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
      const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
      await db.query(sql, cols.map((c) => row[c]));
    }
    const check = await db.query(`SELECT COUNT(*)::int AS cnt FROM ${table}`);
    const got = check.rows[0].cnt;
    if (got !== rows.length) {
      throw new Error(`Row count mismatch in ${table}: expected=${rows.length} got=${got}`);
    }
    totalRestored += got;
    console.log(`  restored & verified ${table}: ${got}/${rows.length} rows`);
  }

  await db.close();
  console.log(`\nRESTORE DRILL PASSED: ${path.basename(target)} (${totalRestored} rows restored cleanly into isolated PostgreSQL instance)`);
}

run().catch((err) => {
  console.error('RESTORE DRILL FAILED:', err);
  process.exit(1);
});
