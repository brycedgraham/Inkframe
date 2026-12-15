import type {
  GenerationParams,
  WorkflowBaseConfig,
  WorkflowPreset,
  WorkflowSubflow,
} from './types.ts';

export const DEFAULT_WORKFLOW_PRESETS: WorkflowPreset[] = [
  {
    id: 'wf-anima',
    name: 'Anima',
    architecture: 'Anima / Cosmos',
    description:
      'High-precision anime and graphic novel base workflow tuned around low CFG (4.0), er_sde sampler, and simple scheduler for crisp linework without harsh artifacts.',
    baseConfig: {
      model: 'Anima/anima_preview_aesthetic',
      negativePrompt:
        'worst quality, low quality, blurry, watermark, text, speech bubble, distorted lineart, extra limbs',
      cfgScale: 4.0,
      steps: 35,
      sampler: 'er_sde',
      scheduler: 'simple',
      width: 1152,
      height: 768,
    },
    subflows: [
      {
        id: 'sf-anima-ink',
        name: 'Clean Ink & Cel Comic',
        description:
          'Balanced bande dessinée linework paired with subtle manga screentone depth for dynamic comic panels.',
        promptPrefix: 'crisp ink linework, graphic novel panel, clean shading',
        loras: [
          { name: 'styles/bande_dessinee_ink_v2', strength: 0.75 },
          { name: 'styles/manga_screentone_ink', strength: 0.45 },
        ],
      },
      {
        id: 'sf-anima-courier',
        name: 'Clockwork Courier Noir',
        description:
          'Character-locked subflow combining the Courier character LoRA with warm twilight lantern rim lighting.',
        promptPrefix: 'clockwork courier, hooded wool cloak, moody twilight alley',
        loras: [
          { name: 'characters/clockwork_courier_v1', strength: 0.85 },
          { name: 'lighting/golden_lantern_rim', strength: 0.65 },
        ],
      },
      {
        id: 'sf-anima-turbo',
        name: 'Anima Rapid Thumbnails',
        description:
          'Fast 8-step guidance-distilled draft subflow (CFG 1.0, Euler) for quick page composition iterations.',
        loras: [{ name: 'styles/bande_dessinee_ink_v2', strength: 0.65 }],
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
    id: 'wf-krea2',
    name: 'Krea2',
    architecture: 'FLUX.1 Krea',
    description:
      'Rectified-flow Krea2 base workflow calibrated with CFG 1.0, 24 steps, Euler sampler, and Simple scheduler for natural editorial lighting and organic proportions.',
    baseConfig: {
      model: 'Flux/flux1-krea-dev-fp8',
      negativePrompt: 'blurry, text, watermark, plastic skin, oversaturated, 3d render',
      cfgScale: 1.0,
      steps: 24,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1152,
      height: 896,
    },
    subflows: [
      {
        id: 'sf-krea2-storybook',
        name: 'Editorial Gouache Storybook',
        description:
          'Matte opaque gouache texture and warm lantern highlights tuned for facing storybook spreads.',
        promptPrefix: 'editorial gouache storybook illustration, matte textured paper',
        loras: [
          { name: 'styles/gouache_storybook_v3', strength: 0.8 },
          { name: 'lighting/golden_lantern_rim', strength: 0.55 },
        ],
      },
      {
        id: 'sf-krea2-noir',
        name: 'Chiaroscuro Graphic Novel',
        description:
          'High-contrast ink shadows and atmospheric halftone texture for dramatic full-bleed pages.',
        promptPrefix: 'cinematic noir graphic novel, dramatic ink shadows',
        loras: [
          { name: 'styles/bande_dessinee_ink_v2', strength: 0.7 },
          { name: 'styles/noir_halftone_comic', strength: 0.6 },
        ],
      },
    ],
  },
];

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
    provider: partialOverrides?.provider,
    shotType: partialOverrides?.shotType,
  };
}
