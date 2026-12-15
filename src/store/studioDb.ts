import type {
  DirectorMessage,
  GeneratedAsset,
  ImageProviderId,
  LlmProviderId,
  StudioProject,
  WorkflowPreset,
} from '../shared/types.ts';

const DB_NAME = 'inkframe_studio_db';
const STORE_NAME = 'workspace';
const DB_VERSION = 1;
const RECORD_KEY = 'current_v1';

export interface PersistedStudioState {
  project: StudioProject;
  activePageId: string;
  assets: GeneratedAsset[];
  messages: DirectorMessage[];
  preferredLlm: LlmProviderId;
  preferredImageProvider: ImageProviderId;
  workflows?: WorkflowPreset[];
  activeWorkflowId?: string;
  activeSubflowId?: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadPersistedState(): Promise<PersistedStudioState | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(RECORD_KEY);
      getReq.onsuccess = () => resolve((getReq.result as PersistedStudioState) ?? null);
      getReq.onerror = () => reject(getReq.error);
    });
  } catch {
    return null;
  }
}

export async function savePersistedState(state: PersistedStudioState): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const putReq = store.put(state, RECORD_KEY);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    });
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function clearPersistedState(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}
