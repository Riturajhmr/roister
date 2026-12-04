import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Readable } from "node:stream";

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
    .filter((key) => !env[key]?.trim());
  if (missing.length) throw new Error(`Object storage is not configured (missing ${missing.join(", ")}).`);
  let endpoint: URL;
  try { endpoint = new URL(env.OBJECT_STORAGE_ENDPOINT!); } catch { throw new Error("OBJECT_STORAGE_ENDPOINT must be a valid HTTP or HTTPS URL."); }
  if (!["http:", "https:"].includes(endpoint.protocol) || !endpoint.hostname || endpoint.username || endpoint.password) throw new Error("OBJECT_STORAGE_ENDPOINT must be a valid HTTP or HTTPS URL without embedded credentials.");
  return {
    endpoint: endpoint.toString().replace(/\/$/, ""), bucket: env.OBJECT_STORAGE_BUCKET!,
    accessKeyId: env.OBJECT_STORAGE_ACCESS_KEY_ID!, secretAccessKey: env.OBJECT_STORAGE_SECRET_ACCESS_KEY!,
    region: env.OBJECT_STORAGE_REGION || "auto",
    maxCsvBytes: positiveLimit(env.MAX_CSV_FILE_SIZE_BYTES, 50 * 1024 * 1024, "MAX_CSV_FILE_SIZE_BYTES"),
    maxPdfBytes: positiveLimit(env.MAX_PDF_FILE_SIZE_BYTES, 20 * 1024 * 1024, "MAX_PDF_FILE_SIZE_BYTES"),
  };
}

export interface ObjectStorage {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  getStream(key: string): Promise<Readable>;
  close(): void;
}

export function createS3Storage(config = getStorageConfig()): ObjectStorage {
  const client = new S3Client({ endpoint: config.endpoint, region: config.region, forcePathStyle: true, credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } });
  return {
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async delete(key) { await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key })); },
    async getStream(key) {
      const response = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
      if (!response.Body) throw new Error("Object storage returned an empty file stream.");
      if (response.Body instanceof Readable) return response.Body;
      return Readable.fromWeb(response.Body.transformToWebStream() as import("node:stream/web").ReadableStream);
    },
    close() { client.destroy(); },
  };
}
