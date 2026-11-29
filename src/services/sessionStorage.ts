import type { DspPreset, RecordingSession } from '../types/audio';

const DB_NAME = 'saturn_pro_audio_db';
const STORE_NAME = 'sessions';
const PRESETS_STORE_NAME = 'presets';
const DB_VERSION = 2;
const ACTIVE_PRESET_KEY = 'saturn_active_preset_id';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PRESETS_STORE_NAME)) {
        db.createObjectStore(PRESETS_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function loadSavedSessions(): Promise<RecordingSession[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as RecordingSession[]) ?? [];
        items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
        resolve(items);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read sessions'));
    });
  } catch {
    return [];
  }
}

export async function saveSessionToDb(session: RecordingSession): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(session);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to persist session'));
    });
  } catch {
    // Fallback ignored if storage is restricted
  }
}

export async function deleteSessionFromDb(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to delete session'));
    });
  } catch {
    // Ignore
  }
}

export async function loadSavedPresets(): Promise<DspPreset[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PRESETS_STORE_NAME, 'readonly');
      const store = tx.objectStore(PRESETS_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as DspPreset[]) ?? [];
        items.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
        resolve(items);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read presets'));
    });
  } catch {
    return [];
  }
}

export async function savePresetToDb(preset: DspPreset): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PRESETS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PRESETS_STORE_NAME);
      const req = store.put(preset);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to persist preset'));
    });
  } catch {
    // Fallback ignored if storage is restricted
  }
}

export async function deletePresetFromDb(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PRESETS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PRESETS_STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to delete preset'));
    });
  } catch {
    // Ignore
  }
}

export function loadActivePresetId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(ACTIVE_PRESET_KEY);
  } catch {
    return null;
  }
}

export function saveActivePresetId(id: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (id) window.localStorage.setItem(ACTIVE_PRESET_KEY, id);
    else window.localStorage.removeItem(ACTIVE_PRESET_KEY);
  } catch {
    // Ignore
  }
}

