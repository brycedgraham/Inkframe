import crypto from 'node:crypto';
import { createPageFromTemplate } from '../shared/templates.ts';
import type {
  GeneratedAsset,
  GenerationJob,
  ImageProviderId,
  McpInvocationLog,
  McpToolDefinition,
  PageMode,
  TailDirection,
  TextElementKind,
  WorkspaceMutation,
} from '../shared/types.ts';
import { queueManager } from './queueManager.ts';
import { swarmuiClient } from './swarmuiClient.ts';

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'swarm_list_models',
    category: 'swarmui',
    description:
      'List or search available Stable Diffusion / Flux checkpoint models from SwarmUI via /API/ListModels.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional search filter matching model name, architecture, or description.',
        },
        path: {
          type: 'string',
          description: 'Optional subfolder path inside SwarmUI models directory.',
        },
      },
    },
  },
  {
    name: 'swarm_list_loras',
    category: 'swarmui',
    description:
      'List or search available LoRA models from SwarmUI (subtype=LoRA) including recommended weights and trigger words.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional keyword to filter LoRA names, style tags, or trigger words.',
        },
      },
    },
  },
  {
    name: 'swarm_get_t2i_params',
    category: 'swarmui',
    description:
      'Fetch supported samplers, schedulers, CFG scale limits, step ranges, and aspect ratio presets from SwarmUI /API/ListT2IParams.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'swarm_generate_image',
    category: 'swarmui',
    description:
      'Queue and generate an image with full control over prompt, negative prompt, model, LoRAs with per-LoRA strengths, CFG scale, steps, sampler, scheduler, dimensions, and seed.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short descriptive title for the generated asset.' },
        prompt: { type: 'string', description: 'Detailed visual scene prompt for image generation.' },
        negative_prompt: { type: 'string', description: 'Elements to avoid in the generation.' },
        model: { type: 'string', description: 'Checkpoint model path/name from swarm_list_models.' },
        loras: {
          type: 'array',
          description: 'Array of LoRA objects with name and strength (-2.0 to 2.0).',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              strength: { type: 'number' },
            },
            required: ['name', 'strength'],
          },
        },
        cfg_scale: { type: 'number', description: 'Classifier-Free Guidance scale (e.g. 3.5 for Flux, 6.5 for SDXL).' },
        steps: { type: 'number', description: 'Sampling step count (e.g. 20–32).' },
        sampler: { type: 'string', description: 'Sampler name (e.g. euler, euler_ancestral, dpmpp_2m_sde_gpu).' },
        scheduler: { type: 'string', description: 'Scheduler name (e.g. normal, karras, simple, beta).' },
        width: { type: 'number', description: 'Image width in pixels (multiple of 64).' },
        height: { type: 'number', description: 'Image height in pixels (multiple of 64).' },
        seed: { type: 'number', description: 'Fixed integer seed for consistency, or -1 for random.' },
        shot_type: { type: 'string', description: 'Optional camera framing note (e.g. Wide Establishing, Close-Up).' },
        target_page_id: { type: 'string', description: 'Optional page ID to automatically attach this artwork to.' },
        target_panel_id: { type: 'string', description: 'Optional panel ID inside target_page_id to place this artwork into.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'swarm_get_queue_status',
    category: 'swarmui',
    description: 'Inspect the current generation queue, running jobs, completed history, and errors.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max number of recent jobs to return (default 10).' },
      },
    },
  },
  {
    name: 'studio_create_or_update_page',
    category: 'studio',
    description:
      'Create a new comic page or illustrated storybook spread (or re-template an existing page) on the interactive Inkframe canvas.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Optional existing page ID to update, or omit to create a new page.' },
        page_number: { type: 'number', description: '1-based page number.' },
        title: { type: 'string', description: 'Page or chapter title.' },
        mode: { type: 'string', enum: ['comic', 'storybook'], description: 'Comic panel grid or storybook spread.' },
        template_id: {
          type: 'string',
          description:
            'Comic templates: comic-establishing-3, comic-classic-2x2, comic-action-3row, comic-manga-dynamic, comic-hero-splash. Storybook templates: storybook-facing-spread, storybook-full-bleed, storybook-chapter-opener.',
        },
      },
      required: ['title', 'mode'],
    },
  },
  {
    name: 'studio_assign_asset_to_panel',
    category: 'studio',
    description: 'Place a generated asset into a specific panel on a comic or storybook page.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Target page ID.' },
        panel_id: { type: 'string', description: 'Target panel ID (e.g. panel-1, panel-2).' },
        asset_id: { type: 'string', description: 'Asset ID returned by swarm_generate_image or workspace state.' },
        caption: { type: 'string', description: 'Optional panel caption note.' },
      },
      required: ['page_id', 'panel_id', 'asset_id'],
    },
  },
  {
    name: 'studio_add_text_element',
    category: 'studio',
    description: 'Add a speech bubble, thought bubble, shout burst, comic caption box, or storybook prose block onto a page.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Target page ID.' },
        kind: { type: 'string', enum: ['speech', 'thought', 'shout', 'caption', 'prose'] },
        text: { type: 'string', description: 'Dialogue, caption, or narrative prose text.' },
        speaker: { type: 'string', description: 'Optional character name.' },
        x: { type: 'number', description: 'Left position percentage (0 to 90).' },
        y: { type: 'number', description: 'Top position percentage (0 to 90).' },
        width: { type: 'number', description: 'Width percentage (12 to 80).' },
        height: { type: 'number', description: 'Height percentage (8 to 60).' },
        tail_direction: {
          type: 'string',
          enum: ['bottom-left', 'bottom-right', 'top-left', 'top-right', 'none'],
        },
        font_size: { type: 'number', description: 'Font size in pixels (12 to 24).' },
      },
      required: ['page_id', 'kind', 'text'],
    },
  },
];

const invocationLogs: McpInvocationLog[] = [];

export function getMcpLogs(): McpInvocationLog[] {
  return [...invocationLogs];
}

export interface ToolExecutionContext {
  source: McpInvocationLog['source'];
  preferredImageProvider?: ImageProviderId;
  nextPageNumber?: number;
  mutations: WorkspaceMutation[];
  createdJobs: GenerationJob[];
  createdAssets: GeneratedAsset[];
}

export async function executeMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<{ result: unknown; summary: string; status: 'ok' | 'error'; durationMs: number }> {
  const start = Date.now();
  let status: 'ok' | 'error' = 'ok';
  let result: unknown;
  let summary = '';

  try {
    switch (toolName) {
      case 'swarm_list_models': {
        const query = typeof args.query === 'string' ? args.query : '';
        const path = typeof args.path === 'string' ? args.path : '';
        const models = await swarmuiClient.listModels('Stable-Diffusion', query, path);
        result = { count: models.length, models };
        summary = `Found ${models.length} checkpoint model${models.length === 1 ? '' : 's'}${query ? ` matching "${query}"` : ''}.`;
        break;
      }

      case 'swarm_list_loras': {
        const query = typeof args.query === 'string' ? args.query : '';
        const loras = await swarmuiClient.listModels('LoRA', query);
        result = { count: loras.length, loras };
        summary = `Found ${loras.length} LoRA${loras.length === 1 ? '' : 's'}${query ? ` matching "${query}"` : ''}.`;
        break;
      }

      case 'swarm_get_t2i_params': {
        const paramsInfo = await swarmuiClient.listT2IParams();
        result = paramsInfo;
        summary = `Loaded ${paramsInfo.samplers.length} samplers and ${paramsInfo.schedulers.length} schedulers (${paramsInfo.source}).`;
        break;
      }

      case 'swarm_generate_image': {
        const targetPageId = typeof args.target_page_id === 'string' ? args.target_page_id : undefined;
        const targetPanelId = typeof args.target_panel_id === 'string' ? args.target_panel_id : undefined;
        const { completion } = queueManager.enqueue(
          {
            prompt: String(args.prompt ?? ''),
            negativePrompt: typeof args.negative_prompt === 'string' ? args.negative_prompt : '',
            model: typeof args.model === 'string' ? args.model : 'Flux/flux1-dev-fp8',
            loras: Array.isArray(args.loras)
              ? (args.loras as Array<{ name: string; strength: number }>)
              : [],
            cfgScale: args.cfg_scale !== undefined ? Number(args.cfg_scale) : 6.5,
            steps: args.steps !== undefined ? Number(args.steps) : 24,
            sampler: typeof args.sampler === 'string' ? args.sampler : 'euler',
            scheduler: typeof args.scheduler === 'string' ? args.scheduler : 'normal',
            width: args.width !== undefined ? Number(args.width) : 1024,
            height: args.height !== undefined ? Number(args.height) : 768,
            seed: args.seed !== undefined ? Number(args.seed) : -1,
            shotType: typeof args.shot_type === 'string' ? args.shot_type : undefined,
          },
          {
            triggeredBy: ctx.source === 'director' ? 'director' : 'mcp',
            provider: ctx.preferredImageProvider,
            targetPageId,
            targetPanelId,
            title: typeof args.title === 'string' ? args.title : undefined,
          },
        );

        const { job, asset } = await completion;
        ctx.createdJobs.push(job);
        if (asset) {
          ctx.createdAssets.push(asset);
          if (targetPageId && targetPanelId) {
            ctx.mutations.push({
              type: 'assign_panel_asset',
              pageId: targetPageId,
              panelId: targetPanelId,
              assetId: asset.id,
            });
          }
          result = {
            jobId: job.id,
            status: job.status,
            provider: job.provider,
            assetId: asset.id,
            title: asset.title,
            seed: asset.params.seed,
            model: asset.params.model,
            loras: asset.params.loras,
            assignedTo: targetPageId && targetPanelId ? { pageId: targetPageId, panelId: targetPanelId } : null,
          };
          summary = `Generated "${asset.title}" via ${job.provider} (${asset.params.steps} steps, CFG ${asset.params.cfgScale}, seed ${asset.params.seed}).`;
        } else {
          status = 'error';
          result = {
            jobId: job.id,
            status: job.status,
            provider: job.provider,
            error: job.error || 'Generation failed.',
          };
          summary = job.error || 'Image generation failed.';
        }
        break;
      }

      case 'swarm_get_queue_status': {
        const limit = Math.max(1, Math.min(30, Number(args.limit) || 10));
        const jobs = queueManager.listJobs().slice(0, limit);
        result = {
          total: queueManager.listJobs().length,
          running: jobs.filter((j) => j.status === 'running').length,
          queued: jobs.filter((j) => j.status === 'queued').length,
          jobs,
        };
        summary = `Queue has ${jobs.length} recent job(s).`;
        break;
      }

      case 'studio_create_or_update_page': {
        const mode: PageMode = args.mode === 'storybook' ? 'storybook' : 'comic';
        const pageId =
          typeof args.page_id === 'string' && args.page_id.trim()
            ? args.page_id.trim()
            : `page-${crypto.randomUUID().slice(0, 6)}`;
        const pageNumber = Number(args.page_number) || ctx.nextPageNumber || 1;
        ctx.nextPageNumber = pageNumber + 1;
        const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : `Page ${pageNumber}`;
        const templateId = typeof args.template_id === 'string' ? args.template_id : undefined;

        const page = createPageFromTemplate(pageId, pageNumber, title, mode, templateId);
        ctx.mutations.push({ type: 'upsert_page', page });
        result = {
          pageId: page.id,
          pageNumber: page.pageNumber,
          mode: page.mode,
          templateId: page.templateId,
          panels: page.panels.map((p) => ({ id: p.id, label: p.label })),
        };
        summary = `Created ${mode} page "${title}" (${page.panels.length} panel${page.panels.length === 1 ? '' : 's'}).`;
        break;
      }

      case 'studio_assign_asset_to_panel': {
        const pageId = String(args.page_id ?? '').trim();
        const panelId = String(args.panel_id ?? '').trim();
        const assetId = String(args.asset_id ?? '').trim();
        if (!pageId || !panelId || !assetId) {
          throw new Error('page_id, panel_id, and asset_id are all required.');
        }
        const caption = typeof args.caption === 'string' ? args.caption : undefined;
        ctx.mutations.push({
          type: 'assign_panel_asset',
          pageId,
          panelId,
          assetId,
          caption,
        });
        result = { ok: true, pageId, panelId, assetId };
        summary = `Placed asset ${assetId} into ${panelId} on ${pageId}.`;
        break;
      }

      case 'studio_add_text_element': {
        const pageId = String(args.page_id ?? '').trim();
        const text = String(args.text ?? '').trim();
        if (!pageId || !text) {
          throw new Error('page_id and text are required.');
        }
        const allowedKinds: TextElementKind[] = ['speech', 'thought', 'shout', 'caption', 'prose'];
        const kind = allowedKinds.includes(args.kind as TextElementKind)
          ? (args.kind as TextElementKind)
          : 'speech';
        const allowedTails: TailDirection[] = ['bottom-left', 'bottom-right', 'top-left', 'top-right', 'none'];
        const tailDirection = allowedTails.includes(args.tail_direction as TailDirection)
          ? (args.tail_direction as TailDirection)
          : kind === 'caption' || kind === 'prose'
            ? 'none'
            : 'bottom-left';

        const element = {
          id: `txt-${crypto.randomUUID().slice(0, 6)}`,
          kind,
          text,
          speaker: typeof args.speaker === 'string' ? args.speaker : undefined,
          x: Math.max(2, Math.min(82, Number(args.x) || 8)),
          y: Math.max(2, Math.min(84, Number(args.y) || 8)),
          width: Math.max(14, Math.min(86, Number(args.width) || (kind === 'prose' ? 40 : 28))),
          height: Math.max(8, Math.min(68, Number(args.height) || (kind === 'prose' ? 42 : 14))),
          tailDirection,
          fontSize: Math.max(11, Math.min(26, Number(args.font_size) || (kind === 'prose' ? 15 : 13))),
          align: (kind === 'prose' ? 'left' : 'center') as 'left' | 'center',
        };
        ctx.mutations.push({ type: 'add_text_element', pageId, element });
        result = { ok: true, pageId, element };
        summary = `Added ${kind} block to ${pageId}: "${text.slice(0, 40)}${text.length > 40 ? '…' : ''}"`;
        break;
      }

      default:
        throw new Error(`Unknown MCP tool: ${toolName}`);
    }
  } catch (err) {
    status = 'error';
    summary = err instanceof Error ? err.message : 'Tool execution error.';
    result = { error: summary };
  }

  const durationMs = Date.now() - start;
  invocationLogs.unshift({
    id: `mcp-${crypto.randomUUID().slice(0, 8)}`,
    toolName,
    source: ctx.source,
    args,
    status,
    summary,
    durationMs,
    timestamp: new Date().toISOString(),
  });
  if (invocationLogs.length > 60) {
    invocationLogs.length = 60;
  }

  return { result, summary, status, durationMs };
}

export async function handleMcpJsonRpc(
  body: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> },
  source: McpInvocationLog['source'] = 'external_rpc',
) {
  const id = body.id ?? null;
  const method = body.method;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        serverInfo: {
          name: 'inkframe-swarmui-mcp',
          version: '1.0.0',
        },
        capabilities: {
          tools: { listChanged: false },
        },
      },
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: MCP_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      },
    };
  }

  if (method === 'tools/call') {
    const toolName = String(body.params?.name ?? '');
    const args = (body.params?.arguments ?? {}) as Record<string, unknown>;
    const preferredProvider =
      typeof body.params?.preferredImageProvider === 'string'
        ? (body.params.preferredImageProvider as ImageProviderId)
        : undefined;

    const ctx: ToolExecutionContext = {
      source,
      preferredImageProvider: preferredProvider,
      mutations: [],
      createdJobs: [],
      createdAssets: [],
    };
    const outcome = await executeMcpTool(toolName, args, ctx);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify(outcome.result, null, 2),
          },
        ],
        isError: outcome.status === 'error',
        _meta: {
          summary: outcome.summary,
          durationMs: outcome.durationMs,
          mutations: ctx.mutations,
          createdJobs: ctx.createdJobs,
          createdAssets: ctx.createdAssets,
        },
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32601,
      message: `Unsupported MCP method: ${String(method)}`,
    },
  };
}
