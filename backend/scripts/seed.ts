import 'dotenv/config';
import { Pool } from 'pg';
import { seed } from '../src/database/setup';

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const { slotsInserted } = await seed(pool);
  console.log(
    slotsInserted
      ? `Seeded 2 services and ${slotsInserted} appointments over the next three days (Asia/Kolkata).`
      : 'Services updated. Appointments already exist, so none were added (run `npm run db:reset` for fresh ones).',
  );
  await pool.end();
})().catch((e) => {
  console.error('Seed failed:', e.message);
  process.exit(1);
});
