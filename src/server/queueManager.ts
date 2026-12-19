import crypto from 'node:crypto';
import type {
  GeneratedAsset,
  GenerationJob,
  GenerationParams,
  ImageProviderId,
} from '../shared/types.ts';
import { resolveImageProvider, runImageGeneration } from './imageProviders.ts';
import { getAssetFile, listJobs as readStoredJobs, saveAssets, saveJob } from './studioStore.ts';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function sanitizeGenerationParams(input: Partial<GenerationParams>): GenerationParams {
  const prompt = String(input.prompt ?? '').trim();
  if (!prompt) {
    throw new Error('Generation prompt is required.');
  }
  const loras = Array.isArray(input.loras)
    ? input.loras
        .filter((l) => l && typeof l.name === 'string' && l.name.trim().length > 0)
        .slice(0, 8)
        .map((l) => ({
          name: l.name.trim(),
          strength: Number.isFinite(Number(l.strength)) ? clamp(Number(l.strength), -2, 2) : 0.8,
        }))
    : [];

  const mode = input.mode === 'edit' ? 'edit' : undefined;
  const referenceAssetIds = Array.isArray(input.referenceAssetIds)
    ? input.referenceAssetIds.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean)
    : [];
  if (referenceAssetIds.length > 4) {
    throw new Error(`At most 4 reference images are supported per edit job (got ${referenceAssetIds.length}).`);
  }
  for (const id of referenceAssetIds) {
    if (!getAssetFile(id)) {
      throw new Error(
        `Unknown reference asset id "${id}". Pass asset IDs returned by swarm_generate_image or listed in the studio library.`,
      );
    }
  }
  const initAssetId =
    typeof input.initAssetId === 'string' && input.initAssetId.trim() ? input.initAssetId.trim() : undefined;
  if (initAssetId && !getAssetFile(initAssetId)) {
    throw new Error(
      `Unknown init image asset id "${initAssetId}". Pass an asset ID returned by swarm_generate_image.`,
    );
  }
  // Edit/init jobs inherit source dimensions when width/height are omitted, so leave them unset here.
  const deriveSizeFromSource = mode === 'edit' || referenceAssetIds.length > 0 || initAssetId !== undefined;

  return {
    prompt,
    negativePrompt: typeof input.negativePrompt === 'string' ? input.negativePrompt.trim() : '',
    model:
      typeof input.model === 'string' && input.model.trim()
        ? input.model.trim()
        : 'Flux/flux1-dev-fp8',
    loras,
    cfgScale: Number.isFinite(Number(input.cfgScale)) ? clamp(Number(input.cfgScale), 1, 20) : 6.5,
    steps: Number.isFinite(Number(input.steps)) ? Math.round(clamp(Number(input.steps), 1, 100)) : 24,
    sampler: typeof input.sampler === 'string' && input.sampler.trim() ? input.sampler.trim() : 'euler',
    scheduler:
      typeof input.scheduler === 'string' && input.scheduler.trim() ? input.scheduler.trim() : 'normal',
    width: Number.isFinite(Number(input.width))
      ? Math.round(clamp(Number(input.width), 256, 8192) / 64) * 64
      : deriveSizeFromSource
        ? undefined
        : 1024,
    height: Number.isFinite(Number(input.height))
      ? Math.round(clamp(Number(input.height), 256, 8192) / 64) * 64
      : deriveSizeFromSource
        ? undefined
        : 768,
    seed: Number.isFinite(Number(input.seed)) ? Math.floor(Number(input.seed)) : -1,
    provider: input.provider,
    mode,
    referenceAssetIds: referenceAssetIds.length > 0 ? referenceAssetIds : undefined,
    initAssetId,
    initImageCreativity: Number.isFinite(Number(input.initImageCreativity))
      ? clamp(Number(input.initImageCreativity), 0, 1)
      : undefined,
    targetMegapixels:
      Number.isFinite(Number(input.targetMegapixels)) && Number(input.targetMegapixels) > 0
        ? clamp(Number(input.targetMegapixels), 0.1, 8)
        : undefined,
    defaultMegapixels:
      Number.isFinite(Number(input.defaultMegapixels)) && Number(input.defaultMegapixels) > 0
        ? clamp(Number(input.defaultMegapixels), 0.1, 8)
        : undefined,
    dimensionMultiple:
      Number.isFinite(Number(input.dimensionMultiple)) && Number(input.dimensionMultiple) >= 8
        ? Math.round(clamp(Number(input.dimensionMultiple), 8, 128))
        : undefined,
    maxDimension:
      Number.isFinite(Number(input.maxDimension)) && Number(input.maxDimension) >= 256
        ? Math.round(clamp(Number(input.maxDimension), 256, 8192))
        : undefined,
    shotType: input.shotType,
  };
}

export class QueueManager {
  private jobs: GenerationJob[] = [];
  private assets = new Map<string, GeneratedAsset>();
  private running = false;
  private runningControllers = new Map<string, AbortController>();

  public listJobs(): GenerationJob[] {
    return [...this.jobs];
  }

  public getJob(id: string): GenerationJob | undefined {
    return this.jobs.find((j) => j.id === id);
  }

  public getAsset(id: string): GeneratedAsset | undefined {
    return this.assets.get(id);
  }

  public listAssets(): GeneratedAsset[] {
    return Array.from(this.assets.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  public enqueue(
    rawParams: Partial<GenerationParams>,
    options: {
      triggeredBy: GenerationJob['triggeredBy'];
      provider?: ImageProviderId;
      targetPageId?: string;
      targetPanelId?: string;
      title?: string;
    },
  ): { job: GenerationJob; completion: Promise<{ job: GenerationJob; asset?: GeneratedAsset }> } {
    const params = sanitizeGenerationParams({ ...rawParams, provider: options.provider ?? rawParams.provider });
    const resolvedProvider = resolveImageProvider(params.provider);

    const job: GenerationJob = {
      id: `job-${crypto.randomUUID().slice(0, 8)}`,
      status: 'queued',
      provider: resolvedProvider,
      params,
      createdAt: new Date().toISOString(),
      triggeredBy: options.triggeredBy,
      targetPageId: options.targetPageId,
      targetPanelId: options.targetPanelId,
      title: options.title,
    };

    this.jobs.unshift(job);
    if (this.jobs.length > 80) {
      this.jobs = this.jobs.slice(0, 80);
    }
    saveJob(job);

    const completion = new Promise<{ job: GenerationJob; asset?: GeneratedAsset }>((resolve) => {
      this.waiters.set(job.id, resolve);
    });

    void this.processNext();
    return { job, completion };
  }

  private waiters = new Map<string, (value: { job: GenerationJob; asset?: GeneratedAsset }) => void>();

  public cancelJob(id: string): GenerationJob | null {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || (job.status !== 'queued' && job.status !== 'running')) {
      return null;
    }
    // Abort the in-flight SwarmUI/OpenAI request so a running job stops too.
    this.runningControllers.get(job.id)?.abort();
    job.status = 'cancelled';
    job.completedAt = new Date().toISOString();
    saveJob(job);
    const waiter = this.waiters.get(job.id);
    if (waiter) {
      this.waiters.delete(job.id);
      waiter({ job });
    }
    return job;
  }

  /** Cancel every queued and running job (Stop-all for the queue dashboard). */
  public cancelAll(): GenerationJob[] {
    const cancelled: GenerationJob[] = [];
    for (const job of this.jobs) {
      const cancelledJob = this.cancelJob(job.id);
      if (cancelledJob) cancelled.push(cancelledJob);
    }
    return cancelled;
  }

  public retryJob(id: string): { job: GenerationJob; completion: Promise<{ job: GenerationJob; asset?: GeneratedAsset }> } | null {
    const prev = this.jobs.find((j) => j.id === id);
    if (!prev) return null;
    return this.enqueue(prev.params, {
      triggeredBy: 'retry',
      provider: prev.provider,
      targetPageId: prev.targetPageId,
      targetPanelId: prev.targetPanelId,
      title: prev.title,
    });
  }

  /**
   * Reload job history after a restart. Generations die with the process, so
   * queued/running rows from the previous run become failed-with-reason; the
   * dashboard then shows honest terminal state instead of phantom activity.
   */
  public recoverFromDisk(): void {
    const rows = readStoredJobs();
    let interrupted = 0;
    for (const job of rows) {
      if (job.status === 'queued' || job.status === 'running') {
        job.status = 'failed';
        job.error = 'Interrupted by server restart.';
        job.completedAt = new Date().toISOString();
        saveJob(job);
        interrupted++;
      }
    }
    this.jobs = rows.slice(0, 80);
    if (interrupted > 0) {
      console.log(`[queue] marked ${interrupted} interrupted job(s) as failed`);
    }
  }

  private async processNext(): Promise<void> {
    if (this.running) return;
    // Process oldest queued job first (FIFO)
    const next = [...this.jobs].reverse().find((j) => j.status === 'queued');
    if (!next) return;

    this.running = true;
    const startMs = Date.now();
    const controller = new AbortController();
    this.runningControllers.set(next.id, controller);
    next.status = 'running';
    next.startedAt = new Date().toISOString();
    saveJob(next);

    let createdAsset: GeneratedAsset | undefined;
    try {
      const result = await runImageGeneration(next.params, next.provider, controller.signal);
      if ((next.status as string) !== 'cancelled') {
        next.params = { ...next.params, seed: result.seedUsed };
        const assetId = `asset-${crypto.randomUUID().slice(0, 8)}`;
        const rawTitle =
          next.title ||
          next.params.prompt
            .split(/[,.]/)[0]
            .trim()
            .slice(0, 42) ||
          'Generated Artwork';

        createdAsset = {
          id: assetId,
          jobId: next.id,
          title: rawTitle,
          dataUrl: result.dataUrl,
          prompt: next.params.prompt,
          params: next.params,
          provider: next.provider,
          favorite: false,
          tags: [
            next.provider === 'storyboard_draft' ? 'storyboard-draft' : next.provider,
            ...(next.params.mode === 'edit' ? ['edit'] : []),
            next.params.model.split('/').pop() || next.params.model,
            ...next.params.loras.map((l) => l.name.split('/').pop() || l.name),
          ],
          createdAt: new Date().toISOString(),
        };
        this.assets.set(assetId, createdAsset);
        // Persist at completion so raw MCP clients (which never POST back to
        // /api/assets) can fetch the file later and it survives restarts.
        try {
          saveAssets([createdAsset]);
          // File + DB row now exist: drop the base64 so the live-asset map and
          // every /api/queue poll stay metadata-only. Vision, MCP results, and
          // the UI all fall back to file/thumb URLs (see loadAssetVisionImage).
          delete createdAsset.dataUrl;
        } catch (err) {
          console.error(`[queue] failed to persist ${assetId}:`, err);
        }
        next.assetId = assetId;
        next.status = 'completed';
        next.completedAt = new Date().toISOString();
        next.durationMs = Date.now() - startMs;
        saveJob(next);
      }
    } catch (err) {
      if ((next.status as string) !== 'cancelled') {
        next.status = 'failed';
        next.error = err instanceof Error ? err.message : 'Image generation failed.';
        next.completedAt = new Date().toISOString();
        next.durationMs = Date.now() - startMs;
        saveJob(next);
      }
    } finally {
      this.runningControllers.delete(next.id);
      const waiter = this.waiters.get(next.id);
      if (waiter) {
        this.waiters.delete(next.id);
        waiter({ job: next, asset: createdAsset });
      }
      this.running = false;
      void this.processNext();
    }
  }
}

export const queueManager = new QueueManager();
