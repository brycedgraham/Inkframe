import fs from 'node:fs';
import sharp from 'sharp';
import type { GenerationParams, SwarmModelItem, SwarmT2IParamsInfo } from '../shared/types.ts';
import { getAssetFile } from './studioStore.ts';

const REFERENCE_MODELS: SwarmModelItem[] = [
  {
    name: 'J/Anima/anima_baseV10.safetensors',
    title: 'Anima Base V10',
    subtype: 'Stable-Diffusion',
    architecture: 'Anima / Cosmos',
    description: 'High-precision anime and comic illustration checkpoint tuned for er_sde sampler, simple scheduler, and CFG 4.0.',
    source: 'catalog_reference',
  },
  {
    name: 'Flux/flux1-krea-dev-fp8',
    title: 'Krea2 (FLUX.1 Krea Dev FP8)',
    subtype: 'Stable-Diffusion',
    architecture: 'FLUX.1 Krea',
    description: 'Rectified-flow Krea2 model calibrated for CFG 1.0, 24 steps, Euler sampler, and natural editorial lighting.',
    source: 'catalog_reference',
  },
  {
    name: 'Flux/flux1-dev-fp8',
    title: 'FLUX.1 Dev (FP8)',
    subtype: 'Stable-Diffusion',
    architecture: 'Flux',
    description: 'High-precision prompt adherence for graphic novels, clean ink linework, and expressive lighting.',
    source: 'catalog_reference',
  },
  {
    name: 'SDXL/juggernautXL_ragnarokBy',
    title: 'Juggernaut XL Ragnarok',
    subtype: 'Stable-Diffusion',
    architecture: 'SDXL',
    description: 'Rich cinematic lighting and painterly textures ideal for dramatic comic spreads and moody environments.',
    source: 'catalog_reference',
  },
  {
    name: 'SDXL/animagineXL_v40',
    title: 'Animagine XL 4.0',
    subtype: 'Stable-Diffusion',
    architecture: 'SDXL',
    description: 'Crisp manga and anime-inspired character consistency with sharp cell shading and expressive poses.',
    source: 'catalog_reference',
  },
  {
    name: 'SDXL/dreamshaperXL_lightning',
    title: 'DreamShaper XL Lightning',
    subtype: 'Stable-Diffusion',
    architecture: 'SDXL',
    description: 'Fast 6-to-10 step storybook illustration model suited for rapid visual iteration.',
    source: 'catalog_reference',
  },
  {
    name: 'SDXL/illustriousXL_v11',
    title: 'Illustrious XL 1.1',
    subtype: 'Stable-Diffusion',
    architecture: 'SDXL',
    description: 'Fine editorial ink, watercolor washes, and classic literary book illustration style.',
    source: 'catalog_reference',
  },
];

const REFERENCE_LORAS: SwarmModelItem[] = [
  {
    name: 'styles/gouache_storybook_v3',
    title: 'Editorial Gouache Storybook',
    subtype: 'LoRA',
    architecture: 'SDXL / Flux',
    description: 'Matte opaque gouache brushstrokes with warm paper grain for picture books.',
    triggerWords: ['gouache storybook', 'matte paper texture'],
    recommendedWeight: 0.8,
    source: 'catalog_reference',
  },
  {
    name: 'styles/noir_halftone_comic',
    title: 'Noir Graphic Novel & Halftone',
    subtype: 'LoRA',
    architecture: 'SDXL',
    description: 'High-contrast chiaroscuro ink blocking with subtle screen-tone textures.',
    triggerWords: ['noir comic', 'deep ink shadow', 'halftone'],
    recommendedWeight: 0.7,
    source: 'catalog_reference',
  },
  {
    name: 'lighting/golden_lantern_rim',
    title: 'Warm Lantern Rim Lighting',
    subtype: 'LoRA',
    architecture: 'Flux / SDXL',
    description: 'Enhances moody twilight contrast between cool slate shadows and amber light sources.',
    triggerWords: ['amber lantern glow', 'warm rim lighting'],
    recommendedWeight: 0.65,
    source: 'catalog_reference',
  },
  {
    name: 'characters/clockwork_courier_v1',
    title: 'Clockwork Courier Character Sheet',
    subtype: 'LoRA',
    architecture: 'Flux',
    description: 'Maintains consistent hooded coat, leather satchel, and brass lantern across panels.',
    triggerWords: ['clockwork courier', 'hooded wool cloak', 'brass lantern'],
    recommendedWeight: 0.85,
    source: 'catalog_reference',
  },
];

const REFERENCE_PARAMS: SwarmT2IParamsInfo = {
  source: 'catalog_reference',
  samplers: [
    'er_sde',
    'euler',
    'euler_ancestral',
    'dpmpp_2m',
    'dpmpp_2m_sde_gpu',
    'dpmpp_3m_sde',
    'uni_pc',
    'heun',
    'lcm',
  ],
  schedulers: ['simple', 'normal', 'kl_optimal', 'beta', 'karras', 'exponential', 'sgm_uniform', 'ddim_uniform'],
  defaultSteps: 24,
  minSteps: 1,
  maxSteps: 100,
  defaultCfgScale: 6.5,
  minCfgScale: 1,
  maxCfgScale: 20,
  aspectPresets: [
    { label: 'Square 1:1', width: 1024, height: 1024 },
    { label: 'Comic Wide 16:9', width: 1344, height: 768 },
    { label: 'Comic Frame 4:3', width: 1152, height: 896 },
    { label: 'Vertical Panel 3:4', width: 896, height: 1152 },
    { label: 'Storybook Spread 3:2', width: 1216, height: 832 },
  ],
};

const DEFAULT_GENERATE_TIMEOUT_MS = 300_000;

function getGenerateTimeoutMs(): number {
  const raw = Number(process.env.SWARMUI_GEN_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : DEFAULT_GENERATE_TIMEOUT_MS;
}

function roundToMultiple(value: number, multiple: number): number {
  return Math.max(multiple, Math.round(value / multiple) * multiple);
}

/**
 * Fit an output size to a megapixel budget while preserving the source aspect
 * ratio. Sides snap to `multipleOf` and the longest side is capped at
 * `maxSide`. With no positive target the source area is preserved (pure
 * rounding), matching the legacy inherit-exact-size behavior.
 */
export function scaleToMegapixels(
  origWidth: number,
  origHeight: number,
  targetMp?: number,
  multipleOf = 32,
  maxSide = 4096,
): { width: number; height: number } {
  const srcW = Math.max(1, Math.round(origWidth));
  const srcH = Math.max(1, Math.round(origHeight));
  const aspect = srcW / srcH;
  const mp = Number.isFinite(Number(targetMp)) && Number(targetMp) > 0 ? Number(targetMp) : 0;
  const area = mp > 0 ? mp * 1_000_000 : srcW * srcH;
  let height = Math.sqrt(area / aspect);
  let width = height * aspect;
  const overflow = Math.max(width, height) / maxSide;
  if (overflow > 1) {
    width /= overflow;
    height /= overflow;
  }
  width = roundToMultiple(width, multipleOf);
  height = roundToMultiple(height, multipleOf);
  const cap = Math.max(multipleOf, Math.floor(maxSide / multipleOf) * multipleOf);
  return { width: Math.min(width, cap), height: Math.min(height, cap) };
}

function assetDataUrl(absPath: string, mime: string): string {
  return `data:${mime};base64,${fs.readFileSync(absPath).toString('base64')}`;
}

function getValidatedSwarmBaseUrl(): string | null {
  const raw = process.env.SWARMUI_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export class SwarmUIClient {
  private sessionId: string | null = null;
  private version: string | undefined;

  public isConfigured(): boolean {
    return getValidatedSwarmBaseUrl() !== null;
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const apiKey = process.env.SWARMUI_API_KEY?.trim();
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }
    return headers;
  }

  private async postJson<T>(route: string, body: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
    const baseUrl = getValidatedSwarmBaseUrl();
    if (!baseUrl) {
      throw new Error('SWARMUI_BASE_URL is not configured in server environment variables.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${baseUrl}/API/${route}`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`SwarmUI /API/${route} returned HTTP ${response.status}: ${text.slice(0, 200)}`);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  public async ensureSession(forceNew = false): Promise<{ sessionId: string; version?: string }> {
    if (this.sessionId && !forceNew) {
      return { sessionId: this.sessionId, version: this.version };
    }
    const data = await this.postJson<{ session_id?: string; version?: string; error?: string }>(
      'GetNewSession',
      {},
      8000,
    );
    if (!data.session_id) {
      throw new Error(data.error || 'SwarmUI GetNewSession did not return a session_id.');
    }
    this.sessionId = data.session_id;
    this.version = data.version;
    return { sessionId: this.sessionId, version: this.version };
  }

  public async checkConnection(): Promise<{
    configured: boolean;
    connected: boolean;
    version?: string;
    message: string;
  }> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        connected: false,
        message: 'Set SWARMUI_BASE_URL in server secrets to connect a live SwarmUI backend.',
      };
    }
    try {
      const session = await this.ensureSession(true);
      return {
        configured: true,
        connected: true,
        version: session.version,
        message: `Connected to SwarmUI${session.version ? ` (${session.version})` : ''}.`,
      };
    } catch (err) {
      return {
        configured: true,
        connected: false,
        message: err instanceof Error ? err.message : 'Unable to reach SwarmUI server.',
      };
    }
  }

  public async listModels(
    subtype: 'Stable-Diffusion' | 'LoRA' | 'VAE' = 'Stable-Diffusion',
    query = '',
    path = '',
    depth = 4,
  ): Promise<SwarmModelItem[]> {
    const q = query.trim().toLowerCase();

    if (!this.isConfigured()) {
      const fallback = subtype === 'LoRA' ? REFERENCE_LORAS : REFERENCE_MODELS;
      return fallback.filter(
        (m) =>
          !q ||
          m.name.toLowerCase().includes(q) ||
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          (m.triggerWords ?? []).some((w) => w.toLowerCase().includes(q)),
      );
    }

    try {
      const { sessionId } = await this.ensureSession();
      const data = await this.postJson<{
        files?: Array<{
          name?: string;
          title?: string;
          description?: string;
          architecture?: string;
          trigger_phrase?: string;
          standard_width?: number;
        }>;
        error?: string;
      }>('ListModels', {
        session_id: sessionId,
        path,
        depth,
        subtype,
        sortBy: 'Name',
        sortReverse: false,
        images: false,
      });

      if (data.error) {
        throw new Error(data.error);
      }

      const items: SwarmModelItem[] = (data.files ?? []).map((f) => ({
        name: f.name ?? 'unknown',
        title: f.title || (f.name?.split('/').pop() ?? 'Untitled Model'),
        subtype,
        architecture: f.architecture || 'SwarmUI',
        description: f.description || `SwarmUI ${subtype} model`,
        triggerWords: f.trigger_phrase
          ? f.trigger_phrase.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
        recommendedWeight: subtype === 'LoRA' ? 0.8 : undefined,
        source: 'swarmui_live',
      }));

      return items.filter(
        (m) =>
          !q ||
          m.name.toLowerCase().includes(q) ||
          m.name.split('/').slice(0, -1).join('/').toLowerCase().includes(q) ||
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          (m.triggerWords ?? []).some((w) => w.toLowerCase().includes(q)),
      );
    } catch {
      const fallback = subtype === 'LoRA' ? REFERENCE_LORAS : REFERENCE_MODELS;
      return fallback.filter(
        (m) =>
          !q ||
          m.name.toLowerCase().includes(q) ||
          m.name.split('/').slice(0, -1).join('/').toLowerCase().includes(q) ||
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q),
      );
    }
  }

  public async listT2IParams(): Promise<SwarmT2IParamsInfo> {
    if (!this.isConfigured()) {
      return REFERENCE_PARAMS;
    }

    try {
      const { sessionId } = await this.ensureSession();
      const data = await this.postJson<{
        list?: Array<{ id?: string; name?: string; values?: string[]; min?: number; max?: number; default?: string }>;
      }>('ListT2IParams', { session_id: sessionId });

      const list = data.list ?? [];
      const samplerParam = list.find((p) => p.id === 'sampler');
      const schedulerParam = list.find((p) => p.id === 'scheduler');
      const stepsParam = list.find((p) => p.id === 'steps');
      const cfgParam = list.find((p) => p.id === 'cfgscale');

      return {
        source: 'swarmui_live',
        samplers: samplerParam?.values?.length ? samplerParam.values : REFERENCE_PARAMS.samplers,
        schedulers: schedulerParam?.values?.length ? schedulerParam.values : REFERENCE_PARAMS.schedulers,
        defaultSteps: stepsParam?.default ? Number(stepsParam.default) || 24 : 24,
        minSteps: stepsParam?.min ?? 1,
        maxSteps: stepsParam?.max ?? 100,
        defaultCfgScale: cfgParam?.default ? Number(cfgParam.default) || 6.5 : 6.5,
        minCfgScale: cfgParam?.min ?? 1,
        maxCfgScale: cfgParam?.max ?? 20,
        aspectPresets: REFERENCE_PARAMS.aspectPresets,
      };
    } catch {
      return REFERENCE_PARAMS;
    }
  }

  /** True when the live SwarmUI backend exposes the given T2I parameter id. */
  public async hasT2IParam(paramId: string): Promise<boolean> {
    try {
      const { sessionId } = await this.ensureSession();
      const data = await this.postJson<{ list?: Array<{ id?: string }> }>(
        'ListT2IParams',
        { session_id: sessionId },
        8000,
      );
      const needle = paramId.toLowerCase().replace(/[^a-z0-9]/g, '');
      return (data.list ?? []).some(
        (p) => (p.id ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') === needle,
      );
    } catch {
      return false;
    }
  }

  public async generateText2Image(params: GenerationParams): Promise<{ dataUrl: string; seedUsed: number }> {
    const baseUrl = getValidatedSwarmBaseUrl();
    if (!baseUrl) {
      throw new Error(
        'SwarmUI is not connected. Configure SWARMUI_BASE_URL in server Secrets or switch image provider to OpenAI / Storyboard Draft.',
      );
    }

    const { sessionId } = await this.ensureSession();
    const loras = params.loras.map((l) => l.name);
    const loraweights = params.loras.map((l) => String(l.strength));
    const seed = params.seed >= 0 ? Math.floor(params.seed) : Math.floor(Math.random() * 2147483647);

    const payload: Record<string, unknown> = {
      session_id: sessionId,
      images: 1,
      prompt: params.prompt,
      model: params.model,
      steps: params.steps,
      cfgscale: params.cfgScale,
      sampler: params.sampler,
      scheduler: params.scheduler,
      seed,
      donotsave: false,
    };

    // CFG-1.0 guidance-distilled models ignore the negative branch; omit it unless actually requested.
    if (params.cfgScale > 1.0 || params.negativePrompt) {
      payload.negativeprompt = params.negativePrompt;
    }

    let width = params.width;
    let height = params.height;
    // Precedence: explicit width+height > targetMegapixels > preset defaultMegapixels.
    const sizeTargetMp = params.targetMegapixels ?? params.defaultMegapixels;
    const sizeMultiple = params.dimensionMultiple ?? 32;
    const sizeMaxSide = params.maxDimension ?? 4096;

    const referenceAssetIds = params.referenceAssetIds ?? [];
    if (referenceAssetIds.length > 0) {
      const promptimages: string[] = [];
      let primaryFile: { absPath: string; mime: string } | null = null;
      for (const id of referenceAssetIds) {
        const file = getAssetFile(id);
        if (!file) {
          throw new Error(`Reference asset "${id}" is no longer present in the studio library.`);
        }
        promptimages.push(assetDataUrl(file.absPath, file.mime));
        primaryFile ??= file;
      }
      payload.promptimages = promptimages;

      // Editing models follow the primary reference's composition: inherit its
      // aspect ratio, scaled to the megapixel budget when unset.
      if (width == null || height == null) {
        const meta = await sharp((primaryFile ?? getAssetFile(referenceAssetIds[0])!).absPath).metadata();
        const scaled = scaleToMegapixels(meta.width ?? 1024, meta.height ?? 768, sizeTargetMp, sizeMultiple, sizeMaxSide);
        width ??= scaled.width;
        height ??= scaled.height;
      }

      if (await this.hasT2IParam('smartimagepromptresizing')) {
        payload.smartimagepromptresizing = true;
      }
    }

    if (params.initAssetId) {
      const file = getAssetFile(params.initAssetId);
      if (!file) {
        throw new Error(`Init image asset "${params.initAssetId}" is no longer present in the studio library.`);
      }
      payload.initimage = assetDataUrl(file.absPath, file.mime);
      // A <segment> prompt should repaint only the masked region: creativity 0 freezes the base.
      payload.initimagecreativity =
        params.initImageCreativity ?? (/<segment/i.test(params.prompt) ? 0 : 0.6);
      if (width == null || height == null) {
        const meta = await sharp(file.absPath).metadata();
        const scaled = scaleToMegapixels(meta.width ?? 1024, meta.height ?? 768, sizeTargetMp, sizeMultiple, sizeMaxSide);
        width ??= scaled.width;
        height ??= scaled.height;
      }
    }

    if (width != null) payload.width = width;
    if (height != null) payload.height = height;

    if (loras.length > 0) {
      payload.loras = loras;
      payload.loraweights = loraweights;
    }

    const data = await this.postJson<{ images?: string[]; error?: string }>(
      'GenerateText2Image',
      payload,
      getGenerateTimeoutMs(),
    );

    if (data.error) {
      throw new Error(`SwarmUI generation error: ${data.error}`);
    }

    const first = data.images?.[0];
    if (!first) {
      throw new Error('SwarmUI returned no images in response.');
    }

    if (first.startsWith('data:image/')) {
      return { dataUrl: first, seedUsed: seed };
    }

    // Fetch relative SwarmUI output image path safely from the validated server baseUrl
    const imageUrl = new URL(first.replace(/^\/+/, ''), `${baseUrl}/`);
    if (imageUrl.origin !== new URL(baseUrl).origin) {
      throw new Error('SwarmUI returned an unexpected image origin.');
    }

    const imgRes = await fetch(imageUrl.toString(), { headers: this.getHeaders() });
    if (!imgRes.ok) {
      throw new Error(`Failed to fetch generated image from SwarmUI (${imgRes.status}).`);
    }
    const contentType = imgRes.headers.get('content-type') || 'image/png';
    const arrayBuffer = await imgRes.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    return {
      dataUrl: `data:${contentType};base64,${base64}`,
      seedUsed: seed,
    };
  }
}

export const swarmuiClient = new SwarmUIClient();
