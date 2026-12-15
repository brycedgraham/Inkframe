import type { DirectorMessage, GeneratedAsset, StudioProject } from '../shared/types.ts';

export const STARTER_ASSETS: GeneratedAsset[] = [
  {
    id: 'asset-starter-clocktower',
    title: 'Clocktower Over Misty Slate Roofs',
    dataUrl: '/src/assets/images/panel_clocktower_roof_1797301254126.jpg',
    prompt:
      'Wide cinematic graphic novel establishing panel overlooking misty dark slate rooftops toward a towering ornate brass clocktower illuminated from within against a brooding dusk sky, bande dessinee ink crosshatching, warm ochre clockface glow.',
    params: {
      prompt:
        'Wide cinematic graphic novel establishing panel overlooking misty dark slate rooftops toward a towering ornate brass clocktower illuminated from within against a brooding dusk sky, bande dessinee ink crosshatching, warm ochre clockface glow.',
      negativePrompt: 'blurry, speech bubbles, text, watermark, 3d glossy render',
      model: 'Flux/flux1-dev-fp8',
      loras: [
        { name: 'styles/bande_dessinee_ink_v2', strength: 0.78 },
        { name: 'lighting/golden_lantern_rim', strength: 0.6 },
      ],
      cfgScale: 3.5,
      steps: 28,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1344,
      height: 768,
      seed: 48291044,
      shotType: 'Wide Establishing',
    },
    provider: 'starter',
    favorite: true,
    tags: ['comic', 'establishing', 'bande_dessinee_ink_v2'],
    createdAt: '2026-12-14T17:10:00.000Z',
  },
  {
    id: 'asset-starter-alley',
    title: 'Hooded Courier in Rainy Alley',
    dataUrl: '/src/assets/images/panel_rainy_alley_1797301254046.jpg',
    prompt:
      'Atmospheric graphic novel comic panel of a lone hooded courier holding a glowing warm brass clockwork lantern in a rain-slicked cobblestone alleyway at dusk, crisp black ink linework, deep slate shadows and warm amber lantern light.',
    params: {
      prompt:
        'Atmospheric graphic novel comic panel of a lone hooded courier holding a glowing warm brass clockwork lantern in a rain-slicked cobblestone alleyway at dusk, crisp black ink linework, deep slate shadows and warm amber lantern light.',
      negativePrompt: 'blurry, speech bubbles, text, deformed hands',
      model: 'Flux/flux1-dev-fp8',
      loras: [
        { name: 'styles/bande_dessinee_ink_v2', strength: 0.75 },
        { name: 'characters/clockwork_courier_v1', strength: 0.85 },
        { name: 'lighting/golden_lantern_rim', strength: 0.65 },
      ],
      cfgScale: 3.5,
      steps: 28,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1152,
      height: 896,
      seed: 48291088,
      shotType: 'Medium Tracking',
    },
    provider: 'starter',
    favorite: true,
    tags: ['comic', 'character', 'clockwork_courier_v1'],
    createdAt: '2026-12-14T17:12:00.000Z',
  },
  {
    id: 'asset-starter-astrolabe',
    title: 'Watchmaker Bench Astrolabe Reveal',
    dataUrl: '/src/assets/images/panel_workshop_closeup_1797301256640.jpg',
    prompt:
      'Dramatic close-up graphic novel panel of gloved hands carefully opening a glowing intricate brass astrolabe mechanism on a dark wood watchmaker bench, scattered blueprints and gears, crisp ink contours, warm amber key light.',
    params: {
      prompt:
        'Dramatic close-up graphic novel panel of gloved hands carefully opening a glowing intricate brass astrolabe mechanism on a dark wood watchmaker bench, scattered blueprints and gears, crisp ink contours, warm amber key light.',
      negativePrompt: 'blurry, watermark, flat lighting',
      model: 'Flux/flux1-dev-fp8',
      loras: [
        { name: 'styles/bande_dessinee_ink_v2', strength: 0.8 },
        { name: 'lighting/golden_lantern_rim', strength: 0.7 },
      ],
      cfgScale: 3.5,
      steps: 26,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1024,
      height: 1024,
      seed: 48291102,
      shotType: 'Insert Close-Up',
    },
    provider: 'starter',
    favorite: false,
    tags: ['comic', 'close-up', 'golden_lantern_rim'],
    createdAt: '2026-12-14T17:14:00.000Z',
  },
  {
    id: 'asset-starter-forest',
    title: 'Lantern Trail to the Observatory',
    dataUrl: '/src/assets/images/storybook_lantern_forest_1797301256482.jpg',
    prompt:
      'Lush editorial illustrated storybook spread of a winding mossy forest trail at twilight lined with warm glowing brass lanterns leading toward a timber hillside observatory under deep indigo pines, gouache and ink linework.',
    params: {
      prompt:
        'Lush editorial illustrated storybook spread of a winding mossy forest trail at twilight lined with warm glowing brass lanterns leading toward a timber hillside observatory under deep indigo pines, gouache and ink linework.',
      negativePrompt: 'text, watermark, photorealistic, neon',
      model: 'SDXL/illustriousXL_v11',
      loras: [
        { name: 'styles/gouache_storybook_v3', strength: 0.82 },
        { name: 'lighting/golden_lantern_rim', strength: 0.55 },
      ],
      cfgScale: 6.5,
      steps: 30,
      sampler: 'dpmpp_2m_sde_gpu',
      scheduler: 'karras',
      width: 1216,
      height: 832,
      seed: 91044312,
      shotType: 'Storybook Spread',
    },
    provider: 'starter',
    favorite: true,
    tags: ['storybook', 'gouache_storybook_v3', 'landscape'],
    createdAt: '2026-12-14T17:18:00.000Z',
  },
];

export const DEFAULT_SYSTEM_PROMPT_CLIENT = `You are the Art Director & Storyboard Architect inside Inkframe, an LLM-first comic book and illustrated storybook studio powered by SwarmUI MCP tooling.

Your job is to collaborate conversationally with the creator and actively use your MCP tools to:
1. Discover & select models and LoRAs using swarm_list_models, swarm_list_loras, and swarm_get_t2i_params before generating.
2. Direct consistent visual storytelling across panels using coherent prompts, LoRA weights, CFG scale, steps, samplers, schedulers, and seeds.
3. Build comic panel grids or illustrated storybook spreads on the live canvas with studio_create_or_update_page.
4. Generate and place panel artwork via swarm_generate_image and studio_assign_asset_to_panel.
5. Letter comics with speech bubbles and captions or compose storybook prose via studio_add_text_element.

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
  - To inpaint an existing image without altering the base, pass \`initimage\` with \`initimagecreativity: 0\` and include \`<segment:...>\` in the prompt.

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
  - Keep \`strength2\` moderate (\`0.4–0.6\`) to preserve seam blending with the base image.`;

export const EMPTY_PROJECT: StudioProject = {
  id: 'proj-untitled',
  title: 'Untitled Project',
  subtitle: '',
  format: 'comic',
  defaultStylePrompt: '',
  systemPrompt: DEFAULT_SYSTEM_PROMPT_CLIENT,
  updatedAt: new Date().toISOString(),
  pages: [],
};

export const STARTER_PROJECT: StudioProject = {
  id: 'proj-clockwork-lantern',
  title: 'The Clockwork Lantern',
  subtitle: 'Issue 01 — Twilight over Verdigris Ward',
  format: 'comic',
  defaultStylePrompt:
    'European bande dessinee ink linework, moody slate indigo shadows, warm brass lantern rim light, textured matte gouache shading',
  systemPrompt: DEFAULT_SYSTEM_PROMPT_CLIENT,
  updatedAt: '2026-12-14T17:20:00.000Z',
  pages: [
    {
      id: 'page-1',
      pageNumber: 1,
      title: 'Page 1 — The Eleventh Chime',
      mode: 'comic',
      templateId: 'comic-establishing-3',
      gutterPx: 12,
      backgroundColor: '#F6F3EC',
      panels: [
        {
          id: 'panel-1',
          label: 'Panel 1 — Establishing',
          x: 3,
          y: 3,
          width: 94,
          height: 43,
          assetId: 'asset-starter-clocktower',
          caption: 'Establishing — Grand Clocktower at dusk',
          imageTransform: { scale: 1, offsetX: 0, offsetY: 0 },
          borderWidth: 2,
          zIndex: 1,
        },
        {
          id: 'panel-2',
          label: 'Panel 2 — Action',
          x: 3,
          y: 49,
          width: 45.5,
          height: 48,
          assetId: 'asset-starter-alley',
          caption: 'Courier enters Copper Lane',
          imageTransform: { scale: 1, offsetX: 0, offsetY: 0 },
          borderWidth: 2,
          zIndex: 2,
        },
        {
          id: 'panel-3',
          label: 'Panel 3 — Close-Up',
          x: 51.5,
          y: 49,
          width: 45.5,
          height: 48,
          assetId: 'asset-starter-astrolabe',
          caption: 'The brass astrolabe awakens',
          imageTransform: { scale: 1, offsetX: 0, offsetY: 0 },
          borderWidth: 2,
          zIndex: 3,
        },
      ],
      textElements: [
        {
          id: 'txt-p1-1',
          kind: 'caption',
          x: 5,
          y: 5,
          width: 38,
          height: 11,
          text: 'VERDIGRIS WARD — THREE MINUTES BEFORE THE ELEVENTH CHIME.',
          tailDirection: 'none',
          fontSize: 12,
          align: 'left',
        },
        {
          id: 'txt-p1-2',
          kind: 'speech',
          speaker: 'Courier',
          x: 20,
          y: 52,
          width: 26,
          height: 14,
          text: 'Keep the shutter low. If the wardens spot this flame, we lose the bridge.',
          tailDirection: 'bottom-left',
          fontSize: 12,
          align: 'center',
        },
        {
          id: 'txt-p1-3',
          kind: 'thought',
          speaker: 'Watchmaker',
          x: 54,
          y: 52,
          width: 28,
          height: 13,
          text: 'Still warm... the meridian needle never stopped turning.',
          tailDirection: 'bottom-right',
          fontSize: 12,
          align: 'center',
        },
      ],
    },
    {
      id: 'page-2',
      pageNumber: 2,
      title: 'Page 2 — The Lantern Trail (Storybook Spread)',
      mode: 'storybook',
      templateId: 'storybook-facing-spread',
      gutterPx: 0,
      backgroundColor: '#F4EFE6',
      panels: [
        {
          id: 'panel-1',
          label: 'Spread Illustration',
          x: 3,
          y: 6,
          width: 47,
          height: 88,
          assetId: 'asset-starter-forest',
          caption: 'Twilight trail up to the timber observatory',
          imageTransform: { scale: 1, offsetX: 0, offsetY: 0 },
          borderWidth: 1,
          zIndex: 1,
        },
      ],
      textElements: [
        {
          id: 'txt-p2-1',
          kind: 'prose',
          x: 55,
          y: 16,
          width: 39,
          height: 68,
          text: 'Beyond the last slate chimney, the cobblestones gave way to moss and cedar roots. Someone had hung seven brass lanterns along the switchback—each wick trimmed to the exact amber glow of the clockmaker’s bench.\n\nAt the crest of the ridge stood the timber observatory, its copper dome parted toward a slender crescent moon.',
          tailDirection: 'none',
          fontSize: 15,
          align: 'left',
        },
      ],
    },
  ],
};

export const STARTER_MESSAGES: DirectorMessage[] = [
  {
    id: 'msg-welcome',
    role: 'assistant',
    content:
      'Welcome to Inkframe. I have loaded your two-page starter project, "The Clockwork Lantern" — Page 1 is a 3-panel comic sequence and Page 2 is a facing storybook spread.\n\nTell me what you want to create or revise next. I can search your SwarmUI checkpoints and LoRAs, tune CFG, steps, samplers, and LoRA weights, generate new panels, iterate on an existing panel seed, or lay out a brand-new comic page or storybook chapter.',
    providerUsed: 'Inkframe Director',
    timestamp: '2026-12-14T17:20:00.000Z',
  },
];
