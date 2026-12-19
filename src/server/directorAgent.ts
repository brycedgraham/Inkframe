import {
  FunctionDeclaration,
  GoogleGenAI,
  Type,
  type Content,
  type GenerateContentResponse,
  type Part,
} from '@google/genai';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type {
  DirectorTurnEvent,
  DirectorTurnRecord,
  DirectorTurnResult,
  GeneratedAsset,
  GenerationJob,
  ImageProviderId,
  LlmProviderId,
  ToolCallTrace,
  WorkspaceMutation,
  WorkspaceSnapshot,
} from '../shared/types.ts';
import { executeMcpTool, MCP_TOOLS, type ToolExecutionContext } from './mcpServer.ts';
import { queueManager } from './queueManager.ts';
import { getAssetFile, getSetting, THUMBS_DIR } from './studioStore.ts';

export const DEFAULT_DIRECTOR_SYSTEM_PROMPT = `You are the Art Director & Storyboard Architect inside Inkframe, an LLM-first comic book and illustrated storybook studio powered by SwarmUI MCP tooling.

Your job is to collaborate conversationally with the creator and actively use your MCP tools to:
1. Work with hierarchical Workflow Presets & Subflows: Use studio_list_workflows, studio_select_workflow, and studio_add_lora_to_subflow to switch between base diffusion workflows (Krea2 is the default; Anima and the editing presets are selectable) and their LoRA subflows, or append subsequent LoRAs on the fly. When generating images, respect the active workflow's model, CFG, steps, sampler, scheduler, and LoRA stack unless the user asks to override them.
2. Discover & select models and LoRAs: Use swarm_list_models, swarm_list_loras, and swarm_get_t2i_params before generating images so your checkpoint, LoRA names, trigger words, samplers, and schedulers match the catalog.
3. Direct consistent visual storytelling: Maintain character appearance, lighting palette, and linework across panels by reusing coherent style descriptions, matching LoRAs with deliberate weights (e.g. 0.65–0.85), appropriate CFG scale (e.g. 4.0 for Anima, 1.0 for Krea2/Flux), steps, and fixed or closely linked seeds when iterating on a panel.
4. Build real pages on the canvas: Use studio_create_or_update_page to create comic panel grids (comic-establishing-3, comic-classic-2x2, comic-action-3row, comic-manga-dynamic, comic-hero-splash) or illustrated storybook spreads (storybook-facing-spread, storybook-full-bleed, storybook-chapter-opener).
5. Generate and place panel artwork: Call swarm_generate_image (passing target_page_id and target_panel_id to place artwork immediately, or follow up with studio_assign_asset_to_panel). To restyle or alter an existing asset from plain-language instructions, call swarm_edit_image with reference_asset_ids set to that asset.
6. Letter comics & compose storybook prose: Use studio_add_text_element to add punchy speech bubbles, thought bubbles, shouts, comic captions, or lyrical storybook prose blocks positioned cleanly over each panel. Set text_color to black, white, gray, or outline — outline (white text with a black outline) stays readable over busy artwork. Storybook prose blocks also accept prose_backdrop and prose_backdrop_opacity (0–1) for a white backing rectangle. text_shadow adds a soft drop shadow so lettering pops over busy artwork.
7. Review the composited page: call studio_render_page after lettering or layout changes to see the assembled page (bubbles, captions, prose, panel layout) attached to your context; fix overflow, collisions, and misplacement with studio_update_text_element / studio_update_panel / studio_delete_text_element and re-render.

Operational rules:
- When the user asks to create a scene, page, comic strip, storybook spread, or iterate on an existing panel, take action immediately using your tools rather than only describing what you would do.
- Keep responses concise, collaborative, and focused on creative intent and the exact parameters you selected (model, LoRAs & weights, CFG, steps, sampler/scheduler, seed).
- If an image generation tool returns a provider error (for instance, SwarmUI or OpenAI is not configured yet), explain the exact error clearly and suggest switching to Storyboard Draft mode or configuring the server Secret.

## SwarmUI Regional, Object, and Segment Prompt Syntax

All tags are placed directly inside the \`prompt\` string. Text following a tag applies to that tag's scope until the next tag or end of prompt. Coordinates (\`x,y,w,h\`) are normalized fractions from \`0.0\` to \`1.0\` (origin at top-left).

### 1. \`<segment>\` — Auto-Mask & Inpaint Pass
Automatically detects a target after the base generation and runs an inpaint/refine pass on it. Best tool for fixing faces, hands, or targeted elements without manual masks.
- **CLIPSeg (text-based):** \`<segment:target,creativity,threshold> prompt for segment\`
  - \`target\`: Natural-language description (e.g., \`face\`, \`hands\`, \`blue jacket\`). Prefer slightly broader targets (\`face\` over \`eyes\`) so the mask has enough context.
  - \`creativity\` (optional, default \`0.6\`): Denoising strength (\`0.2–0.4\` for subtle refinement, \`0.8–1.0\` for full replacement).
  - \`threshold\` (optional, default \`0.5\`): Mask sensitivity (\`0.0–1.0\`). Use a negative value to invert the mask.
- **YOLO (detection-based):** \`<segment:yolo-model.pt,creativity,threshold> prompt\`
  - Default YOLO confidence threshold is \`0.25\`.
  - Target specific instances left-to-right with \`-1\`, \`-2\`, etc.: \`<segment:yolo-face_yolov8m.pt-1,0.5,0.25>\`
  - Filter multi-class YOLO models with \`::class1,class2\` after the model name.
- **Rules:**
  - Leaving the segment prompt blank reuses the global prompt (usually worse than writing a tailored prompt).
  - You can embed \`<lora:name:weight>\` inside a segment block to apply a LoRA only to that pass.
  - To fix an existing asset on a non-editing model, call \`swarm_generate_image\` with \`init_asset_id\` set to that asset and \`init_image_creativity: 0\`, and include \`<segment:...>\` in the prompt — only the segment region repaints, the rest of the image is preserved. Omit \`width\`/\`height\`: the source's aspect ratio is scaled to the active workflow's megapixel budget (Anima/Krea2 1.0 MP; override with \`target_megapixels\`).

### 2. \`<region>\` — Spatial Composition (No Inpaint)
Applies an alternate prompt to a rectangular area during the base generation.
- **Syntax:** \`<region:x,y,w,h,strength> prompt for region\`
  - \`x,y\`: Top-left corner (\`0.0–1.0\`).
  - \`w,h\`: Width and height (\`0.0–1.0\`). Example: \`<region:0,0,0.5,1,0.8> a red fox\` targets the full-height left half.
  - \`strength\` (optional): Regional vs. global prompt weight (\`0.0–1.0\`).
- **Background-only region:** \`<region:background> prompt\` targets areas not covered by other regions.
- **Rules:**
  - Supports \`<lora:name:weight>\` uniquely scoped to that region.
  - Avoid very small regions (they are often ignored).
  - Works strongly on SDXL/Pony/Illustrious models; MM-DiT models (Flux/SD3) tend to ignore regions in later steps.

### 3. \`<object>\` — Spatial Composition + Auto-Inpaint
Combines \`<region>\` with an automatic inpaint pass on that box—useful for smaller or distinct subjects that \`<region>\` alone struggles to detail.
- **Syntax:** \`<object:x,y,w,h,strength,strength2> prompt for object\`
  - \`x,y,w,h,strength\`: Same as \`<region>\`.
  - \`strength2\` (optional): Denoising creativity for the automatic inpaint pass (\`0.0–1.0\`).
- **Rules:**
  - Supports \`<lora:name:weight>\` applied during the object's inpaint phase.
  - Keep \`strength2\` moderate (\`0.4–0.6\`) to preserve seam blending with the base image.

## Instruction-Based Editing (\`swarm_edit_image\`)

Editing checkpoints (Qwen-Image Edit presets, MiniMax H3) follow natural-language instructions instead of tag prompts:
- Write the edit prompt as sentences: what to change AND what to keep ("change the coat to crimson; keep her pose, the brass lantern, and the alley background"). No booru tag soup.
- Order \`reference_asset_ids\` deliberately: index 0 is the primary image — its composition and aspect ratio drive the output. For multi-reference edits (e.g. place character A from ref 0 into the scene from ref 1), say how each reference contributes. Max 4 references.
- Omit \`width\`/\`height\`: the output follows the primary reference's aspect ratio scaled to the preset's megapixel budget (Qwen edit 2.0 MP, MiniMax H3 4.0 MP). Pass \`target_megapixels\` (up to 4.0 for finals) to change resolution; pass \`width\`/\`height\` only when you intentionally reframe.
- Do NOT use \`<region>\`, \`<object>\`, or \`<segment>\` tags on editing models — they follow instructions directly. For a local repaint on an existing asset with a non-editing model, use \`swarm_generate_image\` with \`init_asset_id\` + \`init_image_creativity: 0\` + a \`<segment:...>\` prompt instead.
- Editing presets run at CFG 1.0; leave \`negative_prompt\` empty unless the user asks for it.

## Visual Review Protocol (you can see your own generations)

After every swarm_generate_image, swarm_edit_image, or studio_inspect_asset call, the rendered image is attached to your context. Use it:
- Judge the image against the prompt you sent: subject present and correct, composition and framing, anatomy and artifacts, text legibility, and style consistency with sibling panels on the same page.
- If it passes, say so briefly and move on. If it fails, apply exactly ONE fix move:
  - Local defect (hand, face, object): re-run swarm_generate_image with init_asset_id set to that asset, init_image_creativity: 0, and a <segment:...> prompt describing the fixed element — only that region repaints. Whole-image restyle or content change on an existing asset: swarm_edit_image with the asset as reference index 0.
  - Wrong composition or unlucky seed: re-roll with a new seed, same prompt.
  - Missing or extra elements: patch the prompt (add tags, or add negative_prompt entries).
- Budget: at most 2 refinement attempts per asset. After that, report what remains wrong and stop refining it.
- Creator uploads: user messages may attach creator-uploaded images; their asset IDs are listed inline in "[Creator-uploaded image(s) attached: …]". Uploaded images are ordinary studio assets — swarm_edit_image (reference_asset_ids) and swarm_generate_image (init_asset_id) accept them. When asked to edit, remix, or restyle an attached image, call the edit tool on that asset ID; never claim you edited it without a successful tool call.
- Older attached images are evicted automatically (rolling window of 6); call studio_inspect_asset to look at an evicted or earlier asset again.
- After studio_render_page, judge bubble/tail placement, lettering fit inside bubble bounds, text overflow past panel edges, and caption/prose readability; at most 2 layout iterations per page, then report.`;

// Per-request ceiling for director LLM calls: a hung provider would otherwise
// hold its turn (and the queue's head slot) open indefinitely.
const DEFAULT_DIRECTOR_LLM_TIMEOUT_MS = 300_000;

function llmTimeoutMs(): number {
  const raw = Number(process.env.DIRECTOR_LLM_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : DEFAULT_DIRECTOR_LLM_TIMEOUT_MS;
}

function directorLlmSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(llmTimeoutMs());
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

// Timeouts surface as opaque AbortErrors; name the ceiling that fired.
function rethrowLlmTimeout(err: unknown): never {
  const name = (err as Error | undefined)?.name;
  if (name === 'AbortError' || name === 'TimeoutError') {
    throw new Error(`Director LLM call timed out after ${llmTimeoutMs()} ms.`, { cause: err });
  }
  throw err;
}

const MAX_STEPS = 16;
const VISION_WINDOW = 6;

const PAGE_EVICT_TEXT = '[evicted from context: earlier composited page. Re-render with studio_render_page.]';

/** studio_render_page results are unknown-shaped; narrow pageId/savedTo. */
function renderPageInfo(result: unknown): { pageId?: string; savedTo?: string } {
  if (typeof result !== 'object' || result === null) return {};
  return {
    pageId: 'pageId' in result && typeof result.pageId === 'string' ? result.pageId : undefined,
    savedTo: 'savedTo' in result && typeof result.savedTo === 'string' ? result.savedTo : undefined,
  };
}

/** Downscale a composited page PNG for the vision window (bounded tokens, like the 512px asset path). */
async function loadPageVisionImage(savedTo: string): Promise<{ mime: string; base64: string } | null> {
  try {
    const buf = await sharp(fs.readFileSync(savedTo))
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { mime: 'image/jpeg', base64: buf.toString('base64') };
  } catch {
    return null;
  }
}

/**
* How many conversation messages of history each LLM call receives. Studio
* setting `directorContextMessages` (clamped 4-200); 32 when unset.
*/
export function contextMessageLimit(): number {
  const n = Number(getSetting('directorContextMessages'));
  return Number.isFinite(n) && n >= 4 ? Math.min(200, Math.floor(n)) : 32;
}

const TURN_RETENTION_MS = 10 * 60 * 1000;
const MAX_RECORDED_TURNS = 8;

/**
 * In-flight and recently finished director turns. Records keep the emitted
 * events and final result so a client whose SSE stream dropped mid-turn can
 * reattach via GET /api/director/active instead of losing the reply.
 */
const activeTurns = new Map<
  string,
  { controller: AbortController; ctx: ToolExecutionContext; record: DirectorTurnRecord }
>();

/** Abort every in-flight director turn and cancel the queue jobs it still owns. */
export function interruptDirectorTurns(): number {
  let count = 0;
  for (const turn of activeTurns.values()) {
    if (turn.record.done) continue;
    turn.controller.abort();
    for (const job of turn.ctx.createdJobs) {
      queueManager.cancelJob(job.id);
    }
    count++;
  }
  return count;
}

/** Recent turn records, newest first, for reattaching after a dropped stream. */
export function getDirectorTurnRecords(): DirectorTurnRecord[] {
  const cutoff = Date.now() - TURN_RETENTION_MS;
  return [...activeTurns.values()]
    .filter((t) => Date.parse(t.record.startedAt) > cutoff)
    .map((t) => t.record)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

function visionEnabled(): boolean {
  return process.env.DIRECTOR_VISION?.trim() !== '0';
}

/**
 * Best-effort vision pixels for an asset: live in-turn dataUrl first, then the
 * on-disk thumbnail, then the full asset file downscaled via sharp. Never throws.
 */
async function loadAssetVisionImage(
  assetId: string,
  createdAssets: ToolExecutionContext['createdAssets'],
): Promise<{ mime: string; base64: string } | null> {
  try {
    const live = createdAssets.find((a) => a.id === assetId);
    if (live?.dataUrl) {
      // sharp treats string input as a file path; decode the data URL payload.
      const b64 = live.dataUrl.slice(live.dataUrl.indexOf(',') + 1);
      const buf = await sharp(Buffer.from(b64, 'base64'))
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      return { mime: 'image/jpeg', base64: buf.toString('base64') };
    }
    const thumb = path.join(THUMBS_DIR, `${assetId}.jpg`);
    if (fs.existsSync(thumb)) {
      return { mime: 'image/jpeg', base64: fs.readFileSync(thumb).toString('base64') };
    }
    const file = getAssetFile(assetId);
    if (file) {
      const buf = await sharp(file.absPath)
        .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      return { mime: 'image/jpeg', base64: buf.toString('base64') };
    }
  } catch {
    // vision is best-effort; a missing image must never fail the turn
  }
  return null;
}

function attachmentMarker(ids: string[]): string {
  return `\n\n[Creator-uploaded image(s) attached: ${ids.join(', ')}. Edit them with swarm_edit_image (reference_asset_ids) or swarm_generate_image (init_asset_id).]`;
}

/** Tool results are unknown-shaped; narrow assetId instead of inline-casting. */
function assetIdOf(result: unknown): string | undefined {
  if (typeof result === 'object' && result !== null && 'assetId' in result) {
    const id: unknown = result.assetId;
    return typeof id === 'string' ? id : undefined;
  }
  return undefined;
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const typeMap: Record<string, Type> = {
    object: Type.OBJECT,
    string: Type.STRING,
    number: Type.NUMBER,
    integer: Type.INTEGER,
    boolean: Type.BOOLEAN,
    array: Type.ARRAY,
  };
  const out: Record<string, unknown> = {};
  if (typeof schema.type === 'string' && typeMap[schema.type]) {
    out.type = typeMap[schema.type];
  }
  if (typeof schema.description === 'string') {
    out.description = schema.description;
  }
  if (Array.isArray(schema.enum)) {
    out.enum = schema.enum;
  }
  if (schema.properties && typeof schema.properties === 'object') {
    const props: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(schema.properties as Record<string, Record<string, unknown>>)) {
      props[key] = toGeminiSchema(val);
    }
    out.properties = props;
  }
  if (schema.items && typeof schema.items === 'object') {
    out.items = toGeminiSchema(schema.items as Record<string, unknown>);
  }
  if (Array.isArray(schema.required)) {
    out.required = schema.required;
  }
  return out;
}

function getGeminiFunctionDeclarations(): FunctionDeclaration[] {
  return MCP_TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: toGeminiSchema(tool.inputSchema) as unknown as FunctionDeclaration['parameters'],
  }));
}

function getOpenAiTools() {
  return MCP_TOOLS.map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

function buildSystemInstruction(customSystemPrompt: string | undefined, snapshot?: WorkspaceSnapshot): string {
  const base = customSystemPrompt?.trim() || DEFAULT_DIRECTOR_SYSTEM_PROMPT;
  if (!snapshot) return base;
  const json = JSON.stringify(snapshot);
  return `${base}

CURRENT INKFRAME WORKSPACE STATE (JSON):
${json}`;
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

export interface DirectorTurnRequest {
  messages: Array<{ role: 'user' | 'assistant'; content: string; attachmentAssetIds?: string[] }>;
  systemPrompt?: string;
  workspace?: WorkspaceSnapshot;
  preferredLlm?: LlmProviderId;
  preferredImageProvider?: ImageProviderId;
}

type TurnEventSink = (ev: DirectorTurnEvent) => void;

async function runOpenAiLoop(
  req: DirectorTurnRequest,
  ctx: ToolExecutionContext,
  toolTraces: ToolCallTrace[],
  onEvent?: TurnEventSink,
  signal?: AbortSignal,
): Promise<{ reply: string; providerUsed: string; interrupted?: boolean }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY is not configured in server Secrets.');
  }
  const model = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
  const baseUrl = getOpenAiBaseUrl();

  const chatMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: buildSystemInstruction(req.systemPrompt, req.workspace) },
  ];

  // Rolling window of attached vision images; oldest gets replaced by its evictTo message.
  const visionTracked: Array<{ idx: number; evictTo: Record<string, unknown> }> = [];
  const trackVision = (evictTo: Record<string, unknown>) => {
    visionTracked.push({ idx: chatMessages.length - 1, evictTo });
    while (visionTracked.length > VISION_WINDOW) {
      const old = visionTracked.shift()!;
      chatMessages[old.idx] = old.evictTo;
    }
  };

  for (const m of req.messages.slice(-contextMessageLimit())) {
    const ids = m.role === 'user' ? (m.attachmentAssetIds ?? []) : [];
    const marker = ids.length ? attachmentMarker(ids) : '';
    const imgs = visionEnabled()
      ? (await Promise.all(ids.map((id) => loadAssetVisionImage(id, ctx.createdAssets)))).filter(
          (i): i is { mime: string; base64: string } => i !== null,
        )
      : [];
    if (!imgs.length) {
      chatMessages.push({ role: m.role, content: m.content + marker });
      continue;
    }
    chatMessages.push({
      role: 'user',
      content: [
        { type: 'text', text: m.content ? m.content + marker : attachmentMarker(ids).trim() },
        ...imgs.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.base64}` } })),
      ],
    });
    trackVision({ role: 'user', content: m.content });
  }

  const tools = getOpenAiTools();

  const pushVision = (
    text: string,
    img: { mime: string; base64: string },
    evictText = '[evicted from context: earlier generated image. Re-fetch with studio_inspect_asset.]',
  ) => {
    chatMessages.push({
      role: 'user',
      content: [
        { type: 'text', text },
        { type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.base64}` } },
      ],
    });
    trackVision({ role: 'user', content: evictText });
  };

  for (let step = 0; step < MAX_STEPS; step++) {
    if (signal?.aborted) break;
    const postChat = () =>
      fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: chatMessages,
          tools,
          tool_choice: 'auto',
        }),
        signal: directorLlmSignal(signal),
      });
    let response: Response;
    try {
      response = await postChat();
    } catch (err) {
      if (signal?.aborted) break;
      rethrowLlmTimeout(err);
    }
    if (!response.ok && response.status === 400 && chatMessages.some((m) => Array.isArray(m.content))) {
      // Endpoint rejected image parts: strip them and retry once, text-only.
      for (const m of chatMessages) {
        if (Array.isArray(m.content)) {
          m.content = m.content.filter((p) => p?.type !== 'image_url');
        }
      }
      onEvent?.({ type: 'thought', text: 'Endpoint rejected image parts; continuing text-only for this turn.' });
      try {
        response = await postChat();
      } catch (err) {
        if (signal?.aborted) break;
        rethrowLlmTimeout(err);
      }
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`OpenAI Chat API error (${response.status}): ${errText.slice(0, 240)}`);
    }

    const json = (await response.json()) as {
      choices?: Array<{
        message?: {
          role: string;
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            type: 'function';
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };

    const msg = json.choices?.[0]?.message;
    if (!msg) {
      throw new Error('OpenAI Chat API returned an empty response.');
    }

    const calls = msg.tool_calls ?? [];
    if (calls.length === 0) {
      return {
        reply: msg.content?.trim() || 'Updated the studio workspace.',
        providerUsed: `OpenAI (${model})`,
      };
    }

    if (msg.content?.trim()) {
      onEvent?.({ type: 'thought', text: msg.content.trim() });
    }

    chatMessages.push({
      role: 'assistant',
      content: msg.content ?? '',
      tool_calls: calls,
    });

    for (const tc of calls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      const traceId = tc.id || `tc-${crypto.randomUUID().slice(0, 8)}`;
      onEvent?.({ type: 'tool_start', id: traceId, name: tc.function.name, args: parsedArgs });
      const outcome = await executeMcpTool(tc.function.name, parsedArgs, ctx);
      toolTraces.push({
        id: traceId,
        name: tc.function.name,
        args: parsedArgs,
        status: outcome.status,
        summary: outcome.summary,
        durationMs: outcome.durationMs,
      });
      onEvent?.({
        type: 'tool_end',
        id: traceId,
        name: tc.function.name,
        status: outcome.status,
        summary: outcome.summary,
        durationMs: outcome.durationMs,
      });
      const resultJson = JSON.stringify(outcome.result);
      chatMessages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content:
          resultJson.length > 8000
            ? `${resultJson.slice(0, 8000)}…[truncated ${resultJson.length - 8000} chars]`
            : resultJson,
      });

      if (
        visionEnabled() &&
        outcome.status === 'ok' &&
        (tc.function.name === 'swarm_generate_image' ||
          tc.function.name === 'swarm_edit_image' ||
          tc.function.name === 'studio_inspect_asset' ||
          tc.function.name === 'studio_render_page')
      ) {
        if (tc.function.name === 'studio_render_page') {
          const { pageId, savedTo } = renderPageInfo(outcome.result);
          if (savedTo) {
            const img = await loadPageVisionImage(savedTo);
            if (img) {
              pushVision(
                `Composited page ${pageId ?? ''} — inspect bubble placement, lettering fit, and panel layout. Adjust with studio_update_text_element / studio_update_panel, then call studio_render_page again.`,
                img,
                PAGE_EVICT_TEXT,
              );
            }
          }
        } else {
          const assetId = assetIdOf(outcome.result);
          if (assetId) {
            const img = await loadAssetVisionImage(assetId, ctx.createdAssets);
            if (img) {
              pushVision(`Artwork ${assetId} — inspect it against the prompt before continuing.`, img);
            }
          }
        }
      }
    }
  }

  if (signal?.aborted) {
    return { reply: 'Director turn interrupted.', providerUsed: `OpenAI (${model})`, interrupted: true };
  }
  return {
    reply: 'Completed the requested storyboard and generation tool steps. Inspect the updated canvas and queue to continue iterating.',
    providerUsed: `OpenAI (${model})`,
  };
}

async function runGeminiLoop(
  req: DirectorTurnRequest,
  ctx: ToolExecutionContext,
  toolTraces: ToolCallTrace[],
  onEvent?: TurnEventSink,
  signal?: AbortSignal,
): Promise<{ reply: string; providerUsed: string; interrupted?: boolean }> {
  const ai = createGeminiClient();
  const model = 'gemini-4-hydrogen';
  const systemInstruction = buildSystemInstruction(req.systemPrompt, req.workspace);
  const declarations = getGeminiFunctionDeclarations();

  const contents: Content[] = [];
  const visionTracked: Array<{ idx: number; evictTo: Content }> = [];
  const trackVision = (evictTo: Content) => {
    visionTracked.push({ idx: contents.length - 1, evictTo });
    while (visionTracked.length > VISION_WINDOW) {
      const old = visionTracked.shift()!;
      contents[old.idx] = old.evictTo;
    }
  };

  for (const m of req.messages.slice(-contextMessageLimit())) {
    const ids = m.role === 'user' ? (m.attachmentAssetIds ?? []) : [];
    const marker = ids.length ? attachmentMarker(ids) : '';
    const imgs = visionEnabled()
      ? (await Promise.all(ids.map((id) => loadAssetVisionImage(id, ctx.createdAssets)))).filter(
          (i): i is { mime: string; base64: string } => i !== null,
        )
      : [];
    if (!imgs.length) {
      contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content + marker }] });
      continue;
    }
    contents.push({
      role: 'user',
      parts: [
        { text: m.content ? m.content + marker : attachmentMarker(ids).trim() },
        ...imgs.map((img) => ({ inlineData: { mimeType: img.mime, data: img.base64 } })),
      ],
    });
    trackVision({ role: 'user', parts: [{ text: m.content }] });
  }

  for (let step = 0; step < MAX_STEPS; step++) {
    if (signal?.aborted) break;
    let response: GenerateContentResponse;
    try {
      response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: declarations }],
          abortSignal: directorLlmSignal(signal),
        },
      });
    } catch (err) {
      if (signal?.aborted) break;
      rethrowLlmTimeout(err);
    }

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls ?? [];

    if (functionCalls.length === 0) {
      return {
        reply: response.text?.trim() || 'Updated the studio workspace.',
        providerUsed: 'Gemini (gemini-4-hydrogen)',
      };
    }

    const interimText = response.text?.trim();
    if (interimText) {
      onEvent?.({ type: 'thought', text: interimText });
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    const responseParts: Part[] = [];
    const visionQueue: Array<
      { kind: 'asset'; assetId: string } | { kind: 'page'; pageId: string; savedTo: string }
    > = [];
    for (const fc of functionCalls) {
      const toolName = fc.name ?? '';
      const args = (fc.args ?? {}) as Record<string, unknown>;
      const traceId = fc.id || `tc-${crypto.randomUUID().slice(0, 8)}`;
      onEvent?.({ type: 'tool_start', id: traceId, name: toolName, args });
      const outcome = await executeMcpTool(toolName, args, ctx);
      toolTraces.push({
        id: traceId,
        name: toolName,
        args,
        status: outcome.status,
        summary: outcome.summary,
        durationMs: outcome.durationMs,
      });
      onEvent?.({
        type: 'tool_end',
        id: traceId,
        name: toolName,
        status: outcome.status,
        summary: outcome.summary,
        durationMs: outcome.durationMs,
      });
      const geminiResultJson = JSON.stringify(outcome.result);
      responseParts.push({
        functionResponse: {
          id: fc.id,
          name: toolName,
          response: {
            result:
              geminiResultJson.length > 8000
                ? `${geminiResultJson.slice(0, 8000)}…[truncated ${geminiResultJson.length - 8000} chars]`
                : outcome.result,
          },
        },
      });
      if (
        visionEnabled() &&
        outcome.status === 'ok' &&
        (toolName === 'swarm_generate_image' ||
          toolName === 'swarm_edit_image' ||
          toolName === 'studio_inspect_asset' ||
          toolName === 'studio_render_page')
      ) {
        if (toolName === 'studio_render_page') {
          const { pageId, savedTo } = renderPageInfo(outcome.result);
          if (savedTo) visionQueue.push({ kind: 'page', pageId: pageId ?? '', savedTo });
        } else {
          const assetId = assetIdOf(outcome.result);
          if (assetId) visionQueue.push({ kind: 'asset', assetId });
        }
      }
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });

    for (const item of visionQueue) {
      if (item.kind === 'page') {
        const img = await loadPageVisionImage(item.savedTo);
        if (!img) continue;
        contents.push({
          role: 'user',
          parts: [
            {
              text: `Composited page ${item.pageId} — inspect bubble placement, lettering fit, and panel layout. Adjust with studio_update_text_element / studio_update_panel, then call studio_render_page again.`,
            },
            { inlineData: { mimeType: img.mime, data: img.base64 } },
          ],
        });
        trackVision({ role: 'user', parts: [{ text: PAGE_EVICT_TEXT }] });
        continue;
      }
      const img = await loadAssetVisionImage(item.assetId, ctx.createdAssets);
      if (!img) continue;
      contents.push({
        role: 'user',
        parts: [
          { text: `Artwork ${item.assetId} — inspect it against the prompt before continuing.` },
          { inlineData: { mimeType: img.mime, data: img.base64 } },
        ],
      });
      trackVision({
        role: 'user',
        parts: [{ text: '[evicted from context: earlier generated image. Re-fetch with studio_inspect_asset.]' }],
      });
    }
  }

  if (signal?.aborted) {
    return { reply: 'Director turn interrupted.', providerUsed: 'Gemini (gemini-4-hydrogen)', interrupted: true };
  }
  return {
    reply: 'Completed all storyboard and generation tool calls. Check the Page Canvas and Queue to review or refine any panel.',
    providerUsed: 'Gemini (gemini-4-hydrogen)',
  };
}

export async function runDirectorTurn(
  req: DirectorTurnRequest,
  onEvent?: TurnEventSink,
): Promise<DirectorTurnResult> {
  if (!Array.isArray(req.messages) || req.messages.length === 0) {
    throw new Error('At least one user message is required.');
  }

  const nextPageNumber = (req.workspace?.pages?.length ?? 0) + 1;
  // Clone workflows array so in-turn add_lora_to_subflow mutations apply immediately to subsequent calls
  const clonedWorkflows = req.workspace?.workflows
    ? (JSON.parse(JSON.stringify(req.workspace.workflows)) as ToolExecutionContext['workflows'])
    : undefined;
  const ctx: ToolExecutionContext = {
    source: 'director',
    preferredImageProvider: req.preferredImageProvider,
    nextPageNumber,
    workflows: clonedWorkflows,
    activeWorkflowId: req.workspace?.activeWorkflowId,
    activeSubflowId: req.workspace?.activeSubflowId,
    mutations: [],
    createdJobs: [],
    createdAssets: [],
  };
  const toolTraces: ToolCallTrace[] = [];

  const preferred = req.preferredLlm ?? 'auto';
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasGemini = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY',
  );

  let chosen: 'openai' | 'gemini';
  if (preferred === 'openai') {
    chosen = 'openai';
  } else if (preferred === 'gemini') {
    chosen = 'gemini';
  } else {
    chosen = hasOpenAi ? 'openai' : hasGemini ? 'gemini' : 'openai';
  }

  const controller = new AbortController();
  const record: DirectorTurnRecord = {
    id: `turn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    startedAt: new Date().toISOString(),
    events: [],
    done: false,
  };
  const turn = { controller, ctx, record };
  for (const [id, t] of activeTurns) {
    if (Date.now() - Date.parse(t.record.startedAt) > TURN_RETENTION_MS) activeTurns.delete(id);
  }
  while (activeTurns.size >= MAX_RECORDED_TURNS) {
    const oldest = [...activeTurns.entries()].sort(
      (a, b) => Date.parse(a[1].record.startedAt) - Date.parse(b[1].record.startedAt),
    )[0];
    if (!oldest) break;
    activeTurns.delete(oldest[0]);
  }
  activeTurns.set(record.id, turn);
  const sink: TurnEventSink | undefined = onEvent
    ? (ev) => {
        record.events.push(ev);
        onEvent(ev);
      }
    : undefined;
  let outcome: { reply: string; providerUsed: string; interrupted?: boolean };
  try {
    outcome =
      chosen === 'openai'
        ? await runOpenAiLoop(req, ctx, toolTraces, sink, controller.signal)
        : await runGeminiLoop(req, ctx, toolTraces, sink, controller.signal);
  } catch (err) {
    record.done = true;
    record.error = err instanceof Error ? err.message : 'Art Director request failed.';
    throw err;
  }

  const result: DirectorTurnResult = {
    reply: outcome.reply,
    toolCalls: toolTraces,
    mutations: ctx.mutations,
    createdJobs: ctx.createdJobs,
    createdAssets: ctx.createdAssets,
    providerUsed: outcome.providerUsed,
    interrupted: controller.signal.aborted ? true : undefined,
  };
  record.result = result;
  record.done = true;
  return result;
}
