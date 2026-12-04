export type StorageConfig = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  maxCsvBytes: number;
  maxPdfBytes: number;
};

function positiveLimit(value: string | undefined, fallback: number, name: string) {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${name} must be a positive integer byte count.`);
  return parsed;
}

export function getStorageConfig(env: NodeJS.ProcessEnv = process.env): StorageConfig {
  const missing = ["OBJECT_STORAGE_ENDPOINT", "OBJECT_STORAGE_BUCKET", "OBJECT_STORAGE_ACCESS_KEY_ID", "OBJECT_STORAGE_SECRET_ACCESS_KEY"]
    .filter((key) => !env[key]);
  if (missing.length) throw new Error(`Object storage is not configured (missing ${missing.join(", ")}).`);
  let endpoint: URL;
  try { endpoint = new URL(env.OBJECT_STORAGE_ENDPOINT!); } catch { throw new Error("OBJECT_STORAGE_ENDPOINT must be a valid HTTP or HTTPS URL."); }
  if (!(["http:", "https:"].includes(endpoint.protocol)) || !endpoint.hostname || endpoint.username || endpoint.password) throw new Error("OBJECT_STORAGE_ENDPOINT must be a valid HTTP or HTTPS URL without embedded credentials.");
  return {
    endpoint: endpoint.toString().replace(/\/$/, ""), bucket: env.OBJECT_STORAGE_BUCKET!,
    accessKeyId: env.OBJECT_STORAGE_ACCESS_KEY_ID!, secretAccessKey: env.OBJECT_STORAGE_SECRET_ACCESS_KEY!,
    region: env.OBJECT_STORAGE_REGION || "auto",
    maxCsvBytes: positiveLimit(env.MAX_CSV_FILE_SIZE_BYTES, 50 * 1024 * 1024, "MAX_CSV_FILE_SIZE_BYTES"),
    maxPdfBytes: positiveLimit(env.MAX_PDF_FILE_SIZE_BYTES, 20 * 1024 * 1024, "MAX_PDF_FILE_SIZE_BYTES"),
  };
}
