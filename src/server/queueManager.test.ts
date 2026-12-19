/**
 * Offline verification of the live-queue asset contract: completion persists
 * the asset file + DB row, then strips base64 from in-memory assets so every
 * /api/queue poll and MCP turn result stays metadata-only (consumers fall back
 * to file/thumb URLs). Uses storyboard_draft — a local SVG builder, no GPU.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GenerationParams } from '../shared/types.ts';

// studioStore derives DATA_DIR from process.cwd() at import time; these dynamic
// imports are load-boundary tests: static import would bake the repo's real ./data.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'inkframe-queue-test-')));

const store = await import('./studioStore.ts');
const { queueManager } = await import('./queueManager.ts');

await test('completion persists the asset file and strips base64 from live assets', async () => {
  const params: Partial<GenerationParams> = {
    prompt: 'a lantern-lit alley in steady rain',
    provider: 'storyboard_draft',
    seed: 7,
  };
  const { completion } = queueManager.enqueue(params, { triggeredBy: 'manual', title: 'Alley lantern' });
  const { job, asset } = await completion;

  assert.equal(job.status, 'completed');
  assert.ok(asset);
  assert.equal(asset.dataUrl, undefined, 'waiter must not hand back base64 once the file is written');
  assert.equal(asset.title, 'Alley lantern', 'explicit title wins over the prompt-derived fallback');
  assert.ok(asset.tags.includes('storyboard-draft'), `draft jobs are tagged, got ${JSON.stringify(asset.tags)}`);

  const file = store.getAssetFile(asset.id);
  assert.ok(file, 'asset file + DB row must exist at completion time');
  assert.ok(file.mime.startsWith('image/'));
  assert.ok(fs.readFileSync(file.absPath).length > 100, 'written file carries the image bytes');

  const live = queueManager.getAsset(asset.id);
  assert.ok(live);
  assert.equal(live.dataUrl, undefined, 'live asset map stays metadata-only after persistence');
});

await test('retry carries the requester title onto the retried asset', async () => {
  const params: Partial<GenerationParams> = {
    prompt: 'a clocktower over misty slate roofs',
    provider: 'storyboard_draft',
    seed: 11,
  };
  const first = await queueManager.enqueue(params, { triggeredBy: 'manual', title: 'Clocktower' }).completion;
  assert.equal(first.asset?.title, 'Clocktower');

  const retry = queueManager.retryJob(first.job.id);
  assert.ok(retry, 'a completed job must be retryable');
  assert.equal(retry.job.title, 'Clocktower', 'the retried job keeps the requester title');

  const retried = await retry.completion;
  assert.equal(retried.job.status, 'completed');
  assert.equal(retried.asset?.title, 'Clocktower', 'retry must not fall back to a prompt-derived name');
});

const fullParams = (prompt: string): GenerationParams => ({
  prompt,
  negativePrompt: '',
  model: 'storyboard-draft',
  loras: [],
  cfgScale: 1,
  steps: 1,
  sampler: 'draft',
  scheduler: 'none',
  seed: 3,
});

await test('job state transitions persist to disk as they happen', async () => {
  const { job, completion } = queueManager.enqueue(
    { prompt: 'rain on the cobblestones', provider: 'storyboard_draft', seed: 5 },
    { triggeredBy: 'manual' },
  );
  assert.ok(
    store.listJobs().some((row) => row.id === job.id),
    'the queued row must exist before generation finishes',
  );

  const { job: done } = await completion;
  const persisted = store.listJobs().find((row) => row.id === job.id);
  assert.equal(persisted?.status, 'completed');
  assert.equal(persisted?.assetId, done.assetId, 'the completed row must point at its asset');
});

await test('recoverFromDisk fails interrupted rows and keeps finished history', () => {
  const now = new Date().toISOString();
  for (const [id, status] of [
    ['job-crash-running', 'running'],
    ['job-crash-queued', 'queued'],
    ['job-crash-done', 'completed'],
  ] as const) {
    store.saveJob({
      id,
      status,
      provider: 'storyboard_draft',
      params: fullParams(`crash probe ${id}`),
      createdAt: now,
      triggeredBy: 'manual',
    });
  }

  queueManager.recoverFromDisk();

  const live = queueManager.listJobs();
  const crashed = live.find((j) => j.id === 'job-crash-running');
  assert.equal(crashed?.status, 'failed', 'a dead running job must not look alive after restart');
  assert.match(crashed?.error ?? '', /restart/);
  assert.equal(live.find((j) => j.id === 'job-crash-queued')?.status, 'failed');
  assert.equal(live.find((j) => j.id === 'job-crash-done')?.status, 'completed', 'history stays intact');

  const disk = store.listJobs();
  for (const id of ['job-crash-running', 'job-crash-queued']) {
    assert.equal(disk.find((j) => j.id === id)?.status, 'failed', `"${id}" must be terminal on disk too`);
  }
});
