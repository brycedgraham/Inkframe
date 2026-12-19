/**
 * Stage 2 live-GPU verification for instruction-based editing (swarm_edit_image)
 * and init-image support (init_asset_id + <segment>).
 *
 * Run against a live SwarmUI backend (reads SWARMUI_BASE_URL / SWARMUI_API_KEY from .env):
 *   npx tsx scripts/verify-edit-gpu.ts [--asset <existingAssetId>] [--multi] [--model <checkpoint>]
 *
 * Flow: seed panel → plain-language edit on the seed → <segment> fix (creativity 0) on the edit.
 * Every created asset is saved into the studio library for visual inspection.
 * Structural assertions only; judge the images themselves in the app.
 */
import 'dotenv/config';
import sharp from 'sharp';
import { executeMcpTool, type ToolExecutionContext } from '../src/server/mcpServer.ts';
import { getAssetFile } from '../src/server/studioStore.ts';
import { swarmuiClient } from '../src/server/swarmuiClient.ts';
import {
  DEFAULT_WORKFLOW_PRESETS,
  matchModelFromCatalog,
  resolveWorkflowConfig,
} from '../src/shared/workflows.ts';

const argv = process.argv.slice(2);
const flagValue = (flag: string): string | undefined => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};
const reuseAssetId = flagValue('--asset');
const testModel = flagValue('--model') || process.env.SWARMUI_TEST_MODEL?.trim();
const withMultiRef = argv.includes('--multi');

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  const extra = detail === undefined || detail === null || detail === '' ? '' : ` — ${String(detail)}`;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra}`);
  if (!ok) failures++;
}

function strField(obj: unknown, key: string): string | undefined {
  const value = typeof obj === 'object' && obj !== null ? Reflect.get(obj, key) : undefined;
  return typeof value === 'string' ? value : undefined;
}

async function dimsOf(assetId: string): Promise<{ width: number; height: number } | null> {
  const file = getAssetFile(assetId);
  if (!file) return null;
  const meta = await sharp(file.absPath).metadata();
  return meta.width && meta.height ? { width: meta.width, height: meta.height } : null;
}

function formatDims(dims: { width: number; height: number } | null): string {
  return dims ? `${dims.width}x${dims.height}` : 'unreadable';
}

function aspectOf(dims: { width: number; height: number }): number {
  return dims.width / dims.height;
}

function newCtx(): ToolExecutionContext {
  return { source: 'explorer', mutations: [], createdJobs: [], createdAssets: [] };
}

async function main(): Promise<void> {
  const conn = await swarmuiClient.checkConnection();
  check('swarmui reachable', conn.connected, conn.message);
  if (!conn.connected) process.exit(1);

  const sdModels = await swarmuiClient.listModels('Stable-Diffusion');
  const editCandidates = sdModels.filter((m) =>
    /qwen|minimax|edit|h3/i.test(`${m.name} ${m.title} ${m.architecture}`),
  );
  console.log(`\nEdit-capable checkpoints on this backend (${editCandidates.length}):`);
  for (const m of editCandidates) console.log(`  ${m.name}  [${m.architecture}]`);
  for (const preset of DEFAULT_WORKFLOW_PRESETS.filter((w) => w.mode === 'edit')) {
    const desired = resolveWorkflowConfig(preset, preset.subflows[0]).model;
    const matched = matchModelFromCatalog(desired, preset.architecture, sdModels);
    console.log(
      `  preset "${preset.name}": ${matched ? `matched ${matched}` : `NO MATCH → would fall back to "${desired}" (set SWARMUI_EDIT_MODEL or pass model=)`}`,
    );
  }
  const smartResize = await swarmuiClient.hasT2IParam('smartimagepromptresizing');
  console.log(`  smartimagepromptresizing advertised: ${smartResize}\n`);

  // 1. Seed panel (small + fast; set --model/SWARMUI_TEST_MODEL for a nicer reference).
  let seedId = reuseAssetId ?? '';
  if (!seedId) {
    const ctx = newCtx();
    const outcome = await executeMcpTool(
      'swarm_generate_image',
      {
        title: 'Stage2 seed',
        prompt:
          'a hooded courier holding a brass lantern in a rainy narrow alley at night, single subject, simple composition',
        ...(testModel ? { model: testModel } : {}),
        width: 768,
        height: 768,
        seed: 42,
      },
      { ...ctx, preferredImageProvider: 'swarmui' },
    );
    check('seed generation completes', outcome.status === 'ok', outcome.summary);
    const asset = ctx.createdAssets[0];
    if (!asset || !getAssetFile(asset.id)) {
      console.error('no seed asset persisted by the queue; aborting');
      process.exit(1);
    }
    seedId = asset.id;
    console.log(`  seed asset ${seedId} (${ctx.createdJobs[0]?.durationMs ?? 0} ms)`);
  } else {
    check('reused asset resolves in the library', Boolean(getAssetFile(seedId)), seedId);
    if (!getAssetFile(seedId)) process.exit(1);
  }
  const seedDims = await dimsOf(seedId);
  check('seed asset on disk with readable dimensions', Boolean(seedDims), formatDims(seedDims));

  // 2. Plain-language edit on the seed (index 0 = primary reference).
  const editCtx = newCtx();
  const editOutcome = await executeMcpTool(
    'swarm_edit_image',
    {
      title: 'Stage2 edit',
      prompt:
        'change the lantern light from warm amber to cold blue; keep the courier pose, the rain, and the alley background exactly as they are',
      reference_asset_ids: [seedId],
    },
    { ...editCtx, preferredImageProvider: 'swarmui' },
  );
  check('swarm_edit_image completes on live backend', editOutcome.status === 'ok', editOutcome.summary);
  const editJob = editCtx.createdJobs[0];
  if (editJob) {
    check(
      'edit job persisted with mode=edit + reference ids',
      editJob.params.mode === 'edit' && editJob.params.referenceAssetIds?.[0] === seedId,
    );
    console.log(
      `  model=${strField(editOutcome.result, 'model') ?? editJob.params.model}, ` +
        `${editJob.durationMs ?? 0} ms (SWARMUI_GEN_TIMEOUT_MS=${process.env.SWARMUI_GEN_TIMEOUT_MS ?? 300000})`,
    );
  }
  const editAsset = editCtx.createdAssets[0];
  if (!editAsset || !getAssetFile(editAsset.id)) {
    console.error('no edited asset persisted by the queue; aborting');
    process.exit(1);
  }
  check('edited asset tagged "edit"', editAsset.tags.includes('edit'), JSON.stringify(editAsset.tags));
  const editDims = await dimsOf(editAsset.id);
  if (editDims && seedDims) {
    const aspectDelta = Math.abs(aspectOf(editDims) - aspectOf(seedDims)) / aspectOf(seedDims);
    check(
      'edited output follows the seed aspect at the preset megapixel budget (sides divisible by 32)',
      aspectDelta < 0.05 && editDims.width % 32 === 0 && editDims.height % 32 === 0,
      `${formatDims(editDims)} (${((editDims.width * editDims.height) / 1_000_000).toFixed(2)} MP) vs seed ${formatDims(seedDims)}, aspect Δ ${(aspectDelta * 100).toFixed(1)}%`,
    );
  }

  if (withMultiRef) {
    const multiCtx = newCtx();
    const multiOutcome = await executeMcpTool(
      'swarm_edit_image',
      {
        title: 'Stage2 multi-ref edit',
        prompt: 'place the hooded courier from image 1 into the rainy alley scene from image 2, lit by their lantern',
        reference_asset_ids: [seedId, editAsset.id],
      },
      { ...multiCtx, preferredImageProvider: 'swarmui' },
    );
    check('two-reference composition edit completes', multiOutcome.status === 'ok', multiOutcome.summary);
    const multiAsset = multiCtx.createdAssets[0];
    check('multi-ref edit asset persisted by the queue', Boolean(multiAsset && getAssetFile(multiAsset.id)));
  }

  // 3. <segment> fix on the edited asset: creativity defaults to 0; output follows the source aspect at the active workflow's megapixel budget.
  const fixCtx = newCtx();
  const fixOutcome = await executeMcpTool(
    'swarm_generate_image',
    {
      title: 'Stage2 segment fix',
      prompt: '<segment:face,0.5> a determined face with clear features under the hood',
      init_asset_id: editAsset.id,
    },
    { ...fixCtx, preferredImageProvider: 'swarmui' },
  );
  check('<segment> fix via init_asset_id completes', fixOutcome.status === 'ok', fixOutcome.summary);
  const fixJob = fixCtx.createdJobs[0];
  if (fixJob) {
    check('fix job persisted with initAssetId', fixJob.params.initAssetId === editAsset.id, `${fixJob.durationMs ?? 0} ms`);
  }
  const fixAsset = fixCtx.createdAssets[0];
  if (fixAsset) {
    const fixDims = await dimsOf(fixAsset.id);
    if (fixDims && editDims) {
      const aspectDelta = Math.abs(aspectOf(fixDims) - aspectOf(editDims)) / aspectOf(editDims);
      check(
        'segment-fix output follows the source aspect at the workflow megapixel budget (sides divisible by 32)',
        aspectDelta < 0.05 && fixDims.width % 32 === 0 && fixDims.height % 32 === 0,
        `${formatDims(fixDims)} (${((fixDims.width * fixDims.height) / 1_000_000).toFixed(2)} MP), aspect Δ ${(aspectDelta * 100).toFixed(1)}%`,
      );
    }
  }

  // 4. Explicit creativity is forwarded untouched.
  const tweakCtx = newCtx();
  const tweakOutcome = await executeMcpTool(
    'swarm_generate_image',
    {
      title: 'Stage2 init tweak',
      prompt: 'soften the overall lighting, keep subject and composition',
      init_asset_id: editAsset.id,
      init_image_creativity: 0.6,
      target_megapixels: 1.0,
    },
    { ...tweakCtx, preferredImageProvider: 'swarmui' },
  );
  check('init pass with explicit creativity 0.6 completes', tweakOutcome.status === 'ok', tweakOutcome.summary);
  const tweakJob = tweakCtx.createdJobs[0];
  if (tweakJob) {
    check(
      'explicit creativity persisted in job params',
      tweakJob.params.initImageCreativity === 0.6,
      tweakJob.params.initImageCreativity,
    );
  }
  const tweakAsset = tweakCtx.createdAssets[0];
  if (tweakAsset) {
    const tweakDims = await dimsOf(tweakAsset.id);
    if (tweakDims) {
      const areaMp = (tweakDims.width * tweakDims.height) / 1_000_000;
      check(
        'target_megapixels=1.0 override lands near 1 MP with sides divisible by 32',
        Math.abs(areaMp - 1.0) < 0.15 && tweakDims.width % 32 === 0 && tweakDims.height % 32 === 0,
        `${formatDims(tweakDims)} = ${areaMp.toFixed(2)} MP`,
      );
    }
  }

  console.log(
    `\n${failures ? `${failures} FAILURE(S)` : 'ALL CHECKS PASSED'} — assets saved to the studio library for visual review.`,
  );
  process.exitCode = failures ? 1 : 0;
}

main().catch((err) => {
  console.error('verify-edit-gpu crashed:', err instanceof Error ? err.stack || err.message : err);
  process.exitCode = 1;
});
