import { CampaignState, SyncLogEntry, SyncQueueItem } from '../types/operations';

const DB_NAME = 'RigLookaheadProDB';
const DB_VERSION = 1;
const STORE_STATE = 'campaignState';
const STORE_QUEUE = 'syncQueue';
const STORE_LOGS = 'syncLogs';
const PRIMARY_STATE_KEY = 'activeCampaign';

const LS_STATE_KEY = 'riglookahead_fallback_state';
const LS_QUEUE_KEY = 'riglookahead_fallback_queue';
const LS_LOGS_KEY = 'riglookahead_fallback_logs';

function hasIndexedDB(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        db.createObjectStore(STORE_LOGS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadCampaignState(): Promise<CampaignState | null> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      const result = await new Promise<CampaignState | null>((resolve, reject) => {
        const tx = db.transaction(STORE_STATE, 'readonly');
        const store = tx.objectStore(STORE_STATE);
        const req = store.get(PRIMARY_STATE_KEY);
        req.onsuccess = () => {
          const row = req.result as { key: string; data: CampaignState } | undefined;
          resolve(row?.data ?? null);
        };
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (result) return result;
    } catch {
      // Fall through to localStorage fallback
    }
  }

  try {
    const raw = window.localStorage.getItem(LS_STATE_KEY);
    return raw ? (JSON.parse(raw) as CampaignState) : null;
  } catch {
    return null;
  }
}

export async function saveCampaignState(state: CampaignState): Promise<void> {
  // Always mirror compact backup in localStorage as immediate fallback
  try {
    window.localStorage.setItem(LS_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota error on fallback
  }

  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_STATE, 'readwrite');
        const store = tx.objectStore(STORE_STATE);
        store.put({ key: PRIMARY_STATE_KEY, data: state });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Fallback already written above
    }
  }
}

export async function loadSyncQueue(): Promise<SyncQueueItem[]> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      const rows = await new Promise<SyncQueueItem[]>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readonly');
        const store = tx.objectStore(STORE_QUEUE);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as SyncQueueItem[]) || []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    } catch {
      // Fall through
    }
  }
  try {
    const raw = window.localStorage.getItem(LS_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as SyncQueueItem[]) : [];
  } catch {
    return [];
  }
}

export async function enqueueSyncMutation(item: SyncQueueItem): Promise<void> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Fall through
    }
  }
  try {
    const existing = JSON.parse(window.localStorage.getItem(LS_QUEUE_KEY) || '[]') as SyncQueueItem[];
    const next = [item, ...existing.filter((x) => x.id !== item.id)].slice(0, 200);
    window.localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

export async function clearSyncedOrAllQueue(idsToRemove?: string[]): Promise<void> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        const store = tx.objectStore(STORE_QUEUE);
        if (!idsToRemove) {
          store.clear();
        } else {
          for (const id of idsToRemove) store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Fall through
    }
  }
  try {
    if (!idsToRemove) {
      window.localStorage.removeItem(LS_QUEUE_KEY);
    } else {
      const existing = JSON.parse(window.localStorage.getItem(LS_QUEUE_KEY) || '[]') as SyncQueueItem[];
      const next = existing.filter((x) => !idsToRemove.includes(x.id));
      window.localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore
  }
}

export async function loadSyncLogs(): Promise<SyncLogEntry[]> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      const rows = await new Promise<SyncLogEntry[]>((resolve, reject) => {
        const tx = db.transaction(STORE_LOGS, 'readonly');
        const req = tx.objectStore(STORE_LOGS).getAll();
        req.onsuccess = () => resolve((req.result as SyncLogEntry[]) || []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 50);
    } catch {
      // Fall through
    }
  }
  try {
    const raw = window.localStorage.getItem(LS_LOGS_KEY);
    return raw ? (JSON.parse(raw) as SyncLogEntry[]) : [];
  } catch {
    return [];
  }
}

export async function appendSyncLog(entry: SyncLogEntry): Promise<void> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_LOGS, 'readwrite');
        tx.objectStore(STORE_LOGS).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Fall through
    }
  }
  try {
    const existing = JSON.parse(window.localStorage.getItem(LS_LOGS_KEY) || '[]') as SyncLogEntry[];
    const next = [entry, ...existing].slice(0, 50);
    window.localStorage.setItem(LS_LOGS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

export async function clearSyncLogs(): Promise<void> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_LOGS, 'readwrite');
        tx.objectStore(STORE_LOGS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Fall through
    }
  }
  try {
    window.localStorage.removeItem(LS_LOGS_KEY);
  } catch {
    // Ignore
  }
}
