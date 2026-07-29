/**
 * Offline-Queue auf IndexedDB.
 *
 * Ablauf für jeden Schreibvorgang:
 *  1. Der Aufrufer vergibt die UUID clientseitig und schreibt den Datensatz
 *     sofort optimistisch in den lokalen State.
 *  2. Der Job landet hier in der `pending`-Queue.
 *  3. flush() versucht den Upload. Erfolg -> Job weg. Netzwerkfehler -> Retry
 *     mit exponentiellem Backoff, zusätzlich getriggert vom `online`-Event.
 *  4. Weil die UUID vom Client kommt, ist der Insert idempotent: ein doppelter
 *     Upload nach Reconnect kollidiert am Primary Key und wird ignoriert
 *     (upsert mit ignoreDuplicates).
 */

const DB_NAME = 'squad-challenges';
const DB_VERSION = 1;
const STORE = 'pending';

let dbPromise = null;
let supabaseRef = null;
let flushing = false;
let retryTimer = null;
const listeners = new Set();

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB nicht verfügbar'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'jobId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const store = transaction.objectStore(STORE);
    let result;
    try {
      result = fn(store);
    } catch (err) {
      reject(err);
      return;
    }
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function initOfflineQueue(supabase) {
  supabaseRef = supabase;
  window.addEventListener('online', () => flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') flush();
  });
  // Erster Versuch beim Start – evtl. liegen Jobs von der letzten Session herum.
  flush();
}

export function onQueueChange(listener) {
  listeners.add(listener);
  pendingCount().then((n) => listener(n));
  return () => listeners.delete(listener);
}

async function notify() {
  const n = await pendingCount().catch(() => 0);
  for (const listener of listeners) listener(n);
}

export async function pendingCount() {
  try {
    const jobs = await tx('readonly', (store) => req(store.getAll()));
    return jobs.length;
  } catch {
    return 0;
  }
}

/**
 * Job einreihen und sofort einen Flush anstoßen.
 * @param {{type:'insert'|'delete'|'update', table:string, payload:object}} job
 */
export async function enqueue(job) {
  const record = {
    jobId: crypto.randomUUID(),
    createdAt: Date.now(),
    attempts: 0,
    nextAttemptAt: 0,
    ...job,
  };
  try {
    await tx('readwrite', (store) => store.put(record));
  } catch {
    // Ohne IndexedDB (Privatmodus o. ä.) direkt versuchen – ohne Persistenz.
    await runJob(record);
    return record;
  }
  await notify();
  flush();
  return record;
}

/** Permanente Fehler (RLS, Validierung) unterscheiden sich von Netzwerkfehlern. */
function isPermanent(error) {
  if (!error) return false;
  // Doppelter Insert nach Reconnect: gilt als Erfolg.
  if (error.code === '23505') return true;
  // PostgREST-Fehler haben immer einen code – das ist eine Antwort vom Server.
  return Boolean(error.code) && !String(error.message ?? '').includes('Failed to fetch');
}

async function runJob(job) {
  if (!supabaseRef) throw new Error('offlineQueue nicht initialisiert');
  const { type, table, payload } = job;

  if (type === 'insert') {
    const { error } = await supabaseRef
      .from(table)
      .upsert(payload, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
    return;
  }
  if (type === 'delete') {
    const { error } = await supabaseRef.from(table).delete().eq('id', payload.id);
    if (error) throw error;
    return;
  }
  if (type === 'update') {
    const { id, ...patch } = payload;
    const { error } = await supabaseRef.from(table).update(patch).eq('id', id);
    if (error) throw error;
    return;
  }
  throw new Error(`Unbekannter Job-Typ: ${type}`);
}

export async function flush() {
  if (flushing || !supabaseRef) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  flushing = true;
  let needsRetry = false;
  try {
    const jobs = await tx('readonly', (store) => req(store.getAll())).catch(() => []);
    const now = Date.now();
    // Reihenfolge erhalten: ein Delete darf nicht vor seinem Insert laufen.
    jobs.sort((a, b) => a.createdAt - b.createdAt);

    for (const job of jobs) {
      if (job.nextAttemptAt > now) {
        needsRetry = true;
        continue;
      }
      try {
        await runJob(job);
        await tx('readwrite', (store) => store.delete(job.jobId));
      } catch (error) {
        if (isPermanent(error)) {
          // Serverseitig endgültig abgelehnt (oder Duplikat) – Job verwerfen.
          if (error.code !== '23505') {
            console.warn('Job verworfen:', job, error);
          }
          await tx('readwrite', (store) => store.delete(job.jobId));
        } else {
          const attempts = job.attempts + 1;
          const delay = Math.min(2 ** attempts * 1000, 60_000);
          await tx('readwrite', (store) =>
            store.put({ ...job, attempts, nextAttemptAt: Date.now() + delay })
          );
          needsRetry = true;
          break; // Netz ist weg – weitere Versuche jetzt sind sinnlos.
        }
      }
    }
  } finally {
    flushing = false;
    await notify();
  }

  if (needsRetry) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => flush(), 5000);
  }
}
