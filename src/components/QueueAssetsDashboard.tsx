import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  GitBranch,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { GeneratedAsset, ImageProviderId, LoraSpec } from '../shared/types.ts';
import { CatalogSelect } from './CatalogSelect.tsx';
import {
  useDirectorStudio,
  useProjectStudio,
  useQueueStudio,
  useSharedStudio,
  useWorkflowStudio,
} from '../store/StudioContext.tsx';
import { assetThumbSrc } from '../store/studioApi.ts';
import { AssetViewer } from './AssetViewer.tsx';
import { StudioImage } from './StudioImage.tsx';
import { WorkflowPresetManager as WorkflowPresetManagerBase } from './WorkflowPresetManager.tsx';

const WorkflowPresetManager = memo(WorkflowPresetManagerBase);

type AssetFilter = 'all' | 'placed' | 'unplaced' | 'favorites';

export function QueueAssetsDashboard() {
  const { project, assignAssetToPanel } = useProjectStudio();
  const {
    assets,
    jobs,
    enqueueManualGeneration,
    cancelJob,
    cancelAllJobs,
    retryJob,
    toggleFavoriteAsset,
    deleteAsset,
    uploadLocalAsset,
  } = useQueueStudio();
  const {
    catalog,
    workflows,
    activeWorkflow,
    activeSubflow,
    resolvedWorkflow,
    selectWorkflow,
    addLoraToSubflow,
    preferredImageProvider,
  } = useWorkflowStudio();
  const { iterateAssetInDirector } = useDirectorStudio();
  const { refreshServerState, showToast } = useSharedStudio();

  const [assetFilter, setAssetFilter] = useState<AssetFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [placingAsset, setPlacingAsset] = useState<GeneratedAsset | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  // Manual generation form state — hydrated from active hierarchical workflow + subflow
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState(resolvedWorkflow.negativePrompt);
  const [model, setModel] = useState(resolvedWorkflow.model);
  const [selectedLoras, setSelectedLoras] = useState<LoraSpec[]>(resolvedWorkflow.loras);
  const [loraToAdd, setLoraToAdd] = useState('');
  const [cfgScale, setCfgScale] = useState(resolvedWorkflow.cfgScale);
  const [steps, setSteps] = useState(resolvedWorkflow.steps);
  const [sampler, setSampler] = useState(resolvedWorkflow.sampler);
  const [scheduler, setScheduler] = useState(resolvedWorkflow.scheduler);
  const [width, setWidth] = useState(resolvedWorkflow.width);
  const [height, setHeight] = useState(resolvedWorkflow.height);
  const [seed, setSeed] = useState(-1);
  const [provider, setProvider] = useState<ImageProviderId>(preferredImageProvider);

  useEffect(() => {
    setModel(resolvedWorkflow.model);
    setNegativePrompt(resolvedWorkflow.negativePrompt);
    setSelectedLoras(resolvedWorkflow.loras);
    setCfgScale(resolvedWorkflow.cfgScale);
    setSteps(resolvedWorkflow.steps);
    setSampler(resolvedWorkflow.sampler);
    setScheduler(resolvedWorkflow.scheduler);
    setWidth(resolvedWorkflow.width);
    setHeight(resolvedWorkflow.height);
  }, [resolvedWorkflow]);

  // Compute placed asset IDs across all pages
  const placedAssetIds = useMemo(() => {
    const set = new Set<string>();
    for (const page of project.pages) {
      for (const panel of page.panels) {
        if (panel.assetId) set.add(panel.assetId);
      }
    }
    return set;
  }, [project.pages]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      if (assetFilter === 'placed' && !placedAssetIds.has(asset.id)) return false;
      if (assetFilter === 'unplaced' && placedAssetIds.has(asset.id)) return false;
      if (assetFilter === 'favorites' && !asset.favorite) return false;
      if (!q) return true;
      return (
        asset.title.toLowerCase().includes(q) ||
        asset.prompt.toLowerCase().includes(q) ||
        asset.params.model.toLowerCase().includes(q) ||
        asset.params.loras.some((l) => l.name.toLowerCase().includes(q))
      );
    });
  }, [assets, assetFilter, placedAssetIds, searchQuery]);

  // Resolve by id so prepends/deletes while the viewer is open can't shift it.
  const viewerIndex = viewerId === null ? -1 : filteredAssets.findIndex((a) => a.id === viewerId);

  const runningCount = jobs.filter((j) => j.status === 'running').length;
  const queuedCount = jobs.filter((j) => j.status === 'queued').length;
  const completedCount = jobs.filter((j) => j.status === 'completed').length;
  const failedCount = jobs.filter((j) => j.status === 'failed').length;

  const handleAddLora = () => {
    const target = loraToAdd || catalog.loras[0]?.name;
    if (!target || selectedLoras.some((l) => l.name === target)) return;
    const ref = catalog.loras.find((l) => l.name === target);
    const nextLora: LoraSpec = { name: target, strength: ref?.recommendedWeight ?? 0.8 };
    setSelectedLoras((prev) => [...prev, nextLora]);
    if (activeSubflow) {
      addLoraToSubflow(activeWorkflow.id, activeSubflow.id, nextLora);
    }
    setLoraToAdd('');
  };

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || submitting) return;
    setSubmitting(true);
    try {
      await enqueueManualGeneration(
        {
          prompt,
          negativePrompt,
          model,
          loras: selectedLoras,
          cfgScale,
          steps,
          sampler,
          scheduler,
          width,
          height,
          seed,
        },
        { provider },
      );
      setPrompt('');
      setGeneratorOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0E0F12]">
      <div className="max-w-[1360px] mx-auto px-6 py-7 space-y-8">
        {/* Header & Queue Metrics Strip */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#262A33]">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F3F4F6]">
              Generation Queue & Asset Library
            </h1>
            <div className="mt-1.5 flex items-center gap-3 text-xs text-[#949BA8] font-mono tabular-nums flex-wrap">
              <span>Running: {runningCount}</span>
              <span aria-hidden="true">·</span>
              <span>Queued: {queuedCount}</span>
              <span aria-hidden="true">·</span>
              <span>Completed: {completedCount}</span>
              <span aria-hidden="true">·</span>
              <span>Failed: {failedCount}</span>
              <span aria-hidden="true">·</span>
              <span>Library Assets: {assets.length}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => void refreshServerState()}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#949BA8] hover:text-[#F3F4F6] bg-[#16181D] border border-[#262A33] rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Queue
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F3F4F6] bg-[#16181D] hover:bg-[#1D2028] border border-[#262A33] rounded-md transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#949BA8]" />
              Import Artwork
            </button>
            <input
              ref={uploadRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadLocalAsset(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => setGeneratorOpen((v) => !v)}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Manual Generation
            </button>
          </div>
        </div>

        {/* Collapsible SwarmUI Manual Generation Drawer */}
        {generatorOpen && (
          <form
            onSubmit={handleSubmitManual}
            className="bg-[#16181D] border border-[#262A33] rounded-lg p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
                  Direct Generation Parameters
                </h2>
                <p className="text-xs text-[#949BA8]">
                  Switch base workflow or subflow to load model, sampler, scheduler, CFG, steps, and LoRAs automatically.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <GitBranch className="w-3.5 h-3.5 text-[#E5A93B]" />
                <select
                  aria-label="Manual generator base workflow"
                  value={activeWorkflow.id}
                  onChange={(e) => selectWorkflow(e.target.value)}
                  className="bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs text-[#F3F4F6] outline-none"
                >
                  {workflows.map((wf) => (
                    <option key={wf.id} value={wf.id}>
                      Base: {wf.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Manual generator subflow"
                  value={activeSubflow?.id ?? '__base__'}
                  onChange={(e) =>
                    selectWorkflow(
                      activeWorkflow.id,
                      e.target.value === '__base__' ? null : e.target.value,
                    )
                  }
                  className="bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs text-[#F3F4F6] outline-none"
                >
                  <option value="__base__">Base Model Only</option>
                  {activeWorkflow.subflows.map((sf) => (
                    <option key={sf.id} value={sf.id}>
                      Subflow: {sf.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setGeneratorOpen(false)}
                  aria-label="Close generator"
                  className="p-1.5 text-[#949BA8] hover:text-[#F3F4F6]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs text-[#949BA8]">Visual Prompt</span>
                  <textarea
                    required
                    rows={3}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Describe framing, subject, ink linework, lighting mood, and palette..."
                    className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded-md p-3 text-sm text-[#F3F4F6] outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[#949BA8]">Negative Prompt</span>
                  <input
                    type="text"
                    value={negativePrompt}
                    onChange={(e) => setNegativePrompt(e.target.value)}
                    className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded-md px-3 py-2 text-xs text-[#F3F4F6] outline-none"
                  />
                </label>

                {/* LoRA Stack Manager */}
                <div className="pt-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#949BA8]">
                      Active LoRA Stack & Strengths
                    </span>
                    <div className="flex items-center gap-2">
                      <CatalogSelect
                        items={catalog.loras}
                        value={loraToAdd}
                        onChange={setLoraToAdd}
                        emptyLabel="Select LoRA…"
                        selectClassName="bg-[#0E0F12] border border-[#262A33] rounded px-2 py-1 text-xs text-[#F3F4F6] outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddLora}
                        className="px-2.5 py-1 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded whitespace-nowrap"
                      >
                        Add LoRA
                      </button>
                    </div>
                  </div>

                  {selectedLoras.length > 0 && (
                    <div className="divide-y divide-[#222630] border border-[#262A33] rounded-md bg-[#0E0F12]">
                      {selectedLoras.map((lora, idx) => (
                        <div key={lora.name} className="px-3 py-2 flex items-center gap-3">
                          <span className="text-xs font-mono text-[#E5E7EB] flex-1 truncate">
                            {lora.name}
                          </span>
                          <input
                            type="range"
                            min={-1}
                            max={1.5}
                            step={0.05}
                            value={lora.strength}
                            onChange={(e) => {
                              const nextVal = Number(e.target.value);
                              setSelectedLoras((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, strength: nextVal } : item,
                                ),
                              );
                            }}
                            className="w-28 accent-[#E5A93B]"
                          />
                          <span className="w-10 text-right font-mono tabular-nums text-xs text-[#E5A93B]">
                            {lora.strength.toFixed(2)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedLoras((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove ${lora.name}`}
                            className="text-[#949BA8] hover:text-[#DC2626]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5 grid grid-cols-2 gap-3 content-start">
                <label className="col-span-2 space-y-1 min-w-0">
                  <span className="text-xs text-[#949BA8]">Checkpoint Model</span>
                  <CatalogSelect
                    items={catalog.models}
                    value={model}
                    onChange={setModel}
                    emptyLabel="Select checkpoint…"
                    className="w-full"
                    selectClassName="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs text-[#F3F4F6] outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-[#949BA8]">Sampler</span>
                  <select
                    value={sampler}
                    onChange={(e) => setSampler(e.target.value)}
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs font-mono text-[#F3F4F6] outline-none"
                  >
                    {!(catalog.params?.samplers ?? []).includes(sampler) && (
                      <option value={sampler}>{sampler}</option>
                    )}
                    {(catalog.params?.samplers ?? ['er_sde', 'euler', 'euler_ancestral', 'dpmpp_2m_sde_gpu']).map(
                      (s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ),
                    )}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-[#949BA8]">Scheduler</span>
                  <select
                    value={scheduler}
                    onChange={(e) => setScheduler(e.target.value)}
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs font-mono text-[#F3F4F6] outline-none"
                  >
                    {!(catalog.params?.schedulers ?? []).includes(scheduler) && (
                      <option value={scheduler}>{scheduler}</option>
                    )}
                    {(catalog.params?.schedulers ?? ['simple', 'normal', 'kl_optimal', 'beta', 'karras']).map(
                      (sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ),
                    )}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-[#949BA8]">CFG Scale</span>
                  <input
                    type="number"
                    step={0.5}
                    min={1}
                    max={20}
                    value={cfgScale}
                    onChange={(e) => setCfgScale(Number(e.target.value))}
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-[#949BA8]">Steps</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={steps}
                    onChange={(e) => setSteps(Number(e.target.value))}
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-[#949BA8]">Dimensions</span>
                  <select
                    value={`${width}x${height}`}
                    onChange={(e) => {
                      const [w, h] = e.target.value.split('x').map(Number);
                      setWidth(w);
                      setHeight(h);
                    }}
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                  >
                    <option value="1152x768">1152 × 768 (3:2 Anima)</option>
                    <option value="1152x896">1152 × 896 (4:3 Krea2)</option>
                    <option value="1024x1024">1024 × 1024 (1:1)</option>
                    <option value="1344x768">1344 × 768 (16:9)</option>
                    <option value="896x1152">896 × 1152 (3:4)</option>
                    <option value="1216x832">1216 × 832 (Spread)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-[#949BA8]">Seed (-1 random)</span>
                  <input
                    type="number"
                    value={seed}
                    onChange={(e) => setSeed(Number(e.target.value))}
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                  />
                </label>

                <label className="col-span-2 space-y-1">
                  <span className="text-xs text-[#949BA8]">Image Backend</span>
                  <select
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as ImageProviderId)}
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-2 text-xs text-[#F3F4F6] outline-none"
                  >
                    <option value="auto">Auto (Active Configured Backend)</option>
                    <option value="swarmui">SwarmUI API</option>
                    <option value="openai">OpenAI Images</option>
                    <option value="storyboard_draft">Storyboard Draft Blueprint</option>
                  </select>
                </label>

                <div className="col-span-2 pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setGeneratorOpen(false)}
                    className="px-3.5 py-2 text-xs text-[#949BA8] hover:text-[#F3F4F6] border border-[#262A33] rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !prompt.trim()}
                    className="px-4 py-2 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 rounded-md whitespace-nowrap"
                  >
                    {submitting ? 'Generating…' : 'Queue Generation'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {/* Section 0: Hierarchical Workflow & Subflow Presets */}
        <WorkflowPresetManager />

        {/* Section 1: Generation Queue & Execution History */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
              Active Queue & Run History
            </h2>
            <div className="flex items-center gap-3">
              {jobs.some((j) => j.status === 'queued' || j.status === 'running') && (
                <button
                  type="button"
                  onClick={() => void cancelAllJobs()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#DC2626] hover:bg-[#DC2626]/10 border border-[#DC2626]/40 rounded transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel all
                </button>
              )}
              <span className="text-xs text-[#949BA8] font-mono tabular-nums">
                {jobs.length} job{jobs.length === 1 ? '' : 's'} recorded this session
              </span>
            </div>
          </div>

          <div className="border border-[#262A33] rounded-lg bg-[#16181D] overflow-x-auto">
            {jobs.length === 0 ? (
              <div className="px-6 py-10 text-center space-y-2">
                <p className="text-sm text-[#D1D5DB]">No generation jobs queued yet.</p>
                <p className="text-xs text-[#949BA8]">
                  Ask the Art Director to storyboard a scene or click New Manual Generation to run your first SwarmUI job.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[#262A33] text-xs font-medium text-[#949BA8]">
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Prompt & LoRAs</th>
                    <th className="py-2.5 px-4">Model / Sampler</th>
                    <th className="py-2.5 px-4 text-right">CFG / Steps / Seed</th>
                    <th className="py-2.5 px-4 text-right">Duration</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222630] text-xs">
                  {jobs.map((job) => {
                    const statusColor =
                      job.status === 'completed'
                        ? 'text-[#16A34A]'
                        : job.status === 'failed'
                          ? 'text-[#DC2626]'
                          : job.status === 'running' || job.status === 'queued'
                            ? 'text-[#D97706]'
                            : 'text-[#949BA8]';

                    return (
                      <tr key={job.id} className="hover:bg-[#1A1D24] transition-colors">
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <div className={`font-medium capitalize ${statusColor}`}>{job.status}</div>
                          <div className="text-[11px] font-mono text-[#7D8594]">
                            {job.provider} · {job.triggeredBy}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top max-w-sm">
                          <div className="text-[#F3F4F6] line-clamp-2">{job.params.prompt}</div>
                          {job.params.loras.length > 0 && (
                            <div className="mt-1 text-[11px] font-mono text-[#E5A93B] truncate">
                              {job.params.loras
                                .map((l) => `${l.name.split('/').pop()}:${l.strength}`)
                                .join(' · ')}
                            </div>
                          )}
                          {job.error && (
                            <div className="mt-1 text-[11px] text-[#FCA5A5]">{job.error}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top font-mono text-[11px] text-[#D1D5DB]">
                          <div className="truncate max-w-[180px]">
                            {job.params.model.split('/').pop()}
                          </div>
                          <div className="text-[#949BA8]">
                            {job.params.sampler} / {job.params.scheduler}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-[11px] text-[#D1D5DB] whitespace-nowrap">
                          <div>
                            CFG {job.params.cfgScale} · {job.params.steps}st
                          </div>
                          <div className="text-[#949BA8]">Seed {job.params.seed}</div>
                        </td>
                        <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-[11px] text-[#949BA8] whitespace-nowrap">
                          {job.durationMs ? `${(job.durationMs / 1000).toFixed(2)}s` : '—'}
                        </td>
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          {(job.status === 'queued' || job.status === 'running') && (
                            <button
                              type="button"
                              onClick={() => void cancelJob(job.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#DC2626] hover:bg-[#DC2626]/10 rounded"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Cancel
                            </button>
                          )}
                          {(job.status === 'failed' ||
                            job.status === 'cancelled' ||
                            job.status === 'completed') && (
                            <button
                              type="button"
                              onClick={() => void retryJob(job.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#E5E7EB] hover:bg-[#262B36] rounded"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Re-run
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Section 2: Generated Asset Library */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#16181D] border border-[#262A33] rounded-md">
              {(
                [
                  ['all', 'All Assets'],
                  ['placed', 'Placed in Book'],
                  ['unplaced', 'Unplaced'],
                  ['favorites', 'Favorites'],
                ] as Array<[AssetFilter, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setAssetFilter(id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    assetFilter === id
                      ? 'bg-[#262A33] text-[#F3F4F6]'
                      : 'text-[#949BA8] hover:text-[#F3F4F6]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <label className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-[#7D8594] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search prompt, model, or LoRA…"
                className="w-full pl-9 pr-3 py-1.5 bg-[#16181D] border border-[#262A33] focus:border-[#E5A93B] rounded-md text-xs text-[#F3F4F6] placeholder-[#6B7280] outline-none"
              />
            </label>
          </div>

          {filteredAssets.length === 0 ? (
            <div className="border border-[#262A33] rounded-lg bg-[#16181D] py-12 text-center text-sm text-[#949BA8]">
              No assets match your current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {filteredAssets.map((asset) => {
                const isPlaced = placedAssetIds.has(asset.id);
                return (
                  <article
                    key={asset.id}
                    className="border border-[#262A33] rounded-lg bg-[#16181D] overflow-hidden flex flex-col"
                  >
                    <div
                      className="aspect-[4/3] bg-[#0E0F12] overflow-hidden cursor-zoom-in"
                      onClick={() => setViewerId(asset.id)}
                    >
                      <StudioImage
                        src={assetThumbSrc(asset)}
                        alt={asset.title}
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-[#F3F4F6] leading-snug line-clamp-1">
                            {asset.title}
                          </h3>
                          <button
                            type="button"
                            onClick={() => toggleFavoriteAsset(asset.id)}
                            aria-label={asset.favorite ? 'Remove from favorites' : 'Add to favorites'}
                            className={`shrink-0 ${
                              asset.favorite
                                ? 'text-[#E5A93B]'
                                : 'text-[#646B78] hover:text-[#D1D5DB]'
                            }`}
                          >
                            <Star
                              className="w-4 h-4"
                              fill={asset.favorite ? 'currentColor' : 'none'}
                            />
                          </button>
                        </div>

                        <div className="mt-1 text-[11px] font-mono tabular-nums text-[#949BA8] flex items-center gap-1.5 flex-wrap">
                          <span>{asset.params.model.split('/').pop()}</span>
                          <span aria-hidden="true">·</span>
                          <span>{asset.params.steps}st</span>
                          <span aria-hidden="true">·</span>
                          <span>CFG {asset.params.cfgScale}</span>
                          <span aria-hidden="true">·</span>
                          <span>{isPlaced ? 'Placed' : 'Unplaced'}</span>
                        </div>

                        {asset.params.loras.length > 0 && (
                          <div className="mt-1.5 text-[11px] font-mono text-[#E5A93B] truncate">
                            {asset.params.loras
                              .map((l) => `${l.name.split('/').pop()}:${l.strength}`)
                              .join(' · ')}
                          </div>
                        )}
                      </div>

                      <div className="pt-2.5 border-t border-[#222630] flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setPlacingAsset(asset)}
                          className="text-xs font-medium text-[#F3F4F6] hover:text-[#E5A93B] transition-colors whitespace-nowrap"
                        >
                          Place in Panel
                        </button>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => iterateAssetInDirector(asset)}
                            className="flex items-center gap-1 text-xs font-medium text-[#E5A93B] hover:underline whitespace-nowrap"
                          >
                            <Sparkles className="w-3 h-3" />
                            Iterate
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteAsset(asset.id)}
                            aria-label={`Delete ${asset.title}`}
                            className="p-1 text-[#7D8594] hover:text-[#DC2626] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

        {viewerIndex >= 0 && (
          <AssetViewer
            assets={filteredAssets}
            index={viewerIndex}
            onClose={() => setViewerId(null)}
            onIndexChange={(i) => setViewerId(filteredAssets[i]?.id ?? null)}
          />
        )}
        </section>
      </div>

      {/* Place Asset into Page/Panel Modal */}
      {placingAsset && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[#16181D] border border-[#262A33] rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
                  Assign Artwork to Panel
                </h2>
                <p className="text-xs text-[#949BA8] mt-0.5 truncate">{placingAsset.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setPlacingAsset(null)}
                className="text-[#949BA8] hover:text-[#F3F4F6]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 max-h-80 overflow-y-auto">
              {project.pages.map((page) => (
                <div key={page.id} className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#D1D5DB]">
                    Page {page.pageNumber} — {page.title}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {page.panels.map((panel) => (
                      <button
                        key={panel.id}
                        type="button"
                        onClick={() => {
                          assignAssetToPanel(page.id, panel.id, placingAsset.id);
                          showToast(`Placed "${placingAsset.title}" into ${panel.label} (Page ${page.pageNumber}).`);
                          setPlacingAsset(null);
                        }}
                        className="px-3 py-2 text-left text-xs bg-[#0E0F12] hover:bg-[#1D2028] border border-[#262A33] hover:border-[#E5A93B] rounded-md text-[#F3F4F6] transition-colors truncate"
                      >
                        {panel.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
