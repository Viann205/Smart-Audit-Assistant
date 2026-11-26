/**
 * Tiny IndexedDB helper shared by the browser-side stores (analyses, reviews).
 * Bump DB_VERSION and add the store in onupgradeneeded when adding a store.
 */
const DB_NAME = "smart-audit";
const DB_VERSION = 2;

export type StoreName = "analyses" | "reviews";

const KEY_PATHS: Record<StoreName, string> = { analyses: "id", reviews: "key" };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(KEY_PATHS)) {
        if (!req.result.objectStoreNames.contains(name)) {
          req.result.createObjectStore(name, { keyPath });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Run one transaction against a store; resolves when it commits. */
export async function withStore<T>(
  name: StoreName,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const req = fn(tx.objectStore(name));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function persist(label: string, op: Promise<unknown>) {
  op.catch((e) => console.warn(`${label}: IndexedDB write failed`, e));
}
