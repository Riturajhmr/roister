import { neon, Pool } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema/index.js";

let database: NeonHttpDatabase<typeof schema> | undefined;
let databasePool: Pool | undefined;

/** Create the lazy database handle only when DATABASE_URL is configured. */
export function getDatabase(): NeonHttpDatabase<typeof schema> {
  if (database) return database;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  database = drizzle(neon(connectionString), { schema });
  return database;
}

/** Node-only connection pool for worker transactions and streamed batch persistence. */
export function getDatabasePool(): Pool {
  if (databasePool) return databasePool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  databasePool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
  return databasePool;
}

export async function closeDatabasePool() {
  if (databasePool) {
    const pool = databasePool;
    databasePool = undefined;
    await pool.end();
  }
}

/** Executes a lightweight query and reports reachability without exposing driver errors. */
export async function checkDatabaseHealth(): Promise<{ configured: boolean; healthy: boolean }> {
  if (!process.env.DATABASE_URL) return { configured: false, healthy: false };
  try {
    await getDatabase().execute("select 1");
    return { configured: true, healthy: true };
  } catch {
    return { configured: true, healthy: false };
  }
}
