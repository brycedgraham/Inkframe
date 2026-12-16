/**
 * Offline (no GPU) verification of instruction-based editing and init-image
 * support: mocks the HTTP layer SwarmUI uses and seeds a temporary studio
 * library so asset resolution, payload shaping, and queue validation are all
 * exercised without touching a live backend.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { GenerationParams } from '../shared/types.ts';
// Type-only: erased at runtime, so it does not trigger the module load we defer below.
import type { ToolExecutionContext } from './mcpServer.ts';

// studioStore derives DATA_DIR from process.cwd() at import time; these dynamic
// imports are load-boundary tests: static import would bake the repo's real ./data.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'inkframe-edit-test-')));
process.env.SWARMUI_BASE_URL = 'http://127.0.0.1:8888';
delete process.env.SWARMUI_API_KEY;
delete process.env.SWARMUI_EDIT_MODEL;

const store = await import('./studioStore.ts');
const { swarmuiClient, scaleToMegapixels } = await import('./swarmuiClient.ts');
const { queueManager, sanitizeGenerationParams } = await import('./queueManager.ts');
const { executeMcpTool } = await import('./mcpServer.ts');

// ---- mocked SwarmUI HTTP layer ------------------------------------------------

interface CapturedCall {
  route: string;
  body: Record<string, unknown>;
}
let calls: CapturedCall[] = [];
let t2iParamIds: string[] = ['sampler', 'scheduler', 'steps', 'cfgscale', 'smartimagepromptresizing'];
let liveSdModels: Array<{ name: string; title: string; architecture: string }> = [];

const OK_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

globalThis.fetch = (async (url: string | URL | RequestInfo, init?: RequestInit) => {
  const u = String(url);
  const route = new URL(u).pathname.replace(/^\/API\//, '');
  const body = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
  calls.push({ route, body });
  switch (route) {
    case 'GetNewSession':
      return jsonResponse({ session_id: 'mock-session', version: 'mock' });
    case 'ListT2IParams':
      return jsonResponse({ list: t2iParamIds.map((id) => ({ id })) });
    case 'ListModels':
      return jsonResponse({
        files: body.subtype === 'LoRA' ? [] : liveSdModels,
      });
    case 'GenerateText2Image':
      return jsonResponse({ images: [`data:image/png;base64,${OK_PNG_B64}`] });
    default:
      throw new Error(`unexpected fetch to ${u}`);
  }
}) as typeof fetch;

function lastGenCall(): CapturedCall {
  const call = [...calls].reverse().find((c) => c.route === 'GenerateText2Image');
  assert.ok(call, 'expected a GenerateText2Image call');
  return call;
}

// ---- helpers ------------------------------------------------------------------

function baseParams(overrides: Partial<GenerationParams>): GenerationParams {
  return {
    prompt: 'test prompt',
    negativePrompt: '',
    model: 'Qwen/Qwen-Image-Edit-2511.safetensors',
    loras: [],
    cfgScale: 1.0,
    steps: 20,
    sampler: 'euler',
    scheduler: 'simple',
    seed: -1,
    ...overrides,
  };
}

async function seedAsset(id: string, width: number, height: number, format: 'png' | 'jpeg'): Promise<string> {
  const buf = await sharp({
    create: { width, height, channels: 3, background: { r: 120, g: 80, b: 40 } },
  })[format]().toBuffer();
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  store.saveAssets([
    {
      id,
      title: `seed ${id}`,
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      prompt: 'seed',
      params: baseParams({ width, height }),
      provider: 'starter',
      favorite: false,
      tags: [],
      createdAt: new Date().toISOString(),
    },
  ]);
  const file = store.getAssetFile(id);
  assert.ok(file, `seed asset ${id} should resolve via getAssetFile`);
  return `data:${mime};base64,${fs.readFileSync(file.absPath).toString('base64')}`;
}

function newCtx(): ToolExecutionContext {
  return { source: 'explorer', mutations: [], createdJobs: [], createdAssets: [] };
}

test.beforeEach(() => {
  calls = [];
  t2iParamIds = ['sampler', 'scheduler', 'steps', 'cfgscale', 'smartimagepromptresizing'];
  liveSdModels = [];
});

// ---- megapixel scaler -----------------------------------------------------------

await test('scaleToMegapixels hits 1/2/4 MP budgets for 16:9 and 1:1 sources with sides divisible by 32', () => {
  const cases: Array<{ src: [number, number]; mp: number; expected: [number, number] }> = [
    { src: [1920, 1080], mp: 1.0, expected: [1344, 736] },
    { src: [1920, 1080], mp: 2.0, expected: [1888, 1056] },
    { src: [1920, 1080], mp: 4.0, expected: [2656, 1504] },
    { src: [1024, 1024], mp: 1.0, expected: [992, 992] },
    { src: [1024, 1024], mp: 2.0, expected: [1408, 1408] },
    { src: [1024, 1024], mp: 4.0, expected: [2016, 2016] },
  ];
  for (const { src: [w, h], mp, expected } of cases) {
    const scaled = scaleToMegapixels(w, h, mp);
    assert.deepEqual(scaled, { width: expected[0], height: expected[1] }, `${w}x${h} @ ${mp} MP`);
    assert.equal(scaled.width % 32, 0);
    assert.equal(scaled.height % 32, 0);
    const areaMp = (scaled.width * scaled.height) / 1_000_000;
    assert.ok(Math.abs(areaMp - mp) / mp < 0.03, `${w}x${h} @ ${mp} MP → ${scaled.width}x${scaled.height} = ${areaMp.toFixed(3)} MP`);
    const aspectDelta = Math.abs(scaled.width / scaled.height - w / h) / (w / h);
    assert.ok(aspectDelta < 0.03, `${w}x${h} @ ${mp} MP aspect drift ${(aspectDelta * 100).toFixed(2)}%`);
  }

  // Longest-side cap: an 8:1 source at 4 MP lands exactly on the 4096 cap.
  assert.deepEqual(scaleToMegapixels(8000, 1000, 4.0, 32, 4096), { width: 4096, height: 512 });

  // No positive target preserves the source area (legacy inherit-exact-size rounding).
  assert.deepEqual(scaleToMegapixels(1000, 750), { width: 992, height: 736 });
});

// ---- swarmuiClient payload shaping --------------------------------------------

await test('edit payload: ordered promptimages data URIs, size derived from reference #1, negative omitted at CFG 1.0', async () => {
  const uriA = await seedAsset('asset-ref-a', 1000, 750, 'png');
  const uriB = await seedAsset('asset-ref-b', 640, 640, 'jpeg');

  const result = await swarmuiClient.generateText2Image(
    baseParams({
      prompt: 'change the coat to crimson; keep pose and background',
      mode: 'edit',
      referenceAssetIds: ['asset-ref-a', 'asset-ref-b'],
    }),
  );
  assert.ok(result.dataUrl.startsWith('data:image/png;base64,'));

  const body = lastGenCall().body;
  const promptImages = body.promptimages;
  assert.ok(Array.isArray(promptImages), 'promptimages must be an ordered array of data URIs');
  assert.deepEqual(promptImages, [uriA, uriB]);
  assert.ok(String(promptImages[1]).startsWith('data:image/jpeg;base64,'), 'mime from stored asset');
  assert.equal(body.width, 992, '1000 → nearest multiple of 32');
  assert.equal(body.height, 736, '750 → nearest multiple of 32');
  assert.ok(!('negativeprompt' in body), 'negativeprompt omitted at CFG ≤ 1.0 with no negative prompt');
  assert.equal(body.smartimagepromptresizing, true, 'smart resize param forwarded when backend advertises it');

  // Backend without the smart-resize param: key must be absent.
  calls = [];
  t2iParamIds = ['sampler', 'scheduler', 'steps', 'cfgscale'];
  await swarmuiClient.generateText2Image(
    baseParams({ mode: 'edit', referenceAssetIds: ['asset-ref-a'] }),
  );
  assert.ok(!('smartimagepromptresizing' in lastGenCall().body));

  // CFG > 1.0 keeps the (empty) negative prompt for compatibility with classic models.
  calls = [];
  await swarmuiClient.generateText2Image(baseParams({ cfgScale: 4.0 }));
  assert.equal(lastGenCall().body.negativeprompt, '');

  // Megapixel budget overrides raw rounding on a 1000×750 (4:3) reference.
  calls = [];
  await swarmuiClient.generateText2Image(
    baseParams({ mode: 'edit', referenceAssetIds: ['asset-ref-a'], targetMegapixels: 1.0 }),
  );
  let sizedBody = lastGenCall().body;
  assert.equal(sizedBody.width, 1152, 'explicit 1.0 MP target on the 4:3 source');
  assert.equal(sizedBody.height, 864);

  calls = [];
  await swarmuiClient.generateText2Image(
    baseParams({ mode: 'edit', referenceAssetIds: ['asset-ref-a'], defaultMegapixels: 2.0 }),
  );
  sizedBody = lastGenCall().body;
  assert.equal(sizedBody.width, 1632, 'preset default megapixels apply when no explicit target');
  assert.equal(sizedBody.height, 1216);

  calls = [];
  await swarmuiClient.generateText2Image(
    baseParams({ mode: 'edit', referenceAssetIds: ['asset-ref-a'], targetMegapixels: 0.5, width: 1344, height: 768 }),
  );
  sizedBody = lastGenCall().body;
  assert.equal(sizedBody.width, 1344, 'explicit width+height outrank the megapixel target');
  assert.equal(sizedBody.height, 768);
});

await test('initimage payload: creativity defaults to 0 with <segment>, 0.6 without, explicit wins; size inherited from init asset', async () => {
  const uri = await seedAsset('asset-init-src', 1000, 750, 'png');

  await swarmuiClient.generateText2Image(
    baseParams({ prompt: '<segment:face,0.5> a refined determined face', initAssetId: 'asset-init-src' }),
  );
  let body = lastGenCall().body;
  assert.equal(body.initimage, uri);
  assert.equal(body.initimagecreativity, 0, '<segment> prompts freeze the base image');
  assert.equal(body.width, 992);
  assert.equal(body.height, 736);

  await swarmuiClient.generateText2Image(baseParams({ prompt: 'soften the lighting overall', initAssetId: 'asset-init-src' }));
  body = lastGenCall().body;
  assert.equal(body.initimagecreativity, 0.6);

  await swarmuiClient.generateText2Image(
    baseParams({ prompt: '<segment:hands> fixed hands', initAssetId: 'asset-init-src', initImageCreativity: 0.35 }),
  );
  body = lastGenCall().body;
  assert.equal(body.initimagecreativity, 0.35, 'explicit creativity respected');

  await swarmuiClient.generateText2Image(
    baseParams({ prompt: '<segment:face> tidy features', initAssetId: 'asset-init-src', targetMegapixels: 1.0 }),
  );
  body = lastGenCall().body;
  assert.equal(body.width, 1152, 'init pass scales the source to the megapixel budget');
  assert.equal(body.height, 864);
});

// ---- queue validation -----------------------------------------------------------

await test('queue rejects unknown reference ids, >4 references, and unknown init assets before enqueuing', () => {
  const jobsBefore = queueManager.listJobs().length;

  assert.throws(
    () => queueManager.enqueue(baseParams({ mode: 'edit', referenceAssetIds: ['asset-ghost'] }), { triggeredBy: 'mcp' }),
    /Unknown reference asset id "asset-ghost"/,
  );
  assert.throws(
    () =>
      queueManager.enqueue(
        baseParams({
          mode: 'edit',
          referenceAssetIds: ['asset-ref-a', 'asset-ref-b', 'asset-ref-a', 'asset-ref-b', 'asset-ref-a'],
        }),
        { triggeredBy: 'mcp' },
      ),
    /at most 4 reference images/i,
  );
  assert.throws(
    () => queueManager.enqueue(baseParams({ initAssetId: 'asset-ghost' }), { triggeredBy: 'mcp' }),
    /Unknown init image asset id "asset-ghost"/,
  );
  assert.equal(queueManager.listJobs().length, jobsBefore, 'rejected requests must not enqueue jobs');

  const sanitized = sanitizeGenerationParams(
    baseParams({ mode: 'edit', referenceAssetIds: ['asset-ref-a'], width: undefined, height: undefined }),
  );
  assert.deepEqual(sanitized.referenceAssetIds, ['asset-ref-a'], 'reference ids preserved for persistence');
  assert.equal(sanitized.width, undefined, 'edit jobs keep omitted dimensions unset for source derivation');

  const gen = sanitizeGenerationParams(baseParams({}));
  assert.equal(gen.width, 1024, 'plain generation keeps the legacy default size');
  assert.equal(gen.height, 768);

  const mp = sanitizeGenerationParams(
    baseParams({ mode: 'edit', referenceAssetIds: ['asset-ref-a'], targetMegapixels: 2.5, defaultMegapixels: 2, maxDimension: 4096 }),
  );
  assert.equal(mp.targetMegapixels, 2.5, 'megapixel budget preserved in persisted params');
  assert.equal(mp.defaultMegapixels, 2);
  assert.equal(mp.maxDimension, 4096);
});

// ---- MCP tool end-to-end (mocked GPU) --------------------------------------------

await test('swarm_edit_image: editing-preset defaults, live catalog model match, edit tag, ordered refs, panel assign', async () => {
  const uriA = await seedAsset('asset-edit-a', 1000, 750, 'png');
  const uriB = await seedAsset('asset-edit-b', 640, 640, 'jpeg');
  liveSdModels = [
    { name: 'J/Anima/anima_baseV10.safetensors', title: 'Anima Base V10', architecture: 'Anima / Cosmos' },
    { name: 'MiniMax/MiniMax-H3-Image.safetensors', title: 'MiniMax H3 Image', architecture: 'MiniMax H3 Image' },
    { name: 'Qwen/Qwen-Image-Edit-2511.safetensors', title: 'Qwen Image Edit 2511', architecture: 'Qwen-Image' },
    { name: 'Qwen/Qwen-Image-Edit-2511-Turbo.safetensors', title: 'Qwen Image Edit 2511 Turbo', architecture: 'Qwen-Image' },
  ];

  const ctx = newCtx();
  const outcome = await executeMcpTool(
    'swarm_edit_image',
    {
      title: 'Crimson coat take two',
      prompt: 'change the coat to crimson; keep her pose, the lantern, and the alley background',
      reference_asset_ids: ['asset-edit-a', 'asset-edit-b'],
      target_page_id: 'page-1',
      target_panel_id: 'panel-2',
    },
    ctx,
  );

  assert.equal(outcome.status, 'ok', outcome.summary);
  const body = lastGenCall().body;
  assert.equal(body.model, 'MiniMax/MiniMax-H3-Image.safetensors', 'preset model matched against live catalog');
  assert.deepEqual(body.promptimages, [uriA, uriB]);
  assert.equal(body.steps, 6);
  assert.equal(body.cfgscale, 1.0);
  assert.equal(body.sampler, 'euler');
  assert.equal(body.scheduler, 'simple');
  assert.ok(!('negativeprompt' in body));
  assert.equal(body.width, 2304, 'primary reference aspect scaled to the preset 4.0 MP budget');
  assert.equal(body.height, 1728);

  const job = ctx.createdJobs[0];
  assert.equal(job.params.mode, 'edit');
  assert.deepEqual(job.params.referenceAssetIds, ['asset-edit-a', 'asset-edit-b'], 'refs preserved in persisted params');
  const asset = ctx.createdAssets[0];
  assert.ok(asset);
  assert.ok(asset.tags.includes('edit'), `edit jobs must be tagged "edit", got ${JSON.stringify(asset.tags)}`);
  assert.deepEqual(
    ctx.mutations.find((m) => m.type === 'assign_panel_asset'),
    { type: 'assign_panel_asset', pageId: 'page-1', panelId: 'panel-2', assetId: asset.id },
  );
});

await test('swarm_edit_image rejects empty, unknown, and >4 reference ids with clean errors', async () => {
  for (const [args, pattern] of [
    [{ prompt: 'make it dusk', reference_asset_ids: [] }, /requires reference_asset_ids/],
    [{ prompt: 'make it dusk' }, /requires reference_asset_ids/],
    [{ prompt: 'make it dusk', reference_asset_ids: ['asset-nope'] }, /Unknown reference asset id "asset-nope"/],
    [
      {
        prompt: 'make it dusk',
        reference_asset_ids: ['asset-edit-a', 'asset-edit-a', 'asset-edit-a', 'asset-edit-a', 'asset-edit-a'],
      },
      /at most 4 reference images/i,
    ],
  ] as Array<[Record<string, unknown>, RegExp]>) {
    const outcome = await executeMcpTool('swarm_edit_image', args, newCtx());
    assert.equal(outcome.status, 'error');
    const result = outcome.result;
    const errorText =
      result !== null && typeof result === 'object' && 'error' in result
        ? String(result.error)
        : outcome.summary;
    assert.match(errorText, pattern);
  }
  assert.ok(!calls.some((c) => c.route === 'GenerateText2Image'), 'rejected edits must not reach the GPU');
});

await test('swarm_generate_image with init_asset_id + <segment> sends initimage with creativity 0', async () => {
  const uri = await seedAsset('asset-fix-src', 1000, 750, 'png');

  const ctx = newCtx();
  const outcome = await executeMcpTool(
    'swarm_generate_image',
    {
      title: 'Face fix',
      prompt: '<segment:face,0.5> a determined face with clear features',
      init_asset_id: 'asset-fix-src',
      target_page_id: 'page-1',
      target_panel_id: 'panel-1',
    },
    ctx,
  );

  assert.equal(outcome.status, 'ok', outcome.summary);
  const body = lastGenCall().body;
  assert.equal(body.initimage, uri);
  assert.equal(body.initimagecreativity, 0);
  assert.equal(body.width, 1152, 'fix pass scales the source to the Krea2 workflow budget (1.0 MP)');
  assert.equal(body.height, 864);

  const asset = ctx.createdAssets[0];
  assert.ok(asset);
  assert.ok(!asset.tags.includes('edit'), 'generate-mode segment fixes are not edit jobs');
  assert.equal(ctx.createdJobs[0].params.initAssetId, 'asset-fix-src');
});

await test('SWARMUI_EDIT_MODEL overrides catalog matching', async () => {
  await seedAsset('asset-env-a', 512, 512, 'png');
  process.env.SWARMUI_EDIT_MODEL = 'Custom/MyEditCheckpoint.safetensors';
  try {
    const outcome = await executeMcpTool(
      'swarm_edit_image',
      { prompt: 'turn the day sky into dusk; keep everything else', reference_asset_ids: ['asset-env-a'] },
      newCtx(),
    );
    assert.equal(outcome.status, 'ok', outcome.summary);
    const body = lastGenCall().body;
    assert.equal(body.model, 'Custom/MyEditCheckpoint.safetensors');
    assert.ok(
      !calls.some((c) => c.route === 'ListModels' && c.body.subtype !== 'LoRA'),
      'explicit env model must skip checkpoint catalog lookups (LoRA lookup still runs for name filtering)',
    );
  } finally {
    delete process.env.SWARMUI_EDIT_MODEL;
  }
});
