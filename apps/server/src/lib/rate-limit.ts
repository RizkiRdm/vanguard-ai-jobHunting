import { sql } from 'drizzle-orm';
import { getDrizzle } from './db.ts';

/** Consumes one rate-limit token from Postgres `consume_rate_limit(key, limit, window_seconds)`. */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const rows = (await getDrizzle().execute(
    sql`select consume_rate_limit(${key}, ${limit}, ${windowSeconds}) as allowed`,
  )) as unknown as Array<{ allowed?: boolean }>;
  return rows[0]?.allowed === true;
}
