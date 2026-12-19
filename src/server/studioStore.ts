import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  DirectorMessage,
  GeneratedAsset,
  GenerationJob,
  LlmProviderId,
  ImageProviderId,
  PageData,
  StudioProject,
  WorkflowPreset,
} from '../shared/types.ts';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'studio.db');
const ASSETS_DIR = path.join(DATA_DIR, 'assets');
export const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
export const RENDERS_DIR = path.join(DATA_DIR, 'renders');

fs.mkdirSync(ASSETS_DIR, { recursive: true });
fs.mkdirSync(THUMBS_DIR, { recursive: true });
fs.mkdirSync(RENDERS_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workflows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    architecture TEXT NOT NULL,
    description TEXT NOT NULL,
    base_config TEXT NOT NULL,
    subflows TEXT NOT NULL,
    sort INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY,
    job_id TEXT,
    title TEXT NOT NULL,
    path TEXT NOT NULL,
    mime TEXT NOT NULL,
    prompt TEXT NOT NULL,
    params TEXT NOT NULL,
    provider TEXT NOT NULL,
    favorite INTEGER NOT NULL,
    tags TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    tool_calls TEXT,
    created_asset_ids TEXT,
    provider_used TEXT,
    timestamp TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL
  );
`);

const workflowColumns = db.prepare('PRAGMA table_info(workflows)').all() as { name: string }[];
if (!workflowColumns.some((c) => c.name === 'mode')) {
  db.exec('ALTER TABLE workflows ADD COLUMN mode TEXT');
}

const messageColumns = db.prepare('PRAGMA table_info(messages)').all() as { name: string }[];
if (!messageColumns.some((c) => c.name === 'attachment_asset_ids')) {
  db.exec('ALTER TABLE messages ADD COLUMN attachment_asset_ids TEXT');
}
if (!messageColumns.some((c) => c.name === 'project_id')) {
  db.exec('ALTER TABLE messages ADD COLUMN project_id TEXT');
}
const assetColumns = db.prepare('PRAGMA table_info(assets)').all() as { name: string }[];
if (!assetColumns.some((c) => c.name === 'project_id')) {
  db.exec('ALTER TABLE assets ADD COLUMN project_id TEXT');
}

// Rows written before messages were per-project carry a NULL project_id. Stamp
// them onto the project that was open at boot so reads and writes stay strictly
// per-project; with no project yet the statement is a harmless no-op.
function stampOrphanMessages(): void {
  db.exec(
    'UPDATE messages SET project_id = COALESCE(' +
      "(SELECT value FROM settings WHERE key = 'lastProjectId'), " +
      '(SELECT id FROM projects ORDER BY updated_at DESC LIMIT 1)) ' +
      'WHERE project_id IS NULL',
  );
}
stampOrphanMessages();

function tx(fn: () => void): void {
  db.exec('BEGIN');
  try {
    fn();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const qAllProjects = db.prepare('SELECT id, data FROM projects ORDER BY updated_at DESC');
const qWorkflows = db.prepare('SELECT * FROM workflows ORDER BY sort ASC');
const qAssets = db.prepare('SELECT * FROM assets ORDER BY created_at DESC');
const qProjectMessages = db.prepare(
  'SELECT * FROM (SELECT * FROM messages WHERE project_id = ? ORDER BY timestamp DESC LIMIT ?) ORDER BY timestamp ASC',
);
const qSettings = db.prepare('SELECT key, value FROM settings');
const qSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
const qAssetPath = db.prepare('SELECT path, mime FROM assets WHERE id = ?');
const qJobs = db.prepare('SELECT data FROM jobs ORDER BY created_at DESC');
const upJob = db.prepare(
  'INSERT INTO jobs (id, status, created_at, data) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET status = excluded.status, created_at = excluded.created_at, data = excluded.data',
);
const pruneJobs = db.prepare('DELETE FROM jobs WHERE id NOT IN (SELECT id FROM jobs ORDER BY created_at DESC LIMIT 80)');

const upProject = db.prepare(
  'INSERT INTO projects (id, title, data, updated_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET title = excluded.title, data = excluded.data, updated_at = excluded.updated_at',
);
const delWorkflows = db.prepare('DELETE FROM workflows');
const upWorkflow = db.prepare(
  'INSERT INTO workflows (id, name, architecture, description, base_config, subflows, sort, mode) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET name = excluded.name, architecture = excluded.architecture, ' +
    'description = excluded.description, base_config = excluded.base_config, subflows = excluded.subflows, sort = excluded.sort, mode = excluded.mode',
);
const upAsset = db.prepare(
  'INSERT INTO assets (id, job_id, title, path, mime, prompt, params, provider, favorite, tags, created_at, project_id) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET job_id = excluded.job_id, title = excluded.title, path = excluded.path, ' +
    'mime = excluded.mime, prompt = excluded.prompt, params = excluded.params, provider = excluded.provider, ' +
    'favorite = excluded.favorite, tags = excluded.tags, created_at = excluded.created_at, ' +
    'project_id = excluded.project_id',
);
const delAsset = db.prepare('DELETE FROM assets WHERE id = ?');
const delMessages = db.prepare('DELETE FROM messages');
const upMessage = db.prepare(
  'INSERT INTO messages (id, role, content, tool_calls, created_asset_ids, attachment_asset_ids, provider_used, timestamp, project_id) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET role = excluded.role, content = excluded.content, tool_calls = excluded.tool_calls, ' +
    'created_asset_ids = excluded.created_asset_ids, attachment_asset_ids = excluded.attachment_asset_ids, ' +
    'provider_used = excluded.provider_used, timestamp = excluded.timestamp, project_id = excluded.project_id',
);
const upSetting = db.prepare(
  'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
);

// Asset/page ids double as filenames (assets/<id>.<ext>, thumbs, renders), so
// anything that could escape its directory is rejected. Disallowing a leading
// dot kills ".", "..", and hidden files in one rule.
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function safeId(id: string): boolean {
  return ID_RE.test(id);
}

function decodeDataUrl(dataUrl: string): { mime: string; buf: Buffer } {
  const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl);
  if (!m) throw new Error('Invalid data URL');
  const mime = m[1];
  if (!mime.startsWith('image/')) {
    throw new Error(`Asset data URL must be an image (got "${mime}")`);
  }
  return { mime, buf: Buffer.from(m[2], 'base64') };
}

function writeAssetFile(id: string, dataUrl: string): { relPath: string; mime: string } {
  const { mime, buf } = decodeDataUrl(dataUrl);
  const ext = mime.split('/')[1] || 'png';
  const relPath = path.join(ASSETS_DIR, `${id}.${ext}`);
  fs.writeFileSync(relPath, buf);
  return { relPath, mime };
}

/** Upsert one queue job (metadata only); keeps the table capped like the live list. */
export function saveJob(job: GenerationJob): void {
  upJob.run(job.id, job.status, job.createdAt, JSON.stringify(job));
  pruneJobs.run();
}

/** Newest-first job history, as persisted by saveJob. */
export function listJobs(): GenerationJob[] {
  return (qJobs.all() as { data: string }[]).map((row) => JSON.parse(row.data) as GenerationJob);
}

export function getAssetFile(id: string): { absPath: string; mime: string } | null {
  const row = qAssetPath.get(id) as { path: string; mime: string } | undefined;
  if (!row) return null;
  const absPath = path.join(DATA_DIR, row.path);
  if (!fs.existsSync(absPath)) return null;
  return { absPath, mime: row.mime };
}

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

export function getState(): ServerState {
  const settings = new Map<string, string>();
  for (const row of qSettings.all() as { key: string; value: string }[]) settings.set(row.key, row.value);

  const projectRows = qAllProjects.all() as { id: string; data: string }[];
  const lastId = settings.get('lastProjectId');
  const projectRow = (lastId && projectRows.find((r) => r.id === lastId)) || projectRows[0];
  const project = projectRow ? (JSON.parse(projectRow.data) as StudioProject) : null;

  const workflows = (qWorkflows.all() as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    architecture: r.architecture as string,
    description: r.description as string,
    mode: (r.mode as WorkflowPreset['mode']) ?? undefined,
    baseConfig: JSON.parse(r.base_config as string),
    subflows: JSON.parse(r.subflows as string),
  })) as WorkflowPreset[];

  const assets = (qAssets.all() as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    jobId: (r.job_id as string) ?? undefined,
    title: r.title as string,
    prompt: r.prompt as string,
    params: JSON.parse(r.params as string),
    provider: r.provider as GeneratedAsset['provider'],
    favorite: Boolean(r.favorite),
    tags: JSON.parse(r.tags as string) as string[],
    createdAt: r.created_at as string,
    projectId: (r.project_id as string) ?? null,
  })) as GeneratedAsset[];

  const empty = !projectRows.length && !workflows.length && !assets.length;

  return {
    empty,
    project,
    workflows,
    activeWorkflowId: settings.get('activeWorkflowId') ?? null,
    activeSubflowId: settings.get('activeSubflowId') ?? null,
    activePageId: settings.get('activePageId') ?? null,
    assets,
    preferredLlm: (settings.get('preferredLlm') as LlmProviderId) ?? null,
    preferredImageProvider: (settings.get('preferredImageProvider') as ImageProviderId) ?? null,
    directorContextMessages: Number(settings.get('directorContextMessages')) || 32,
  };
}
const mapMessageRow = (r: Record<string, unknown>): DirectorMessage => ({
  id: r.id as string,
  role: r.role as DirectorMessage['role'],
  content: r.content as string,
  toolCalls: r.tool_calls ? JSON.parse(r.tool_calls as string) : undefined,
  createdAssetIds: r.created_asset_ids ? JSON.parse(r.created_asset_ids as string) : undefined,
  attachmentAssetIds: r.attachment_asset_ids ? JSON.parse(r.attachment_asset_ids as string) : undefined,
  providerUsed: (r.provider_used as string) ?? undefined,
  timestamp: r.timestamp as string,
  projectId: (r.project_id as string) ?? null,
});

// Newest `limit` messages for one project, returned oldest-first.
export function listMessages(projectId: string, limit: number): DirectorMessage[] {
  return (qProjectMessages.all(projectId, limit) as Record<string, unknown>[]).map(mapMessageRow);
}

/** Single studio setting by key; undefined when never written. */
export function getSetting(key: string): string | undefined {
  const row = qSetting.get(key) as { value: string } | undefined;
  return row?.value;
}

export function saveProject(project: StudioProject): void {
  upProject.run(project.id, project.title, JSON.stringify(project), new Date().toISOString());
}

export interface ProjectSummary {
  id: string;
  title: string;
  pageCount: number;
  updatedAt: string;
}

const qProjectSummaries = db.prepare(
  'SELECT id, title, data, updated_at FROM projects ORDER BY updated_at DESC',
);
const qProjectDataById = db.prepare('SELECT data FROM projects WHERE id = ?');
const delProjectRow = db.prepare('DELETE FROM projects WHERE id = ?');
const delMessagesByProject = db.prepare('DELETE FROM messages WHERE project_id = ?');
const delAssetsByProject = db.prepare('DELETE FROM assets WHERE project_id = ?');
const qAssetPathsByProject = db.prepare('SELECT path FROM assets WHERE project_id = ?');

export function listProjects(): ProjectSummary[] {
  return (qProjectSummaries.all() as { id: string; title: string; data: string; updated_at: string }[])
    .map((row) => {
      let title = row.title;
      let pageCount = 0;
      try {
        const parsed = JSON.parse(row.data) as { title?: string; pages?: unknown[] };
        if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title;
        if (Array.isArray(parsed.pages)) pageCount = parsed.pages.length;
      } catch {
        // Corrupt row: fall back to the indexed title with an unknown page count.
      }
      return { id: row.id, title, pageCount, updatedAt: row.updated_at };
    });
}

export function getProjectById(id: string): StudioProject | null {
  const row = qProjectDataById.get(id) as { data: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.data) as StudioProject;
}

/** Locate the page with this id across all projects; null when absent. */
export function findPageById(pageId: string): { project: StudioProject; page: PageData } | null {
  for (const row of qProjectSummaries.all() as { data: string }[]) {
    let parsed: StudioProject;
    try {
      parsed = JSON.parse(row.data) as StudioProject;
    } catch {
      continue;
    }
    const page = parsed.pages?.find((p) => p.id === pageId);
    if (page) return { project: parsed, page };
  }
  return null;
}

export function deleteProject(id: string): void {
  tx(() => {
    delProjectRow.run(id);
    delMessagesByProject.run(id);
    for (const row of qAssetPathsByProject.all(id) as { path: string }[]) {
      const abs = path.join(DATA_DIR, row.path);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    }
    delAssetsByProject.run(id);
  });
}

function writeWorkflows(
  workflows: WorkflowPreset[],
  activeWorkflowId: string | null,
  activeSubflowId: string | null,
): void {
  delWorkflows.run();
  workflows.forEach((w, i) =>
    upWorkflow.run(
      w.id,
      w.name,
      w.architecture,
      w.description,
      JSON.stringify(w.baseConfig),
      JSON.stringify(w.subflows),
      i,
      w.mode ?? null,
    ),
  );
  if (activeWorkflowId) upSetting.run('activeWorkflowId', activeWorkflowId);
  if (activeSubflowId) upSetting.run('activeSubflowId', activeSubflowId);
}

export function saveWorkflows(
  workflows: WorkflowPreset[],
  activeWorkflowId: string | null,
  activeSubflowId: string | null,
): void {
  tx(() => writeWorkflows(workflows, activeWorkflowId, activeSubflowId));
}

export function saveAssets(assets: GeneratedAsset[]): void {
  for (const a of assets) {
    // Assets hydrated from the server carry no dataUrl; keep their stored
    // path/mime instead of clobbering with a guessed .png. Starter assets use
    // bundled /src/... URLs, which are not data: URLs — skip the file write.
    const existing = qAssetPath.get(a.id) as { path: string; mime: string } | undefined;
    let relPath = existing?.path ?? path.join('assets', `${a.id}.png`);
    let mime = existing?.mime ?? 'image/png';
    if (a.dataUrl?.startsWith('data:')) {
      if (!safeId(a.id)) {
        // An unsafe id keeps its metadata row but never touches disk.
        console.error(`[store] rejected unsafe asset id "${a.id}"`);
      } else {
        const written = writeAssetFile(a.id, a.dataUrl);
        relPath = path.join('assets', path.basename(written.relPath));
        mime = written.mime;
      }
    }
    upAsset.run(
      a.id,
      a.jobId ?? null,
      a.title,
      relPath,
      mime,
      a.prompt,
      JSON.stringify(a.params),
      a.provider,
      a.favorite ? 1 : 0,
      JSON.stringify(a.tags),
      a.createdAt,
      a.projectId ?? null,
    );
  }
}

export function deleteAsset(id: string): void {
  const row = qAssetPath.get(id) as { path: string } | null;
  delAsset.run(id);
  if (row) {
    const abs = path.join(DATA_DIR, row.path);
    if (fs.existsSync(abs)) fs.unlinkSync(abs);
  }
}

function writeMessages(messages: DirectorMessage[]): void {
  delMessages.run();
  for (const m of messages)
    upMessage.run(
      m.id,
      m.role,
      m.content,
      m.toolCalls ? JSON.stringify(m.toolCalls) : null,
      m.createdAssetIds ? JSON.stringify(m.createdAssetIds) : null,
      m.attachmentAssetIds ? JSON.stringify(m.attachmentAssetIds) : null,
      m.providerUsed ?? null,
      m.timestamp,
      m.projectId ?? null,
    );
}

// Delta write for one project's thread: upsert every row given, then prune rows
// this project no longer holds. Other projects' threads are never touched, so a
// client persisting its own tail cannot clobber the rest of the table.
export function saveProjectMessages(projectId: string, messages: DirectorMessage[]): void {
  tx(() => {
    for (const m of messages)
      upMessage.run(
        m.id,
        m.role,
        m.content,
        m.toolCalls ? JSON.stringify(m.toolCalls) : null,
        m.createdAssetIds ? JSON.stringify(m.createdAssetIds) : null,
        m.attachmentAssetIds ? JSON.stringify(m.attachmentAssetIds) : null,
        m.providerUsed ?? null,
        m.timestamp,
        m.projectId ?? projectId,
      );
    if (!messages.length) {
      delMessagesByProject.run(projectId);
      return;
    }
    const placeholders = messages.map(() => '?').join(', ');
    db.prepare(`DELETE FROM messages WHERE project_id = ? AND id NOT IN (${placeholders})`).run(
      projectId,
      ...messages.map((m) => m.id),
    );
  });
}

export function setSetting(key: string, value: string): void {
  upSetting.run(key, value);
}

export function importState(state: {
  project?: StudioProject | null;
  workflows?: WorkflowPreset[];
  activeWorkflowId?: string | null;
  activeSubflowId?: string | null;
  activePageId?: string | null;
  assets?: GeneratedAsset[];
  messages?: DirectorMessage[];
  preferredLlm?: LlmProviderId | null;
  preferredImageProvider?: ImageProviderId | null;
}): void {
  tx(() => {
    if (state.project) saveProject(state.project);
    if (state.workflows?.length)
      writeWorkflows(state.workflows, state.activeWorkflowId ?? null, state.activeSubflowId ?? null);
    if (state.assets?.length) saveAssets(state.assets);
    if (state.messages?.length) {
      writeMessages(state.messages);
      stampOrphanMessages();
    }
    if (state.preferredLlm) upSetting.run('preferredLlm', state.preferredLlm);
    if (state.preferredImageProvider) upSetting.run('preferredImageProvider', state.preferredImageProvider);
    if (state.activePageId) upSetting.run('activePageId', state.activePageId);
  });
}