import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createPageFromTemplate } from '../shared/templates.ts';
import { DEFAULT_WORKFLOW_PRESETS, matchModelFromCatalog, resolveWorkflowConfig } from '../shared/workflows.ts';
import type {
  GeneratedAsset,
  GenerationJob,
  ImageProviderId,
  McpInvocationLog,
  McpToolDefinition,
  PageData,
  PageMode,
  PanelData,
  SwarmModelItem,
  TailDirection,
  TextColor,
  TextElement,
  TextElementKind,
  WorkflowPreset,
  WorkspaceMutation,
} from '../shared/types.ts';
import { queueManager } from './queueManager.ts';
import { applyMutationsToPage, renderPageToPng } from './renderPage.ts';
import { findPageById, getAssetFile, RENDERS_DIR, safeId } from './studioStore.ts';
import { scaleToMegapixels, swarmuiClient } from './swarmuiClient.ts';

export const MCP_INSTRUCTIONS = `Inkframe is a SwarmUI-backed comic/storybook studio exposed over MCP.

Workflow & model policy:
- The active workflow preset supplies defaults for model, LoRAs, CFG, steps, sampler and scheduler; omit those params to inherit it. Krea2 is the default (CFG 1.0, turbo steps ~8); Anima uses CFG ~4.0; editing presets (Qwen-Image Edit, MiniMax H3) run CFG 1.0.
- Discover before generating: swarm_list_models, swarm_list_loras (trigger words, recommended weights), swarm_get_t2i_params (samplers/schedulers/CFG bounds), studio_list_workflows (resolved per-workflow defaults and LoRA subflows).
- Style LoRAs work well at weights 0.65–0.85; pass per-LoRA strength in the loras array.
- Change the active stack with studio_select_workflow and studio_add_lora_to_subflow.

Prompt tags (placed inside the prompt string; text after a tag applies to that tag's scope until the next tag or end of prompt; coordinates x,y,w,h are normalized 0.0–1.0 from the top-left):
- <segment:target,creativity,threshold> prompt — auto-mask + inpaint pass; best for fixing faces/hands. target is natural language ("face", "hands"; prefer broader targets); creativity defaults 0.6 (0.2–0.4 subtle, 0.8–1.0 full replacement); threshold defaults 0.5, negative inverts the mask. YOLO form <segment:yolo-model.pt,creativity,threshold> with -1/-2 instance suffixes and ::class1,class2 filters. Embed <lora:name:weight> inside for a per-pass LoRA. A blank segment prompt reuses the global prompt.
- <region:x,y,w,h,strength> prompt — alternate prompt for a rectangle during base generation; <region:background> targets uncovered areas; supports scoped <lora:name:weight>; avoid very small regions; strong on SDXL/Pony/Illustrious, often ignored by Flux/SD3 in later steps.
- <object:x,y,w,h,strength,strength2> prompt — <region> plus an automatic inpaint pass on that box; strength2 is the inpaint denoise (keep 0.4–0.6 for seam blending).

Editing & fixes:
- Editing checkpoints follow plain-language instructions, not tags: state what to change AND what to keep; order reference_asset_ids deliberately (index 0 is primary, max 4); omit width/height to follow the primary reference's aspect ratio at the preset's megapixel budget.
- swarm_edit_image runs on the active workflow when it is an editing preset, otherwise the first editing preset (MiniMax H3 is the shipped default edit model). Switch editors or stack editor LoRAs with studio_select_workflow and studio_add_lora_to_subflow like any other model.
- Local fix on an existing asset with a non-editing model: swarm_generate_image with init_asset_id, init_image_creativity 0 and a <segment:...> prompt; omit width/height. Do not use region/object/segment tags on editing models.
- Review each generated image against the prompt; apply at most 2 refinement attempts per asset, then report what remains.`;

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
      'Queue and generate an image with full control over prompt, negative prompt, model, LoRAs with per-LoRA strengths, CFG scale, steps, sampler, scheduler, dimensions, and seed. Pass init_asset_id (with init_image_creativity) to run an img2img pass — e.g. a <segment> fix — on an existing asset.',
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
        width: {
          type: 'number',
          description:
            'Image width in pixels (multiple of 64). Omit with init_asset_id to scale the source to the megapixel budget; omit without one to use the workflow default size.',
        },
        height: {
          type: 'number',
          description:
            'Image height in pixels (multiple of 64). Omit with init_asset_id to scale the source to the megapixel budget; omit without one to use the workflow default size.',
        },
        target_megapixels: {
          type: 'number',
          description:
            'Output resolution budget in megapixels, preserving aspect ratio (sides snap to multiples of 32). With init_asset_id it scales the source image; without one it scales the workflow default size. Preset budgets: Anima/Krea2 1.0, Qwen edit 2.0, MiniMax H3 4.0.',
        },
        seed: { type: 'number', description: 'Fixed integer seed for consistency, or -1 for random.' },
        shot_type: { type: 'string', description: 'Optional camera framing note (e.g. Wide Establishing, Close-Up).' },
        init_asset_id: {
          type: 'string',
          description: 'Optional existing asset ID used as the img2img init image (e.g. a <segment> fix on that asset).',
        },
        init_image_creativity: {
          type: 'number',
          description:
            'Init-image denoising creativity 0–1. Use 0 so only <segment:...> regions repaint; defaults to 0 when the prompt contains <segment, otherwise 0.6.',
        },
        target_page_id: { type: 'string', description: 'Optional page ID to automatically attach this artwork to.' },
        target_panel_id: { type: 'string', description: 'Optional panel ID inside target_page_id to place this artwork into.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'swarm_edit_image',
    category: 'swarmui',
    description:
      'Instruction-based image editing on editing checkpoints (MiniMax H3, Qwen-Image Edit): pass 1–4 existing studio assets as ordered references and describe in plain language what to change and what to keep. Index 0 is the primary image whose composition and aspect ratio the output follows. Runs on the active workflow when it is an editing preset, otherwise the first editing preset (MiniMax H3) — never a generation workflow.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short descriptive title for the edited asset.' },
        prompt: {
          type: 'string',
          description:
            'Natural-language edit instruction: what to change and what to keep (e.g. "change the coat to crimson; keep her pose, the lantern, and the alley background"). No booru tag soup.',
        },
        reference_asset_ids: {
          type: 'array',
          description:
            'Ordered asset IDs to edit from (1–4). Index 0 = primary image/aspect ratio. Deliberate order: describe how each reference contributes.',
          items: { type: 'string' },
        },
        model: {
          type: 'string',
          description:
            'Editing checkpoint from swarm_list_models. Defaults to the editing preset model, matched against the live catalog (or SWARMUI_EDIT_MODEL).',
        },
        loras: {
          type: 'array',
          description: 'Optional editor LoRAs with name and strength (-2.0 to 2.0).',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              strength: { type: 'number' },
            },
            required: ['name', 'strength'],
          },
        },
        cfg_scale: { type: 'number', description: 'CFG scale (editing presets use 1.0).' },
        steps: { type: 'number', description: 'Sampling steps (base preset 20, turbo 8, MiniMax H3 6).' },
        sampler: { type: 'string', description: 'Sampler name (presets use euler).' },
        scheduler: { type: 'string', description: 'Scheduler name (presets use simple).' },
        width: {
          type: 'number',
          description: 'Output width; omit to inherit the primary reference aspect ratio scaled to the megapixel budget.',
        },
        height: {
          type: 'number',
          description: 'Output height; omit to inherit the primary reference aspect ratio scaled to the megapixel budget.',
        },
        target_megapixels: {
          type: 'number',
          description:
            'Megapixel budget for the omitted-dimensions path (preset default: Qwen edit 2.0, MiniMax H3 4.0; pass up to 4.0 for finals). Sides snap to multiples of 32 under the checkpoint cap.',
        },
        seed: { type: 'number', description: 'Fixed integer seed for consistency, or -1 for random.' },
        negative_prompt: { type: 'string', description: 'Rarely needed at CFG 1.0 on editing models.' },
        target_page_id: { type: 'string', description: 'Optional page ID to automatically attach the edited artwork to.' },
        target_panel_id: { type: 'string', description: 'Optional panel ID inside target_page_id to place this edit into.' },
      },
      required: ['prompt', 'reference_asset_ids'],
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
    name: 'studio_inspect_asset',
    category: 'studio',
    description:
      'Re-examine an existing generated asset (by asset_id). The rendered image is attached to the turn so you can inspect it directly — use this to re-check evicted or earlier panels.',
    inputSchema: {
      type: 'object',
      properties: {
        asset_id: { type: 'string', description: 'Asset ID from swarm_generate_image or workspace state.' },
      },
      required: ['asset_id'],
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
        text_color: {
          type: 'string',
          enum: ['black', 'white', 'gray', 'outline'],
          description:
            'Lettering color. "outline" renders white text with a black outline, readable on any background. Defaults to black.',
        },
        text_shadow: {
          type: 'boolean',
          description: 'Soft drop shadow behind the lettering so it pops over busy artwork.',
        },
        prose_backdrop: {
          type: 'boolean',
          description: 'Storybook prose only: draw a white rectangle behind the text block.',
        },
        prose_backdrop_opacity: {
          type: 'number',
          description: 'Backdrop opacity from 0 to 1 (default 0.85).',
        },
      },
      required: ['page_id', 'kind', 'text'],
    },
  },
  {
    name: 'studio_list_workflows',
    category: 'studio',
    description:
      'List all hierarchical base-model workflows (e.g. Anima, Krea2) and their LoRA subflows with resolved CFG, steps, sampler, and scheduler defaults.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'studio_select_workflow',
    category: 'studio',
    description:
      'Switch the active base-model workflow and optional subflow so subsequent generations inherit that model, LoRAs, CFG, steps, sampler, and scheduler.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_id: { type: 'string', description: 'Base workflow ID or name (e.g. wf-anima, wf-krea2, Anima, Krea2).' },
        subflow_id: { type: 'string', description: 'Optional subflow ID or name belonging to the chosen base workflow.' },
      },
      required: ['workflow_id'],
    },
  },
  {
    name: 'studio_add_lora_to_subflow',
    category: 'studio',
    description:
      'Add a subsequent LoRA (with strength) onto an existing workflow subflow on the fly so future runs with that subflow include it automatically.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_id: { type: 'string', description: 'Parent base workflow ID (defaults to currently active workflow).' },
        subflow_id: { type: 'string', description: 'Target subflow ID (defaults to currently active subflow).' },
        lora_name: { type: 'string', description: 'LoRA model path/name (e.g. Qwen21/turbo8_lora_step2500.safetensors).' },
        strength: { type: 'number', description: 'LoRA weight between -2.0 and 2.0 (default 0.75).' },
      },
      required: ['lora_name'],
    },
  },
  {
    name: 'studio_render_page',
    category: 'studio',
    description:
      'Rasterize the composited page (panels, speech bubbles, captions, prose, layout) to a PNG and attach it to your context for visual review.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Target page ID.' },
      },
      required: ['page_id'],
    },
  },
  {
    name: 'studio_update_text_element',
    category: 'studio',
    description:
      'Patch an existing text element (speech bubble, thought, shout, caption, or prose block) on a page: position, size, text, font size, tail, color, shadow, alignment, speaker, or prose backdrop.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Target page ID.' },
        element_id: { type: 'string', description: 'Text element ID (txt-…).' },
        x: { type: 'number', description: 'Left position percentage (2 to 82).' },
        y: { type: 'number', description: 'Top position percentage (2 to 84).' },
        width: { type: 'number', description: 'Width percentage (14 to 86).' },
        height: { type: 'number', description: 'Height percentage (8 to 68).' },
        text: { type: 'string', description: 'Replacement lettering text.' },
        font_size: { type: 'number', description: 'Font size in pixels (11 to 26).' },
        tail_direction: {
          type: 'string',
          enum: ['bottom-left', 'bottom-right', 'top-left', 'top-right', 'none'],
        },
        text_color: { type: 'string', enum: ['black', 'white', 'gray', 'outline'] },
        text_shadow: { type: 'boolean', description: 'Soft drop shadow behind the lettering.' },
        align: { type: 'string', enum: ['left', 'center', 'right'] },
        speaker: { type: 'string', description: 'Character name.' },
        prose_backdrop: { type: 'boolean', description: 'Prose only: white rectangle behind the text block.' },
        prose_backdrop_opacity: { type: 'number', description: 'Backdrop opacity from 0 to 1.' },
      },
      required: ['page_id', 'element_id'],
    },
  },
  {
    name: 'studio_delete_text_element',
    category: 'studio',
    description: 'Remove a text element (speech bubble, caption, or prose block) from a page.',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Target page ID.' },
        element_id: { type: 'string', description: 'Text element ID (txt-…).' },
      },
      required: ['page_id', 'element_id'],
    },
  },
  {
    name: 'studio_update_panel',
    category: 'studio',
    description:
      'Patch a panel on a page: position, size, caption, border width, or image fit (scale zoom, offset pan).',
    inputSchema: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Target page ID.' },
        panel_id: { type: 'string', description: 'Panel ID (e.g. panel-1).' },
        x: { type: 'number', description: 'Left position percentage (0 to 95).' },
        y: { type: 'number', description: 'Top position percentage (0 to 95).' },
        width: { type: 'number', description: 'Width percentage (5 to 100).' },
        height: { type: 'number', description: 'Height percentage (5 to 100).' },
        caption: { type: 'string', description: 'Replacement panel caption.' },
        border_width: { type: 'number', description: 'Border width (0 to 12).' },
        scale: { type: 'number', description: 'Image zoom factor (0.5 to 3).' },
        offset_x: { type: 'number', description: 'Image pan as percent of panel width (-50 to 50).' },
        offset_y: { type: 'number', description: 'Image pan as percent of panel height (-50 to 50).' },
      },
      required: ['page_id', 'panel_id'],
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
  workflows?: WorkflowPreset[];
  activeWorkflowId?: string;
  activeSubflowId?: string;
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
        // Slim metadata + hard cap: the full catalog (descriptions, triggers,
        // dimensions) is 200 KB+ and would blow the LLM context window.
        const slim = models.slice(0, 150).map((m) => ({
          name: m.name,
          title: m.title,
          architecture: m.architecture,
        }));
        result = { count: models.length, shown: slim.length, models: slim };
        summary = `Found ${models.length} checkpoint model${models.length === 1 ? '' : 's'}${query ? ` matching "${query}"` : ''}.`;
        break;
      }

      case 'swarm_list_loras': {
        const query = typeof args.query === 'string' ? args.query : '';
        const loras = await swarmuiClient.listModels('LoRA', query);
        const slim = loras.slice(0, 150).map((m) => ({
          name: m.name,
          title: m.title,
          architecture: m.architecture,
        }));
        result = { count: loras.length, shown: slim.length, loras: slim };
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
        // With an init image, omitted dimensions follow the source asset's aspect ratio at the megapixel budget (inside swarmuiClient).
        const hasInitAsset = typeof args.init_asset_id === 'string' && args.init_asset_id.trim().length > 0;
        const targetMp = Number.isFinite(Number(args.target_megapixels)) ? Number(args.target_megapixels) : undefined;

        const workflows = ctx.workflows?.length ? ctx.workflows : DEFAULT_WORKFLOW_PRESETS;
        const activeWf =
          workflows.find((w) => w.id === ctx.activeWorkflowId) ?? workflows[0];
        const activeSf =
          activeWf?.subflows.find((s) => s.id === ctx.activeSubflowId) ?? activeWf?.subflows[0];
        const wfDefaults = activeWf ? resolveWorkflowConfig(activeWf, activeSf) : null;
        // Megapixel budget without an init image: scale the workflow default size, preserving its aspect.
        const plainSize =
          targetMp !== undefined && !hasInitAsset
            ? scaleToMegapixels(
                wfDefaults?.width ?? 1152,
                wfDefaults?.height ?? 768,
                targetMp,
                wfDefaults?.dimensionMultiple ?? 32,
                wfDefaults?.maxDimension ?? 4096,
              )
            : null;

        const explicitLoras = Array.isArray(args.loras)
          ? (args.loras as Array<{ name: string; strength: number }>)
          : undefined;

        // SwarmUI fails the whole loras param if any name is invalid, so drop
        // names missing from the live library and report them instead.
        const loraSource = explicitLoras ?? wfDefaults?.loras ?? [];
        const liveLoraNames = new Set((await swarmuiClient.listModels('LoRA')).map((m) => m.name));
        const skippedLoras = loraSource.filter((l) => !liveLoraNames.has(l.name)).map((l) => l.name);
        const validLoras = loraSource.filter((l) => liveLoraNames.has(l.name));

        const { completion } = queueManager.enqueue(
          {
            prompt: String(args.prompt ?? ''),
            negativePrompt:
              typeof args.negative_prompt === 'string'
                ? args.negative_prompt
                : (wfDefaults?.negativePrompt ?? ''),
            model:
              typeof args.model === 'string' && args.model.trim()
                ? args.model
                : (wfDefaults?.model ?? 'krea2TurboOfficialComfy_krea2TurboFp8'),
            loras: validLoras,
            cfgScale:
              args.cfg_scale !== undefined
                ? Number(args.cfg_scale)
                : (wfDefaults?.cfgScale ?? 1.0),
            steps:
              args.steps !== undefined
                ? Number(args.steps)
                : (wfDefaults?.steps ?? 8),
            sampler:
              typeof args.sampler === 'string' && args.sampler.trim()
                ? args.sampler
                : (wfDefaults?.sampler ?? 'euler'),
            scheduler:
              typeof args.scheduler === 'string' && args.scheduler.trim()
                ? args.scheduler
                : (wfDefaults?.scheduler ?? 'simple'),
            width:
              args.width !== undefined
                ? Number(args.width)
                : hasInitAsset
                  ? undefined
                  : (plainSize?.width ?? (wfDefaults?.width ?? 1152)),
            height:
              args.height !== undefined
                ? Number(args.height)
                : hasInitAsset
                  ? undefined
                  : (plainSize?.height ?? (wfDefaults?.height ?? 896)),
            seed: args.seed !== undefined ? Number(args.seed) : -1,
            shotType: typeof args.shot_type === 'string' ? args.shot_type : undefined,
            initAssetId: typeof args.init_asset_id === 'string' ? args.init_asset_id : undefined,
            initImageCreativity:
              args.init_image_creativity !== undefined ? Number(args.init_image_creativity) : undefined,
            targetMegapixels: targetMp,
            defaultMegapixels: wfDefaults?.defaultMegapixels,
            dimensionMultiple: wfDefaults?.dimensionMultiple,
            maxDimension: wfDefaults?.maxDimension,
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
            skippedLoras,
          };
          summary =
            `Generated "${asset.title}" via ${job.provider} (${asset.params.steps} steps, CFG ${asset.params.cfgScale}, seed ${asset.params.seed}).` +
            (skippedLoras.length
              ? ` Skipped unknown LoRA${skippedLoras.length === 1 ? '' : 's'}: ${skippedLoras.join(', ')}.`
              : '');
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

      case 'swarm_edit_image': {
        const refIds = Array.isArray(args.reference_asset_ids)
          ? args.reference_asset_ids
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          : [];
        if (refIds.length === 0) {
          throw new Error(
            'swarm_edit_image requires reference_asset_ids: 1–4 studio asset IDs, primary image first.',
          );
        }
        if (refIds.length > 4) {
          throw new Error(`swarm_edit_image accepts at most 4 reference images (got ${refIds.length}).`);
        }
        const targetPageId = typeof args.target_page_id === 'string' ? args.target_page_id : undefined;
        const targetPanelId = typeof args.target_panel_id === 'string' ? args.target_panel_id : undefined;

        // Editing presets only — never the Anima/Krea2 generation defaults. The
        // active workflow wins when it is an editing preset, so creators can
        // switch editors and stack editor LoRAs exactly like other models.
        const workflows = ctx.workflows?.length ? ctx.workflows : DEFAULT_WORKFLOW_PRESETS;
        const editPresets = workflows.filter((w) => w.mode === 'edit');
        const presetPool = editPresets.length ? editPresets : DEFAULT_WORKFLOW_PRESETS.filter((w) => w.mode === 'edit');
        const activeEdit = ctx.activeWorkflowId
          ? workflows.find((w) => w.id === ctx.activeWorkflowId && w.mode === 'edit')
          : undefined;
        const preset = activeEdit ?? presetPool[0];
        if (!preset) {
          throw new Error('No instruction-editing workflow presets are configured.');
        }
        const subflow =
          preset === activeEdit && ctx.activeSubflowId
            ? (preset.subflows.find((s) => s.id === ctx.activeSubflowId) ?? preset.subflows[0])
            : preset.subflows[0];
        const resolved = resolveWorkflowConfig(preset, subflow);

        // Model choice: explicit arg > SWARMUI_EDIT_MODEL > live-catalog match of the preset model > preset default.
        const envModel = process.env.SWARMUI_EDIT_MODEL?.trim();
        const explicitModel = typeof args.model === 'string' && args.model.trim() ? args.model.trim() : undefined;
        const explicitLoras = Array.isArray(args.loras)
          ? (args.loras as Array<{ name: string; strength: number }>)
          : undefined;
        const loraSource = explicitLoras ?? resolved.loras;
        const needCatalog = !explicitModel && !envModel;
        const [catalogModels, liveLoras] = await Promise.all([
          needCatalog ? swarmuiClient.listModels('Stable-Diffusion') : Promise.resolve([] as SwarmModelItem[]),
          loraSource.length > 0 ? swarmuiClient.listModels('LoRA') : Promise.resolve([] as SwarmModelItem[]),
        ]);
        const matchedModel = needCatalog
          ? matchModelFromCatalog(resolved.model, preset.architecture, catalogModels)
          : null;
        const model = explicitModel ?? envModel ?? matchedModel ?? resolved.model;

        // SwarmUI fails the whole loras param if any name is invalid, so drop unknown names.
        const liveLoraNames = new Set(liveLoras.map((m) => m.name));
        const skippedLoras = loraSource.filter((l) => !liveLoraNames.has(l.name)).map((l) => l.name);
        const validLoras = loraSource.filter((l) => liveLoraNames.has(l.name));

        const { completion } = queueManager.enqueue(
          {
            prompt: String(args.prompt ?? ''),
            negativePrompt:
              typeof args.negative_prompt === 'string' ? args.negative_prompt : resolved.negativePrompt,
            model,
            loras: validLoras,
            mode: 'edit',
            referenceAssetIds: refIds,
            cfgScale: args.cfg_scale !== undefined ? Number(args.cfg_scale) : resolved.cfgScale,
            steps: args.steps !== undefined ? Number(args.steps) : resolved.steps,
            sampler: typeof args.sampler === 'string' && args.sampler.trim() ? args.sampler : resolved.sampler,
            scheduler:
              typeof args.scheduler === 'string' && args.scheduler.trim() ? args.scheduler : resolved.scheduler,
            // Omitted dimensions follow the primary reference's aspect ratio at the megapixel budget (inside swarmuiClient).
            width: args.width !== undefined ? Number(args.width) : undefined,
            height: args.height !== undefined ? Number(args.height) : undefined,
            targetMegapixels: Number.isFinite(Number(args.target_megapixels))
              ? Number(args.target_megapixels)
              : undefined,
            defaultMegapixels: resolved.defaultMegapixels,
            dimensionMultiple: resolved.dimensionMultiple,
            maxDimension: resolved.maxDimension,
            seed: args.seed !== undefined ? Number(args.seed) : -1,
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
            width: asset.params.width ?? null,
            height: asset.params.height ?? null,
            referenceAssetIds: refIds,
            assignedTo: targetPageId && targetPanelId ? { pageId: targetPageId, panelId: targetPanelId } : null,
            skippedLoras,
          };
          summary =
            `Edited "${asset.title}" from ${refIds.length} reference image${refIds.length === 1 ? '' : 's'} via ${job.provider} (${asset.params.model.split('/').pop()}, ${asset.params.steps} steps, seed ${asset.params.seed}).` +
            (skippedLoras.length
              ? ` Skipped unknown LoRA${skippedLoras.length === 1 ? '' : 's'}: ${skippedLoras.join(', ')}.`
              : '');
        } else {
          status = 'error';
          result = {
            jobId: job.id,
            status: job.status,
            provider: job.provider,
            error: job.error || 'Image editing failed.',
          };
          summary = job.error || 'Image editing failed.';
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

      case 'studio_inspect_asset': {
        const assetId = String(args.asset_id ?? '');
        if (!assetId) {
          status = 'error';
          result = { error: 'asset_id is required.' };
          summary = 'studio_inspect_asset requires an asset_id.';
          break;
        }
        const live = ctx.createdAssets.find((a) => a.id === assetId);
        const file = live ? null : getAssetFile(assetId);
        if (!live && !file) {
          status = 'error';
          result = { error: `Unknown asset_id "${assetId}".` };
          summary = `No asset found for id ${assetId}.`;
          break;
        }
        result = {
          assetId,
          title: live?.title ?? assetId,
          prompt: live?.prompt ?? null,
          provider: live?.provider ?? null,
          params: live?.params ?? null,
          createdAt: live?.createdAt ?? null,
          note: 'The rendered image is attached to this turn so you can inspect it directly.',
        };
        summary = `Inspected asset "${live?.title ?? assetId}" (${assetId}).`;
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

        const allowedColors: TextColor[] = ['black', 'white', 'gray', 'outline'];
        const textColor = allowedColors.includes(args.text_color as TextColor)
          ? (args.text_color as TextColor)
          : undefined;
        const textShadow = args.text_shadow === true || undefined;
        const proseBackdrop = kind === 'prose' && args.prose_backdrop === true;
        const proseBackdropOpacity = proseBackdrop
          ? Math.max(0, Math.min(1, Number(args.prose_backdrop_opacity) || 0.85))
          : undefined;

        const element = {
          id: `txt-${crypto.randomUUID().slice(0, 6)}`,
          kind,
          text,
          speaker: typeof args.speaker === 'string' ? args.speaker : undefined,
          textColor,
          textShadow,
          proseBackdrop: proseBackdrop || undefined,
          proseBackdropOpacity,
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

      case 'studio_list_workflows': {
        const workflows = ctx.workflows?.length ? ctx.workflows : DEFAULT_WORKFLOW_PRESETS;
        result = {
          activeWorkflowId: ctx.activeWorkflowId ?? workflows[0]?.id,
          activeSubflowId: ctx.activeSubflowId ?? workflows[0]?.subflows[0]?.id,
          workflows: workflows.map((wf) => ({
            id: wf.id,
            name: wf.name,
            architecture: wf.architecture,
            baseConfig: wf.baseConfig,
            subflows: wf.subflows.map((sf) => ({
              id: sf.id,
              name: sf.name,
              loras: sf.loras,
              resolved: resolveWorkflowConfig(wf, sf),
            })),
          })),
        };
        summary = `Listed ${workflows.length} hierarchical workflow preset(s).`;
        break;
      }

      case 'studio_select_workflow': {
        const workflows = ctx.workflows?.length ? ctx.workflows : DEFAULT_WORKFLOW_PRESETS;
        const rawWf = String(args.workflow_id ?? '').trim().toLowerCase();
        const wf = workflows.find(
          (w) => w.id.toLowerCase() === rawWf || w.name.toLowerCase() === rawWf,
        );
        if (!wf) {
          throw new Error(`Workflow "${String(args.workflow_id ?? '')}" not found.`);
        }
        const rawSf = typeof args.subflow_id === 'string' ? args.subflow_id.trim().toLowerCase() : '';
        const sf = rawSf
          ? wf.subflows.find(
              (s) => s.id.toLowerCase() === rawSf || s.name.toLowerCase() === rawSf,
            )
          : wf.subflows[0];
        ctx.activeWorkflowId = wf.id;
        ctx.activeSubflowId = sf?.id;
        ctx.mutations.push({
          type: 'select_workflow',
          workflowId: wf.id,
          subflowId: sf?.id,
        });
        const resolved = resolveWorkflowConfig(wf, sf);
        result = { ok: true, activeWorkflowId: wf.id, activeSubflowId: sf?.id, resolved };
        summary = `Switched workflow to ${wf.name}${sf ? ` → ${sf.name}` : ''} (${resolved.sampler}/${resolved.scheduler}, CFG ${resolved.cfgScale}, ${resolved.steps} steps).`;
        break;
      }

      case 'studio_render_page': {
        const pageId = String(args.page_id ?? '').trim();
        if (!pageId) throw new Error('page_id is required.');
        if (!safeId(pageId)) {
          status = 'error';
          result = { error: `Unsafe page_id "${pageId}" (filename characters only).` };
          summary = `Rejected unsafe page_id ${pageId}.`;
          break;
        }
        // Saved page first; in-turn upsert_page mutations cover pages created this turn.
        const found = findPageById(pageId);
        const inTurn = ctx.mutations.find(
          (m): m is Extract<WorkspaceMutation, { type: 'upsert_page' }> =>
            m.type === 'upsert_page' && m.page.id === pageId,
        );
        const basePage: PageData | undefined = found?.page ?? inTurn?.page;
        if (!basePage) {
          status = 'error';
          result = { error: `Unknown page_id "${pageId}".` };
          summary = `No page found for id ${pageId}.`;
          break;
        }
        const page = applyMutationsToPage(basePage, ctx.mutations);
        const resolveAsset = (assetId: string): Buffer | null => {
          const live = ctx.createdAssets.find((a) => a.id === assetId);
          if (live?.dataUrl) {
            return Buffer.from(live.dataUrl.slice(live.dataUrl.indexOf(',') + 1), 'base64');
          }
          const file = getAssetFile(assetId);
          if (file) {
            try {
              return fs.readFileSync(file.absPath);
            } catch {
              return null;
            }
          }
          return null;
        };
        const { buf, width, height } = await renderPageToPng(page, resolveAsset);
        const savedTo = path.join(RENDERS_DIR, `${pageId}.png`);
        fs.writeFileSync(savedTo, buf);
        result = { pageId, width, height, bytes: buf.length, savedTo };
        summary = `Rendered composited page ${pageId} (${width}x${height}).`;
        break;
      }

      case 'studio_update_text_element': {
        const pageId = String(args.page_id ?? '').trim();
        const elementId = String(args.element_id ?? '').trim();
        if (!pageId || !elementId) throw new Error('page_id and element_id are required.');
        const patch: Partial<Omit<TextElement, 'id' | 'kind'>> = {};
        if (args.x !== undefined) patch.x = Math.max(2, Math.min(82, Number(args.x)));
        if (args.y !== undefined) patch.y = Math.max(2, Math.min(84, Number(args.y)));
        if (args.width !== undefined) patch.width = Math.max(14, Math.min(86, Number(args.width)));
        if (args.height !== undefined) patch.height = Math.max(8, Math.min(68, Number(args.height)));
        if (typeof args.text === 'string' && args.text.trim()) patch.text = args.text.trim();
        if (args.font_size !== undefined) patch.fontSize = Math.max(11, Math.min(26, Number(args.font_size)));
        if (args.tail_direction !== undefined) {
          const allowedTails: TailDirection[] = ['bottom-left', 'bottom-right', 'top-left', 'top-right', 'none'];
          if (allowedTails.includes(args.tail_direction as TailDirection)) {
            patch.tailDirection = args.tail_direction as TailDirection;
          }
        }
        if (args.text_color !== undefined) {
          const allowedColors: TextColor[] = ['black', 'white', 'gray', 'outline'];
          if (allowedColors.includes(args.text_color as TextColor)) {
            patch.textColor = args.text_color as TextColor;
          }
        }
        if (args.text_shadow !== undefined) patch.textShadow = args.text_shadow === true;
        if (args.align !== undefined && ['left', 'center', 'right'].includes(String(args.align))) {
          patch.align = args.align as 'left' | 'center' | 'right';
        }
        if (typeof args.speaker === 'string') patch.speaker = args.speaker;
        if (args.prose_backdrop !== undefined) patch.proseBackdrop = args.prose_backdrop === true;
        if (args.prose_backdrop_opacity !== undefined) {
          patch.proseBackdropOpacity = Math.max(0, Math.min(1, Number(args.prose_backdrop_opacity)));
        }
        ctx.mutations.push({ type: 'update_text_element', pageId, elementId, patch });
        result = { ok: true, pageId, elementId, patch };
        summary = `Updated text element ${elementId} on ${pageId}.`;
        break;
      }

      case 'studio_delete_text_element': {
        const pageId = String(args.page_id ?? '').trim();
        const elementId = String(args.element_id ?? '').trim();
        if (!pageId || !elementId) throw new Error('page_id and element_id are required.');
        ctx.mutations.push({ type: 'delete_text_element', pageId, elementId });
        result = { ok: true };
        summary = `Deleted text element ${elementId} from ${pageId}.`;
        break;
      }

      case 'studio_update_panel': {
        const pageId = String(args.page_id ?? '').trim();
        const panelId = String(args.panel_id ?? '').trim();
        if (!pageId || !panelId) throw new Error('page_id and panel_id are required.');
        const patch: Partial<Omit<PanelData, 'id' | 'label' | 'assetId' | 'zIndex'>> = {};
        if (args.x !== undefined) patch.x = Math.max(0, Math.min(95, Number(args.x)));
        if (args.y !== undefined) patch.y = Math.max(0, Math.min(95, Number(args.y)));
        if (args.width !== undefined) patch.width = Math.max(5, Math.min(100, Number(args.width)));
        if (args.height !== undefined) patch.height = Math.max(5, Math.min(100, Number(args.height)));
        if (typeof args.caption === 'string') patch.caption = args.caption;
        if (args.border_width !== undefined) patch.borderWidth = Math.max(0, Math.min(12, Number(args.border_width)));
        const scale = args.scale !== undefined ? Math.max(0.5, Math.min(3, Number(args.scale))) : undefined;
        const offsetX = args.offset_x !== undefined ? Math.max(-50, Math.min(50, Number(args.offset_x))) : undefined;
        const offsetY = args.offset_y !== undefined ? Math.max(-50, Math.min(50, Number(args.offset_y))) : undefined;
        if (scale !== undefined || offsetX !== undefined || offsetY !== undefined) {
          const current = findPageById(pageId)?.page.panels.find((p) => p.id === panelId);
          patch.imageTransform = {
            scale: scale ?? current?.imageTransform.scale ?? 1,
            offsetX: offsetX ?? current?.imageTransform.offsetX ?? 0,
            offsetY: offsetY ?? current?.imageTransform.offsetY ?? 0,
          };
        }
        ctx.mutations.push({ type: 'update_panel', pageId, panelId, patch });
        result = { ok: true, pageId, panelId, patch };
        summary = `Updated panel ${panelId} on ${pageId}.`;
        break;
      }

      case 'studio_add_lora_to_subflow': {
        const workflows = ctx.workflows?.length ? ctx.workflows : DEFAULT_WORKFLOW_PRESETS;
        const rawWf = typeof args.workflow_id === 'string' ? args.workflow_id.trim().toLowerCase() : '';
        const wf =
          (rawWf
            ? workflows.find(
                (w) => w.id.toLowerCase() === rawWf || w.name.toLowerCase() === rawWf,
              )
            : workflows.find((w) => w.id === ctx.activeWorkflowId)) ?? workflows[0];
        if (!wf) throw new Error('No target workflow found.');

        const rawSf = typeof args.subflow_id === 'string' ? args.subflow_id.trim().toLowerCase() : '';
        const sf =
          (rawSf
            ? wf.subflows.find(
                (s) => s.id.toLowerCase() === rawSf || s.name.toLowerCase() === rawSf,
              )
            : wf.subflows.find((s) => s.id === ctx.activeSubflowId)) ?? wf.subflows[0];
        if (!sf) throw new Error(`Workflow "${wf.name}" has no subflows.`);

        const loraName = String(args.lora_name ?? '').trim();
        if (!loraName) throw new Error('lora_name is required.');
        const strength = Number.isFinite(Number(args.strength))
          ? Math.max(-2, Math.min(2, Number(args.strength)))
          : 0.75;

        // Update local context copy so subsequent tool calls in the same turn inherit it immediately
        const existingIdx = sf.loras.findIndex((l) => l.name === loraName);
        if (existingIdx >= 0) {
          sf.loras[existingIdx] = { name: loraName, strength };
        } else {
          sf.loras = [...sf.loras, { name: loraName, strength }];
        }

        ctx.mutations.push({
          type: 'add_lora_to_subflow',
          workflowId: wf.id,
          subflowId: sf.id,
          lora: { name: loraName, strength },
        });
        result = { ok: true, workflowId: wf.id, subflowId: sf.id, lora: { name: loraName, strength }, loras: sf.loras };
        summary = `Added LoRA ${loraName} (${strength}) to ${wf.name} → ${sf.name}.`;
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
        instructions: MCP_INSTRUCTIONS,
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
