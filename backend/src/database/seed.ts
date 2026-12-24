/**
 * Local seed: one demo organisation and an admin user from SEED_* variables. Idempotent: safe to run twice.
 * Refuses to run in production.
 */
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { getEnv } from '../config/env';
import { hashPassword } from '../modules/identity/password';
import * as schema from './schema';

async function main(): Promise<void> {
  const env = getEnv();
  if (env.NODE_ENV === 'production') throw new Error('Seeding is disabled in production.');
  const email = (process.env.SEED_ADMIN_EMAIL ?? '').toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? '';
  const orgName = process.env.SEED_ORG_NAME ?? 'Demo Consulting';
  if (!email || password.length < 12)
    throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (12+ characters).');

  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });
  const db = drizzle(pool, { schema });
  try {
    await db.transaction(async (tx) => {
      let [org] = await tx
        .select()
        .from(schema.organizations)
        .where(sql`${schema.organizations.name} = ${orgName}`);
      org ??= (await tx.insert(schema.organizations).values({ name: orgName }).returning())[0];

      let [user] = await tx
        .select()
        .from(schema.users)
        .where(sql`lower(${schema.users.email}) = ${email}`);
      user ??= (
        await tx
          .insert(schema.users)
          .values({ email, name: 'Admin', passwordHash: await hashPassword(password) })
          .returning()
      )[0];

      if (!org || !user) throw new Error('Seed insert returned no row.');
      await tx
        .insert(schema.memberships)
        .values({ organizationId: org.id, userId: user.id, role: 'admin' })
        .onConflictDoNothing();
      console.log(`Seeded organisation "${org.name}" and admin ${user.email}.`);
    });
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
