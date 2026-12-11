import { cleanLocal, type LocalState } from './domain';
/** Isolated origin, further separated by account. Responses never enter this DB. */
export async function open(account: string): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const r = indexedDB.open('api-lab-local-v1', 1); r.onupgradeneeded = () => r.result.createObjectStore('accounts'); r.onerror = () => reject(Error('storage_failed')); r.onblocked = () => reject(Error('storage_failed')); r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); resolve(r.result); }; void account; }); }
export async function read(db: IDBDatabase, key: string): Promise<{
    revision: number;
    data: LocalState;
}> { return new Promise((resolve, reject) => { const r = db.transaction('accounts').objectStore('accounts').get(key); r.onerror = () => reject(Error('storage_failed')); r.onsuccess = () => { try {
    resolve({ revision: r.result?.revision || 0, data: cleanLocal(r.result?.data) });
}
catch (e) {
    reject(e);
} }; }); }
export async function write(db: IDBDatabase, key: string, revision: number, data: LocalState): Promise<number> { const clean = cleanLocal(data); return new Promise((resolve, reject) => { const tx = db.transaction('accounts', 'readwrite'), store = tx.objectStore('accounts'), r = store.get(key); let conflict = false; r.onsuccess = () => { if ((r.result?.revision || 0) !== revision) {
    conflict = true;
    tx.abort();
}
else
    store.put({ revision: revision + 1, data: clean }, key); }; tx.oncomplete = () => resolve(revision + 1); tx.onabort = () => reject(Error(conflict ? 'local_conflict' : 'storage_failed')); tx.onerror = () => { }; }); }
