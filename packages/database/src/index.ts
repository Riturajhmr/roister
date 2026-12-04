import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

let database: NeonHttpDatabase | undefined;

/** Create the lazy database handle only when DATABASE_URL is configured. */
export function getDatabase(): NeonHttpDatabase {
  if (database) return database;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  database = drizzle(neon(connectionString));
  return database;
}

/** Placeholder health check; no connection is attempted unless configured. */
export async function checkDatabaseHealth(): Promise<{ configured: boolean; healthy: boolean }> {
  if (!process.env.DATABASE_URL) return { configured: false, healthy: false };
  try {
    await getDatabase().execute("select 1");
    return { configured: true, healthy: true };
  } catch {
    return { configured: true, healthy: false };
  }
}
