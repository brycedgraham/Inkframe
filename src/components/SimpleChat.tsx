import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ImagePlus, Loader2, Send, Settings2, Square, Trash2, X } from 'lucide-react';
import { AgentActivityFeed } from './AgentActivityFeed.tsx';
import { StudioImage } from './StudioImage.tsx';
import { assetFileUrl, assetThumbUrl } from '../store/studioApi.ts';
import {
  useDirectorStudio,
  useProjectStudio,
  useQueueStudio,
  useSharedStudio,
  useWorkflowStudio,
} from '../store/StudioContext.tsx';
import type {
  DirectorMessage,
  DirectorTurnEvent,
  GeneratedAsset,
  GenerationJob,
  WorkspaceMutation,
  WorkspaceSnapshot,
} from '../shared/types.ts';

const SIMPLE_SYSTEM_PROMPT = `You are the Image Generator inside Inkframe's Simple mode — a minimal, mobile-friendly chat for generating and iterating on single images. There is no comic page, panel grid, or layout here: never create or update pages, panels, or text elements, and never mention the canvas.

Your job:
1. Turn the user's request into a generation via swarm_generate_image. Choose model, LoRAs & weights, CFG, steps, sampler/scheduler, and seed; respect the active workflow's defaults unless the user asks to override them.
2. Iterate on request: refine the prompt, or reuse the previous asset's seed and params for continuity. For targeted edits to an existing image, use the SwarmUI object/segment syntax below (pass initimage for inpaints on the existing image).
3. Review what you generated: after each generation you can see the image. If it misses the request, apply exactly ONE fix (re-roll seed, patch prompt, or inpaint the defect) — at most 2 refinement attempts per asset.

Rules:
- Act immediately with your tools rather than only describing what you would do.
- Keep replies short: what you generated or changed, and the key params (model, LoRAs, CFG, steps, seed).
- If a provider errors (SwarmUI or OpenAI not configured), say so plainly and suggest configuring the server key.

## SwarmUI Object, Region, and Segment Syntax
Tags go directly inside the \`prompt\` string; text after a tag applies to that tag's scope. Coordinates (\`x,y,w,h\`) are normalized 0.0–1.0 from the top-left.
- \`<object:x,y,w,h,strength,strength2> prompt\` — spatial composition plus an automatic inpaint pass on that box; best for distinct subjects. Keep strength2 moderate (0.4–0.6). Supports \`<lora:name:weight>\` in the inpaint phase.
- \`<region:x,y,w,h,strength> prompt\` — alternate prompt for a rectangular area, no inpaint. \`<region:background> prompt\` targets everything else.
- \`<segment:target,creativity,threshold> prompt\` — auto-mask inpaint pass (CLIPSeg text target like \`face\`, or \`yolo-model.pt\`). Creativity 0.2–0.4 for subtle refinement, 0.8–1.0 for full replacement. To inpaint an existing image, pass \`initimage\` with \`initimagecreativity\` 0.3–0.4 and include the segment tag.`;

const storageKey = (projectId: string) => `inkframe-simple-messages-${projectId}`;
const LEGACY_STORAGE_KEY = 'inkframe-simple-messages';
const MAX_PERSISTED = 60;

const STARTERS = [
  'Generate an image of Squirtle and Pikachu',
  'Iterate and give Squirtle sunglasses with the swarm object tool',
  'A neon-lit cyberpunk alley in the rain, cinematic',
];

/**
 * Thumb endpoint can 404 for a moment right after a turn finishes (the asset
 * row is posted client-side a beat later). StudioImage latches its fallback on
 * the first error, so retry a couple of times with a cache-busted URL.
 */
function SimpleAssetImage({ id, title }: { id: string; title: string }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <StudioImage
      key={attempt}
      src={attempt === 0 ? assetThumbUrl(id) : `${assetThumbUrl(id)}?r=${attempt}`}
      alt={title}
      className="w-full max-h-[70vh] object-contain bg-[#0E0F12]"
      onRetry={() => {
        if (attempt < 2) window.setTimeout(() => setAttempt((a) => a + 1), 1000);
      }}
    />
  );
}

function loadMessages(key: string): DirectorMessage[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DirectorMessage[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function SimpleChat() {
  const { project } = useProjectStudio();
  const { assetsById, assets, persistUploads } = useQueueStudio();
  const {
    verboseDirector,
    setVerboseDirector,
    directorContextMessages,
    setDirectorContextMessages,
    preferredLlm,
    interruptDirector,
  } = useDirectorStudio();
  const {
    workflows,
    activeWorkflow,
    activeSubflow,
    resolvedWorkflow,
    selectWorkflow,
    preferredImageProvider,
  } = useWorkflowStudio();
  const { showToast, applyExternalMutations, hydrated } = useSharedStudio();
  const [messages, setMessages] = useState<DirectorMessage[]>(() => loadMessages(storageKey(project.id)));
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [liveEvents, setLiveEvents] = useState<DirectorTurnEvent[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<GeneratedAsset[]>([]);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);

  // One-time carry-over of the pre-per-project global thread into the
  // current project's key; the legacy key is then retired.
  useEffect(() => {
    if (!hydrated) return;
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy === null) return;
    const key = storageKey(project.id);
    if (localStorage.getItem(key) === null) localStorage.setItem(key, legacy);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    setMessages(loadMessages(key));
  }, [hydrated, project.id]);

  // Project switch while mounted: reload the new project's thread. The persist
  // effect below runs in the same commit with the old thread, then re-runs
  // after this reload and overwrites the key with the correct thread.
  const bootedRef = useRef(false);
  useEffect(() => {
    if (!bootedRef.current) {
      bootedRef.current = true;
      return;
    }
    setMessages(loadMessages(storageKey(project.id)));
  }, [project.id]);

  useEffect(() => {
    localStorage.setItem(storageKey(project.id), JSON.stringify(messages.slice(-MAX_PERSISTED)));
  }, [messages, project.id]);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight });
  }, [messages.length, thinking, activity, liveEvents.length]);

  const send = async (text: string) => {
    const trimmed = text.trim();
    if ((!trimmed && !pendingAttachments.length) || thinking) return;

    const userMsg: DirectorMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: trimmed,
      attachmentAssetIds: pendingAttachments.length ? pendingAttachments.map((a) => a.id) : undefined,
      timestamp: new Date().toISOString(),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setPendingAttachments([]);
    setError(null);
    setActivity(null);
    setLiveEvents([]);
    setThinking(true);

    // Minimal workspace snapshot so the director respects the workflow selected
    // in the config panel (generation defaults come from activeWorkflow/subflow).
    const workspace: WorkspaceSnapshot = {
      projectTitle: project.title,
      format: project.format,
      activePageId: '',
      activeWorkflowId: activeWorkflow.id,
      activeSubflowId: activeSubflow?.id,
      workflows,
      pages: [],
      assets: assets.slice(0, 20).map((a) => ({
        id: a.id,
        title: a.title,
        prompt: a.prompt.slice(0, 160),
        model: a.params.model,
        seed: a.params.seed,
        loras: a.params.loras,
      })),
    };
    const systemPrompt = `${SIMPLE_SYSTEM_PROMPT}

## Active Workflow
"${activeWorkflow.name}"${
      activeSubflow
        ? ` with subflow "${activeSubflow.name}" (${activeSubflow.loras.length} LoRA${activeSubflow.loras.length === 1 ? '' : 's'})`
        : ' (base model only, no LoRAs)'
    } — selected by the user in the Simple settings panel. Respect its defaults unless asked to override.`;

    try {
      const res = await fetch('/api/director/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
            ...(m.attachmentAssetIds?.length ? { attachmentAssetIds: m.attachmentAssetIds } : {}),
          })),
          systemPrompt,
          workspace,
          preferredLlm,
          preferredImageProvider,
        }),
      });

      if (!res.ok || !res.body) {
        const body = await res.text().catch(() => '');
        let message = `Request failed (${res.status}).`;
        try {
          message = (JSON.parse(body).error as string) || message;
        } catch {
          // keep default
        }
        throw new Error(message);
      }

      let doneReceived = false;
      let errorReceived = false;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let sep: number;
        while ((sep = buf.indexOf('\n\n')) !== -1) {
          const chunk = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          for (const line of chunk.split('\n')) {
            if (!line.startsWith('data: ')) continue;
            const ev = JSON.parse(line.slice(6)) as DirectorTurnEvent;
            if (ev.type === 'done') {
              doneReceived = true;
              setLiveEvents([]);
              applyExternalMutations(
                (ev.result.mutations ?? []) as WorkspaceMutation[],
                (ev.result.createdJobs ?? []) as GenerationJob[],
                (ev.result.createdAssets ?? []) as GeneratedAsset[],
              );
              setMessages((prev) => [
                ...prev,
                {
                  id: `msg-${Date.now()}-ai`,
                  role: 'assistant',
                  content: ev.result.reply || 'Done.',
                  createdAssetIds: (ev.result.createdAssets ?? []).map((a: GeneratedAsset) => a.id),
                  providerUsed: ev.result.providerUsed,
                  timestamp: new Date().toISOString(),
                },
              ]);
            } else if (ev.type === 'error') {
              errorReceived = true;
              setError(ev.message);
            } else if (ev.type === 'tool_start') {
              setActivity(`Running ${ev.name}…`);
              setLiveEvents((prev) => [...prev, ev]);
            } else if (ev.type === 'tool_end') {
              setActivity(null);
              setLiveEvents((prev) => [...prev, ev]);
            } else {
              setLiveEvents((prev) => [...prev, ev]);
            }
          }
        }
      }
      if (!doneReceived && !errorReceived) {
        throw new Error('Stream ended before the turn completed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach the image generator.');
    } finally {
      setThinking(false);
      setActivity(null);
    }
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

  return (
    <section className="flex-1 min-h-0 flex flex-col bg-[#0E0F12]">
      {/* Generation Config Panel: workflow selection + agent feed verbosity */}
      <div className="shrink-0 border-b border-[#262A33] bg-[#121419] px-4 py-2.5">
        <div className="max-w-2xl mx-auto">
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            aria-expanded={configOpen}
            className="flex w-full items-center gap-2 text-left"
          >
            <Settings2 className="w-3.5 h-3.5 text-[#E5A93B] shrink-0" />
            <span className="text-xs font-medium text-[#F3F4F6] whitespace-nowrap">
              Generation settings
            </span>
            {!configOpen && (
              <span className="ml-auto min-w-0 truncate text-right text-[11px] font-mono text-[#949BA8]">
                {activeWorkflow.name}
                {activeSubflow ? ` / ${activeSubflow.name}` : ' / base model only'}
              </span>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#949BA8] shrink-0 transition-transform ${
                configOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {configOpen && (
            <div className="mt-2.5 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Base diffusion workflow"
                  value={activeWorkflow.id}
                  onChange={(e) => selectWorkflow(e.target.value)}
                  className="max-w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs font-medium text-[#F3F4F6] outline-none"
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
                  className="max-w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs text-[#F3F4F6] outline-none"
                >
                  <option value="__base__">Base Model Only (No LoRAs)</option>
                  {activeWorkflow.subflows.map((sf) => (
                    <option key={sf.id} value={sf.id}>
                      Subflow: {sf.name} ({sf.loras.length} LoRA{sf.loras.length === 1 ? '' : 's'})
                    </option>
                  ))}
                </select>
              </div>

              {/* Resolved workflow telemetry */}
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
                        <span key={l.name}>
                          {l.name.split('/').pop()}:{l.strength.toFixed(2)}
                        </span>
                      ))}
                    </span>
                  </>
                )}
              </div>

              <label className="flex w-fit items-center gap-1.5 text-[11px] text-[#949BA8] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={verboseDirector}
                  onChange={(e) => setVerboseDirector(e.target.checked)}
                  className="accent-[#E5A93B]"
                />
                Verbose agent feed
              </label>

              <label className="flex w-fit items-center gap-1.5 text-[11px] text-[#949BA8]">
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
            </div>
          )}
        </div>
      </div>

      <div ref={feedRef} className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-2xl mx-auto space-y-5">
          {messages.length === 0 && !thinking && (
            <div className="pt-8 space-y-3">
              <p className="text-sm text-[#949BA8] text-center">
                Simple mode: chat to generate images. No panels, no layout — just pictures.
              </p>
              <div className="space-y-2">
                {STARTERS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void send(prompt)}
                    className="w-full text-left p-3.5 rounded-lg bg-[#16181D] hover:bg-[#1D2028] border border-[#262A33] text-sm text-[#D1D5DB] transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <article key={msg.id} className={isUser ? 'pl-8' : ''}>
                <div
                  className={`rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    isUser
                      ? 'bg-[#1D2028] border border-[#2F3542] text-[#F3F4F6]'
                      : 'bg-[#16181D] border border-[#262A33] text-[#E5E7EB]'
                  }`}
                >
                  {msg.content}
                </div>
                {msg.attachmentAssetIds && msg.attachmentAssetIds.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {msg.attachmentAssetIds.map((aid) => {
                      const asset = assetsById.get(aid);
                      if (!asset) return null;
                      return (
                        <a
                          key={aid}
                          href={assetFileUrl(aid)}
                          target="_blank"
                          rel="noreferrer"
                          className="block h-24 w-24 overflow-hidden rounded-lg border border-[#262A33] bg-[#0E0F12]"
                        >
                          <StudioImage
                            src={asset.dataUrl ?? assetThumbUrl(aid)}
                            alt={asset.title}
                            className="h-full w-full object-cover"
                          />
                        </a>
                      );
                    })}
                  </div>
                )}
                {msg.createdAssetIds && msg.createdAssetIds.length > 0 && (
                  <div className="mt-2.5 space-y-2.5">
                    {msg.createdAssetIds.map((aid) => {
                      const asset = assetsById.get(aid);
                      if (!asset) return null;
                      return (
                        <a
                          key={aid}
                          href={assetFileUrl(aid)}
                          target="_blank"
                          rel="noreferrer"
                          className="block border border-[#262A33] rounded-xl overflow-hidden bg-[#16181D]"
                        >
                          <SimpleAssetImage id={aid} title={asset.title} />
                          <div className="px-3 py-2 text-[11px] font-mono tabular-nums text-[#949BA8] truncate">
                            {asset.title} · CFG {asset.params.cfgScale} · {asset.params.steps}st ·
                            seed {asset.params.seed}
                          </div>
                        </a>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}

          {verboseDirector && liveEvents.length > 0 && <AgentActivityFeed events={liveEvents} />}

          {thinking && (
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-[#16181D] border border-[#262A33] text-xs text-[#949BA8]">
              <Loader2 className="w-4 h-4 text-[#E5A93B] animate-spin shrink-0" />
              <span className="flex-1">{activity ?? 'Generating…'}</span>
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

          {error && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/40 text-xs text-[#FCA5A5]"
            >
              {error}
            </div>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
        className="shrink-0 border-t border-[#262A33] bg-[#16181D] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {pendingAttachments.length > 0 && (
          <div className="mx-auto mb-2 flex max-w-2xl flex-wrap gap-2">
            {pendingAttachments.map((a) => (
              <div
                key={a.id}
                className="relative h-16 w-16 overflow-hidden rounded-lg border border-[#262A33] bg-[#0E0F12]"
              >
                <StudioImage src={a.dataUrl ?? assetThumbUrl(a.id)} alt={a.title} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setPendingAttachments((prev) => prev.filter((p) => p.id !== a.id))}
                  aria-label={`Remove ${a.title}`}
                  className="absolute right-0.5 top-0.5 rounded bg-[#0E0F12]/80 p-0.5 text-[#949BA8] hover:text-[#F3F4F6]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="max-w-2xl mx-auto flex items-end gap-2.5 bg-[#0E0F12] border border-[#262A33] focus-within:border-[#E5A93B] rounded-xl p-2 transition-colors">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder="Describe an image, or ask for an edit…"
            className="flex-1 bg-transparent text-sm text-[#F3F4F6] placeholder-[#6B7280] outline-none resize-none leading-relaxed py-1.5"
          />
          <button
            type="button"
            onClick={() => attachInputRef.current?.click()}
            disabled={thinking || pendingAttachments.length >= 4}
            aria-label="Attach images to this message"
            className="p-2 text-[#949BA8] hover:text-[#F3F4F6] hover:bg-[#1D2028] disabled:opacity-40 rounded-lg transition-colors shrink-0"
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
            disabled={thinking || (!input.trim() && !pendingAttachments.length)}
            aria-label="Send"
            className="p-2.5 bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 text-[#0E0F12] rounded-lg transition-colors shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              aria-label="Clear chat"
              className="p-2.5 text-[#949BA8] hover:text-[#F3F4F6] rounded-lg hover:bg-[#1D2028] transition-colors shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </form>
    </section>
  );
}