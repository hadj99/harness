import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// The database is only needed for the optional cloud backup. Create the pool lazily so
// the app builds and runs without DATABASE_URL; /api/backup and /api/health report the
// missing database themselves when used.
function create() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("No database is configured on the server (DATABASE_URL missing). Backup is unavailable — chats are still saved on this phone.");
  }
  const pool = new Pool({ connectionString: databaseUrl });
  if (process.env.NODE_ENV !== "production") {
    (globalThis as typeof globalThis & { __arenaNextJsPostgresqlPool?: Pool }).__arenaNextJsPostgresqlPool = pool;
  }
  return drizzle(pool);
}

type Db = ReturnType<typeof create>;

const globalForDb = globalThis as typeof globalThis & { __arenaNextJsDrizzle?: Db };

export const db: Db = new Proxy({} as Db, {
  get(_target, prop, receiver) {
    globalForDb.__arenaNextJsDrizzle ??= create();
    const real = globalForDb.__arenaNextJsDrizzle as unknown as Record<string | symbol, unknown>;
    const value = Reflect.get(real, prop, receiver);
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});
