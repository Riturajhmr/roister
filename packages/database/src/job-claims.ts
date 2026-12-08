import { sql } from "drizzle-orm";
import { getDatabase } from "./connection.js";

/**
 * Atomically claim one queued, retryable, or expired-lease job.
 * The single PostgreSQL statement uses row locking with SKIP LOCKED so parallel
 * workers do not claim the same job. This helper does not execute job work.
 */
export async function claimNextProcessingJob(workerId: string, leaseSeconds = 90, stage = "import") {
  if (!workerId.trim()) throw new Error("workerId must not be blank.");
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 1 || leaseSeconds > 86_400) {
    throw new Error("leaseSeconds must be an integer between 1 and 86400.");
  }
  if (stage !== "import" && stage !== "icp_extraction" && stage !== "company_fit" && stage !== "title_fit" && stage !== "clean" && stage !== "finalize") throw new Error("Unsupported processing stage.");

  const result = await getDatabase().execute(sql`
    WITH candidate AS (
      SELECT id
      FROM processing_jobs
      WHERE (
        status IN ('queued', 'retrying')
        OR (status = 'running' AND locked_until IS NOT NULL AND locked_until <= now())
      )
        AND current_stage = ${stage}
        AND (next_retry_at IS NULL OR next_retry_at <= now())
        AND retry_count <= max_retries
      ORDER BY created_at, id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE processing_jobs AS job
      SET status = 'running',
          locked_by = ${workerId.trim()},
          locked_until = now() + (${leaseSeconds} * interval '1 second'),
          heartbeat_at = now(),
          next_retry_at = NULL,
          started_at = COALESCE(job.started_at, now()),
          updated_at = now()
      FROM candidate
      WHERE job.id = candidate.id
      RETURNING job.*
    )
    SELECT * FROM claimed
  `);

  return result.rows[0] ?? null;
}
