import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { Pool } from 'pg';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://rove:rove_local_dev@127.0.0.1:5455/rove_test';
process.env.LINK_SECRET = process.env.LINK_SECRET ?? 'test-secret-that-is-long-enough';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { migrate, seed } from '../src/database/setup';

export async function createTestApp() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(pool, { reset: true });
  await seed(pool);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = configureApp(moduleRef.createNestApplication({ logger: false }));
  await app.init();
  return { app, pool };
}

export async function resetBookings(pool: Pool) {
  await pool.query('DELETE FROM bookings');
}

export async function firstSlotId(pool: Pool): Promise<string> {
  const { rows } = await pool.query(`SELECT id FROM slots WHERE starts_at > now() ORDER BY starts_at LIMIT 1`);
  return rows[0].id;
}

export function bookingBody(slotId: string, overrides: Record<string, unknown> = {}) {
  return { serviceId: 'phone-diagnosis', slotId, name: 'Asha Verma', email: 'asha@example.test', ...overrides };
}

export const key = () => randomUUID();
