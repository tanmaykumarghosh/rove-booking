import 'dotenv/config';
import { Pool } from 'pg';
import { migrate } from '../src/database/setup';

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const reset = process.argv.includes('--reset');
  await migrate(pool, { reset });
  console.log(reset ? 'Database reset and schema applied.' : 'Schema applied.');
  await pool.end();
})().catch((e) => {
  console.error('Migration failed:', e.message);
  process.exit(1);
});
