import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { claimNextProcessingJob, closeDatabasePool } from "@roister/database";
import { processCsvImportJob, recordCsvImportFailure, CSV_IMPORT_LEASE_SECONDS } from "./csv/process-job.js";
import { processIcpExtractionJob, recordIcpExtractionFailure } from "./icp/process-job.js";
import { processCompanyFitJob, recordCompanyFitFailure } from "./company-fit/process-job.js";
import { processTitleFitJob, recordTitleFitFailure } from "./title-fit/process-job.js";
import { processDeterministicValidationJob, recordDeterministicValidationFailure } from "./clean/process-job.js";
import { processFinalQualificationJob, recordFinalQualificationFailure } from "./finalize/process-job.js";

export interface JobPoller {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export type PollerDependencies = {
  claim(workerId: string, leaseSeconds: number): Promise<unknown>;
  process(job: { id: string; campaign_id: string; idempotency_key: string; current_stage: string }, workerId: string): Promise<void>;
  fail(job: { id: string; campaign_id: string; idempotency_key: string; current_stage: string }, workerId: string, error: unknown): Promise<unknown>;
  close(): Promise<void>;
  pollIntervalMs?: number;
  workerId?: string;
};

const defaultDependencies: PollerDependencies = {
  claim: async (workerId, leaseSeconds) => await claimNextProcessingJob(workerId, leaseSeconds, "company_fit") ?? await claimNextProcessingJob(workerId, leaseSeconds, "title_fit") ?? await claimNextProcessingJob(workerId, leaseSeconds, "clean") ?? await claimNextProcessingJob(workerId, leaseSeconds, "finalize") ?? await claimNextProcessingJob(workerId, leaseSeconds, "icp_extraction") ?? await claimNextProcessingJob(workerId, leaseSeconds, "import"),
  process: async (job, workerId) => job.current_stage === "icp_extraction" ? processIcpExtractionJob(job, workerId) : job.current_stage === "company_fit" ? processCompanyFitJob(job, workerId) : job.current_stage === "title_fit" ? processTitleFitJob(job, workerId) : job.current_stage === "clean" ? processDeterministicValidationJob(job, workerId) : job.current_stage === "finalize" ? processFinalQualificationJob(job, workerId) : processCsvImportJob(job, workerId),
  fail: (job, workerId, error) => job.current_stage === "icp_extraction" ? recordIcpExtractionFailure(job, workerId, error) : job.current_stage === "company_fit" ? recordCompanyFitFailure(job, workerId, error) : job.current_stage === "title_fit" ? recordTitleFitFailure(job, workerId, error) : job.current_stage === "clean" ? recordDeterministicValidationFailure(job, workerId, error) : job.current_stage === "finalize" ? recordFinalQualificationFailure(job, workerId, error) : recordCsvImportFailure(job, workerId, error),
  close: closeDatabasePool,
};

export function createJobPoller(dependencies: PollerDependencies = defaultDependencies): JobPoller {
  let stopping = false;
  let loop: Promise<void> | undefined;
  const workerId = dependencies.workerId ?? `${hostname()}:${process.pid}:${randomUUID()}`;
  const delay = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

  async function run() {
    while (!stopping) {
      try {
        const claimed = await dependencies.claim(workerId, CSV_IMPORT_LEASE_SECONDS) as { id?: string; campaign_id?: string; idempotency_key?: string; current_stage?: string } | null;
        if (!claimed) { await delay(dependencies.pollIntervalMs ?? 2_000); continue; }
        const job = { id: claimed.id!, campaign_id: claimed.campaign_id!, idempotency_key: claimed.idempotency_key!, current_stage: claimed.current_stage! };
        try {
          await dependencies.process(job, workerId);
        } catch (error) {
          try {
            const status = await dependencies.fail(job, workerId, error);
            if (status) console.warn(`CSV import job ${job.id} stopped and recorded as ${String(status)}.`);
          } catch {
            console.error(`CSV import job ${job.id} failed and its state could not be updated; its lease will expire for recovery.`);
          }
        }
      } catch {
        if (!stopping) console.error("Worker could not claim a job. It will retry after the polling delay.");
        await delay(dependencies.pollIntervalMs ?? 2_000);
      }
    }
  }

  return {
    start() {
      if (!loop) { stopping = false; loop = run(); }
      return loop;
    },
    async stop() {
      stopping = true;
      if (loop) await loop;
      await dependencies.close();
      loop = undefined;
    },
  };
}
