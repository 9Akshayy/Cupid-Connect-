import { initDb } from './index.js';
import { seedDatabase } from './seed.js';

await initDb();
await seedDatabase();
console.log('[DB] Seed completed.');
process.exit(0);
