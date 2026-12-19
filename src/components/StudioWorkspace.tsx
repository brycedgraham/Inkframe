import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cpu,
  GitBranch,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { DEFAULT_SYSTEM_PROMPT_CLIENT } from '../data/starterProject.ts';
import type { GeneratedAsset, ImageProviderId, LlmProviderId } from '../shared/types.ts';
import { useStudio } from '../store/StudioContext.tsx';
import { assetSrc, assetThumbSrc } from '../store/studioApi.ts';
import { CatalogSelect } from './CatalogSelect.tsx';
import { PageArtboard } from './PageArtboard.tsx';
import { AgentActivityFeed as AgentActivityFeedBase } from './AgentActivityFeed.tsx';
import { StudioImage } from './StudioImage.tsx';

// The workspace reads the merged facade; memo keeps its re-renders from
// cascading into the activity feed unless events actually change.
const AgentActivityFeed = memo(AgentActivityFeedBase);

const STARTER_DIRECTIONS = [
  'Use the active Krea2 workflow to storyboard Page 3 as a 2×2 comic grid of a rooftop lantern chase, generate the panels, and letter the dialogue.',
  'Switch to the Krea2 Editorial Gouache Storybook workflow and create a new facing storybook spread continuing the observatory chapter.',
  'Attach a rim-lighting LoRA at 0.75 strength to the current subflow on the fly, then iterate on Panel 2 with dramatic twilight rim lighting.',
  'List all configured workflows and SwarmUI LoRAs, then recommend the best subflow for a moody noir alley confrontation.',
];

export function StudioWorkspace() {
  const {
    project,
    activePage,
    setActivePageId,
    assetsById,
    messages,
    isDirectorThinking,
    directorError,
    orphanTurn,
    rejoinDirectorTurn,
    rejoining,
    directorDraftInput,
    setDirectorDraftInput,
    verboseDirector,
    setVerboseDirector,
    directorContextMessages,
    setDirectorContextMessages,
    liveEvents,
    sendDirectorMessage,
    interruptDirector,
    preferredLlm,
    setPreferredLlm,
    preferredImageProvider,
    setPreferredImageProvider,
    providerStatus,
    catalog,
    workflows,
    activeWorkflow,
    activeSubflow,
    resolvedWorkflow,
    selectWorkflow,
    addLoraToSubflow,
    removeLoraFromSubflow,
    updateProjectMeta,
    setActiveTab,
    iteratePanelInDirector,
    persistUploads,
    showToast,
  } = useStudio();

  const [systemPromptOpen, setSystemPromptOpen] = useState(false);
  const [quickLoraOpen, setQuickLoraOpen] = useState(false);
  const [quickLoraName, setQuickLoraName] = useState('');
  const [quickLoraStrength, setQuickLoraStrength] = useState(0.75);
  const [expandedToolsMsgId, setExpandedToolsMsgId] = useState<string | null>(null);
  const [topCollapsed, setTopCollapsed] = useState(false);
  const [bottomCollapsed, setBottomCollapsed] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<GeneratedAsset[]>([]);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isDirectorThinking, liveEvents.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!directorDraftInput.trim() && !pendingAttachments.length) || isDirectorThinking) return;
    void sendDirectorMessage(directorDraftInput, pendingAttachments);
    setPendingAttachments([]);
  };

  const handleAttachFiles = (files: File[]) => {
    const cap = 4 - pendingAttachments.length;
    if (cap <= 0) {
      showToast('Up to 4 images per message.');
      return;
    }
    const picked = files.slice(0, cap);
    if (picked.length < files.length) showToast('Up to 4 images per message.');
    void persistUploads(picked).then((made) => setPendingAttachments((prev) => [...prev, ...made]));
  };

  const handleResetPrompt = () => {
    updateProjectMeta({ systemPrompt: DEFAULT_SYSTEM_PROMPT_CLIENT });
    showToast('Restored default Art Director system prompt.');
  };

  const activeProviderLabel =
    preferredImageProvider === 'auto'
      ? providerStatus?.defaultImageProvider === 'swarmui'
        ? 'Auto (SwarmUI)'
        : providerStatus?.defaultImageProvider === 'openai'
          ? 'Auto (OpenAI)'
          : 'Auto (Storyboard Draft)'
      : preferredImageProvider === 'swarmui'
        ? 'SwarmUI API'
        : preferredImageProvider === 'openai'
          ? 'OpenAI Images'
          : 'Storyboard Draft';

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 bg-[#0E0F12]">
      {/* Left Pane: LLM-First Art Director Workstation */}
      <section className="lg:col-span-7 flex flex-col min-h-0 border-r border-[#262A33]">
        {!topCollapsed && (
          <>
        {/* Sub-header toolbar */}
        <div id="studio-top" className="shrink-0 px-6 py-3.5 border-b border-[#262A33] bg-[#16181D] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-base font-semibold text-[#F3F4F6] truncate">
              Art Director
            </h1>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-[#949BA8] flex-wrap">
              <input
                type="text"
                value={project.title}
                onChange={(e) => updateProjectMeta({ title: e.target.value })}
                placeholder="Untitled Project"
                aria-label="Project title"
                className="bg-[#0E0F12] border border-[#262A33] hover:border-[#3A4050] focus:border-[#E5A93B] rounded-md px-2.5 py-1 text-xs font-medium text-[#F3F4F6] w-56 outline-none transition-colors"
              />
              <span aria-hidden="true">·</span>
              <span>{activeProviderLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{project.pages.length} pages</span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <label className="flex items-center gap-1.5 text-xs text-[#949BA8]">
              <span className="sr-only">LLM Provider</span>
              <Cpu className="w-3.5 h-3.5 text-[#949BA8]" />
              <select
                value={preferredLlm}
                onChange={(e) => setPreferredLlm(e.target.value as LlmProviderId)}
                className="bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-1.5 text-xs text-[#F3F4F6] focus:border-[#E5A93B] outline-none"
              >
                <option value="auto">LLM: Auto</option>
                <option value="openai">LLM: OpenAI API</option>
                <option value="gemini">LLM: Gemini 4</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-[#949BA8]">
              <span className="sr-only">Image Provider</span>
              <select
                value={preferredImageProvider}
                onChange={(e) => setPreferredImageProvider(e.target.value as ImageProviderId)}
                className="bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-1.5 text-xs text-[#F3F4F6] focus:border-[#E5A93B] outline-none"
              >
                <option value="auto">Images: Auto</option>
                <option value="swarmui">Images: SwarmUI MCP</option>
                <option value="openai">Images: OpenAI</option>
                <option value="storyboard_draft">Images: Storyboard Draft</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => setSystemPromptOpen((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                systemPromptOpen
                  ? 'bg-[#1D2028] border-[#E5A93B] text-[#E5A93B]'
                  : 'bg-[#0E0F12] border-[#262A33] text-[#949BA8] hover:text-[#F3F4F6]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              System Prompt
            </button>

            <button
              type="button"
              onClick={() => setTopCollapsed(true)}
              aria-controls="studio-top"
              aria-expanded={!topCollapsed}
              aria-label="Hide toolbar"
              title="Hide toolbar"
              className="p-1.5 text-[#949BA8] hover:text-[#F3F4F6] rounded-md hover:bg-[#1D2028] transition-colors shrink-0"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Active Hierarchical Workflow & Subflow Strip */}
        <div className="shrink-0 px-6 py-2.5 border-b border-[#262A33] bg-[#121419] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <GitBranch className="w-3.5 h-3.5 text-[#E5A93B] shrink-0" />
              <select
                aria-label="Base diffusion workflow"
                value={activeWorkflow.id}
                onChange={(e) => selectWorkflow(e.target.value)}
                className="bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs font-medium text-[#F3F4F6] outline-none"
              >
                {workflows.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    Base: {wf.name}
                  </option>
                ))}
              </select>

              <span aria-hidden="true" className="text-xs text-[#646B78]">
                /
              </span>

              <select
                aria-label="LoRA subflow"
                value={activeSubflow?.id ?? '__base__'}
                onChange={(e) =>
                  selectWorkflow(
                    activeWorkflow.id,
                    e.target.value === '__base__' ? null : e.target.value,
                  )
                }
                className="bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs text-[#F3F4F6] outline-none"
              >
                <option value="__base__">Base Model Only (No LoRAs)</option>
                {activeWorkflow.subflows.map((sf) => (
                  <option key={sf.id} value={sf.id}>
                    Subflow: {sf.name} ({sf.loras.length} LoRA{sf.loras.length === 1 ? '' : 's'})
                  </option>
                ))}
              </select>

              {activeSubflow && (
                <button
                  type="button"
                  onClick={() => setQuickLoraOpen((v) => !v)}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#E5A93B] hover:bg-[#E5A93B]/10 border border-[#262A33] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  Add LoRA
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className="text-[11px] font-medium text-[#949BA8] hover:text-[#F3F4F6] transition-colors whitespace-nowrap shrink-0"
            >
              Manage Workflows
            </button>
          </div>

          {/* Unboxed resolved workflow telemetry */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono tabular-nums text-[#949BA8]">
            <span className="text-[#D1D5DB]">{resolvedWorkflow.model.split('/').pop()}</span>
            <span aria-hidden="true">·</span>
            <span>
              {resolvedWorkflow.sampler} / {resolvedWorkflow.scheduler}
            </span>
            <span aria-hidden="true">·</span>
            <span>CFG {resolvedWorkflow.cfgScale}</span>
            <span aria-hidden="true">·</span>
            <span>{resolvedWorkflow.steps} steps</span>
            <span aria-hidden="true">·</span>
            <span>
              {resolvedWorkflow.width}×{resolvedWorkflow.height}
            </span>
            {resolvedWorkflow.loras.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex flex-wrap items-center gap-2 text-[#E5A93B]">
                  {resolvedWorkflow.loras.map((l) => (
                    <span key={l.name} className="inline-flex items-center gap-1">
                      <span>
                        {l.name.split('/').pop()}:{l.strength.toFixed(2)}
                      </span>
                      {activeSubflow && (
                        <button
                          type="button"
                          onClick={() =>
                            removeLoraFromSubflow(activeWorkflow.id, activeSubflow.id, l.name)
                          }
                          aria-label={`Remove ${l.name} from subflow`}
                          className="text-[#949BA8] hover:text-[#DC2626]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </span>
              </>
            )}
          </div>

          {/* On-the-fly Subsequent LoRA Append Bar */}
          {quickLoraOpen && activeSubflow && (
            <div className="pt-2 border-t border-[#222630] flex flex-wrap items-center gap-2">
              <CatalogSelect
                items={catalog.loras}
                value={quickLoraName}
                onChange={(chosen) => {
                  setQuickLoraName(chosen);
                  const ref = catalog.loras.find((l) => l.name === chosen);
                  if (ref?.recommendedWeight !== undefined) {
                    setQuickLoraStrength(ref.recommendedWeight);
                  }
                }}
                emptyLabel="Choose LoRA from SwarmUI catalog…"
                className="flex-1 min-w-[180px]"
                selectClassName="bg-[#0E0F12] border border-[#262A33] rounded px-2.5 py-1 text-xs text-[#F3F4F6] outline-none"
              />
              <input
                type="text"
                value={quickLoraName}
                onChange={(e) => setQuickLoraName(e.target.value)}
                placeholder="or type custom LoRA path"
                className="w-44 bg-[#0E0F12] border border-[#262A33] rounded px-2.5 py-1 text-xs font-mono text-[#F3F4F6] placeholder-[#646B78] outline-none focus:border-[#E5A93B]"
              />
              <label className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#949BA8]">
                <span>Wt</span>
                <input
                  type="number"
                  step={0.05}
                  min={-2}
                  max={2}
                  value={quickLoraStrength}
                  onChange={(e) => setQuickLoraStrength(Number(e.target.value))}
                  className="w-16 bg-[#0E0F12] border border-[#262A33] rounded px-2 py-1 text-xs text-[#F3F4F6] outline-none"
                />
              </label>
              <button
                type="button"
                disabled={!quickLoraName.trim()}
                onClick={() => {
                  addLoraToSubflow(activeWorkflow.id, activeSubflow.id, {
                    name: quickLoraName.trim(),
                    strength: quickLoraStrength,
                  });
                  setQuickLoraName('');
                  setQuickLoraOpen(false);
                }}
                className="px-3 py-1 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 rounded whitespace-nowrap"
              >
                Append to Subflow
              </button>
            </div>
          )}
        </div>

        {/* Collapsible System Prompt Editor */}
        {systemPromptOpen && (
          <div className="shrink-0 px-6 py-4 border-b border-[#262A33] bg-[#13151A] space-y-2.5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-xs font-semibold text-[#F3F4F6]">
                  Director System Instructions & App Understanding
                </h2>
                <p className="text-xs text-[#949BA8]">
                  Sent on every turn alongside live project pages, panels, and MCP tool schemas.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetPrompt}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-[#949BA8] hover:text-[#F3F4F6] rounded border border-[#262A33] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Default
              </button>
            </div>
            <textarea
              rows={5}
              value={project.systemPrompt}
              onChange={(e) => updateProjectMeta({ systemPrompt: e.target.value })}
              className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded-md p-3 text-xs font-mono text-[#E5E7EB] leading-relaxed outline-none resize-y"
            />
          </div>
        )}
          </>
        )}

        {/* Collapsed toolbar summary bar */}
        {topCollapsed && (
          <div className="shrink-0 px-6 py-1.5 border-b border-[#262A33] bg-[#16181D] flex items-center justify-between gap-3">
            <span className="text-xs text-[#949BA8] truncate">
              {activeWorkflow.name}
              {activeSubflow ? ` / ${activeSubflow.name}` : ''} · {project.pages.length} page
              {project.pages.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => setTopCollapsed(false)}
              aria-controls="studio-top"
              aria-expanded={false}
              aria-label="Show toolbar"
              title="Show toolbar"
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#E5A93B] hover:bg-[#E5A93B]/10 border border-[#262A33] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              Toolbar
            </button>
          </div>
        )}

        {/* Dropped-stream reattach banner */}
        {orphanTurn && (
          <div className="shrink-0 px-6 py-2 border-b border-[#262A33] bg-[#1D2028] flex items-center justify-between gap-3">
            <span className="text-xs text-[#E5A93B] truncate">
              Art Director turn from a dropped connection is still running on the server —
              reconnecting automatically.
            </span>
            <button
              type="button"
              onClick={rejoinDirectorTurn}
              disabled={rejoining}
              className="px-2 py-1 text-[11px] font-medium text-[#F3F4F6] bg-[#262B36] hover:bg-[#303645] border border-[#262A33] rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {rejoining ? 'Rejoining…' : 'Rejoin now'}
            </button>
          </div>
        )}

        {/* Conversation Feed */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const toolCount = msg.toolCalls?.length ?? 0;
            const toolsExpanded = expandedToolsMsgId === msg.id || toolCount <= 3;

            return (
              <article key={msg.id} className={isUser ? 'pl-10' : ''}>
                <div className="flex items-center justify-between gap-3 mb-1.5 text-xs text-[#949BA8]">
                  <span className="font-semibold text-[#F3F4F6]">
                    {isUser ? 'Creator' : 'Art Director'}
                  </span>
                  <div className="flex items-center gap-2 font-mono tabular-nums text-[11px]">
                    {msg.providerUsed && <span>{msg.providerUsed}</span>}
                    {msg.providerUsed && <span aria-hidden="true">·</span>}
                    <span>
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>

                <div
                  className={`rounded-lg px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    isUser
                      ? 'bg-[#1D2028] border border-[#2F3542] text-[#F3F4F6]'
                      : 'bg-[#16181D] border border-[#262A33] text-[#E5E7EB]'
                  }`}
                >
                  {msg.content}
                </div>

                {/* Thumbnails of images the creator attached to this message */}
                {msg.attachmentAssetIds && msg.attachmentAssetIds.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {msg.attachmentAssetIds.map((aid) => {
                      const asset = assetsById.get(aid);
                      if (!asset) return null;
                      return (
                        <div
                          key={aid}
                          className="w-24 h-24 border border-[#262A33] rounded-md overflow-hidden bg-[#0E0F12]"
                        >
                          <StudioImage
                            src={assetSrc(asset)}
                            alt={asset.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline MCP Tool Execution Trace */}
                {toolCount > 0 && (
                  <div className="mt-2.5 border border-[#262A33] rounded-md bg-[#121419] overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedToolsMsgId(expandedToolsMsgId === msg.id ? null : msg.id)
                      }
                      className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-[#949BA8] hover:text-[#F3F4F6] transition-colors"
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <Wrench className="w-3.5 h-3.5 text-[#E5A93B]" />
                        <span>
                          {toolCount} MCP tool call{toolCount === 1 ? '' : 's'} executed
                        </span>
                      </span>
                      {toolsExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {toolsExpanded && (
                      <div className="border-t border-[#262A33] divide-y divide-[#1E222B]">
                        {msg.toolCalls?.map((tc) => (
                          <div key={tc.id} className="px-3.5 py-2 text-xs flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 font-mono text-[11px]">
                                <span className="text-[#E5A93B] font-medium">{tc.name}</span>
                                <span aria-hidden="true" className="text-[#4B5262]">
                                  ·
                                </span>
                                <span
                                  className={
                                    tc.status === 'ok' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                  }
                                >
                                  {tc.status === 'ok' ? 'Completed' : 'Error'}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[#949BA8] break-words">{tc.summary}</p>
                            </div>
                            <span className="font-mono tabular-nums text-[11px] text-[#6E7685] shrink-0">
                              {tc.durationMs}ms
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Previews of Assets Generated During This Turn */}
                {msg.createdAssetIds && msg.createdAssetIds.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {msg.createdAssetIds.map((aid) => {
                      const asset = assetsById.get(aid);
                      if (!asset) return null;
                      return (
                        <div
                          key={aid}
                          className="border border-[#262A33] rounded-md overflow-hidden bg-[#16181D]"
                        >
                          <div className="aspect-[4/3] bg-[#0E0F12]">
                            <StudioImage
                              src={assetSrc(asset)}
                              alt={asset.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="px-2.5 py-2">
                            <div className="text-xs font-medium text-[#F3F4F6] truncate">
                              {asset.title}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#949BA8] truncate">
                              CFG {asset.params.cfgScale} · {asset.params.steps}st · {asset.params.seed}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}

          {isDirectorThinking && (
            <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-[#16181D] border border-[#262A33] text-xs text-[#949BA8]">
              <Loader2 className="w-4 h-4 text-[#E5A93B] animate-spin shrink-0" />
              <span className="flex-1">Art Director is planning panels and executing MCP tools…</span>
              <button
                type="button"
                onClick={() => void interruptDirector()}
                className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#DC2626]/10 border border-[#DC2626]/40 rounded transition-colors shrink-0"
              >
                <Square className="w-3 h-3" />
                Stop
              </button>
            </div>
          )}

          {directorError && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/40 text-xs text-[#FCA5A5]"
            >
              {directorError}
            </div>
          )}

          {/* Quick direction starters when conversation is fresh */}
          {messages.length <= 2 && !isDirectorThinking && (
            <div className="pt-2 space-y-2">
              <div className="text-xs font-medium text-[#949BA8]">Quick Director Prompts</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {STARTER_DIRECTIONS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendDirectorMessage(prompt)}
                    className="text-left p-3 rounded-md bg-[#16181D] hover:bg-[#1D2028] border border-[#262A33] text-xs text-[#D1D5DB] leading-relaxed transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {verboseDirector && liveEvents.length > 0 && <AgentActivityFeed events={liveEvents} />}

          <div ref={chatEndRef} />
        </div>

        {/* Prompt Composer */}
        <form
          onSubmit={handleSubmit}
          className="shrink-0 p-4 border-t border-[#262A33] bg-[#16181D]"
        >
          {pendingAttachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {pendingAttachments.map((a) => (
                <div
                  key={a.id}
                  className="relative w-16 h-16 rounded-md overflow-hidden border border-[#262A33] bg-[#0E0F12]"
                >
                  <StudioImage src={assetThumbSrc(a)} alt={a.title} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPendingAttachments((prev) => prev.filter((p) => p.id !== a.id))}
                    className="absolute top-0.5 right-0.5 rounded bg-[#0E0F12]/80 p-0.5 text-[#949BA8] hover:text-[#F3F4F6]"
                    aria-label={`Remove ${a.title}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-end gap-3 bg-[#0E0F12] border border-[#262A33] focus-within:border-[#E5A93B] rounded-lg p-2.5 transition-colors">
            <textarea
              rows={2}
              value={directorDraftInput}
              onChange={(e) => setDirectorDraftInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder="Direct a scene, ask to search SwarmUI LoRAs, tune CFG/steps, or lay out a new comic page…"
              className="flex-1 bg-transparent text-sm text-[#F3F4F6] placeholder-[#6B7280] outline-none resize-none leading-relaxed"
            />
            <button
              type="button"
              onClick={() => attachInputRef.current?.click()}
              disabled={isDirectorThinking || pendingAttachments.length >= 4}
              className="p-2 rounded-md text-[#949BA8] hover:text-[#F3F4F6] hover:bg-[#1D2028] disabled:opacity-40 transition-colors shrink-0"
              aria-label="Attach images to this message"
              title="Attach images (PNG/JPEG/WebP, max 4 per message)"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <input
              ref={attachInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (files.length) handleAttachFiles(files);
              }}
            />
            <button
              type="submit"
              disabled={isDirectorThinking || (!directorDraftInput.trim() && !pendingAttachments.length)}
              className="px-4 py-2 text-xs font-semibold bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 text-[#0E0F12] rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Direct
            </button>
          </div>
          <label className="mt-2 flex w-fit items-center gap-1.5 text-[11px] text-[#949BA8] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={verboseDirector}
              onChange={(e) => setVerboseDirector(e.target.checked)}
              className="accent-[#E5A93B]"
            />
            Verbose agent feed
          </label>
          <label className="mt-2 flex w-fit items-center gap-1.5 text-[11px] text-[#949BA8]">
            Context window
            <input
              type="number"
              min={4}
              max={200}
              value={directorContextMessages}
              onChange={(e) => setDirectorContextMessages(Number(e.target.value))}
              className="w-16 bg-[#0E0F12] border border-[#262A33] rounded px-1.5 py-0.5 text-[#F3F4F6] font-mono tabular-nums"
            />
            msgs
          </label>
        </form>
      </section>

      {/* Right Pane: Live Docked Page Preview & Quick Panel Iteration */}
      {activePage ? (
      <aside id="studio-preview" className="lg:col-span-5 flex flex-col min-h-0 bg-[#121419]">
        {!bottomCollapsed && (
          <>
        <div className="shrink-0 px-5 py-3.5 border-b border-[#262A33] bg-[#16181D] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#F3F4F6] truncate">{activePage.title}</h2>
            <div className="text-xs text-[#949BA8] flex items-center gap-2">
              <span>{activePage.mode === 'storybook' ? 'Storybook Spread' : 'Comic Grid'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {activePage.panels.length} panel{activePage.panels.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBottomCollapsed((v) => !v)}
              aria-controls="studio-preview"
              aria-expanded={!bottomCollapsed}
              aria-label={bottomCollapsed ? 'Show page preview' : 'Hide page preview'}
              title={bottomCollapsed ? 'Show page preview' : 'Hide page preview'}
              className="p-1.5 text-[#949BA8] hover:text-[#F3F4F6] rounded-md hover:bg-[#1D2028] transition-colors"
            >
              {bottomCollapsed ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('canvas')}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5 text-[#E5A93B]" />
              Edit Canvas
              <ArrowRight className="w-3.5 h-3.5 text-[#949BA8]" />
            </button>
          </div>
        </div>

        {/* Live Artboard Preview */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-start gap-5">
          <div className={activePage.mode === 'storybook' ? 'w-full max-w-xl' : 'w-full max-w-sm'}>
            <PageArtboard page={activePage} assetsById={assetsById} interactive={false} />
          </div>

          {/* Panel quick iteration list */}
          <div className="w-full border-t border-[#262A33] pt-4 space-y-2">
            <div className="text-xs font-medium text-[#949BA8]">
              Panels on Page {activePage.pageNumber} — Click to iterate with Director
            </div>
            <div className="divide-y divide-[#222630] border border-[#262A33] rounded-md bg-[#16181D]">
              {activePage.panels.map((panel) => {
                const asset = panel.assetId ? assetsById.get(panel.assetId) : undefined;
                return (
                  <div
                    key={panel.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F3F4F6] truncate">
                        {panel.label}
                      </div>
                      <div className="text-[11px] text-[#949BA8] font-mono tabular-nums truncate">
                        {asset
                          ? `${asset.params.model.split('/').pop()} · CFG ${asset.params.cfgScale} · Seed ${asset.params.seed}`
                          : 'Unassigned panel'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => iteratePanelInDirector(activePage.id, panel)}
                      className="px-2.5 py-1 text-xs font-medium text-[#E5A93B] hover:bg-[#E5A93B]/10 rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      Iterate
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Page Switcher Strip */}
        <div className="shrink-0 px-4 py-2.5 border-t border-[#262A33] bg-[#16181D] flex items-center gap-2 overflow-x-auto">
          {project.pages.map((p) => {
            const selected = p.id === activePage.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setActivePageId(p.id)}
                className={`px-3 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums ${
                  selected
                    ? 'bg-[#1D2028] border-[#E5A93B] text-[#F3F4F6]'
                    : 'bg-[#0E0F12] border-[#262A33] text-[#949BA8] hover:text-[#F3F4F6]'
                }`}
              >
                P{p.pageNumber} · {p.mode === 'storybook' ? 'Spread' : 'Comic'}
              </button>
            );
          })}
        </div>
          </>
        )}

        {/* Collapsed preview summary bar */}
        {bottomCollapsed && (
          <div className="shrink-0 px-4 py-1.5 border-b border-[#262A33] bg-[#16181D] flex items-center justify-between gap-3">
            <span className="text-xs text-[#949BA8] truncate">
              Page {activePage.pageNumber} preview hidden
            </span>
            <button
              type="button"
              onClick={() => setBottomCollapsed(false)}
              aria-controls="studio-preview"
              aria-expanded={false}
              aria-label="Show page preview"
              title="Show page preview"
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#E5A93B] hover:bg-[#E5A93B]/10 border border-[#262A33] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              Preview
            </button>
          </div>
        )}
      </aside>
      ) : (
      <aside className="lg:col-span-5 flex flex-col min-h-0 bg-[#121419] items-center justify-center px-6">
        <p className="max-w-sm text-center text-sm text-[#949BA8]">
          No page open yet. Ask the Art Director to lay out a comic page or storybook spread and it
          will appear here.
        </p>
      </aside>
      )}
    </div>
  );
}
