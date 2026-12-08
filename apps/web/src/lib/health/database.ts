import { checkDatabaseHealth } from "@roister/database";

type DatabaseHealth = { configured: boolean; healthy: boolean };
type DatabaseHealthCheck = () => Promise<DatabaseHealth>;

export async function databaseHealthResponse(check: DatabaseHealthCheck = checkDatabaseHealth) {
  try {
    const result = await check();
    if (result.configured && result.healthy) {
      return Response.json({ status: "ok", database: "reachable" }, { status: 200 });
    }
  } catch {
    // Keep connection details and driver errors out of the public health response.
  }

  return Response.json({ status: "error", database: "unavailable" }, { status: 503 });
}
