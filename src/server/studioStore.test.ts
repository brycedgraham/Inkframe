/**
 * Offline check of the filename-safety boundary: asset ids double as filenames,
 * so traversal-shaped ids must never produce files outside the assets dir.
 * No GPU, no network.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GeneratedAsset } from '../shared/types.ts';

// studioStore derives DATA_DIR from process.cwd() at import time; these dynamic
// imports are load-boundary tests: static import would bake the repo's real ./data.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'inkframe-store-test-')));

const store = await import('./studioStore.ts');

const OK_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function meta(id: string): GeneratedAsset {
  return {
    id,
    title: `asset ${id}`,
    dataUrl: `data:image/png;base64,${OK_PNG_B64}`,
    prompt: 'p',
    params: {
      prompt: 'p',
      negativePrompt: '',
      model: 'm',
      loras: [],
      cfgScale: 1,
      steps: 1,
      sampler: 'euler',
      scheduler: 'normal',
      seed: 0,
    },
    provider: 'swarmui',
    favorite: false,
    tags: [],
    createdAt: new Date().toISOString(),
  };
}

await test('unsafe asset ids never write files outside the assets dir', () => {
  for (const id of ['../evil', '..%2f..x', 'a/b/c', '.', '..', 'x.png/../../y']) {
    store.saveAssets([meta(id)]); // must not throw and must not touch disk
  }
  const dataRoot = path.join(process.cwd(), 'data');
  assert.equal(fs.existsSync(path.join(process.cwd(), 'evil.png')), false);
  assert.equal(fs.existsSync(path.join(dataRoot, 'evil.png')), false);
  for (const id of ['../evil', '.', '..', 'a/b/c']) {
    assert.equal(store.getAssetFile(id), null, `"${id}" must resolve to no file`);
  }
});

await test('safe ids round-trip through file + row', () => {
  store.saveAssets([meta('asset-safe_roundtrip.1')]);
  const file = store.getAssetFile('asset-safe_roundtrip.1');
  assert.ok(file, 'safe id must produce a readable file');
  assert.ok(fs.readFileSync(file.absPath).length > 0);
});

await test('safeId accepts app-shaped ids and rejects traversal shapes', () => {
  for (const id of ['asset-12ab34cd', 'asset-upload-6f0c1e2a-1b2c-4d5e-8f90-aabbccddeeff', 'page-1', 'job-abc123']) {
    assert.equal(store.safeId(id), true, `"${id}" must be accepted`);
  }
  for (const id of ['../evil', '..hidden', '/abs', 'a/b', '', ' x', 'x'.repeat(200)]) {
    assert.equal(store.safeId(id), false, `"${id}" must be rejected`);
  }
});
