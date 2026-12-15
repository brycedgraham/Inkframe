import type {
  DirectorMessage,
  GeneratedAsset,
  ImageProviderId,
  LlmProviderId,
  StudioProject,
  WorkflowPreset,
} from '../shared/types.ts';

// Legacy IndexedDB store, kept only for the one-time migration into the
// SQLite-backed server store (see StudioContext hydration).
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
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  const req = indexedDB.open(DB_NAME, DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME);
    }
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
  return promise;
}

export async function loadPersistedState(): Promise<PersistedStudioState | null> {
  try {
    const db = await openDb();
    const { promise, resolve, reject } = Promise.withResolvers<PersistedStudioState | null>();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(RECORD_KEY);
    getReq.onsuccess = () => resolve((getReq.result as PersistedStudioState) ?? null);
    getReq.onerror = () => reject(getReq.error);
    return await promise;
  } catch {
    return null;
  }
}