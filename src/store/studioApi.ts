import type {
  DirectorMessage,
  GeneratedAsset,
  ImageProviderId,
  LlmProviderId,
  StudioProject,
  WorkflowPreset,
} from '../shared/types.ts';
import { authHeaders } from './apiAuth.ts';

export interface ServerState {
  empty: boolean;
  project: StudioProject | null;
  workflows: WorkflowPreset[];
  activeWorkflowId: string | null;
  activeSubflowId: string | null;
  activePageId: string | null;
  assets: GeneratedAsset[];
  preferredLlm: LlmProviderId | null;
  preferredImageProvider: ImageProviderId | null;
  directorContextMessages: number;
}

const json = (r: Response) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)));

export const fetchState = (): Promise<ServerState> => fetch('/api/state').then(json);

export const putProject = (project: StudioProject) =>
  fetch('/api/project', {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ project }),
  }).then(json);

export interface ProjectSummary {
  id: string;
  title: string;
  pageCount: number;
  updatedAt: string;
}

export const listProjects = (): Promise<{ projects: ProjectSummary[] }> =>
  fetch('/api/projects').then(json);

export const fetchProjectById = (id: string): Promise<{ project: StudioProject }> =>
  fetch(`/api/projects/${encodeURIComponent(id)}`).then(json);

export const deleteProjectRemote = (id: string) =>
  fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() }).then(json);

export const putWorkflows = (
  workflows: WorkflowPreset[],
  activeWorkflowId: string | null,
  activeSubflowId: string | null,
) =>
  fetch('/api/workflows', {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ workflows, activeWorkflowId, activeSubflowId }),
  }).then(json);

export const postAsset = (asset: GeneratedAsset) =>
  fetch('/api/assets', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ asset }),
  }).then(json);

export const deleteAssetRemote = (id: string) =>
  fetch(`/api/assets/${id}`, { method: 'DELETE', headers: authHeaders() }).then(json);

export const getMessages = (projectId: string): Promise<{ messages: DirectorMessage[] }> =>
  fetch(`/api/messages/${encodeURIComponent(projectId)}?limit=200`).then(json);

export const putMessages = (projectId: string, messages: DirectorMessage[]) =>
  fetch('/api/messages', {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ projectId, messages }),
  }).then(json);

export const putSettings = (settings: Record<string, string>) =>
  fetch('/api/settings', {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(settings),
  }).then(json);

export const importState = (state: unknown) =>
  fetch('/api/import', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(state),
  }).then(json);

export const assetFileUrl = (id: string) => `/api/assets/${id}/file`;
export const assetThumbUrl = (id: string) => `/api/assets/${id}/thumb`;
// A dataUrl that is not base64 is a static-bundle pointer (starter assets), the
// only kind without a server-side copy. Everything else in state is persisted by
// insertion time, so render from the ETag-cached file/thumb routes instead of
// decoding full-res base64 into thumbnail-sized tiles.
export const assetSrc = (a: GeneratedAsset) =>
  a.dataUrl && !a.dataUrl.startsWith('data:') ? a.dataUrl : assetFileUrl(a.id);
export const assetThumbSrc = (a: GeneratedAsset) =>
  a.dataUrl && !a.dataUrl.startsWith('data:') ? a.dataUrl : assetThumbUrl(a.id);