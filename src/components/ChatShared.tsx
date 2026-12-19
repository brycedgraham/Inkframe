import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Send, Square, Trash2, X } from 'lucide-react';
import type { GeneratedAsset } from '../shared/types.ts';
import {
  useDirectorStudio,
  useQueueStudio,
  useSharedStudio,
  useWorkflowStudio,
} from '../store/StudioContext.tsx';
import { assetThumbSrc } from '../store/studioApi.ts';
import { StudioImage } from './StudioImage.tsx';

const MAX_ATTACHMENTS = 4;

/** Base diffusion workflow + LoRA subflow select pair. */
export function WorkflowSelects({ className = '' }: { className?: string }) {
  const { workflows, activeWorkflow, activeSubflow, selectWorkflow } = useWorkflowStudio();
  const selectClass = `bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded px-2.5 py-1 text-xs font-medium text-[#F3F4F6] outline-none ${className}`;
  return (
    <>
      <select
        aria-label="Base diffusion workflow"
        value={activeWorkflow.id}
        onChange={(e) => selectWorkflow(e.target.value)}
        className={selectClass}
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
        className={selectClass}
      >
        <option value="__base__">Base Model Only (No LoRAs)</option>
        {activeWorkflow.subflows.map((sf) => (
          <option key={sf.id} value={sf.id}>
            Subflow: {sf.name} ({sf.loras.length} LoRA{sf.loras.length === 1 ? '' : 's'})
          </option>
        ))}
      </select>
    </>
  );
}

/** Resolved workflow telemetry row; per-LoRA remove buttons appear while a subflow is active. */
export function TelemetryBar() {
  const { resolvedWorkflow, activeWorkflow, activeSubflow, removeLoraFromSubflow } =
    useWorkflowStudio();
  return (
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
                    onClick={() => removeLoraFromSubflow(activeWorkflow.id, activeSubflow.id, l.name)}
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
  );
}

/** Verbose agent feed toggle + director context window size. */
export function AgentTuningControls({ className = 'mt-2' }: { className?: string }) {
  const {
    verboseDirector,
    setVerboseDirector,
    directorContextMessages,
    setDirectorContextMessages,
  } = useDirectorStudio();
  return (
    <>
      <label
        className={`flex w-fit items-center gap-1.5 text-[11px] text-[#949BA8] cursor-pointer select-none ${className}`}
      >
        <input
          type="checkbox"
          checked={verboseDirector}
          onChange={(e) => setVerboseDirector(e.target.checked)}
          className="accent-[#E5A93B]"
        />
        Verbose agent feed
      </label>
      <label className={`flex w-fit items-center gap-1.5 text-[11px] text-[#949BA8] ${className}`}>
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
    </>
  );
}

/** Busy row with a Stop button that interrupts the running director turn. */
export function DirectorBusy({ label }: { label: string }) {
  const { interruptDirector } = useDirectorStudio();
  return (
    <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-[#16181D] border border-[#262A33] text-xs text-[#949BA8]">
      <Loader2 className="w-4 h-4 text-[#E5A93B] animate-spin shrink-0" />
      <span className="flex-1">{label}</span>
      <button
        type="button"
        onClick={() => void interruptDirector()}
        className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#DC2626]/10 border border-[#DC2626]/40 rounded transition-colors shrink-0"
      >
        <Square className="w-3 h-3" />
        Stop
      </button>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="px-4 py-3 rounded-lg bg-[#DC2626]/10 border border-[#DC2626]/40 text-xs text-[#FCA5A5]"
    >
      {message}
    </div>
  );
}

interface ComposerProps {
  value: string;
  onValueChange: (value: string) => void;
  /** Called with the message text plus the persisted attachment assets (≤4). */
  onSubmit: (text: string, attachments: GeneratedAsset[]) => void;
  busy: boolean;
  placeholder: string;
  rows?: number;
  /** When set, renders a labeled submit button instead of an icon-only one. */
  submitText?: string;
  /** When set, shows a clear-chat button next to submit. */
  onClear?: () => void;
  /** Optional wrapper around the composer box (e.g. max-w centering). */
  innerClassName?: string;
}

/** Shared director chat composer: textarea + image attachments + send/clear. */
export function Composer({
  value,
  onValueChange,
  onSubmit,
  busy,
  placeholder,
  rows = 1,
  submitText,
  onClear,
  innerClassName,
}: ComposerProps) {
  const [pending, setPending] = useState<GeneratedAsset[]>([]);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const { persistUploads } = useQueueStudio();
  const { showToast } = useSharedStudio();

  const addFiles = (files: File[]) => {
    const cap = MAX_ATTACHMENTS - pending.length;
    if (cap <= 0) {
      showToast('Up to 4 images per message.');
      return;
    }
    const picked = files.slice(0, cap);
    if (picked.length < files.length) showToast('Up to 4 images per message.');
    void persistUploads(picked).then((made) => setPending((prev) => [...prev, ...made]));
  };

  const submit = () => {
    if ((!value.trim() && !pending.length) || busy) return;
    onSubmit(value, pending);
    setPending([]);
  };

  const sendDisabled = busy || (!value.trim() && !pending.length);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="shrink-0 border-t border-[#262A33] bg-[#16181D] p-4"
    >
      <div className={innerClassName}>
        {pending.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {pending.map((a) => (
              <div
                key={a.id}
                className="relative h-16 w-16 overflow-hidden rounded-md border border-[#262A33] bg-[#0E0F12]"
              >
                <StudioImage
                  src={assetThumbSrc(a)}
                  alt={a.title}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPending((prev) => prev.filter((p) => p.id !== a.id))}
                  aria-label={`Remove ${a.title}`}
                  className="absolute right-0.5 top-0.5 rounded bg-[#0E0F12]/80 p-0.5 text-[#949BA8] hover:text-[#F3F4F6]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-3 bg-[#0E0F12] border border-[#262A33] focus-within:border-[#E5A93B] rounded-lg p-2.5 transition-colors">
          <textarea
            rows={rows}
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            className="flex-1 bg-transparent text-sm text-[#F3F4F6] placeholder-[#6B7280] outline-none resize-none leading-relaxed"
          />
          <button
            type="button"
            onClick={() => attachInputRef.current?.click()}
            disabled={busy || pending.length >= MAX_ATTACHMENTS}
            aria-label="Attach images to this message"
            title="Attach images (PNG/JPEG/WebP, max 4 per message)"
            className="p-2 rounded-md text-[#949BA8] hover:text-[#F3F4F6] hover:bg-[#1D2028] disabled:opacity-40 transition-colors shrink-0"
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
              if (files.length) addFiles(files);
            }}
          />
          {submitText ? (
            <button
              type="submit"
              disabled={sendDisabled}
              className="px-4 py-2 text-xs font-semibold bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 text-[#0E0F12] rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {submitText}
            </button>
          ) : (
            <button
              type="submit"
              disabled={sendDisabled}
              aria-label="Send"
              className="p-2.5 bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 text-[#0E0F12] rounded-lg transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              aria-label="Clear chat"
              className="p-2.5 text-[#949BA8] hover:text-[#F3F4F6] rounded-lg hover:bg-[#1D2028] transition-colors shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
