/**
 * Server-side page compositor verification: studio_render_page rasterizes a
 * saved page at the client's comic dimensions, applies in-turn mutations
 * before rendering, and the new patch tools emit exact mutation shapes with
 * the same clamps as studio_add_text_element.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { GenerationParams, StudioProject } from '../shared/types.ts';
// Type-only: erased at runtime, so it does not trigger the module load we defer below.
import type { ToolExecutionContext } from './mcpServer.ts';

// studioStore derives DATA_DIR from process.cwd() at import time; dynamic
// imports are load-boundary tests: static import would bake the repo's real ./data.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'inkframe-render-test-')));

const store = await import('./studioStore.ts');
const { createPageFromTemplate } = await import('../shared/templates.ts');
const { executeMcpTool } = await import('./mcpServer.ts');

function baseParams(): GenerationParams {
  return {
    prompt: 'seed',
    negativePrompt: '',
    model: 'seed/model',
    loras: [],
    cfgScale: 1,
    steps: 1,
    sampler: 'euler',
    scheduler: 'simple',
    seed: 1,
  };
}

async function seedAsset(id: string): Promise<void> {
  const buf = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .png()
    .toBuffer();
  store.saveAssets([
    {
      id,
      title: `seed ${id}`,
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      prompt: 'seed',
      params: baseParams(),
      provider: 'starter',
      favorite: false,
      tags: [],
      createdAt: new Date().toISOString(),
    },
  ]);
}

function newCtx(): ToolExecutionContext {
  return { source: 'explorer', mutations: [], createdJobs: [], createdAssets: [] };
}

/** executeMcpTool types result as unknown; assert the field exists, then read it. */
function resField(result: unknown, key: string): unknown {
  assert.ok(typeof result === 'object' && result !== null && key in result, `result missing ${key}`);
  return (result as Record<string, unknown>)[key];
}

function seedProject(pageId: string, assetId?: string): void {
  const page = createPageFromTemplate(pageId, 1, 'Render Test', 'comic', 'comic-classic-2x2');
  if (assetId && page.panels[0]) page.panels[0].assetId = assetId;
  const project: StudioProject = {
    id: 'proj-render',
    title: 'Render Test',
    subtitle: '',
    format: 'comic',
    defaultStylePrompt: '',
    systemPrompt: '',
    pages: [page],
    updatedAt: new Date().toISOString(),
  };
  store.saveProject(project);
}

// ---- studio_render_page on a saved page --------------------------------------

await test('studio_render_page rasterizes a saved comic page at 1200x1650 and writes data/renders/<pageId>.png', async () => {
  await seedAsset('asset-render-seed');
  seedProject('page-render-1', 'asset-render-seed');

  const ctx = newCtx();
  const outcome = await executeMcpTool('studio_render_page', { page_id: 'page-render-1' }, ctx);
  assert.equal(outcome.status, 'ok', outcome.summary);
  assert.equal(resField(outcome.result, 'pageId'), 'page-render-1');
  assert.equal(resField(outcome.result, 'width'), 1200);
  assert.equal(resField(outcome.result, 'height'), 1650);
  assert.ok(Number(resField(outcome.result, 'bytes')) > 0);
  const savedTo = String(resField(outcome.result, 'savedTo'));
  assert.equal(savedTo, path.join(store.RENDERS_DIR, 'page-render-1.png'));
  assert.ok(fs.existsSync(savedTo), 'render file written');
  const meta = await sharp(savedTo).metadata();
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 1650);
});

await test('studio_render_page errors on an unknown page_id', async () => {
  const ctx = newCtx();
  const outcome = await executeMcpTool('studio_render_page', { page_id: 'page-nope' }, ctx);
  assert.equal(outcome.status, 'error');
  assert.match(String(resField(outcome.result, 'error')), /Unknown page_id/);
});

// ---- in-turn mutations apply before render ------------------------------------

await test('studio_render_page renders a page created in-turn (no saved project) with its text element', async () => {
  const ctx = newCtx();
  const created = await executeMcpTool(
    'studio_create_or_update_page',
    { title: 'In-Turn Page', mode: 'comic', template_id: 'comic-classic-2x2' },
    ctx,
  );
  assert.equal(created.status, 'ok');
  const pageId = String(resField(created.result, 'pageId'));

  const added = await executeMcpTool(
    'studio_add_text_element',
    { page_id: pageId, kind: 'caption', text: 'IN-TURN CAPTION' },
    ctx,
  );
  assert.equal(added.status, 'ok');

  const rendered = await executeMcpTool('studio_render_page', { page_id: pageId }, ctx);
  assert.equal(rendered.status, 'ok', rendered.summary);
  assert.ok(Number(resField(rendered.result, 'bytes')) > 0);
});

// ---- patch tools: mutation shapes and clamps ----------------------------------

await test('studio_update_text_element pushes an exact patch mutation with add-tool clamps', async () => {
  const ctx = newCtx();
  const outcome = await executeMcpTool(
    'studio_update_text_element',
    { page_id: 'page-x', element_id: 'txt-1', x: 200, y: -5, width: 1, height: 200, text: '  hi  ', font_size: 99, align: 'center', text_color: 'outline', tail_direction: 'bottom-right' },
    ctx,
  );
  assert.equal(outcome.status, 'ok');
  assert.equal(ctx.mutations.length, 1);
  assert.deepEqual(ctx.mutations[0], {
    type: 'update_text_element',
    pageId: 'page-x',
    elementId: 'txt-1',
    patch: {
      x: 82,
      y: 2,
      width: 14,
      height: 68,
      text: 'hi',
      fontSize: 26,
      align: 'center',
      textColor: 'outline',
      tailDirection: 'bottom-right',
    },
  });
});

await test('studio_delete_text_element pushes a delete mutation', async () => {
  const ctx = newCtx();
  const outcome = await executeMcpTool(
    'studio_delete_text_element',
    { page_id: 'page-x', element_id: 'txt-1' },
    ctx,
  );
  assert.equal(outcome.status, 'ok');
  assert.deepEqual(ctx.mutations[0], { type: 'delete_text_element', pageId: 'page-x', elementId: 'txt-1' });
});

await test('studio_update_panel clamps geometry and folds image fit into imageTransform', async () => {
  const ctx = newCtx();
  const outcome = await executeMcpTool(
    'studio_update_panel',
    { page_id: 'page-x', panel_id: 'panel-1', x: 200, y: -3, width: 1, height: 300, border_width: 30, scale: 9, offset_x: -80, caption: 'new cap' },
    ctx,
  );
  assert.equal(outcome.status, 'ok');
  assert.deepEqual(ctx.mutations[0], {
    type: 'update_panel',
    pageId: 'page-x',
    panelId: 'panel-1',
    patch: {
      x: 95,
      y: 0,
      width: 5,
      height: 100,
      caption: 'new cap',
      borderWidth: 12,
      imageTransform: { scale: 3, offsetX: -50, offsetY: 0 },
    },
  });
});