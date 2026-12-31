import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backupsDir = path.resolve(__dirname, '../backups');

const REQUIRED_TABLES = [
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
];

const target = process.argv[2]
  ? path.resolve(process.argv[2])
  : (() => {
      if (!fs.existsSync(backupsDir)) throw new Error('No backups directory found');
      const files = fs.readdirSync(backupsDir).filter((f) => f.endsWith('.json')).sort();
      if (files.length === 0) throw new Error('No backup JSON files found');
      return path.join(backupsDir, files[files.length - 1]);
    })();

const raw = fs.readFileSync(target, 'utf-8');
const parsed = JSON.parse(raw);

if (!parsed.createdAt || !parsed.tables) {
  throw new Error('Invalid backup structure');
}

const missing = REQUIRED_TABLES.filter((t) => !Array.isArray(parsed.tables[t]));
if (missing.length > 0) {
  throw new Error(`Missing tables in backup: ${missing.join(', ')}`);
}

// Verify referential integrity for call_sessions -> users and female_profiles -> users
const userIds = new Set(parsed.tables.users.map((u) => u.id));
const orphanCalls = parsed.tables.call_sessions.filter(
  (c) => !userIds.has(c.male_user_id) || !userIds.has(c.female_user_id)
);
const orphanHosts = parsed.tables.female_profiles.filter((fp) => !userIds.has(fp.user_id));

if (orphanCalls.length > 0 || orphanHosts.length > 0) {
  throw new Error(`Integrity check failed: orphanCalls=${orphanCalls.length} orphanHosts=${orphanHosts.length}`);
}

const totalRows = Object.values(parsed.tables).reduce((s, arr) => s + arr.length, 0);
console.log(`BACKUP VERIFIED OK: ${path.basename(target)} (${parsed.createdAt}, mode=${parsed.dbMode}, tables=${Object.keys(parsed.tables).length}, rows=${totalRows}, orphans=0)`);
