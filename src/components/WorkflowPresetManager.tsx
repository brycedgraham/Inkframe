import React, { useState } from 'react';
import { Check, GitBranch, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { resolveWorkflowConfig } from '../shared/workflows.ts';
import type { WorkflowPreset } from '../shared/types.ts';
import { useStudio } from '../store/StudioContext.tsx';

export function WorkflowPresetManager() {
  const {
    workflows,
    activeWorkflowId,
    activeSubflowId,
    catalog,
    selectWorkflow,
    addWorkflow,
    updateWorkflow,
    deleteWorkflow,
    addSubflow,
    updateSubflow,
    deleteSubflow,
    addLoraToSubflow,
    updateSubflowLoraStrength,
    removeLoraFromSubflow,
    resetDefaultWorkflows,
  } = useStudio();

  const [selectedWfId, setSelectedWfId] = useState<string>(activeWorkflowId);
  const [creatingWf, setCreatingWf] = useState(false);
  const [newWfName, setNewWfName] = useState('');
  const [newWfArch, setNewWfArch] = useState('SDXL');
  const [newWfModel, setNewWfModel] = useState('SDXL/juggernautXL_ragnarokBy');

  const [creatingSf, setCreatingSf] = useState(false);
  const [newSfName, setNewSfName] = useState('');
  const [newSfDesc, setNewSfDesc] = useState('');
  const [newSfPrefix, setNewSfPrefix] = useState('');

  // Per-subflow on-the-fly LoRA draft state
  const [loraDraftBySubflow, setLoraDraftBySubflow] = useState<
    Record<string, { name: string; strength: number }>
  >({});

  const selectedWorkflow: WorkflowPreset =
    workflows.find((w) => w.id === selectedWfId) ?? workflows[0];

  const samplers = catalog.params?.samplers ?? [
    'er_sde',
    'euler',
    'euler_ancestral',
    'dpmpp_2m',
    'dpmpp_2m_sde_gpu',
  ];
  const schedulers = catalog.params?.schedulers ?? [
    'simple',
    'normal',
    'kl_optimal',
    'beta',
    'karras',
  ];

  const handleCreateWorkflow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWfName.trim() || !newWfModel.trim()) return;
    const id = addWorkflow({
      name: newWfName.trim(),
      architecture: newWfArch.trim() || 'Custom',
      description: 'Custom hierarchical base model workflow.',
      baseConfig: {
        model: newWfModel.trim(),
        negativePrompt: 'blurry, low quality, watermark',
        cfgScale: 5.0,
        steps: 24,
        sampler: 'euler',
        scheduler: 'simple',
        width: 1024,
        height: 1024,
      },
      subflows: [],
    });
    setSelectedWfId(id);
    setNewWfName('');
    setCreatingWf(false);
  };

  const handleCreateSubflow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSfName.trim()) return;
    addSubflow(selectedWorkflow.id, {
      name: newSfName.trim(),
      description: newSfDesc.trim() || 'Custom LoRA subflow inheriting parent model settings.',
      promptPrefix: newSfPrefix.trim() || undefined,
      loras: [],
    });
    setNewSfName('');
    setNewSfDesc('');
    setNewSfPrefix('');
    setCreatingSf(false);
  };

  const getLoraDraft = (subflowId: string) =>
    loraDraftBySubflow[subflowId] ?? { name: '', strength: 0.75 };

  const setLoraDraft = (subflowId: string, patch: Partial<{ name: string; strength: number }>) => {
    setLoraDraftBySubflow((prev) => ({
      ...prev,
      [subflowId]: { ...getLoraDraft(subflowId), ...patch },
    }));
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
            Hierarchical Workflow Presets
          </h2>
          <p className="text-xs text-[#949BA8]">
            Configure base diffusion model defaults (model, sampler, scheduler, CFG, steps) and attach LoRA subflows that can be extended on the fly.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={resetDefaultWorkflows}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#949BA8] hover:text-[#F3F4F6] border border-[#262A33] rounded-md transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore Anima & Krea2
          </button>
          <button
            type="button"
            onClick={() => setCreatingWf((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#E5A93B]" />
            New Base Workflow
          </button>
        </div>
      </div>

      {creatingWf && (
        <form
          onSubmit={handleCreateWorkflow}
          className="p-4 bg-[#16181D] border border-[#262A33] rounded-lg grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
        >
          <label className="sm:col-span-3 space-y-1">
            <span className="text-xs text-[#949BA8]">Workflow Name</span>
            <input
              required
              type="text"
              value={newWfName}
              onChange={(e) => setNewWfName(e.target.value)}
              placeholder="e.g. Illustrious Ink"
              className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none"
            />
          </label>
          <label className="sm:col-span-3 space-y-1">
            <span className="text-xs text-[#949BA8]">Architecture</span>
            <input
              type="text"
              value={newWfArch}
              onChange={(e) => setNewWfArch(e.target.value)}
              placeholder="SDXL / Flux / Anima"
              className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none"
            />
          </label>
          <label className="sm:col-span-4 space-y-1">
            <span className="text-xs text-[#949BA8]">Base Checkpoint Model</span>
            <input
              required
              type="text"
              value={newWfModel}
              onChange={(e) => setNewWfModel(e.target.value)}
              placeholder="SwarmUI model path"
              className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs font-mono text-[#F3F4F6] outline-none"
            />
          </label>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreatingWf(false)}
              className="px-2.5 py-1.5 text-xs text-[#949BA8] hover:text-[#F3F4F6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] rounded whitespace-nowrap"
            >
              Create
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Base Model Workflow Hierarchy List */}
        <div className="lg:col-span-4 border border-[#262A33] rounded-lg bg-[#16181D] divide-y divide-[#222630] overflow-hidden self-start">
          {workflows.map((wf) => {
            const isSelected = wf.id === selectedWorkflow.id;
            const isActive = wf.id === activeWorkflowId;
            return (
              <div
                key={wf.id}
                onClick={() => setSelectedWfId(wf.id)}
                className={`p-4 cursor-pointer transition-colors ${
                  isSelected ? 'bg-[#1D2028]' : 'hover:bg-[#1A1D24]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <GitBranch
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-[#E5A93B]' : 'text-[#7D8594]'
                        }`}
                      />
                      <span className="text-sm font-semibold text-[#F3F4F6] truncate">
                        {wf.name}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] font-mono tabular-nums text-[#949BA8]">
                      {wf.architecture} · CFG {wf.baseConfig.cfgScale} · {wf.baseConfig.steps}st ·{' '}
                      {wf.baseConfig.sampler}/{wf.baseConfig.scheduler}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      isActive ? 'text-[#E5A93B]' : 'text-[#7D8594]'
                    }`}
                  >
                    {isActive ? 'Active' : `${wf.subflows.length} subflows`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right: Selected Base Model Config + Subflows Tree */}
        <div className="lg:col-span-8 space-y-5">
          {/* Base Model Config Card */}
          <div className="border border-[#262A33] rounded-lg bg-[#16181D] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#222630]">
              <div>
                <h3 className="font-display text-base font-semibold text-[#F3F4F6]">
                  {selectedWorkflow.name} — Base Model Config
                </h3>
                <p className="text-xs text-[#949BA8] mt-0.5">{selectedWorkflow.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectWorkflow(selectedWorkflow.id, null)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    activeWorkflowId === selectedWorkflow.id && activeSubflowId === null
                      ? 'bg-[#E5A93B] border-[#E5A93B] text-[#0E0F12]'
                      : 'bg-[#0E0F12] border-[#262A33] text-[#F3F4F6] hover:border-[#E5A93B]'
                  }`}
                >
                  {activeWorkflowId === selectedWorkflow.id && activeSubflowId === null && (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  Use Base Only
                </button>
                {workflows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => deleteWorkflow(selectedWorkflow.id)}
                    aria-label={`Delete workflow ${selectedWorkflow.name}`}
                    className="p-1.5 text-[#7D8594] hover:text-[#DC2626] transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <label className="sm:col-span-4 space-y-1">
                <span className="text-xs text-[#949BA8]">Base Checkpoint Model</span>
                <input
                  type="text"
                  list="inkframe-model-list"
                  value={selectedWorkflow.baseConfig.model}
                  onChange={(e) =>
                    updateWorkflow(selectedWorkflow.id, {
                      baseConfig: { model: e.target.value },
                    })
                  }
                  className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs font-mono text-[#F3F4F6] outline-none"
                />
                <datalist id="inkframe-model-list">
                  {catalog.models.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.title}
                    </option>
                  ))}
                </datalist>
              </label>

              <label className="sm:col-span-1 space-y-1">
                <span className="text-xs text-[#949BA8]">CFG Scale</span>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={20}
                  value={selectedWorkflow.baseConfig.cfgScale}
                  onChange={(e) =>
                    updateWorkflow(selectedWorkflow.id, {
                      baseConfig: { cfgScale: Number(e.target.value) },
                    })
                  }
                  className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                />
              </label>

              <label className="sm:col-span-1 space-y-1">
                <span className="text-xs text-[#949BA8]">Steps</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={selectedWorkflow.baseConfig.steps}
                  onChange={(e) =>
                    updateWorkflow(selectedWorkflow.id, {
                      baseConfig: { steps: Number(e.target.value) },
                    })
                  }
                  className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-xs text-[#949BA8]">Sampler</span>
                <select
                  value={selectedWorkflow.baseConfig.sampler}
                  onChange={(e) =>
                    updateWorkflow(selectedWorkflow.id, {
                      baseConfig: { sampler: e.target.value },
                    })
                  }
                  className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs font-mono text-[#F3F4F6] outline-none"
                >
                  {!samplers.includes(selectedWorkflow.baseConfig.sampler) && (
                    <option value={selectedWorkflow.baseConfig.sampler}>
                      {selectedWorkflow.baseConfig.sampler}
                    </option>
                  )}
                  {samplers.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-xs text-[#949BA8]">Scheduler</span>
                <select
                  value={selectedWorkflow.baseConfig.scheduler}
                  onChange={(e) =>
                    updateWorkflow(selectedWorkflow.id, {
                      baseConfig: { scheduler: e.target.value },
                    })
                  }
                  className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs font-mono text-[#F3F4F6] outline-none"
                >
                  {!schedulers.includes(selectedWorkflow.baseConfig.scheduler) && (
                    <option value={selectedWorkflow.baseConfig.scheduler}>
                      {selectedWorkflow.baseConfig.scheduler}
                    </option>
                  )}
                  {schedulers.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc}
                    </option>
                  ))}
                </select>
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-xs text-[#949BA8]">Default Resolution</span>
                <select
                  value={`${selectedWorkflow.baseConfig.width}x${selectedWorkflow.baseConfig.height}`}
                  onChange={(e) => {
                    const [w, h] = e.target.value.split('x').map(Number);
                    updateWorkflow(selectedWorkflow.id, {
                      baseConfig: { width: w, height: h },
                    });
                  }}
                  className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                >
                  <option value="1152x768">1152 × 768 (3:2)</option>
                  <option value="1152x896">1152 × 896 (4:3)</option>
                  <option value="1024x1024">1024 × 1024 (1:1)</option>
                  <option value="1344x768">1344 × 768 (16:9)</option>
                  <option value="896x1152">896 × 1152 (3:4)</option>
                  <option value="1216x832">1216 × 832 (Spread)</option>
                </select>
              </label>

              <label className="sm:col-span-6 space-y-1">
                <span className="text-xs text-[#949BA8]">Base Negative Prompt</span>
                <input
                  type="text"
                  value={selectedWorkflow.baseConfig.negativePrompt}
                  onChange={(e) =>
                    updateWorkflow(selectedWorkflow.id, {
                      baseConfig: { negativePrompt: e.target.value },
                    })
                  }
                  className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none"
                />
              </label>
            </div>
          </div>

          {/* Child Subflows Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-xs font-semibold text-[#D1D5DB]">
                Subflows under {selectedWorkflow.name} ·{' '}
                <span className="font-mono tabular-nums text-[#949BA8]">
                  {selectedWorkflow.subflows.length}
                </span>
              </h4>
              <button
                type="button"
                onClick={() => setCreatingSf((v) => !v)}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#E5A93B] hover:bg-[#E5A93B]/10 border border-[#262A33] rounded transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Subflow
              </button>
            </div>

            {creatingSf && (
              <form
                onSubmit={handleCreateSubflow}
                className="p-4 bg-[#16181D] border border-[#262A33] rounded-lg grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
              >
                <label className="sm:col-span-4 space-y-1">
                  <span className="text-xs text-[#949BA8]">Subflow Name</span>
                  <input
                    required
                    type="text"
                    value={newSfName}
                    onChange={(e) => setNewSfName(e.target.value)}
                    placeholder="e.g. Rainy Alley Character Stack"
                    className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none"
                  />
                </label>
                <label className="sm:col-span-5 space-y-1">
                  <span className="text-xs text-[#949BA8]">Optional Style Prefix</span>
                  <input
                    type="text"
                    value={newSfPrefix}
                    onChange={(e) => setNewSfPrefix(e.target.value)}
                    placeholder="e.g. ink linework, warm lantern glow"
                    className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none"
                  />
                </label>
                <div className="sm:col-span-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatingSf(false)}
                    className="px-2 py-1.5 text-xs text-[#949BA8] hover:text-[#F3F4F6]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] rounded whitespace-nowrap"
                  >
                    Create Subflow
                  </button>
                </div>
              </form>
            )}

            {selectedWorkflow.subflows.length === 0 ? (
              <div className="p-6 border border-[#262A33] rounded-lg bg-[#16181D] text-center text-xs text-[#949BA8]">
                No subflows under {selectedWorkflow.name} yet. Add a subflow to attach reusable LoRA stacks and optional step/CFG overrides.
              </div>
            ) : (
              <div className="space-y-3">
                {selectedWorkflow.subflows.map((sf) => {
                  const isActiveSubflow =
                    activeWorkflowId === selectedWorkflow.id && activeSubflowId === sf.id;
                  const resolved = resolveWorkflowConfig(selectedWorkflow, sf);
                  const draft = getLoraDraft(sf.id);

                  return (
                    <div
                      key={sf.id}
                      className={`border rounded-lg bg-[#16181D] p-4 space-y-3 ${
                        isActiveSubflow ? 'border-[#E5A93B]' : 'border-[#262A33]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F3F4F6]">{sf.name}</div>
                          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-[#949BA8]">
                            Inherits {selectedWorkflow.name} · CFG {resolved.cfgScale} ·{' '}
                            {resolved.steps} steps · {resolved.sampler}/{resolved.scheduler}
                          </div>
                          {sf.description && (
                            <p className="mt-1 text-xs text-[#949BA8]">{sf.description}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => selectWorkflow(selectedWorkflow.id, sf.id)}
                            className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                              isActiveSubflow
                                ? 'bg-[#E5A93B] text-[#0E0F12]'
                                : 'bg-[#1D2028] hover:bg-[#262B36] text-[#F3F4F6] border border-[#262A33]'
                            }`}
                          >
                            {isActiveSubflow && <Check className="w-3.5 h-3.5" />}
                            {isActiveSubflow ? 'Active' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteSubflow(selectedWorkflow.id, sf.id)}
                            aria-label={`Delete subflow ${sf.name}`}
                            className="p-1.5 text-[#7D8594] hover:text-[#DC2626]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Optional Subflow Prompt Prefix & Overrides */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-[#222630]">
                        <label className="sm:col-span-6 space-y-1">
                          <span className="text-[11px] text-[#949BA8]">Style Prompt Prefix</span>
                          <input
                            type="text"
                            value={sf.promptPrefix ?? ''}
                            onChange={(e) =>
                              updateSubflow(selectedWorkflow.id, sf.id, {
                                promptPrefix: e.target.value || undefined,
                              })
                            }
                            placeholder="Optional prefix prepended to prompts"
                            className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs text-[#F3F4F6] outline-none"
                          />
                        </label>
                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-[11px] text-[#949BA8]">CFG Override</span>
                          <input
                            type="number"
                            step={0.5}
                            min={1}
                            max={20}
                            placeholder={String(selectedWorkflow.baseConfig.cfgScale)}
                            value={sf.overrides?.cfgScale ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              updateSubflow(selectedWorkflow.id, sf.id, {
                                overrides: {
                                  ...sf.overrides,
                                  cfgScale: raw === '' ? undefined : Number(raw),
                                },
                              });
                            }}
                            className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                          />
                        </label>
                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-[11px] text-[#949BA8]">Steps Override</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            placeholder={String(selectedWorkflow.baseConfig.steps)}
                            value={sf.overrides?.steps ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              updateSubflow(selectedWorkflow.id, sf.id, {
                                overrides: {
                                  ...sf.overrides,
                                  steps: raw === '' ? undefined : Number(raw),
                                },
                              });
                            }}
                            className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                          />
                        </label>
                      </div>

                      {/* Subflow LoRA Stack + On-The-Fly Subsequent LoRA Adder */}
                      <div className="space-y-2 pt-2 border-t border-[#222630]">
                        <div className="text-[11px] font-medium text-[#949BA8]">
                          LoRA Config Stack ({sf.loras.length})
                        </div>

                        {sf.loras.length > 0 && (
                          <div className="divide-y divide-[#222630] border border-[#262A33] rounded bg-[#0E0F12]">
                            {sf.loras.map((lora) => (
                              <div
                                key={lora.name}
                                className="px-3 py-1.5 flex items-center gap-3 text-xs"
                              >
                                <span className="font-mono text-[#E5E7EB] flex-1 truncate">
                                  {lora.name}
                                </span>
                                <input
                                  type="range"
                                  min={-1.5}
                                  max={1.5}
                                  step={0.05}
                                  value={lora.strength}
                                  onChange={(e) =>
                                    updateSubflowLoraStrength(
                                      selectedWorkflow.id,
                                      sf.id,
                                      lora.name,
                                      Number(e.target.value),
                                    )
                                  }
                                  className="w-24 accent-[#E5A93B]"
                                />
                                <span className="w-10 text-right font-mono tabular-nums text-[#E5A93B]">
                                  {lora.strength.toFixed(2)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeLoraFromSubflow(selectedWorkflow.id, sf.id, lora.name)
                                  }
                                  aria-label={`Remove ${lora.name}`}
                                  className="text-[#7D8594] hover:text-[#DC2626]"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Subsequent LoRA On-the-Fly Bar */}
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={draft.name}
                            onChange={(e) => {
                              const chosen = e.target.value;
                              const ref = catalog.loras.find((l) => l.name === chosen);
                              setLoraDraft(sf.id, {
                                name: chosen,
                                strength: ref?.recommendedWeight ?? draft.strength,
                              });
                            }}
                            className="flex-1 min-w-[160px] bg-[#0E0F12] border border-[#262A33] rounded px-2.5 py-1 text-xs text-[#F3F4F6] outline-none"
                          >
                            <option value="">Add subsequent LoRA from catalog…</option>
                            {catalog.loras.map((l) => (
                              <option key={l.name} value={l.name}>
                                {l.title} ({l.name})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={draft.name}
                            onChange={(e) => setLoraDraft(sf.id, { name: e.target.value })}
                            placeholder="or custom LoRA name"
                            className="w-40 bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs font-mono text-[#F3F4F6] outline-none"
                          />
                          <input
                            type="number"
                            step={0.05}
                            min={-2}
                            max={2}
                            aria-label="LoRA weight"
                            value={draft.strength}
                            onChange={(e) =>
                              setLoraDraft(sf.id, { strength: Number(e.target.value) })
                            }
                            className="w-16 bg-[#0E0F12] border border-[#262A33] rounded px-2 py-1 text-xs font-mono tabular-nums text-[#F3F4F6] outline-none"
                          />
                          <button
                            type="button"
                            disabled={!draft.name.trim()}
                            onClick={() => {
                              addLoraToSubflow(selectedWorkflow.id, sf.id, {
                                name: draft.name.trim(),
                                strength: draft.strength,
                              });
                              setLoraDraft(sf.id, { name: '', strength: 0.75 });
                            }}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 rounded whitespace-nowrap"
                          >
                            <Plus className="w-3 h-3" />
                            Add LoRA
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
