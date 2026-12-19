import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Context,
} from 'react';
import {
  EMPTY_PROJECT,
  STARTER_ASSETS,
  STARTER_MESSAGES,
  STARTER_PROJECT,
} from '../data/starterProject.ts';
import { createPageFromTemplate, getTemplateById } from '../shared/templates.ts';
import {
  DEFAULT_WORKFLOW_PRESETS,
  presetsMatchStockDefaults,
  resolveWorkflowConfig,
  type ResolvedWorkflowConfig,
} from '../shared/workflows.ts';
import { pushPast, redoStep, undoStep, type HistoryStep } from '../shared/history.ts';
import { visibleForProject } from '../shared/visibility.ts';
import type {
  DirectorMessage,
  DirectorTurnEvent,
  DirectorTurnRecord,
  DirectorTurnResult,
  GeneratedAsset,
  GenerationJob,
  GenerationParams,
  ImageProviderId,
  LlmProviderId,
  LoraSpec,
  McpInvocationLog,
  McpToolDefinition,
  PageData,
  PageMode,
  PanelData,
  ProviderStatus,
  StudioProject,
  SwarmModelItem,
  SwarmT2IParamsInfo,
  TextElement,
  WorkflowBaseConfig,
  WorkflowPreset,
  WorkflowSubflow,
  WorkspaceMutation,
  WorkspaceSnapshot,
} from '../shared/types.ts';
import { shortId } from '../utils/id.ts';
import {
  assetFileUrl,
  deleteAssetRemote,
  deleteProjectRemote,
  fetchProjectById,
  fetchState,
  getMessages,
  importState,
  listProjects,
  postAsset,
  putMessages,
  putProject,
  putSettings,
  putWorkflows,
  type ProjectSummary,
} from './studioApi.ts';
import { authHeaders } from './apiAuth.ts';
import { loadPersistedState } from './studioDb.ts';
import { streamDirectorTurn } from './directorStream.ts';

export type NavTab = 'studio' | 'canvas' | 'queue' | 'mcp' | 'simple';

interface SwarmCatalogState {
  models: SwarmModelItem[];
  loras: SwarmModelItem[];
  params: SwarmT2IParamsInfo | null;
}

interface StudioContextValue {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  project: StudioProject;
  activePageId: string;
  activePage: PageData;
  setActivePageId: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  undoPages: () => void;
  redoPages: () => void;
  assets: GeneratedAsset[];
  assetsById: Map<string, GeneratedAsset>;
  jobs: GenerationJob[];
  messages: DirectorMessage[];
  isDirectorThinking: boolean;
  directorError: string | null;
  directorDraftInput: string;
  setDirectorDraftInput: (text: string) => void;
  verboseDirector: boolean;
  setVerboseDirector: (v: boolean) => void;
  directorContextMessages: number;
  setDirectorContextMessages: (n: number) => void;
  liveEvents: DirectorTurnEvent[];
  preferredLlm: LlmProviderId;
  setPreferredLlm: (p: LlmProviderId) => void;
  preferredImageProvider: ImageProviderId;
  setPreferredImageProvider: (p: ImageProviderId) => void;
  providerStatus: ProviderStatus | null;
  catalog: SwarmCatalogState;
  mcpTools: McpToolDefinition[];
  mcpLogs: McpInvocationLog[];
  workflows: WorkflowPreset[];
  activeWorkflowId: string;
  activeSubflowId: string | null;
  activeWorkflow: WorkflowPreset;
  activeSubflow: WorkflowSubflow | null;
  resolvedWorkflow: ResolvedWorkflowConfig;
  toastMessage: string | null;
  showToast: (msg: string) => void;

  // Workflow Actions
  selectWorkflow: (workflowId: string, subflowId?: string | null) => void;
  addWorkflow: (workflow: Omit<WorkflowPreset, 'id'>) => string;
  updateWorkflow: (
    workflowId: string,
    patch: Partial<Pick<WorkflowPreset, 'name' | 'architecture' | 'description'>> & {
      baseConfig?: Partial<WorkflowBaseConfig>;
    },
  ) => void;
  deleteWorkflow: (workflowId: string) => void;
  addSubflow: (workflowId: string, subflow: Omit<WorkflowSubflow, 'id'>) => string;
  updateSubflow: (workflowId: string, subflowId: string, patch: Partial<WorkflowSubflow>) => void;
  deleteSubflow: (workflowId: string, subflowId: string) => void;
  addLoraToSubflow: (workflowId: string, subflowId: string, lora: LoraSpec) => void;
  updateSubflowLoraStrength: (workflowId: string, subflowId: string, loraName: string, strength: number) => void;
  removeLoraFromSubflow: (workflowId: string, subflowId: string, loraName: string) => void;
  resetDefaultWorkflows: () => void;

  // Actions
  sendDirectorMessage: (text: string, attachments?: GeneratedAsset[]) => Promise<void>;
  interruptDirector: () => Promise<void>;
  orphanTurn: { id: string; startedAt: string } | null;
  /** False until the server state has been loaded; project.id is EMPTY_PROJECT before. */
  hydrated: boolean;
  rejoinDirectorTurn: () => void;
  /** True while an explicit "Rejoin now" poll is in flight. */
  rejoining: boolean;
  iteratePanelInDirector: (pageId: string, panel: PanelData) => void;
  iterateAssetInDirector: (asset: GeneratedAsset) => void;
  updateProjectMeta: (patch: Partial<Pick<StudioProject, 'title' | 'subtitle' | 'systemPrompt' | 'defaultStylePrompt'>>) => void;
  addPage: (mode: PageMode, templateId?: string) => void;
  deletePage: (pageId: string) => void;
  updatePage: (pageId: string, updater: (page: PageData) => PageData) => void;
  applyPageTemplate: (pageId: string, mode: PageMode, templateId: string) => void;
  assignAssetToPanel: (pageId: string, panelId: string, assetId: string | undefined) => void;
  updatePanel: (pageId: string, panelId: string, patch: Partial<PanelData>) => void;
  addTextElement: (pageId: string, element: TextElement) => void;
  updateTextElement: (pageId: string, elementId: string, patch: Partial<TextElement>) => void;
  deleteTextElement: (pageId: string, elementId: string) => void;
  enqueueManualGeneration: (
    params: Partial<GenerationParams>,
    options?: { title?: string; targetPageId?: string; targetPanelId?: string; provider?: ImageProviderId },
  ) => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  cancelAllJobs: () => Promise<void>;
  retryJob: (jobId: string) => Promise<void>;
  toggleFavoriteAsset: (assetId: string) => void;
  deleteAsset: (assetId: string) => void;
  uploadLocalAsset: (file: File) => Promise<void>;
  persistUploads: (files: File[]) => Promise<GeneratedAsset[]>;
  applyExternalMutations: (
    mutations: WorkspaceMutation[],
    newJobs?: GenerationJob[],
    newAssets?: GeneratedAsset[],
    opts?: { ownerProjectId?: string; external?: boolean },
  ) => void;
  exportProjectJson: () => void;
  importProjectJson: (jsonText: string) => void;
  resetDemoProject: () => Promise<void>;
  startBlankProject: () => Promise<void>;
  refreshServerState: () => Promise<void>;

  // Saved-project library
  savedProjects: ProjectSummary[];
  refreshProjects: () => Promise<void>;
  saveCurrentProject: () => Promise<void>;
  loadSavedProject: (id: string) => Promise<void>;
  deleteSavedProject: (id: string) => Promise<void>;
}

// One provider, five contexts: a subscriber only re-renders when its own
// domain's value changes. Shared holds the cross-cutting stable callbacks plus
// tab/toast, which change rarely and gate mounting anyway (tab screens mount
// per tab). useStudio() stays as a facade for kitchen-sink components.
type ProjectCtxValue = Pick<
  StudioContextValue,
  | 'project'
  | 'activePageId'
  | 'activePage'
  | 'setActivePageId'
  | 'canUndo'
  | 'canRedo'
  | 'undoPages'
  | 'redoPages'
  | 'updateProjectMeta'
  | 'addPage'
  | 'deletePage'
  | 'updatePage'
  | 'applyPageTemplate'
  | 'assignAssetToPanel'
  | 'updatePanel'
  | 'addTextElement'
  | 'updateTextElement'
  | 'deleteTextElement'
  | 'exportProjectJson'
  | 'importProjectJson'
  | 'resetDemoProject'
  | 'startBlankProject'
  | 'savedProjects'
  | 'refreshProjects'
  | 'saveCurrentProject'
  | 'loadSavedProject'
  | 'deleteSavedProject'
>;
type DirectorCtxValue = Pick<
  StudioContextValue,
  | 'messages'
  | 'isDirectorThinking'
  | 'directorError'
  | 'directorDraftInput'
  | 'setDirectorDraftInput'
  | 'verboseDirector'
  | 'setVerboseDirector'
  | 'directorContextMessages'
  | 'setDirectorContextMessages'
  | 'liveEvents'
  | 'preferredLlm'
  | 'setPreferredLlm'
  | 'orphanTurn'
  | 'rejoinDirectorTurn'
  | 'rejoining'
  | 'iteratePanelInDirector'
  | 'iterateAssetInDirector'
  | 'sendDirectorMessage'
  | 'interruptDirector'
>;
type QueueCtxValue = Pick<
  StudioContextValue,
  | 'assets'
  | 'assetsById'
  | 'jobs'
  | 'enqueueManualGeneration'
  | 'cancelJob'
  | 'cancelAllJobs'
  | 'retryJob'
  | 'toggleFavoriteAsset'
  | 'deleteAsset'
  | 'uploadLocalAsset'
  | 'persistUploads'
>;
type WorkflowCtxValue = Pick<
  StudioContextValue,
  | 'preferredImageProvider'
  | 'setPreferredImageProvider'
  | 'providerStatus'
  | 'catalog'
  | 'mcpTools'
  | 'mcpLogs'
  | 'workflows'
  | 'activeWorkflowId'
  | 'activeSubflowId'
  | 'activeWorkflow'
  | 'activeSubflow'
  | 'resolvedWorkflow'
  | 'selectWorkflow'
  | 'addWorkflow'
  | 'updateWorkflow'
  | 'deleteWorkflow'
  | 'addSubflow'
  | 'updateSubflow'
  | 'deleteSubflow'
  | 'addLoraToSubflow'
  | 'updateSubflowLoraStrength'
  | 'removeLoraFromSubflow'
  | 'resetDefaultWorkflows'
>;
type SharedCtxValue = Pick<
  StudioContextValue,
  | 'activeTab'
  | 'setActiveTab'
  | 'toastMessage'
  | 'showToast'
  | 'hydrated'
  | 'applyExternalMutations'
  | 'refreshServerState'
>;

// Rapid edits on the same element (a panel drag, typing a caption) coalesce
// into one undo step instead of flooding the bounded snapshot stack.
const PAGES_EDIT_COALESCE_MS = 1200;

const ProjectContext = createContext<ProjectCtxValue | null>(null);
const DirectorContext = createContext<DirectorCtxValue | null>(null);
const QueueContext = createContext<QueueCtxValue | null>(null);
const WorkflowContext = createContext<WorkflowCtxValue | null>(null);
const SharedContext = createContext<SharedCtxValue | null>(null);

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [project, setProject] = useState<StudioProject>(EMPTY_PROJECT);
  const [activePageId, setActivePageId] = useState<string>('');

  // Undo/redo over page edits: every mutation that changes project.pages is
  // preceded by a snapshot push (bounded in shared/history.ts). Ctrl+Z pops.
  const pagesRef = useRef(project.pages);
  pagesRef.current = project.pages;
  const pastPagesRef = useRef<PageData[][]>([]);
  const futurePagesRef = useRef<PageData[][]>([]);
  const lastEditKeyRef = useRef<string | null>(null);
  const lastEditAtRef = useRef(0);
  const [historyTick, setHistoryTick] = useState(0);

  const clearPagesHistory = useCallback(() => {
    pastPagesRef.current = [];
    futurePagesRef.current = [];
    lastEditKeyRef.current = null;
    setHistoryTick((t) => t + 1);
  }, []);

  const recordPages = useCallback((key?: string) => {
    const now = Date.now();
    if (key && lastEditKeyRef.current === key && now - lastEditAtRef.current < PAGES_EDIT_COALESCE_MS) {
      lastEditAtRef.current = now;
      return;
    }
    lastEditKeyRef.current = key ?? null;
    lastEditAtRef.current = now;
    const next = pushPast(pastPagesRef.current, pagesRef.current);
    if (next === pastPagesRef.current) return; // no-op edit, nothing to snapshot
    pastPagesRef.current = next;
    futurePagesRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const restorePages = useCallback(
    (step: HistoryStep<PageData[]>) => {
      pastPagesRef.current = step.past;
      futurePagesRef.current = step.future;
      lastEditKeyRef.current = null;
      setHistoryTick((t) => t + 1);
      setProject((p) => ({ ...p, pages: step.state, updatedAt: new Date().toISOString() }));
      if (!step.state.some((pg) => pg.id === activePageId)) {
        setActivePageId(step.state[0]?.id ?? '');
      }
    },
    [activePageId],
  );

  const undoPages = useCallback(() => {
    const step = undoStep(pastPagesRef.current, futurePagesRef.current, pagesRef.current);
    if (step) restorePages(step);
  }, [restorePages]);

  const redoPages = useCallback(() => {
    const step = redoStep(pastPagesRef.current, futurePagesRef.current, pagesRef.current);
    if (step) restorePages(step);
  }, [restorePages]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return; // let text fields handle their own undo
      }
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoPages();
        else undoPages();
      } else if (key === 'y') {
        e.preventDefault();
        redoPages();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoPages, redoPages]);
  const [assets, setAssets] = useState<GeneratedAsset[]>([]);
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [messages, setMessages] = useState<DirectorMessage[]>([]);
  const [isDirectorThinking, setIsDirectorThinking] = useState(false);
  const [directorError, setDirectorError] = useState<string | null>(null);
  const [orphanTurn, setOrphanTurn] = useState<{ id: string; startedAt: string } | null>(null);
  const orphanPollRef = useRef<number | null>(null);
  const [rejoining, setRejoining] = useState(false);
  const [directorDraftInput, setDirectorDraftInput] = useState('');
  const [verboseDirector, setVerboseDirectorState] = useState(
    () => localStorage.getItem('inkframe-verbose-director') !== '0',
  );
  const [directorContextMessages, setDirectorContextMessagesState] = useState(32);

  const setDirectorContextMessages = useCallback((n: number) => {
    const clamped = Math.min(200, Math.max(4, Math.floor(n) || 32));
    setDirectorContextMessagesState(clamped);
    void putSettings({ directorContextMessages: String(clamped) });
  }, []);
  const [liveEvents, setLiveEvents] = useState<DirectorTurnEvent[]>([]);
  const setVerboseDirector = useCallback((v: boolean) => {
    localStorage.setItem('inkframe-verbose-director', v ? '1' : '0');
    setVerboseDirectorState(v);
  }, []);
  const [preferredLlm, setPreferredLlm] = useState<LlmProviderId>('auto');
  const [preferredImageProvider, setPreferredImageProvider] = useState<ImageProviderId>('auto');
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [catalog, setCatalog] = useState<SwarmCatalogState>({ models: [], loras: [], params: null });
  const [mcpTools, setMcpTools] = useState<McpToolDefinition[]>([]);
  const [mcpLogs, setMcpLogs] = useState<McpInvocationLog[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowPreset[]>(DEFAULT_WORKFLOW_PRESETS);
  const [activeWorkflowId, setActiveWorkflowId] = useState<string>(DEFAULT_WORKFLOW_PRESETS[0].id);
  const [activeSubflowId, setActiveSubflowId] = useState<string | null>(
    DEFAULT_WORKFLOW_PRESETS[0].subflows[0]?.id ?? null,
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const syncedAssetsRef = useRef<Map<string, GeneratedAsset>>(new Map());
  // Director turn transport + always-current project id so events from a turn
  // abandoned by a project switch are discarded instead of polluting the view.
  const directorAbortRef = useRef<AbortController | null>(null);
  const projectRef = useRef(project.id);
projectRef.current = project.id;
// Project whose persisted thread currently backs `messages`; the persist timer
// stays parked until this matches the visible project, so switching projects can
// never stamp one project's chat rows onto another.
const messagesLoadedForRef = useRef<string | null>(null);
  const [savedProjects, setSavedProjects] = useState<ProjectSummary[]>([]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3200);
  }, []);

  // Hydrate from the SQLite-backed server store on mount; fall back to a one-time
  // IndexedDB import for legacy sessions.
  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      let state = await fetchState();
      if (state.empty) {
        const legacy = await loadPersistedState();
        if (legacy) {
          await importState(legacy);
          state = await fetchState();
        }
      }
      if (!mounted) return;
      if (state.project) {
        setProject(state.project);
        clearPagesHistory();
        if (state.project.pages?.length) {
          setActivePageId(
            state.project.pages.some((p) => p.id === state.activePageId)
              ? (state.activePageId as string)
              : state.project.pages[0].id,
          );
        }
      }
      setAssets(state.assets ?? []);
      if (state.project) {
        const thread = await getMessages(state.project.id);
        if (!mounted) return;
        setMessages(thread.messages);
        messagesLoadedForRef.current = state.project.id;
      } else {
        // Fresh install: the in-memory starter script is authoritative.
        messagesLoadedForRef.current = project.id;
      }
      if (state.preferredLlm) setPreferredLlm(state.preferredLlm);
      if (state.preferredImageProvider) setPreferredImageProvider(state.preferredImageProvider);
      if (state.directorContextMessages) setDirectorContextMessagesState(state.directorContextMessages);
      if (state.workflows.length) {
        // Persisted stock defaults predate Krea2 becoming the default workflow: adopt the
        // shipped presets wholesale so this studio follows it too. Anything the user edited
        // or added keeps its own order and selection.
        const untouched = presetsMatchStockDefaults(state.workflows);
        const persistedWorkflows = untouched ? DEFAULT_WORKFLOW_PRESETS : state.workflows;
        const persistedActiveId =
          untouched && state.activeWorkflowId === 'wf-anima' ? null : state.activeWorkflowId;
        setWorkflows(persistedWorkflows);
        const wf =
          persistedWorkflows.find((w) => w.id === persistedActiveId) ?? persistedWorkflows[0];
        setActiveWorkflowId(wf.id);
        const sf = wf.subflows.find((s) => s.id === state.activeSubflowId) ?? wf.subflows[0] ?? null;
        setActiveSubflowId(sf?.id ?? null);
      }
      syncedAssetsRef.current = new Map((state.assets ?? []).map((a) => [a.id, a]));
      setHydrated(true);
    };
    void hydrate().catch(() => {
      // Transient server failure: retry once so hydration isn't wedged forever.
      if (mounted) window.setTimeout(() => void hydrate().catch(() => {}), 2000);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Persist meta state (project, workflows, messages, prefs) to SQLite on change.
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      void putProject(project);
      void putWorkflows(workflows, activeWorkflowId, activeSubflowId);
      void putSettings({
        preferredLlm,
        preferredImageProvider,
        activePageId,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    project,
    activePageId,
    preferredLlm,
    preferredImageProvider,
    workflows,
    activeWorkflowId,
    activeSubflowId,
  ]);

  // Message threads are per project; persist the visible one only after its own
  // load has landed (see messagesLoadedForRef).
  useEffect(() => {
    if (!hydrated || messagesLoadedForRef.current !== project.id) return;
    const timer = window.setTimeout(() => void putMessages(project.id, messages), 350);
    return () => window.clearTimeout(timer);
  }, [hydrated, project.id, messages]);

  // Sync assets row-by-row: post added/changed, delete removed.
  useEffect(() => {
    if (!hydrated) return;
    const synced = syncedAssetsRef.current;
    const next = new Map<string, GeneratedAsset>();
    for (const a of assets) {
      next.set(a.id, a);
      const prev = synced.get(a.id);
      if (!prev || prev !== a) void postAsset(a);
    }
    for (const id of synced.keys()) {
      if (!next.has(id)) void deleteAssetRemote(id);
    }
    syncedAssetsRef.current = next;
  }, [assets, hydrated]);

  const mergeServerAssets = useCallback((incoming: GeneratedAsset[]) => {
    if (!incoming.length) return;
    setAssets((prev) => {
      const existingIds = new Set(prev.map((a) => a.id));
      const fresh = incoming
        .filter((a) => !existingIds.has(a.id))
        .map(({ dataUrl: _persistedOnServer, ...a }) =>
          a.projectId == null ? { ...a, projectId: project.id } : a,
        );
      if (fresh.length) {
        // Server-delivered assets are already persisted; seed the sync ledger so
        // the row-diff effect never POSTs them back, and keep their base64 (if an
        // older server still sends it) out of browser state. StrictMode double
        // invocation is safe: each run re-seeds with the objects it returns.
        for (const a of fresh) syncedAssetsRef.current.set(a.id, a);
      }
      return fresh.length ? [...fresh, ...prev] : prev;
    });
  }, [project.id]);

  const refreshServerState = useCallback(async () => {
    try {
      const [statusRes, queueRes, catalogRes, toolsRes, logsRes] = await Promise.all([
        fetch('/api/status'),
        fetch('/api/queue'),
        fetch('/api/swarm/catalog'),
        fetch('/api/mcp/tools'),
        fetch('/api/mcp/logs'),
      ]);
      if (statusRes.ok) {
        setProviderStatus((await statusRes.json()) as ProviderStatus);
      }
      if (queueRes.ok) {
        const qData = (await queueRes.json()) as { jobs: GenerationJob[]; assets: GeneratedAsset[] };
        setJobs(qData.jobs ?? []);
        mergeServerAssets(qData.assets ?? []);
      }
      if (catalogRes.ok) {
        setCatalog((await catalogRes.json()) as SwarmCatalogState);
      }
      if (toolsRes.ok) {
        const tData = (await toolsRes.json()) as { tools: McpToolDefinition[] };
        setMcpTools(tData.tools ?? []);
      }
      if (logsRes.ok) {
        const lData = (await logsRes.json()) as { logs: McpInvocationLog[] };
        setMcpLogs(lData.logs ?? []);
      }
    } catch {
      // Keep existing state on transient network hiccup
    }
  }, [mergeServerAssets]);

  useEffect(() => {
    void refreshServerState();
  }, [refreshServerState]);

  // Poll queue smoothly when any job is queued or running
  const hasActiveJobs = jobs.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    if (!hasActiveJobs) return;
    const interval = window.setInterval(async () => {
      try {
        const res = await fetch('/api/queue');
        if (!res.ok) return;
        const data = (await res.json()) as { jobs: GenerationJob[]; assets: GeneratedAsset[] };
        setJobs(data.jobs ?? []);
        mergeServerAssets(data.assets ?? []);
      } catch {
        // Ignore poll failure
      }
    }, 1500);
    return () => window.clearInterval(interval);
  }, [hasActiveJobs, mergeServerAssets]);

  const activeWorkflow = useMemo(() => {
    return workflows.find((w) => w.id === activeWorkflowId) ?? workflows[0] ?? DEFAULT_WORKFLOW_PRESETS[0];
  }, [workflows, activeWorkflowId]);

  const activeSubflow = useMemo(() => {
    if (!activeSubflowId) return null;
    return activeWorkflow.subflows.find((s) => s.id === activeSubflowId) ?? null;
  }, [activeWorkflow, activeSubflowId]);

  const resolvedWorkflow = useMemo(() => {
    return resolveWorkflowConfig(activeWorkflow, activeSubflow);
  }, [activeWorkflow, activeSubflow]);

  const selectWorkflow = useCallback(
    (workflowId: string, subflowId?: string | null) => {
      const wf = workflows.find((w) => w.id === workflowId);
      if (!wf) return;
      setActiveWorkflowId(wf.id);
      if (subflowId === null) {
        setActiveSubflowId(null);
      } else if (subflowId && wf.subflows.some((s) => s.id === subflowId)) {
        setActiveSubflowId(subflowId);
      } else {
        setActiveSubflowId(wf.subflows[0]?.id ?? null);
      }
    },
    [workflows],
  );

  const addWorkflow = useCallback(
    (workflow: Omit<WorkflowPreset, 'id'>) => {
      const id = `wf-${Date.now().toString(36)}`;
      const created: WorkflowPreset = { ...workflow, id };
      setWorkflows((prev) => [...prev, created]);
      setActiveWorkflowId(id);
      setActiveSubflowId(created.subflows[0]?.id ?? null);
      showToast(`Created base workflow "${created.name}".`);
      return id;
    },
    [showToast],
  );

  const updateWorkflow = useCallback(
    (
      workflowId: string,
      patch: Partial<Pick<WorkflowPreset, 'name' | 'architecture' | 'description'>> & {
        baseConfig?: Partial<WorkflowBaseConfig>;
      },
    ) => {
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === workflowId
            ? {
                ...w,
                name: patch.name ?? w.name,
                architecture: patch.architecture ?? w.architecture,
                description: patch.description ?? w.description,
                baseConfig: patch.baseConfig
                  ? { ...w.baseConfig, ...patch.baseConfig }
                  : w.baseConfig,
              }
            : w,
        ),
      );
    },
    [],
  );

  const deleteWorkflow = useCallback(
    (workflowId: string) => {
      if (workflows.length <= 1) {
        showToast('At least one base workflow preset must remain.');
        return;
      }
      setWorkflows((prev) => {
        const remaining = prev.filter((w) => w.id !== workflowId);
        if (activeWorkflowId === workflowId && remaining[0]) {
          setActiveWorkflowId(remaining[0].id);
          setActiveSubflowId(remaining[0].subflows[0]?.id ?? null);
        }
        return remaining;
      });
      showToast('Workflow preset deleted.');
    },
    [workflows.length, activeWorkflowId, showToast],
  );

  const addSubflow = useCallback(
    (workflowId: string, subflow: Omit<WorkflowSubflow, 'id'>) => {
      const id = `sf-${Date.now().toString(36)}`;
      const created: WorkflowSubflow = { ...subflow, id };
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === workflowId ? { ...w, subflows: [...w.subflows, created] } : w,
        ),
      );
      if (activeWorkflowId === workflowId) {
        setActiveSubflowId(id);
      }
      showToast(`Added subflow "${created.name}".`);
      return id;
    },
    [activeWorkflowId, showToast],
  );

  const updateSubflow = useCallback(
    (workflowId: string, subflowId: string, patch: Partial<WorkflowSubflow>) => {
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === workflowId
            ? {
                ...w,
                subflows: w.subflows.map((s) =>
                  s.id === subflowId ? { ...s, ...patch } : s,
                ),
              }
            : w,
        ),
      );
    },
    [],
  );

  const deleteSubflow = useCallback(
    (workflowId: string, subflowId: string) => {
      setWorkflows((prev) =>
        prev.map((w) => {
          if (w.id !== workflowId) return w;
          const remaining = w.subflows.filter((s) => s.id !== subflowId);
          if (activeWorkflowId === workflowId && activeSubflowId === subflowId) {
            setActiveSubflowId(remaining[0]?.id ?? null);
          }
          return { ...w, subflows: remaining };
        }),
      );
      showToast('Subflow removed.');
    },
    [activeWorkflowId, activeSubflowId, showToast],
  );

  const addLoraToSubflow = useCallback(
    (workflowId: string, subflowId: string, lora: LoraSpec) => {
      const cleanName = lora.name.trim();
      if (!cleanName) return;
      const clampedStrength = Math.max(-2, Math.min(2, Number(lora.strength) || 0.8));
      setWorkflows((prev) =>
        prev.map((w) => {
          if (w.id !== workflowId) return w;
          return {
            ...w,
            subflows: w.subflows.map((s) => {
              if (s.id !== subflowId) return s;
              const exists = s.loras.some((l) => l.name === cleanName);
              return {
                ...s,
                loras: exists
                  ? s.loras.map((l) =>
                      l.name === cleanName ? { name: cleanName, strength: clampedStrength } : l,
                    )
                  : [...s.loras, { name: cleanName, strength: clampedStrength }],
              };
            }),
          };
        }),
      );
      showToast(`Added LoRA "${cleanName.split('/').pop()}" (${clampedStrength.toFixed(2)}) to subflow.`);
    },
    [showToast],
  );

  const updateSubflowLoraStrength = useCallback(
    (workflowId: string, subflowId: string, loraName: string, strength: number) => {
      const clamped = Math.max(-2, Math.min(2, strength));
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === workflowId
            ? {
                ...w,
                subflows: w.subflows.map((s) =>
                  s.id === subflowId
                    ? {
                        ...s,
                        loras: s.loras.map((l) =>
                          l.name === loraName ? { ...l, strength: clamped } : l,
                        ),
                      }
                    : s,
                ),
              }
            : w,
        ),
      );
    },
    [],
  );

  const removeLoraFromSubflow = useCallback(
    (workflowId: string, subflowId: string, loraName: string) => {
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === workflowId
            ? {
                ...w,
                subflows: w.subflows.map((s) =>
                  s.id === subflowId
                    ? { ...s, loras: s.loras.filter((l) => l.name !== loraName) }
                    : s,
                ),
              }
            : w,
        ),
      );
    },
    [],
  );

  const resetDefaultWorkflows = useCallback(() => {
    setWorkflows(DEFAULT_WORKFLOW_PRESETS);
    setActiveWorkflowId(DEFAULT_WORKFLOW_PRESETS[0].id);
    setActiveSubflowId(DEFAULT_WORKFLOW_PRESETS[0].subflows[0]?.id ?? null);
    showToast('Restored stock workflow presets — Krea2 is the active default.');
  }, [showToast]);

  const activePage = useMemo(() => {
    return project.pages.find((p) => p.id === activePageId) ?? project.pages[0];
  }, [project.pages, activePageId]);

  const assetsById = useMemo(() => {
    const map = new Map<string, GeneratedAsset>();
    for (const asset of assets) {
      map.set(asset.id, asset);
    }
    return map;
  }, [assets]);

  const applyExternalMutations = useCallback(
    (
      mutations: WorkspaceMutation[],
      newJobs?: GenerationJob[],
      newAssets?: GeneratedAsset[],
      opts?: { ownerProjectId?: string; external?: boolean },
    ) => {
      if (newAssets?.length) {
        mergeServerAssets(newAssets);
      }
      if (newJobs?.length) {
        setJobs((prev) => {
          const map = new Map(prev.map((j) => [j.id, j]));
          for (const j of newJobs) map.set(j.id, j);
          return Array.from(map.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          );
        });
      }
      if (!mutations.length) return;

      let latestPageId: string | null = null;
      const pageMutations = mutations.filter(
        (m) =>
          m.type === 'upsert_page' ||
          m.type === 'assign_panel_asset' ||
          m.type === 'add_text_element' ||
          m.type === 'update_text_element' ||
          m.type === 'delete_text_element' ||
          m.type === 'update_panel',
      );
      const workflowMutations = mutations.filter(
        (m) => m.type === 'select_workflow' || m.type === 'add_lora_to_subflow',
      );

      for (const wm of workflowMutations) {
        if (wm.type === 'select_workflow') {
          setActiveWorkflowId(wm.workflowId);
          setActiveSubflowId(wm.subflowId ?? null);
        } else if (wm.type === 'add_lora_to_subflow') {
          addLoraToSubflow(wm.workflowId, wm.subflowId, wm.lora);
        }
      }

      if (pageMutations.length > 0) {
        recordPages();
        const graftsLoaded =
          !opts?.ownerProjectId || opts.ownerProjectId === projectRef.current;
        if (graftsLoaded && opts?.external) {
          const touchedPages = new Set<string>();
          for (const m of pageMutations) {
            if (m.type === 'upsert_page') touchedPages.add(m.page.id);
            else if ('pageId' in m) touchedPages.add(m.pageId);
          }
          if (touchedPages.has(activePageId)) {
            showToast('Director changed this page — Ctrl+Z to undo.');
          }
        }
        setProject((prev) => {
          // Mutations from a turn sent on another project (abandoned mid-flight
          // by a switch) must not be grafted onto the currently loaded project;
          // the server holds them and they surface when that project reloads.
          if (opts?.ownerProjectId && prev.id !== opts.ownerProjectId) return prev;
          const pages = [...prev.pages];
          for (const m of pageMutations) {
            if (m.type === 'upsert_page') {
              const idx = pages.findIndex((p) => p.id === m.page.id);
              if (idx >= 0) {
                pages[idx] = m.page;
              } else {
                pages.push(m.page);
              }
              latestPageId = m.page.id;
            } else if (m.type === 'assign_panel_asset') {
              const idx = pages.findIndex((p) => p.id === m.pageId);
              if (idx >= 0) {
                const target = pages[idx];
                pages[idx] = {
                  ...target,
                  panels: target.panels.map((panel) =>
                    panel.id === m.panelId
                      ? { ...panel, assetId: m.assetId, caption: m.caption ?? panel.caption }
                      : panel,
                  ),
                };
                latestPageId = m.pageId;
              }
            } else if (m.type === 'add_text_element') {
              const idx = pages.findIndex((p) => p.id === m.pageId);
              if (idx >= 0) {
                const target = pages[idx];
                pages[idx] = {
                  ...target,
                  textElements: [...target.textElements, m.element],
                };
                latestPageId = m.pageId;
              }
            } else if (m.type === 'update_text_element') {
              const idx = pages.findIndex((p) => p.id === m.pageId);
              if (idx >= 0) {
                const target = pages[idx];
                pages[idx] = {
                  ...target,
                  textElements: target.textElements.map((el) =>
                    el.id === m.elementId ? { ...el, ...m.patch } : el,
                  ),
                };
                latestPageId = m.pageId;
              }
            } else if (m.type === 'delete_text_element') {
              const idx = pages.findIndex((p) => p.id === m.pageId);
              if (idx >= 0) {
                const target = pages[idx];
                pages[idx] = {
                  ...target,
                  textElements: target.textElements.filter((el) => el.id !== m.elementId),
                };
                latestPageId = m.pageId;
              }
            } else if (m.type === 'update_panel') {
              const idx = pages.findIndex((p) => p.id === m.pageId);
              if (idx >= 0) {
                const target = pages[idx];
                pages[idx] = {
                  ...target,
                  panels: target.panels.map((panel) =>
                    panel.id === m.panelId ? { ...panel, ...m.patch } : panel,
                  ),
                };
                latestPageId = m.pageId;
              }
            }
          }
          return {
            ...prev,
            pages: pages.map((p, i) => ({ ...p, pageNumber: i + 1 })),
            updatedAt: new Date().toISOString(),
          };
        });
      }
      if (latestPageId) {
        setActivePageId(latestPageId);
      }
    },
    [mergeServerAssets, addLoraToSubflow, recordPages, showToast, activePageId],
  );

  const buildWorkspaceSnapshot = useCallback((): WorkspaceSnapshot => {
    return {
      projectTitle: project.title,
      format: project.format,
      activePageId: activePage?.id ?? '',
      activeWorkflowId: activeWorkflow.id,
      activeSubflowId: activeSubflow?.id,
      workflows,
      pages: project.pages.map((p) => ({
        id: p.id,
        pageNumber: p.pageNumber,
        title: p.title,
        mode: p.mode,
        templateId: p.templateId,
        panels: p.panels.map((pan) => ({
          id: pan.id,
          label: pan.label,
          assetId: pan.assetId,
          caption: pan.caption,
        })),
        textElements: p.textElements.map((t) => ({
          id: t.id,
          kind: t.kind,
          text: t.text,
          speaker: t.speaker,
        })),
      })),
      assets: assets.slice(0, 20).map((a) => ({
        id: a.id,
        title: a.title,
        prompt: a.prompt.slice(0, 160),
        model: a.params.model,
        seed: a.params.seed,
        loras: a.params.loras,
      })),
    };
  }, [project, activePage?.id, activeWorkflow.id, activeSubflow?.id, workflows, assets]);

  const applyTurnResult = useCallback(
    (result: DirectorTurnResult, turnProjectId: string = project.id) => {
      applyExternalMutations(
        result.mutations ?? [],
        result.createdJobs ?? [],
        (result.createdAssets ?? []).map((a: GeneratedAsset) =>
          a.projectId == null ? { ...a, projectId: turnProjectId } : a,
        ),
        { ownerProjectId: turnProjectId },
      );
      const assistantMsg: DirectorMessage = {
        id: `msg-${Date.now()}-ai-${shortId()}`,
        role: 'assistant',
        content: result.reply || 'Workspace updated.',
        toolCalls: result.toolCalls ?? [],
        createdAssetIds: (result.createdAssets ?? []).map((a: GeneratedAsset) => a.id),
        providerUsed: result.providerUsed,
        timestamp: new Date().toISOString(),
        projectId: turnProjectId,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      setLiveEvents([]);
    },
    [applyExternalMutations, project.id],
  );

  const stopOrphanPoll = useCallback(() => {
    if (orphanPollRef.current !== null) {
      window.clearInterval(orphanPollRef.current);
      orphanPollRef.current = null;
    }
  }, []);

  /** Resolves true when the turn is still running on the server. */
  const pollOrphanTurn = useCallback(
    async (id: string): Promise<boolean> => {
      const res = await fetch('/api/director/active').then((r) => (r.ok ? r.json() : null));
      const record: DirectorTurnRecord | undefined = (res?.turns ?? []).find(
        (t: DirectorTurnRecord) => t.id === id,
      );
      if (!record) {
        stopOrphanPoll();
        setOrphanTurn(null);
        setDirectorError('The dropped Art Director turn no longer exists on the server.');
        return false;
      }
      if (!record.done) return true;
      stopOrphanPoll();
      setOrphanTurn(null);
      if (record.error) setDirectorError(record.error);
      else if (record.result) applyTurnResult(record.result);
      return false;
    },
    [applyTurnResult, stopOrphanPoll],
  );

  const startOrphanTurn = useCallback(
    (turn: { id: string; startedAt: string }) => {
      setOrphanTurn(turn);
      stopOrphanPoll();
      orphanPollRef.current = window.setInterval(() => {
        void pollOrphanTurn(turn.id).catch(() => {});
      }, 2000);
    },
    [pollOrphanTurn, stopOrphanPoll],
  );

  const rejoinDirectorTurn = useCallback(() => {
    if (!orphanTurn || rejoining) return;
    setRejoining(true);
    void pollOrphanTurn(orphanTurn.id)
      .then((stillRunning) => {
        if (stillRunning) {
          showToast(
            'Art Director is still working — reconnecting automatically when it finishes.',
          );
        }
      })
      .catch(() => {})
      .finally(() => setRejoining(false));
  }, [orphanTurn, rejoining, pollOrphanTurn, showToast]);

  // Reattach to a director turn still running on the server (e.g. after reload).
  useEffect(() => {
    if (!hydrated) return;
    let mounted = true;
    fetch('/api/director/active')
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!mounted) return;
        const live = (res?.turns ?? []).find((t: DirectorTurnRecord) => !t.done);
        if (live) startOrphanTurn(live);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [hydrated, startOrphanTurn]);

  useEffect(() => stopOrphanPoll, [stopOrphanPoll]);

  const sendDirectorMessage = useCallback(
    async (text: string, attachments?: GeneratedAsset[]) => {
      const trimmed = text.trim();
      if ((!trimmed && !attachments?.length) || isDirectorThinking) return;

      const userMsg: DirectorMessage = {
        id: `msg-${Date.now()}-${shortId()}`,
        role: 'user',
        content: trimmed,
        attachmentAssetIds: attachments?.length ? attachments.map((a) => a.id) : undefined,
        timestamp: new Date().toISOString(),
        projectId: project.id,
      };

      const nextMessages = [...messages, userMsg];
      setMessages(nextMessages);
      setDirectorDraftInput('');
      setDirectorError(null);
      setLiveEvents([]);
      setIsDirectorThinking(true);

      // Tag everything this turn produces with the project it was sent on.
      const turnProjectId = project.id;
      directorAbortRef.current?.abort();
      const controller = new AbortController();
      directorAbortRef.current = controller;

      try {
        const { done, errored } = await streamDirectorTurn(
          {
            messages: nextMessages.map((m) => ({
              role: m.role,
              content: m.content,
              ...(m.attachmentAssetIds?.length ? { attachmentAssetIds: m.attachmentAssetIds } : {}),
            })),
            systemPrompt: project.systemPrompt,
            workspace: buildWorkspaceSnapshot(),
            preferredLlm,
            preferredImageProvider,
          },
          controller.signal,
          (ev) => {
            if (ev.type === 'done') {
              applyTurnResult(ev.result, turnProjectId);
            } else if (ev.type === 'error') {
              setDirectorError(ev.message);
            } else if (projectRef.current === turnProjectId) {
              // Transient feed events only belong to the project still on screen.
              setLiveEvents((prev) => [...prev, ev]);
            }
          },
        );
        if (!done && !errored) {
          // The SSE connection dropped mid-turn. The server keeps running the
          // turn and records it, so reattach instead of losing the reply.
          const res = await fetch('/api/director/active').then((r) => (r.ok ? r.json() : null));
          const turns: DirectorTurnRecord[] = res?.turns ?? [];
          const live = turns.find((t) => !t.done);
          const fresh = turns.find((t) => t.done && Date.now() - Date.parse(t.startedAt) < 60_000);
          if (live) {
            startOrphanTurn(live);
            return;
          }
          if (fresh?.result) {
            applyTurnResult(fresh.result, turnProjectId);
            return;
          }
          throw new Error('Director stream ended before the turn completed.');
        }

        // Refresh MCP logs in background
        fetch('/api/mcp/logs')
          .then((r) => (r.ok ? r.json() : null))
          .then((l) => {
            if (l?.logs) setMcpLogs(l.logs);
          })
          .catch(() => {});
      } catch (err) {
        if ((err as Error).name === 'AbortError') return; // abandoned by a switch/new send
        const msg = err instanceof Error ? err.message : 'Unable to reach Art Director.';
        setDirectorError(msg);
      } finally {
        setIsDirectorThinking(false);
      }
    },
    [
      isDirectorThinking,
      messages,
      project.id,
      project.systemPrompt,
      buildWorkspaceSnapshot,
      preferredLlm,
      preferredImageProvider,
      applyExternalMutations,
      applyTurnResult,
      startOrphanTurn,
    ],
  );

  // Switching projects abandons any in-flight director turn client-side: the
  // server keeps running it; its result surfaces when that project reloads.
  const directorBootRef = useRef(true);
  useEffect(() => {
    if (directorBootRef.current) {
      directorBootRef.current = false;
      return;
    }
    directorAbortRef.current?.abort();
    directorAbortRef.current = null;
    setLiveEvents([]);
    setIsDirectorThinking(false);
    setDirectorError(null);
  }, [project.id]);

  const iteratePanelInDirector = useCallback(
    (pageId: string, panel: PanelData) => {
      const currentAsset = panel.assetId ? assetsById.get(panel.assetId) : undefined;
      const lorasStr = currentAsset?.params.loras?.length
        ? currentAsset.params.loras.map((l) => `${l.name} (${l.strength})`).join(', ')
        : 'none';
      const promptSeed = currentAsset
        ? `Iterate on ${panel.label} (page_id: ${pageId}, panel_id: ${panel.id}). Current model: ${currentAsset.params.model}, LoRAs: ${lorasStr}, CFG ${currentAsset.params.cfgScale}, ${currentAsset.params.steps} steps, seed ${currentAsset.params.seed}. Keep visual continuity and refine the composition: `
        : `Generate artwork for ${panel.label} (page_id: ${pageId}, panel_id: ${panel.id}) matching the visual style of "${project.title}": `;
      setDirectorDraftInput(promptSeed);
      setActiveTab('studio');
      showToast(`Loaded ${panel.label} context into Art Director.`);
    },
    [assetsById, project.title, showToast],
  );

  const iterateAssetInDirector = useCallback(
    (asset: GeneratedAsset) => {
      const lorasStr = asset.params.loras.length
        ? asset.params.loras.map((l) => `${l.name}:${l.strength}`).join(', ')
        : 'none';
      setDirectorDraftInput(
        `Create an improved variation of "${asset.title}" (seed ${asset.params.seed}, model ${asset.params.model}, LoRAs: ${lorasStr}, CFG ${asset.params.cfgScale}, ${asset.params.steps} steps): `,
      );
      setActiveTab('studio');
      showToast(`Prepared iteration prompt for "${asset.title}".`);
    },
    [showToast],
  );

  const updateProjectMeta = useCallback(
    (patch: Partial<Pick<StudioProject, 'title' | 'subtitle' | 'systemPrompt' | 'defaultStylePrompt'>>) => {
      setProject((prev) => ({ ...prev, ...patch, updatedAt: new Date().toISOString() }));
    },
    [],
  );

  const addPage = useCallback(
    (mode: PageMode, templateId?: string) => {
      const nextNum = project.pages.length + 1;
      const id = `page-${Date.now().toString(36)}-${shortId()}`;
      const title = mode === 'comic' ? `Page ${nextNum} — Comic Grid` : `Page ${nextNum} — Storybook Spread`;
      const page = createPageFromTemplate(id, nextNum, title, mode, templateId);
      recordPages();
      setProject((prev) => ({
        ...prev,
        pages: [...prev.pages, page],
        updatedAt: new Date().toISOString(),
      }));
      setActivePageId(id);
      showToast(`Added ${title}.`);
    },
    [project.pages.length, recordPages, showToast],
  );

  const deletePage = useCallback(
    (pageId: string) => {
      if (project.pages.length <= 1) {
        showToast('A project must contain at least one page.');
        return;
      }
      recordPages();
      setProject((prev) => {
        const remaining = prev.pages
          .filter((p) => p.id !== pageId)
          .map((p, idx) => ({ ...p, pageNumber: idx + 1 }));
        if (activePageId === pageId && remaining[0]) {
          setActivePageId(remaining[0].id);
        }
        return { ...prev, pages: remaining, updatedAt: new Date().toISOString() };
      });
        showToast('Page removed.');
    },
    [project.pages.length, activePageId, recordPages, showToast],
  );

  const updatePage = useCallback((pageId: string, updater: (page: PageData) => PageData) => {
    recordPages(`page:${pageId}`);
    setProject((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => (p.id === pageId ? updater(p) : p)),
      updatedAt: new Date().toISOString(),
    }));
  }, [recordPages]);

  const applyPageTemplate = useCallback(
    (pageId: string, mode: PageMode, templateId: string) => {
      const tpl = getTemplateById(templateId, mode);
      updatePage(pageId, (page) => ({
        ...page,
        mode: tpl.mode,
        templateId: tpl.id,
        gutterPx: tpl.mode === 'comic' ? 12 : 0,
        backgroundColor: tpl.mode === 'comic' ? '#F6F3EC' : '#F4EFE6',
        panels: tpl.buildPanels(page.panels),
      }));
      showToast(`Applied ${tpl.name} layout.`);
    },
    [updatePage, showToast],
  );

  const assignAssetToPanel = useCallback(
    (pageId: string, panelId: string, assetId: string | undefined) => {
      updatePage(pageId, (page) => ({
        ...page,
        panels: page.panels.map((p) =>
          p.id === panelId
            ? { ...p, assetId, imageTransform: { scale: 1, offsetX: 0, offsetY: 0 } }
            : p,
        ),
      }));
    },
    [updatePage],
  );

  const updatePanel = useCallback(
    (pageId: string, panelId: string, patch: Partial<PanelData>) => {
      updatePage(pageId, (page) => ({
        ...page,
        panels: page.panels.map((p) => (p.id === panelId ? { ...p, ...patch } : p)),
      }));
    },
    [updatePage],
  );

  const addTextElement = useCallback(
    (pageId: string, element: TextElement) => {
      updatePage(pageId, (page) => ({
        ...page,
        textElements: [...page.textElements, element],
      }));
    },
    [updatePage],
  );

  const updateTextElement = useCallback(
    (pageId: string, elementId: string, patch: Partial<TextElement>) => {
      updatePage(pageId, (page) => ({
        ...page,
        textElements: page.textElements.map((t) => (t.id === elementId ? { ...t, ...patch } : t)),
      }));
    },
    [updatePage],
  );

  const deleteTextElement = useCallback(
    (pageId: string, elementId: string) => {
      updatePage(pageId, (page) => ({
        ...page,
        textElements: page.textElements.filter((t) => t.id !== elementId),
      }));
    },
    [updatePage],
  );

  const enqueueManualGeneration = useCallback(
    async (
      params: Partial<GenerationParams>,
      options?: { title?: string; targetPageId?: string; targetPanelId?: string; provider?: ImageProviderId },
    ) => {
      const res = await fetch('/api/queue/enqueue', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          params,
          provider: options?.provider ?? preferredImageProvider,
          title: options?.title,
          targetPageId: options?.targetPageId,
          targetPanelId: options?.targetPanelId,
          wait: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to queue generation.');
      }
      if (data.job) {
        setJobs((prev) => [data.job, ...prev.filter((j) => j.id !== data.job.id)]);
      }
      if (data.asset) {
        mergeServerAssets([data.asset]);
        if (options?.targetPageId && options?.targetPanelId) {
          assignAssetToPanel(options.targetPageId, options.targetPanelId, data.asset.id);
        }
        showToast(`Generated "${data.asset.title}".`);
      } else if (data.job?.error) {
        showToast(data.job.error);
      }
    },
    [preferredImageProvider, mergeServerAssets, assignAssetToPanel, showToast],
  );

  const cancelJob = useCallback(
    async (jobId: string) => {
      const res = await fetch(`/api/queue/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setJobs((prev) => prev.map((j) => (j.id === jobId ? data.job : j)));
        showToast('Job cancelled.');
      }
    },
    [showToast],
  );

  const interruptDirector = useCallback(async () => {
    await fetch('/api/director/interrupt', { method: 'POST', headers: authHeaders() });
  }, []);

  const cancelAllJobs = useCallback(async () => {
    const res = await fetch('/api/queue/cancel-all', { method: 'POST', headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    const cancelled: GenerationJob[] = data.jobs ?? [];
    if (!cancelled.length) {
      showToast('No queued or running jobs to cancel.');
      return;
    }
    setJobs((prev) => prev.map((j) => cancelled.find((c) => c.id === j.id) ?? j));
    showToast(`Cancelled ${cancelled.length} job${cancelled.length === 1 ? '' : 's'}.`);
  }, [showToast]);

  const retryJob = useCallback(
    async (jobId: string) => {
      const res = await fetch(`/api/queue/${encodeURIComponent(jobId)}/retry`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setJobs((prev) => [data.job, ...prev]);
        showToast('Re-queued generation job.');
      }
    },
    [showToast],
  );

  const toggleFavoriteAsset = useCallback((assetId: string) => {
    setAssets((prev) => prev.map((a) => (a.id === assetId ? { ...a, favorite: !a.favorite } : a)));
  }, []);

  const deleteAsset = useCallback(
    (assetId: string) => {
      setAssets((prev) => prev.filter((a) => a.id !== assetId));
      setProject((prev) => ({
        ...prev,
        pages: prev.pages.map((page) => ({
          ...page,
          panels: page.panels.map((p) => (p.assetId === assetId ? { ...p, assetId: undefined } : p)),
        })),
      }));
      showToast('Asset deleted from library.');
    },
    [showToast],
  );

  const persistUploads = useCallback(
    async (files: File[]): Promise<GeneratedAsset[]> => {
      const made: GeneratedAsset[] = [];
      for (const file of files) {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          showToast('Please select an image file (PNG, JPEG, WebP).');
          continue;
        }
        if (file.size > 8 * 1024 * 1024) {
          showToast('Image too large (max 8 MB).');
          continue;
        }
        const title = file.name.replace(/\.[^.]+$/, '');
        let dataUrl: string;
        try {
          const { promise, resolve, reject } = Promise.withResolvers<string>();
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
          dataUrl = await promise;
        } catch {
          showToast(`Upload failed for "${file.name}".`);
          continue;
        }
        const asset: GeneratedAsset = {
          // Date.now() alone collides when several files are picked at once.
          id: `asset-upload-${Date.now().toString(36)}-${shortId()}`,
          title,
          dataUrl,
          prompt: `Imported artwork (${file.name})`,
          params: {
            prompt: `Imported artwork (${file.name})`,
            negativePrompt: '',
            model: 'Local Import',
            loras: [],
            cfgScale: 6.5,
            steps: 24,
            sampler: 'euler',
            scheduler: 'normal',
            width: 1024,
            height: 1024,
            seed: 0,
          },
          provider: 'starter',
          favorite: false,
          tags: ['imported'],
          createdAt: new Date().toISOString(),
          projectId: project.id,
        };
        try {
          await postAsset(asset);
        } catch {
          showToast(`Upload failed for "${file.name}".`);
          continue;
        }
        // POST succeeded: the bytes live on the server now. Drop base64 from state
        // and register in syncedAssetsRef so the row-by-row effect does not re-POST.
        const { dataUrl: _uploadedBytes, ...storedAsset } = asset;
        setAssets((prev) => [storedAsset, ...prev]);
        syncedAssetsRef.current.set(storedAsset.id, storedAsset);
        showToast(`Imported "${title}".`);
        made.push(asset);
      }
      return made;
    },
    [showToast, project.id],
  );

  const uploadLocalAsset = useCallback(
    async (file: File) => {
      await persistUploads([file]);
    },
    [persistUploads],
  );

  const exportProjectJson = useCallback(async () => {
    // State holds metadata only; rehydrate bytes from the file routes so exported
    // bundles stay portable across machines. Failures export metadata-only.
    let bundleAssets = assets;
    try {
      bundleAssets = await Promise.all(
        assets.map(async (a) => {
          if (a.dataUrl) return a;
          const res = await fetch(assetFileUrl(a.id));
          if (!res.ok) return a;
          const blob = await res.blob();
          const { promise, resolve, reject } = Promise.withResolvers<string>();
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
          return { ...a, dataUrl: await promise };
        }),
      );
    } catch {
      // Server hiccup: keep the metadata-only bundle.
    }
    const payload = JSON.stringify(
      { project, assets: bundleAssets, exportedAt: new Date().toISOString() },
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'inkframe'}-project.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported project JSON bundle.');
  }, [project, assets, showToast]);

  const importProjectJson = useCallback(
    async (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText) as { project?: StudioProject; assets?: GeneratedAsset[] };
        if (!parsed.project?.pages?.length) {
          throw new Error('JSON file does not contain a valid Inkframe project.');
        }
        setProject(parsed.project);
        clearPagesHistory();
        setActivePageId(parsed.project.pages[0].id);
        void putSettings({ lastProjectId: parsed.project.id });
        if (Array.isArray(parsed.assets)) {
          const pid = parsed.project.id;
          const stamped = parsed.assets.map((a) => (a.projectId == null ? { ...a, projectId: pid } : a));
          try {
            await Promise.all(stamped.map((a) => postAsset(a)));
            // Persisted: drop base64 from state and seed the sync ledger so the
            // row-diff effect neither re-POSTs nor holds full-res bytes in memory.
            const stored = stamped.map(({ dataUrl: _importedBytes, ...rest }) => rest);
            for (const a of stored) syncedAssetsRef.current.set(a.id, a);
            setAssets(stored);
          } catch {
            // Server unreachable or rejected a row: keep base64 so images still
            // render from state; the row-diff effect re-POSTs once it recovers.
            setAssets(stamped);
          }
        }
        showToast(`Loaded "${parsed.project.title}".`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Invalid project JSON.');
      }
    },
    [showToast],
  );

  const refreshProjects = useCallback(async () => {
    try {
      const { projects } = await listProjects();
      setSavedProjects(projects);
    } catch {
      // Navigator list is best-effort; keep the previous listing on failure.
    }
  }, []);

  // Populate the saved-project navigator once the server store is reachable.
  useEffect(() => {
    if (hydrated) void refreshProjects();
  }, [hydrated, refreshProjects]);

  const saveCurrentProject = useCallback(async () => {
    try {
      await putProject(project);
      await refreshProjects();
      showToast(`Saved "${project.title.trim() || 'Untitled Project'}" to the studio database.`);
    } catch {
      showToast('Save failed — is the studio server running?');
    }
  }, [project, refreshProjects, showToast]);

  const loadSavedProject = useCallback(
    async (id: string) => {
      try {
        const { project: loaded } = await fetchProjectById(id);
        setProject(loaded);
        clearPagesHistory();
        messagesLoadedForRef.current = null;
        getMessages(id)
          .then((thread) => {
            if (projectRef.current !== id) return;
            setMessages(thread.messages);
            messagesLoadedForRef.current = id;
          })
          .catch(() => {
            if (projectRef.current !== id) return;
            setMessages([]);
            messagesLoadedForRef.current = id;
          });
        setActivePageId(loaded.pages?.[0]?.id ?? '');
        void putSettings({ lastProjectId: id });
        showToast(`Loaded "${loaded.title.trim() || 'Untitled Project'}".`);
      } catch {
        showToast('Could not load that project.');
      }
    },
    [showToast],
  );

  const deleteSavedProject = useCallback(
    async (id: string) => {
      try {
        await deleteProjectRemote(id);
        await refreshProjects();
        showToast('Deleted saved project.');
      } catch {
        showToast('Delete failed.');
      }
    },
    [refreshProjects, showToast],
  );

  const resetDemoProject = useCallback(async () => {
    setProject(STARTER_PROJECT);
    clearPagesHistory();
    setActivePageId(STARTER_PROJECT.pages[0].id);
    // Replace only the starter project's own rows; other projects' assets
    // live in the same table and must survive the reset.
    setAssets((prev) => {
      const starterIds = new Set(STARTER_ASSETS.map((a) => a.id));
      return [
        ...prev.filter((a) => a.projectId !== STARTER_PROJECT.id && !starterIds.has(a.id)),
        ...STARTER_ASSETS.map((a) => ({ ...a, projectId: STARTER_PROJECT.id })),
      ];
    });
    // Per-project threads: the reset installs the starter script wholesale; other
    // projects' messages stay untouched in SQLite.
    setMessages(STARTER_MESSAGES);
    messagesLoadedForRef.current = STARTER_PROJECT.id;
    void putSettings({ lastProjectId: STARTER_PROJECT.id });
    showToast('Restored starter comic & storybook project.');
  }, [showToast]);

  const startBlankProject = useCallback(async () => {
    setProject(EMPTY_PROJECT);
    clearPagesHistory();
    setActivePageId('');
    // Other projects' rows stay untouched in SQLite; the persist timer prunes
    // this project's own thread to empty on its next tick.
    setAssets((prev) => prev.filter((a) => a.projectId !== EMPTY_PROJECT.id));
    setMessages([]);
    messagesLoadedForRef.current = EMPTY_PROJECT.id;
    void putSettings({ lastProjectId: EMPTY_PROJECT.id });
    showToast('Started a blank project.');
  }, [showToast]);

  const visibleMessages = useMemo(
    () => visibleForProject(messages, project.id),
    [messages, project.id],
  );
  const visibleAssets = useMemo(() => visibleForProject(assets, project.id), [assets, project.id]);

  const sharedValue = useMemo<SharedCtxValue>(
    () => ({
      activeTab,
      setActiveTab,
      toastMessage,
      showToast,
      hydrated,
      applyExternalMutations,
      refreshServerState,
    }),
    [activeTab, setActiveTab, toastMessage, showToast, hydrated, applyExternalMutations, refreshServerState],
  );

  const projectValue = useMemo<ProjectCtxValue>(
    () => ({
      project,
      activePageId,
      activePage,
      setActivePageId,
      canUndo: pastPagesRef.current.length > 0,
      canRedo: futurePagesRef.current.length > 0,
      undoPages,
      redoPages,
      updateProjectMeta,
      addPage,
      deletePage,
      updatePage,
      applyPageTemplate,
      assignAssetToPanel,
      updatePanel,
      addTextElement,
      updateTextElement,
      deleteTextElement,
      exportProjectJson,
      importProjectJson,
      resetDemoProject,
      startBlankProject,
      savedProjects,
      refreshProjects,
      saveCurrentProject,
      loadSavedProject,
      deleteSavedProject,
    }),
    [
      project,
      activePageId,
      activePage,
      setActivePageId,
      historyTick,
      undoPages,
      redoPages,
      updateProjectMeta,
      addPage,
      deletePage,
      updatePage,
      applyPageTemplate,
      assignAssetToPanel,
      updatePanel,
      addTextElement,
      updateTextElement,
      deleteTextElement,
      exportProjectJson,
      importProjectJson,
      resetDemoProject,
      startBlankProject,
      savedProjects,
      refreshProjects,
      saveCurrentProject,
      loadSavedProject,
      deleteSavedProject,
    ],
  );

  const directorValue = useMemo<DirectorCtxValue>(
    () => ({
      messages: visibleMessages,
      isDirectorThinking,
      directorError,
      directorDraftInput,
      setDirectorDraftInput,
      verboseDirector,
      setVerboseDirector,
      directorContextMessages,
      setDirectorContextMessages,
      liveEvents,
      preferredLlm,
      setPreferredLlm,
      orphanTurn,
      rejoinDirectorTurn,
      rejoining,
      iteratePanelInDirector,
      iterateAssetInDirector,
      sendDirectorMessage,
      interruptDirector,
    }),
    [
      visibleMessages,
      isDirectorThinking,
      directorError,
      directorDraftInput,
      setDirectorDraftInput,
      verboseDirector,
      setVerboseDirector,
      directorContextMessages,
      setDirectorContextMessages,
      liveEvents,
      preferredLlm,
      setPreferredLlm,
      orphanTurn,
      rejoinDirectorTurn,
      rejoining,
      iteratePanelInDirector,
      iterateAssetInDirector,
      sendDirectorMessage,
      interruptDirector,
    ],
  );

  const queueValue = useMemo<QueueCtxValue>(
    () => ({
      assets: visibleAssets,
      assetsById,
      jobs,
      enqueueManualGeneration,
      cancelJob,
      cancelAllJobs,
      retryJob,
      toggleFavoriteAsset,
      deleteAsset,
      uploadLocalAsset,
      persistUploads,
    }),
    [
      visibleAssets,
      assetsById,
      jobs,
      enqueueManualGeneration,
      cancelJob,
      cancelAllJobs,
      retryJob,
      toggleFavoriteAsset,
      deleteAsset,
      uploadLocalAsset,
      persistUploads,
    ],
  );

  const workflowValue = useMemo<WorkflowCtxValue>(
    () => ({
      preferredImageProvider,
      setPreferredImageProvider,
      providerStatus,
      catalog,
      mcpTools,
      mcpLogs,
      workflows,
      activeWorkflowId: activeWorkflow.id,
      activeSubflowId: activeSubflow?.id ?? null,
      activeWorkflow,
      activeSubflow,
      resolvedWorkflow,
      selectWorkflow,
      addWorkflow,
      updateWorkflow,
      deleteWorkflow,
      addSubflow,
      updateSubflow,
      deleteSubflow,
      addLoraToSubflow,
      updateSubflowLoraStrength,
      removeLoraFromSubflow,
      resetDefaultWorkflows,
    }),
    [
      preferredImageProvider,
      setPreferredImageProvider,
      providerStatus,
      catalog,
      mcpTools,
      mcpLogs,
      workflows,
      activeWorkflow,
      activeSubflow,
      resolvedWorkflow,
      selectWorkflow,
      addWorkflow,
      updateWorkflow,
      deleteWorkflow,
      addSubflow,
      updateSubflow,
      deleteSubflow,
      addLoraToSubflow,
      updateSubflowLoraStrength,
      removeLoraFromSubflow,
      resetDefaultWorkflows,
    ],
  );

  return (
    <SharedContext.Provider value={sharedValue}>
      <ProjectContext.Provider value={projectValue}>
        <DirectorContext.Provider value={directorValue}>
          <QueueContext.Provider value={queueValue}>
            <WorkflowContext.Provider value={workflowValue}>{children}</WorkflowContext.Provider>
          </QueueContext.Provider>
        </DirectorContext.Provider>
      </ProjectContext.Provider>
    </SharedContext.Provider>
  );
}

function useRequired<T>(token: Context<T | null>, hookName: string): T {
  const value = useContext(token);
  if (!value) throw new Error(`${hookName} must be used inside StudioProvider.`);
  return value;
}

export const useSharedStudio = () => useRequired(SharedContext, 'useSharedStudio');
export const useProjectStudio = () => useRequired(ProjectContext, 'useProjectStudio');
export const useDirectorStudio = () => useRequired(DirectorContext, 'useDirectorStudio');
export const useQueueStudio = () => useRequired(QueueContext, 'useQueueStudio');
export const useWorkflowStudio = () => useRequired(WorkflowContext, 'useWorkflowStudio');

/** Facade over all domains for components that genuinely read everything. */
export function useStudio(): StudioContextValue {
  return {
    ...useSharedStudio(),
    ...useProjectStudio(),
    ...useDirectorStudio(),
    ...useQueueStudio(),
    ...useWorkflowStudio(),
  };
}
