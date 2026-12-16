import type {
  GenerationParams,
  SwarmModelItem,
  WorkflowBaseConfig,
  WorkflowPreset,
  WorkflowSubflow,
} from './types.ts';

/** Entry 0 is the app's default workflow: fresh studios and preset resets start here. */
export const DEFAULT_WORKFLOW_PRESETS: WorkflowPreset[] = [
  {
    id: 'wf-krea2',
    name: 'Krea2',
    architecture: 'FLUX.1 Krea',
    description:
      'Rectified-flow Krea2 base workflow calibrated with CFG 1.0, 8 steps, Euler sampler, and Simple scheduler for natural editorial lighting and organic proportions.',
    baseConfig: {
      model: 'krea2TurboOfficialComfy_krea2TurboFp8',
      negativePrompt: 'blurry, text, watermark, plastic skin, oversaturated, 3d render',
      cfgScale: 1.0,
      steps: 8,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1152,
      height: 896,
      defaultMegapixels: 1.0,
      dimensionMultiple: 32,
    },
    subflows: [
      {
        id: 'sf-krea2-storybook',
        name: 'Editorial Gouache Storybook',
        description:
          'Matte opaque gouache texture and warm lantern highlights tuned for facing storybook spreads.',
        promptPrefix: 'editorial gouache storybook illustration, matte textured paper',
        loras: [],
      },
      {
        id: 'sf-krea2-noir',
        name: 'Chiaroscuro Graphic Novel',
        description:
          'High-contrast ink shadows and atmospheric halftone texture for dramatic full-bleed pages.',
        promptPrefix: 'cinematic noir graphic novel, dramatic ink shadows',
        loras: [],
      },
    ],
  },
  {
    id: 'wf-anima',
    name: 'Anima',
    architecture: 'Anima / Cosmos',
    description:
      'High-precision anime and graphic novel base workflow tuned around low CFG (4.0), er_sde sampler, and simple scheduler for crisp linework without harsh artifacts.',
    baseConfig: {
      model: 'J/Anima/anima_baseV10.safetensors',
      negativePrompt:
        'worst quality, low quality, blurry, watermark, text, speech bubble, distorted lineart, extra limbs',
      cfgScale: 4.0,
      steps: 35,
      sampler: 'er_sde',
      scheduler: 'simple',
      width: 1152,
      height: 768,
      defaultMegapixels: 1.0,
      dimensionMultiple: 32,
    },
    subflows: [
      {
        id: 'sf-anima-ink',
        name: 'Clean Ink & Cel Comic',
        description:
          'Balanced bande dessinée linework paired with subtle manga screentone depth for dynamic comic panels.',
        promptPrefix: 'crisp ink linework, graphic novel panel, clean shading',
        loras: [],
      },
      {
        id: 'sf-anima-courier',
        name: 'Clockwork Courier Noir',
        description: 'Character-locked subflow for moody twilight alley scenes.',
        promptPrefix: 'clockwork courier, hooded wool cloak, moody twilight alley',
        loras: [],
      },
      {
        id: 'sf-anima-turbo',
        name: 'Anima Rapid Thumbnails',
        description:
          'Fast 8-step guidance-distilled draft subflow (CFG 1.0, Euler) for quick page composition iterations.',
        loras: [],
        overrides: {
          steps: 8,
          cfgScale: 1.0,
          sampler: 'euler',
          scheduler: 'simple',
        },
      },
    ],
  },
  {
    // First editing preset = default editor for swarm_edit_image when no
    // editing workflow is active (MiniMax-H3 renders ~3-4 min vs 6+ for Qwen2.1).
    id: 'wf-edit-minimax-h3',
    name: 'MiniMax H3 Image Edit',
    architecture: 'MiniMax H3 Image',
    mode: 'edit',
    description:
      'MiniMax-H3-Image instruction editing preset (CFG 1.0, 6 steps, Euler/Simple) for natural-language restyle and compositing passes.',
    baseConfig: {
      model: 'MiniMax/MiniMax-H3-Image.safetensors',
      negativePrompt: '',
      cfgScale: 1.0,
      steps: 6,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1024,
      height: 1024,
      defaultMegapixels: 4.0,
      dimensionMultiple: 32,
      maxDimension: 6272,
    },
    subflows: [
      {
        id: 'sf-edit-minimax-h3',
        name: 'Instruction Edit Pass',
        description: 'Natural-language edit and multi-reference compositing instructions.',
        loras: [],
      },
    ],
  },
  {
    id: 'wf-edit-qwen-base',
    name: 'Qwen-Image Edit (Base)',
    architecture: 'Qwen-Image Edit',
    mode: 'edit',
    description:
      'Instruction-based editing on the Qwen-Image 2.1 base checkpoint: describe what to change and what to keep in plain language (CFG 1.0, 8 steps, Euler/Simple) with the turbo8 Qwen2.1 distillation LoRA attached by default. Reference images come from promptimages, not tags.',
    baseConfig: {
      model: 'Qwen/Qwen-Image-Edit-2511.safetensors',
      negativePrompt: '',
      cfgScale: 1.0,
      steps: 8,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1024,
      height: 1024,
      defaultMegapixels: 2.0,
      dimensionMultiple: 32,
      maxDimension: 4096,
    },
    subflows: [
      {
        id: 'sf-edit-qwen-base',
        name: 'Instruction Edit Pass',
        description:
          'Plain-language edit instructions with the primary reference at index 0; turbo8 Qwen2.1 distillation LoRA attached by default.',
        loras: [{ name: 'Qwen21/turbo8_lora_step2500.safetensors', strength: 1.0 }],
      },
    ],
  },
  {
    id: 'wf-edit-qwen-turbo',
    name: 'Qwen-Image Edit (Turbo)',
    architecture: 'Qwen-Image Edit Turbo',
    mode: 'edit',
    description:
      'Guidance-distilled fast lane of the Qwen-Image 2.1 editor for quick iteration on panel fixes (CFG 1.0, 8 steps, Euler/Simple).',
    baseConfig: {
      model: 'Qwen/Qwen-Image-Edit-2511-Turbo.safetensors',
      negativePrompt: '',
      cfgScale: 1.0,
      steps: 8,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1024,
      height: 1024,
      defaultMegapixels: 2.0,
      dimensionMultiple: 32,
      maxDimension: 4096,
    },
    subflows: [
      {
        id: 'sf-edit-qwen-turbo',
        name: 'Rapid Edit Pass',
        description: '8-step distilled editing for fast draft revisions of an existing asset.',
        loras: [],
      },
    ],
  },
];

/**
 * True when every entry is an untouched copy of a shipped default preset: no
 * custom workflows and no edited configs. Lets the studio tell a hand-picked
 * setup apart from a persisted copy of the old defaults before re-pointing it
 * at the current default workflow.
 */
export function presetsMatchStockDefaults(workflows: WorkflowPreset[]): boolean {
  const canonical = (value: unknown): string =>
    JSON.stringify(value, (_key, val) =>
      val && typeof val === 'object' && !Array.isArray(val)
        ? Object.fromEntries(
            Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
          )
        : val,
    );
  const stock = new Set(DEFAULT_WORKFLOW_PRESETS.map(canonical));
  return workflows.length > 0 && workflows.every((w) => stock.has(canonical(w)));
}

const MODEL_MATCH_STOPWORDS: Record<string, true> = {
  image: true, images: true, edit: true, editing: true, editor: true, base: true,
  checkpoint: true, safetensors: true, fp8: true, int8: true, nf4: true,
  official: true, comfy: true, diffusion: true, stable: true, model: true,
  v1: true, v2: true, v3: true, sdxl: true, mmdit: true, mm: true, dit: true,
};

/**
 * Resolve a preset's intended checkpoint against the live SwarmUI catalog so
 * exact filenames stay configurable without hardcoding them. The first
 * discriminative token (brand, e.g. 'qwen' or 'minimax') must match; remaining
 * tokens and an 'edit' hit score candidates. Returns null when nothing matches.
 */
export function matchModelFromCatalog(
  desiredModel: string,
  architecture: string,
  models: SwarmModelItem[],
): string | null {
  const tokens = [...new Set(
    `${desiredModel} ${architecture}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2 && !MODEL_MATCH_STOPWORDS[t]),
  )];
  if (!tokens.length) return null;
  const brand = tokens[0];
  const wantsEdit = desiredModel.toLowerCase().includes('edit') || architecture.toLowerCase().includes('edit');

  let bestName: string | null = null;
  let bestScore = -1;
  for (const m of models) {
    const hay = `${m.name} ${m.title} ${m.architecture}`.toLowerCase();
    if (!hay.includes(brand)) continue;
    let score = 0;
    for (const t of tokens) if (hay.includes(t)) score += 1;
    if (wantsEdit && hay.includes('edit')) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestName = m.name;
    }
  }
  return bestName;
}

export interface ResolvedWorkflowConfig extends WorkflowBaseConfig {
  loras: Array<{ name: string; strength: number }>;
  promptPrefix?: string;
  workflowId: string;
  workflowName: string;
  subflowId?: string;
  subflowName?: string;
}

export function resolveWorkflowConfig(
  workflow: WorkflowPreset,
  subflow?: WorkflowSubflow | null,
): ResolvedWorkflowConfig {
  const base = workflow.baseConfig;
  const ov = subflow?.overrides ?? {};
  return {
    model: base.model,
    negativePrompt: ov.negativePrompt ?? base.negativePrompt,
    cfgScale: ov.cfgScale ?? base.cfgScale,
    steps: ov.steps ?? base.steps,
    sampler: ov.sampler ?? base.sampler,
    scheduler: ov.scheduler ?? base.scheduler,
    width: ov.width ?? base.width,
    height: ov.height ?? base.height,
    defaultMegapixels: ov.defaultMegapixels ?? base.defaultMegapixels,
    dimensionMultiple: ov.dimensionMultiple ?? base.dimensionMultiple,
    maxDimension: ov.maxDimension ?? base.maxDimension,
    loras: subflow ? subflow.loras.map((l) => ({ ...l })) : [],
    promptPrefix: subflow?.promptPrefix,
    workflowId: workflow.id,
    workflowName: workflow.name,
    subflowId: subflow?.id,
    subflowName: subflow?.name,
  };
}

export function buildParamsFromWorkflow(
  workflow: WorkflowPreset,
  subflow: WorkflowSubflow | undefined,
  prompt: string,
  partialOverrides?: Partial<GenerationParams>,
): GenerationParams {
  const resolved = resolveWorkflowConfig(workflow, subflow);
  const prefixedPrompt =
    resolved.promptPrefix && !prompt.toLowerCase().includes(resolved.promptPrefix.toLowerCase())
      ? `${resolved.promptPrefix}, ${prompt}`
      : prompt;

  return {
    prompt: prefixedPrompt,
    negativePrompt: partialOverrides?.negativePrompt ?? resolved.negativePrompt,
    model: partialOverrides?.model ?? resolved.model,
    loras: partialOverrides?.loras ?? resolved.loras,
    cfgScale: partialOverrides?.cfgScale ?? resolved.cfgScale,
    steps: partialOverrides?.steps ?? resolved.steps,
    sampler: partialOverrides?.sampler ?? resolved.sampler,
    scheduler: partialOverrides?.scheduler ?? resolved.scheduler,
    width: partialOverrides?.width ?? resolved.width,
    height: partialOverrides?.height ?? resolved.height,
    seed: partialOverrides?.seed ?? -1,
    targetMegapixels: partialOverrides?.targetMegapixels,
    defaultMegapixels: resolved.defaultMegapixels,
    dimensionMultiple: resolved.dimensionMultiple,
    maxDimension: resolved.maxDimension,
    provider: partialOverrides?.provider,
    shotType: partialOverrides?.shotType,
  };
}
