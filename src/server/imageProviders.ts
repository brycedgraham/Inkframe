import type { GenerationParams, ImageProviderId } from '../shared/types.ts';
import { swarmuiClient } from './swarmuiClient.ts';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length <= maxChars) {
      current = (current + ' ' + w).trim();
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Explicit local Storyboard Draft Sketch generator.
 * Clearly labeled as a rough storyboard composition blueprint so creators can
 * block out multi-page comics & test LLM layout iteration before connecting a GPU.
 */
function buildStoryboardDraftSvg(params: GenerationParams, seedUsed: number): string {
  const w = Math.max(512, Math.min(1536, params.width || 1024));
  const h = Math.max(512, Math.min(1536, params.height || 768));

  // Deterministic editorial palette variation from seed
  const hue = (seedUsed % 5) * 28 + 205;
  const bgTop = `hsl(${hue}, 18%, 14%)`;
  const bgBottom = `hsl(${(hue + 24) % 360}, 20%, 9%)`;
  const horizonY = Math.round(h * (0.56 + ((seedUsed % 17) - 8) * 0.012));
  const focalX = Math.round(w * (0.34 + ((seedUsed % 29) / 29) * 0.34));
  const focalY = Math.round(h * 0.44);
  const radius = Math.round(Math.min(w, h) * 0.19);

  const promptLines = wrapLines(params.prompt, Math.max(28, Math.round(w / 24)), 4);
  const loraSummary =
    params.loras.length > 0
      ? params.loras.map((l) => `${l.name.split('/').pop()}:${l.strength}`).join('  ·  ')
      : 'No LoRAs';
  const specLine = `${params.model.split('/').pop()}  ·  ${params.steps} steps  ·  CFG ${params.cfgScale}  ·  ${params.sampler}/${params.scheduler}  ·  Seed ${seedUsed}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${bgTop}" />
      <stop offset="100%" stop-color="${bgBottom}" />
    </linearGradient>
    <radialGradient id="keylight" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#E5A93B" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#E5A93B" stop-opacity="0" />
    </radialGradient>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#FFFFFF" stroke-opacity="0.045" stroke-width="1" />
    </pattern>
  </defs>

  <rect width="${w}" height="${h}" fill="url(#sky)" />
  <rect width="${w}" height="${h}" fill="url(#grid)" />

  <!-- Rule of thirds guides -->
  <line x1="${Math.round(w / 3)}" y1="24" x2="${Math.round(w / 3)}" y2="${h - 24}" stroke="#E5A93B" stroke-opacity="0.14" stroke-dasharray="6 6" />
  <line x1="${Math.round((w * 2) / 3)}" y1="24" x2="${Math.round((w * 2) / 3)}" y2="${h - 24}" stroke="#E5A93B" stroke-opacity="0.14" stroke-dasharray="6 6" />
  <line x1="24" y1="${Math.round(h / 3)}" x2="${w - 24}" y2="${Math.round(h / 3)}" stroke="#E5A93B" stroke-opacity="0.14" stroke-dasharray="6 6" />
  <line x1="24" y1="${Math.round((h * 2) / 3)}" x2="${w - 24}" y2="${Math.round((h * 2) / 3)}" stroke="#E5A93B" stroke-opacity="0.14" stroke-dasharray="6 6" />

  <!-- Horizon & perspective blocking -->
  <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#949BA8" stroke-opacity="0.28" stroke-width="1.5" />
  <path d="M 0 ${h} L ${focalX} ${horizonY} L ${w} ${h}" fill="none" stroke="#949BA8" stroke-opacity="0.18" stroke-width="1.2" />

  <!-- Focal subject silhouette & keylight -->
  <circle cx="${focalX}" cy="${focalY}" r="${Math.round(radius * 1.45)}" fill="url(#keylight)" />
  <circle cx="${focalX}" cy="${focalY}" r="${radius}" fill="none" stroke="#E5A93B" stroke-opacity="0.65" stroke-width="2" stroke-dasharray="10 6" />
  <line x1="${focalX - 18}" y1="${focalY}" x2="${focalX + 18}" y2="${focalY}" stroke="#E5A93B" stroke-width="1.5" />
  <line x1="${focalX}" y1="${focalY - 18}" x2="${focalX}" y2="${focalY + 18}" stroke="#E5A93B" stroke-width="1.5" />

  <!-- Safe frame border -->
  <rect x="20" y="20" width="${w - 40}" height="${h - 40}" fill="none" stroke="#F3F4F6" stroke-opacity="0.22" stroke-width="1.5" />

  <!-- Header label -->
  <text x="40" y="54" fill="#E5A93B" font-family="monospace" font-size="16" font-weight="600">STORYBOARD DRAFT BLUEPRINT</text>
  <text x="${w - 40}" y="54" text-anchor="end" fill="#949BA8" font-family="monospace" font-size="14">${w}×${h}${params.shotType ? ` · ${escapeXml(params.shotType)}` : ''}</text>

  <!-- Prompt & parameter card -->
  <rect x="36" y="${h - 178}" width="${w - 72}" height="142" rx="6" fill="#0E0F12" fill-opacity="0.82" stroke="#2D323E" stroke-width="1" />
  ${promptLines
    .map(
      (line, idx) =>
        `<text x="54" y="${h - 144 + idx * 24}" fill="#F3F4F6" font-family="sans-serif" font-size="18">${escapeXml(line)}</text>`,
    )
    .join('\n  ')}
  <text x="54" y="${h - 56}" fill="#E5A93B" font-family="monospace" font-size="13">${escapeXml(loraSummary)}</text>
  <text x="54" y="${h - 36}" fill="#949BA8" font-family="monospace" font-size="12">${escapeXml(specLine)}</text>
</svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
}

function getOpenAiBaseUrl(): string {
  const raw = process.env.OPENAI_BASE_URL?.trim();
  if (!raw) return 'https://api.openai.com/v1';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'https://api.openai.com/v1';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return 'https://api.openai.com/v1';
  }
}

const DEFAULT_OPENAI_IMAGE_TIMEOUT_MS = 180_000;

// Env-override shape mirrors SWARMUI_GEN_TIMEOUT_MS so both provider ceilings
// are tuned the same way.
function openAiImageTimeoutMs(): number {
  const raw = Number(process.env.OPENAI_IMAGE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : DEFAULT_OPENAI_IMAGE_TIMEOUT_MS;
}

async function generateWithOpenAI(
  params: GenerationParams,
  signal?: AbortSignal,
): Promise<{ dataUrl: string; seedUsed: number }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is not configured in server environment variables.');
  }

  const baseUrl = getOpenAiBaseUrl();
  const size =
    (params.width ?? 1024) > (params.height ?? 768)
      ? '1536x1024'
      : (params.height ?? 768) > (params.width ?? 1024)
        ? '1024x1536'
        : '1024x1024';

  const promptWithHints = [
    params.prompt,
    params.negativePrompt ? `Avoid: ${params.negativePrompt}` : '',
    params.loras.length
      ? `Style references: ${params.loras.map((l) => `${l.name} (${l.strength})`).join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('. ');

  // A hung provider request would hold its queue slot open forever; cap it.
  const timeoutSignal = AbortSignal.timeout(openAiImageTimeoutMs());
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  let json: { data?: Array<{ b64_json?: string; url?: string }> } | undefined;
  try {
    const response = await fetch(`${baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-1',
        prompt: promptWithHints,
        n: 1,
        size,
        response_format: 'b64_json',
      }),
      signal: requestSignal,
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`OpenAI Images API failed (${response.status}): ${errText.slice(0, 240)}`);
    }
    json = (await response.json()) as typeof json;
  } catch (err) {
    if (signal?.aborted) throw err;
    const name = (err as Error | undefined)?.name;
    if (name === 'AbortError' || name === 'TimeoutError') {
      throw new Error(`OpenAI image generation timed out after ${openAiImageTimeoutMs()} ms.`, {
        cause: err,
      });
    }
    throw err;
  }
  const item = json?.data?.[0];
  if (item?.b64_json) {
    return {
      dataUrl: `data:image/png;base64,${item.b64_json}`,
      seedUsed: params.seed >= 0 ? params.seed : Math.floor(Math.random() * 2147483647),
    };
  }
  if (item?.url) {
    const parsedImgUrl = new URL(item.url);
    const host = parsedImgUrl.hostname.toLowerCase();
    const isUnsafeHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    if (parsedImgUrl.protocol !== 'https:' || isUnsafeHost) {
      throw new Error('OpenAI Images API returned an unsupported image URL.');
    }
    const fetched = await fetch(parsedImgUrl.toString());
    if (!fetched.ok) {
      throw new Error(`Failed to fetch OpenAI generated image (${fetched.status}).`);
    }
    const buf = Buffer.from(await fetched.arrayBuffer());
    return {
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      seedUsed: params.seed >= 0 ? params.seed : Math.floor(Math.random() * 2147483647),
    };
  }
  throw new Error('OpenAI Images API returned neither b64_json nor image URL.');
}

export function resolveImageProvider(requested?: ImageProviderId): Exclude<ImageProviderId, 'auto'> {
  if (requested && requested !== 'auto') {
    return requested;
  }
  if (swarmuiClient.isConfigured()) return 'swarmui';
  if (process.env.OPENAI_API_KEY?.trim()) return 'openai';
  return 'storyboard_draft';
}

export async function runImageGeneration(
  params: GenerationParams,
  provider: Exclude<ImageProviderId, 'auto'>,
  signal?: AbortSignal,
): Promise<{ dataUrl: string; seedUsed: number }> {
  if (provider === 'swarmui') {
    return swarmuiClient.generateText2Image(params, signal);
  }
  if (provider === 'openai') {
    return generateWithOpenAI(params, signal);
  }
  // Explicit Storyboard Draft mode (slight natural pacing so queue status transition is observable)
  const seedUsed = params.seed >= 0 ? Math.floor(params.seed) : Math.floor(Math.random() * 2147483647);
  await new Promise((resolve) => setTimeout(resolve, 260));
  return {
    dataUrl: buildStoryboardDraftSvg(params, seedUsed),
    seedUsed,
  };
}
