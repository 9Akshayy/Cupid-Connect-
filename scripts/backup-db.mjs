import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDb, query, getDbMode } from '../server/src/db/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const backupsDir = path.join(rootDir, 'backups');

const TABLES = [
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
  fs.mkdirSync(backupsDir, { recursive: true });
  await initDb();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshot = {
    createdAt: new Date().toISOString(),
    dbMode: getDbMode(),
    tables: {},
  };

  for (const t of TABLES) {
    const res = await query(`SELECT * FROM ${t}`);
    snapshot.tables[t] = res.rows;
    console.log(`  backed up ${t}: ${res.rows.length} rows`);
  }

  const outPath = path.join(backupsDir, `cupidconnect-backup-${stamp}.json`);
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf-8');
  console.log(`\nBackup saved to ${outPath}`);
  process.exit(0);
}

run().catch((err) => {
  console.error('Backup failed:', err);
  process.exit(1);
});
