// Best-effort display cache only; never store credentials or authorize from this data.
export interface SnapshotPersistence {
  read(scope: string): Promise<unknown>
  replace(scope: string, value: string): Promise<void>
  clear(): Promise<void>
  flush(): Promise<void>
}
export const CONSOLE_DB_NAME = "controller-console-v1"
const STORE = "snapshots"

export function createIndexedDbPersistence(factory?: IDBFactory): SnapshotPersistence {
  let queue: Promise<unknown> = Promise.resolve()
  const run = <T>(work: (db: IDBDatabase) => Promise<T>): Promise<T | undefined> => {
    const next = queue.then(async () => {
      let db: IDBDatabase | undefined
      try {
        const source = factory ?? (typeof indexedDB === "undefined" ? undefined : indexedDB)
        if (!source) return undefined
        db = await new Promise<IDBDatabase>((resolve, reject) => {
          let expired = false
          const timer = setTimeout(() => { expired = true; reject(new Error("Cache open timed out")) }, 1000)
          const request = source.open(CONSOLE_DB_NAME, 1)
          request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
          }
          request.onsuccess = () => {
            clearTimeout(timer)
            if (expired) request.result.close()
            else resolve(request.result)
          }
          request.onerror = () => { clearTimeout(timer); reject(request.error) }
        })
        return await work(db)
      } catch { return undefined }
      finally { db?.close() }
    })
    queue = next.catch(() => undefined)
    return next
  }
  const transaction = <T>(db: IDBDatabase, mode: IDBTransactionMode, work: (store: IDBObjectStore, set: (value: T) => void) => void) => new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    let result: T | undefined
    const timer = setTimeout(() => { try { tx.abort() } catch {} ; reject(new Error("Cache transaction timed out")) }, 1000)
    tx.oncomplete = () => { clearTimeout(timer); resolve(result) }
    tx.onabort = tx.onerror = () => { clearTimeout(timer); reject(tx.error) }
    try { work(tx.objectStore(STORE), value => { result = value }) }
    catch (error) { clearTimeout(timer); try { tx.abort() } catch {}; reject(error) }
  })
  return {
    read: scope => run(db => transaction<unknown>(db, "readonly", (store, set) => {
      const request = store.get(scope)
      request.onsuccess = () => set(request.result)
    })),
    replace: async (scope, value) => { await run(db => transaction(db, "readwrite", store => { store.clear(); store.put(value, scope) })) },
    clear: async () => { await run(db => transaction(db, "readwrite", store => { store.clear() })) },
    flush: async () => { await queue },
  }
}
