import {
  completeCsvImport, failCsvImport, getAcceptedCsvEmails, getCsvImportCheckpoint,
  getCsvImportSource, persistCsvImportBatch, renewProcessingJobLease, setCsvJobRunning,
  type CsvImportErrorWrite, type CsvLeadWrite, type ImportCounters,
} from "@roister/database";
import type { CsvImportRepository } from "./importer.js";

export function createCsvDatabaseRepository() {
  const repository: CsvImportRepository = {
    async loadCheckpoint(jobId) {
      const checkpoint = await getCsvImportCheckpoint(jobId);
      if (!checkpoint) return null;
      return {
        lastProcessedRow: checkpoint.lastProcessedRow,
        lastCommittedBatch: checkpoint.lastCommittedBatch,
        checkpointData: checkpoint.checkpointData as ImportCounters,
      };
    },
    loadAcceptedEmails: getAcceptedCsvEmails,
    commitBatch(input) { return persistCsvImportBatch(input); },
  };
  return repository;
}

export { completeCsvImport, failCsvImport, getCsvImportSource, renewProcessingJobLease, setCsvJobRunning };
export type { CsvImportErrorWrite, CsvLeadWrite, ImportCounters };
