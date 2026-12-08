import type { ObjectStorage } from "@/lib/storage/adapter";

export async function withStorageClient<T>(storage: ObjectStorage, operation: (storage: ObjectStorage) => Promise<T>): Promise<T> {
  try {
    return await operation(storage);
  } finally {
    storage.close();
  }
}
