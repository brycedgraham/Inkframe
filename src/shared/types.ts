export type ImageProviderId = 'auto' | 'swarmui' | 'openai' | 'storyboard_draft';
export type LlmProviderId = 'auto' | 'openai' | 'gemini';
export type PageMode = 'comic' | 'storybook';

export interface LoraSpec {
  name: string;
  strength: number;
}

export interface GenerationParams {
  prompt: string;
  negativePrompt: string;
  model: string;
  loras: LoraSpec[];
  cfgScale: number;
  steps: number;
  sampler: string;
  scheduler: string;
  /** Omitted for edit/init jobs so the SwarmUI client can inherit source dimensions. */
  width?: number;
  height?: number;
  seed: number;
  provider?: ImageProviderId;
  /** Defaults to 'generate' when unset. */
  mode?: 'generate' | 'edit';
  /** Ordered reference images for instruction-based editing (max 4; index 0 = primary). */
  referenceAssetIds?: string[];
  /** Existing asset used as the img2img init image. */
  initAssetId?: string;
  initImageCreativity?: number;
  /** Megapixel budget for deriving output size from a reference/init asset. */
  targetMegapixels?: number;
  /** Preset fallback megapixel budget, plumbed from the workflow base config. */
  defaultMegapixels?: number;
  /** Derived dimensions snap to this multiple (default 32). */
  dimensionMultiple?: number;
  /** Longest side allowed after megapixel scaling. */
  maxDimension?: number;
  shotType?: string;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface GenerationJob {
  id: string;
  status: JobStatus;
  provider: Exclude<ImageProviderId, 'auto'>;
  params: GenerationParams;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  assetId?: string;
  error?: string;
  triggeredBy: 'director' | 'manual' | 'mcp' | 'retry';
  targetPageId?: string;
  targetPanelId?: string;
  /** Requester-supplied name, kept so a retry titles the new asset the same. */
  title?: string;
}

export interface GeneratedAsset {
  id: string;
  jobId?: string;
  title: string;
  dataUrl?: string;
  prompt: string;
  params: GenerationParams;
  provider: Exclude<ImageProviderId, 'auto'> | 'starter';
  favorite: boolean;
  tags: string[];
  createdAt: string;
  projectId?: string | null;
}

export interface ImageTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface PanelData {
  id: string;
  label: string;
  x: number; // 0..100 percentage of page width
  y: number; // 0..100 percentage of page height
  width: number; // 0..100
  height: number; // 0..100
  assetId?: string;
  caption?: string;
  imageTransform: ImageTransform;
  borderWidth: number;
  zIndex: number;
}

export type TextElementKind = 'speech' | 'thought' | 'shout' | 'caption' | 'prose';
export type TailDirection = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right' | 'none';
/** Lettering color. "outline" = white text with a black outline, readable on any background. */
export type TextColor = 'black' | 'white' | 'gray' | 'outline';

export interface TextElement {
  id: string;
  kind: TextElementKind;
  x: number; // 0..100
  y: number; // 0..100
  width: number; // 0..100
  height: number; // 0..100
  text: string;
  speaker?: string;
  tailDirection: TailDirection;
  fontSize: number;
  align: 'left' | 'center' | 'right';
  /** Lettering color; defaults to black when unset. */
  textColor?: TextColor;
  /** Soft drop shadow so lettering pops over busy artwork. */
  textShadow?: boolean;
  /** Storybook prose only: draw a white rectangle behind the text. */
  proseBackdrop?: boolean;
  /** Backdrop opacity 0..1; defaults to 0.85 when a backdrop is enabled. */
  proseBackdropOpacity?: number;
}

export interface PageData {
  id: string;
  pageNumber: number;
  title: string;
  mode: PageMode;
  templateId: string;
  gutterPx: number;
  backgroundColor: string;
  panels: PanelData[];
  textElements: TextElement[];
}

export interface StudioProject {
  id: string;
  title: string;
  subtitle: string;
  format: PageMode;
  defaultStylePrompt: string;
  systemPrompt: string;
  pages: PageData[];
  updatedAt: string;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'ok' | 'error';
  summary: string;
  durationMs: number;
}

export interface DirectorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls?: ToolCallTrace[];
  createdAssetIds?: string[];
  attachmentAssetIds?: string[];
  providerUsed?: string;
  timestamp: string;
  projectId?: string | null;
}

export interface DirectorTurnResult {
  reply: string;
  toolCalls: ToolCallTrace[];
  mutations: WorkspaceMutation[];
  createdJobs: GenerationJob[];
  createdAssets: GeneratedAsset[];
  providerUsed: string;
  /** True when the turn was stopped by POST /api/director/interrupt. */
  interrupted?: boolean;
}

export type DirectorTurnEvent =
  | { type: 'thought'; text: string }
  | { type: 'tool_start'; id: string; name: string; args: Record<string, unknown> }
  | {
      type: 'tool_end';
      id: string;
      name: string;
      status: 'ok' | 'error';
      summary: string;
      durationMs: number;
    }
  | { type: 'error'; message: string }
  | { type: 'done'; result: DirectorTurnResult };

/**
 * Server-side record of a director turn, kept after the SSE stream drops so a
 * client can reattach via GET /api/director/active.
 */
export interface DirectorTurnRecord {
  id: string;
  startedAt: string;
  events: DirectorTurnEvent[];
  done: boolean;
  result?: DirectorTurnResult;
  error?: string;
}

export interface WorkflowBaseConfig {
  model: string;
  negativePrompt: string;
  cfgScale: number;
  steps: number;
  sampler: string;
  scheduler: string;
  width: number;
  height: number;
  /** Megapixel budget applied when output size is derived from a source asset. */
  defaultMegapixels?: number;
  /** Derived dimensions snap to this multiple (default 32). */
  dimensionMultiple?: number;
  /** Longest side allowed after megapixel scaling (e.g. 4096 Qwen, 6272 MiniMax H3). */
  maxDimension?: number;
}

export interface WorkflowSubflow {
  id: string;
  name: string;
  description: string;
  loras: LoraSpec[];
  promptPrefix?: string;
  overrides?: Partial<Omit<WorkflowBaseConfig, 'model'>>;
}

export interface WorkflowPreset {
  id: string;
  name: string;
  architecture: string;
  description: string;
  /** 'edit' presets drive instruction-based editing via swarm_edit_image. */
  mode?: 'generate' | 'edit';
  baseConfig: WorkflowBaseConfig;
  subflows: WorkflowSubflow[];
}

export type WorkspaceMutation =
  | {
      type: 'upsert_page';
      page: PageData;
    }
  | {
      type: 'assign_panel_asset';
      pageId: string;
      panelId: string;
      assetId: string;
      caption?: string;
    }
  | {
      type: 'add_text_element';
      pageId: string;
      element: TextElement;
    }
  | {
      type: 'select_workflow';
      workflowId: string;
      subflowId?: string;
    }
  | {
      type: 'add_lora_to_subflow';
      workflowId: string;
      subflowId: string;
      lora: LoraSpec;
    }
  | {
      type: 'update_text_element';
      pageId: string;
      elementId: string;
      patch: Partial<Omit<TextElement, 'id' | 'kind'>>;
    }
  | {
      type: 'delete_text_element';
      pageId: string;
      elementId: string;
    }
  | {
      type: 'update_panel';
      pageId: string;
      panelId: string;
      patch: Partial<Omit<PanelData, 'id' | 'label' | 'assetId' | 'zIndex'>>;
    };

export interface SwarmModelItem {
  name: string;
  title: string;
  subtype: 'Stable-Diffusion' | 'LoRA' | 'VAE';
  architecture: string;
  description: string;
  triggerWords?: string[];
  recommendedWeight?: number;
  source: 'swarmui_live' | 'catalog_reference';
}

export interface SwarmT2IParamsInfo {
  source: 'swarmui_live' | 'catalog_reference';
  samplers: string[];
  schedulers: string[];
  defaultSteps: number;
  minSteps: number;
  maxSteps: number;
  defaultCfgScale: number;
  minCfgScale: number;
  maxCfgScale: number;
  aspectPresets: Array<{ label: string; width: number; height: number }>;
}

export interface ProviderStatus {
  swarmui: {
    configured: boolean;
    connected: boolean;
    version?: string;
    message: string;
  };
  openai: {
    configured: boolean;
    model: string;
    message: string;
  };
  gemini: {
    configured: boolean;
    model: string;
    message: string;
  };
  defaultLlm: Exclude<LlmProviderId, 'auto'>;
  defaultImageProvider: Exclude<ImageProviderId, 'auto'>;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  category: 'swarmui' | 'studio';
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface McpInvocationLog {
  id: string;
  toolName: string;
  source: 'director' | 'explorer' | 'external_rpc';
  args: Record<string, unknown>;
  status: 'ok' | 'error';
  summary: string;
  durationMs: number;
  timestamp: string;
}

export interface WorkspaceSnapshot {
  projectTitle: string;
  format: PageMode;
  activePageId: string;
  activeWorkflowId?: string;
  activeSubflowId?: string;
  workflows?: WorkflowPreset[];
  pages: Array<{
    id: string;
    pageNumber: number;
    title: string;
    mode: PageMode;
    templateId: string;
    panels: Array<{
      id: string;
      label: string;
      assetId?: string;
      caption?: string;
    }>;
    textElements: Array<{
      id: string;
      kind: TextElementKind;
      text: string;
      speaker?: string;
    }>;
  }>;
  assets: Array<{
    id: string;
    title: string;
    prompt: string;
    model: string;
    seed: number;
    loras: LoraSpec[];
  }>;
}
