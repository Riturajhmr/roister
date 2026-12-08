import { databaseHealthResponse } from "../../../../lib/health/database.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return databaseHealthResponse();
}
