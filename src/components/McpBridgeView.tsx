import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Play,
  RefreshCw,
  Search,
  Terminal,
} from 'lucide-react';
import { authHeaders } from '../store/apiAuth.ts';
import { useSharedStudio, useWorkflowStudio } from '../store/StudioContext.tsx';

interface PythonBridgeFile {
  filename: string;
  language: string;
  description: string;
  content: string;
}

const DEFAULT_TOOL_ARGS: Record<string, string> = {
  swarm_list_models: JSON.stringify({ query: '' }, null, 2),
  swarm_list_loras: JSON.stringify({ query: 'ink' }, null, 2),
  swarm_get_t2i_params: JSON.stringify({}, null, 2),
  swarm_generate_image: JSON.stringify(
    {
      title: 'Clocktower Storm Study',
      prompt:
        'Dramatic bande dessinee graphic novel panel of lightning illuminating a brass clocktower spire, deep slate rainclouds, warm ochre clockface',
      negative_prompt: 'blurry, text, watermark',
      model: 'Flux/flux1-dev-fp8',
      cfg_scale: 3.5,
      steps: 24,
      sampler: 'euler',
      scheduler: 'simple',
      width: 1152,
      height: 896,
      seed: -1,
    },
    null,
    2,
  ),
  swarm_get_queue_status: JSON.stringify({ limit: 8 }, null, 2),
  studio_create_or_update_page: JSON.stringify(
    {
      title: 'Page 3 — Rooftop Chase',
      mode: 'comic',
      template_id: 'comic-classic-2x2',
    },
    null,
    2,
  ),
  studio_assign_asset_to_panel: JSON.stringify(
    {
      page_id: 'page-1',
      panel_id: 'panel-1',
      asset_id: 'asset-starter-clocktower',
    },
    null,
    2,
  ),
  studio_add_text_element: JSON.stringify(
    {
      page_id: 'page-1',
      kind: 'caption',
      text: 'ELEVEN CHIMES ECHOED ACROSS THE RAIN-SLICKED ROOFS.',
      x: 54,
      y: 5,
      width: 38,
      height: 10,
    },
    null,
    2,
  ),
  studio_list_workflows: JSON.stringify({}, null, 2),
  studio_select_workflow: JSON.stringify(
    {
      workflow_id: 'wf-krea2',
      subflow_id: 'sf-krea2-storybook',
    },
    null,
    2,
  ),
  studio_add_lora_to_subflow: JSON.stringify(
    {
      workflow_id: 'wf-anima',
      subflow_id: 'sf-anima-ink',
      lora_name: 'Anima/Characters/Azula.safetensors',
      strength: 0.7,
    },
    null,
    2,
  ),
  studio_render_page: JSON.stringify({ page_id: 'page-1' }, null, 2),
  studio_update_text_element: JSON.stringify(
    { page_id: 'page-1', element_id: 'txt-abc123', x: 12, y: 6 },
    null,
    2,
  ),
  studio_delete_text_element: JSON.stringify(
    { page_id: 'page-1', element_id: 'txt-abc123' },
    null,
    2,
  ),
  studio_update_panel: JSON.stringify(
    { page_id: 'page-1', panel_id: 'panel-1', scale: 1.1, offset_x: 5 },
    null,
    2,
  ),
};

export function McpBridgeView() {
  const { providerStatus, catalog, mcpTools, mcpLogs, preferredImageProvider } = useWorkflowStudio();
  const { applyExternalMutations, refreshServerState, showToast } = useSharedStudio();

  const [catalogSearch, setCatalogSearch] = useState('');
  const [selectedTool, setSelectedTool] = useState('swarm_list_loras');
  const [argsJson, setArgsJson] = useState(DEFAULT_TOOL_ARGS.swarm_list_loras);
  const [rpcOutput, setRpcOutput] = useState<string>('');
  const [runningRpc, setRunningRpc] = useState(false);
  const [pythonFiles, setPythonFiles] = useState<PythonBridgeFile[]>([]);
  const [activePyFile, setActivePyFile] = useState<string>('swarmui_mcp_server.py');
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/python-bridge')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.files?.length) {
          setPythonFiles(data.files as PythonBridgeFile[]);
        }
      })
      .catch(() => {});
  }, []);

  const filteredModels = catalog.models.filter((m) => {
    const q = catalogSearch.trim().toLowerCase();
    return (
      !q ||
      m.name.toLowerCase().includes(q) ||
      m.title.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q)
    );
  });

  const filteredLoras = catalog.loras.filter((l) => {
    const q = catalogSearch.trim().toLowerCase();
    return (
      !q ||
      l.name.toLowerCase().includes(q) ||
      l.title.toLowerCase().includes(q) ||
      l.description.toLowerCase().includes(q) ||
      (l.triggerWords ?? []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const handleSelectTool = (name: string) => {
    setSelectedTool(name);
    setArgsJson(DEFAULT_TOOL_ARGS[name] ?? '{}');
  };

  const handleExecuteMcpTool = async () => {
    setRunningRpc(true);
    setRpcOutput('');
    try {
      const parsedArgs = JSON.parse(argsJson || '{}') as Record<string, unknown>;
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: authHeaders({
          'Content-Type': 'application/json',
          'X-Inkframe-Source': 'explorer',
        }),
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'tools/call',
          params: {
            name: selectedTool,
            arguments: parsedArgs,
            preferredImageProvider,
          },
        }),
      });
      const json = await res.json();
      setRpcOutput(JSON.stringify(json, null, 2));

      const meta = json?.result?._meta;
      if (meta) {
        applyExternalMutations(meta.mutations ?? [], meta.createdJobs ?? [], meta.createdAssets ?? [], {
          external: true,
        });
      }
      await refreshServerState();
    } catch (err) {
      setRpcOutput(
        JSON.stringify(
          { error: err instanceof Error ? err.message : 'Invalid JSON arguments or MCP error.' },
          null,
          2,
        ),
      );
    } finally {
      setRunningRpc(false);
    }
  };

  const currentPyFile =
    pythonFiles.find((f) => f.filename === activePyFile) ?? pythonFiles[0] ?? null;

  const handleCopyFile = async (file: PythonBridgeFile) => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedFile(file.filename);
      setTimeout(() => setCopiedFile(null), 1800);
      showToast(`Copied ${file.filename} to clipboard.`);
    } catch {
      showToast('Clipboard permission unavailable.');
    }
  };

  const handleDownloadFile = (file: PythonBridgeFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${file.filename}.`);
  };

  const handleDownloadAllPython = () => {
    for (const file of pythonFiles) {
      handleDownloadFile(file);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#0E0F12]">
      <div className="max-w-[1360px] mx-auto px-6 py-7 space-y-8">
        {/* Header & Provider Readiness */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#262A33]">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F3F4F6]">
              SwarmUI MCP Server & Python Bridge
            </h1>
            <p className="mt-1 text-xs text-[#949BA8]">
              Live JSON-RPC 2.0 endpoint at <code className="font-mono text-[#E5A93B]">/api/mcp</code> · Configure external endpoints via server Secrets
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshServerState()}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F3F4F6] bg-[#16181D] hover:bg-[#1D2028] border border-[#262A33] rounded-md whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#E5A93B]" />
            Re-check Providers
          </button>
        </div>

        {/* Provider Status Grid (Clean single elevation, text + color states) */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 bg-[#16181D] border border-[#262A33] rounded-lg space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F3F4F6]">SwarmUI API</h2>
              <span
                className={`text-xs font-medium ${
                  providerStatus?.swarmui.connected
                    ? 'text-[#16A34A]'
                    : providerStatus?.swarmui.configured
                      ? 'text-[#DC2626]'
                      : 'text-[#D97706]'
                }`}
              >
                {providerStatus?.swarmui.connected
                  ? 'Connected'
                  : providerStatus?.swarmui.configured
                    ? 'Unreachable'
                    : 'Not Configured'}
              </span>
            </div>
            <p className="text-xs text-[#949BA8] leading-relaxed">
              {providerStatus?.swarmui.message || 'Checking SwarmUI configuration…'}
            </p>
          </div>

          <div className="p-4 bg-[#16181D] border border-[#262A33] rounded-lg space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F3F4F6]">OpenAI API</h2>
              <span
                className={`text-xs font-medium ${
                  providerStatus?.openai.configured ? 'text-[#16A34A]' : 'text-[#949BA8]'
                }`}
              >
                {providerStatus?.openai.configured ? 'Configured' : 'Optional'}
              </span>
            </div>
            <p className="text-xs text-[#949BA8] leading-relaxed">
              {providerStatus?.openai.message || 'Checking OpenAI configuration…'}
            </p>
          </div>

          <div className="p-4 bg-[#16181D] border border-[#262A33] rounded-lg space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F3F4F6]">Gemini Director Fallback</h2>
              <span
                className={`text-xs font-medium ${
                  providerStatus?.gemini.configured ? 'text-[#16A34A]' : 'text-[#D97706]'
                }`}
              >
                {providerStatus?.gemini.configured ? 'Ready' : 'Key Missing'}
              </span>
            </div>
            <p className="text-xs text-[#949BA8] leading-relaxed">
              {providerStatus?.gemini.message || 'Checking Gemini fallback…'}
            </p>
          </div>
        </section>

        {/* SwarmUI Models, LoRAs & T2I Parameters Catalog */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
                SwarmUI Models, LoRAs & Schedulers
              </h2>
              <p className="text-xs text-[#949BA8]">
                {catalog.params?.source === 'swarmui_live'
                  ? 'Live inventory fetched from your SwarmUI instance'
                  : 'Reference SwarmUI catalog (switches automatically to live models when SWARMUI_BASE_URL is set)'}
              </p>
            </div>

            <label className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-[#7D8594] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search checkpoints, LoRAs, triggers…"
                className="w-full pl-9 pr-3 py-1.5 bg-[#16181D] border border-[#262A33] focus:border-[#E5A93B] rounded-md text-xs text-[#F3F4F6] placeholder-[#6B7280] outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Checkpoints */}
            <div className="border border-[#262A33] rounded-lg bg-[#16181D] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#262A33] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F3F4F6]">Checkpoints</span>
                <span className="text-xs font-mono tabular-nums text-[#949BA8]">
                  {filteredModels.length}
                </span>
              </div>
              <div className="divide-y divide-[#222630] max-h-72 overflow-y-auto">
                {filteredModels.map((m) => (
                  <div key={m.name} className="px-4 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F3F4F6]">{m.title}</span>
                      <span className="text-[11px] font-mono text-[#E5A93B]">{m.architecture}</span>
                    </div>
                    <div className="text-[11px] font-mono text-[#7D8594]">{m.name}</div>
                    <p className="text-xs text-[#949BA8]">{m.description}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* LoRAs */}
            <div className="border border-[#262A33] rounded-lg bg-[#16181D] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#262A33] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F3F4F6]">LoRA Weights</span>
                <span className="text-xs font-mono tabular-nums text-[#949BA8]">
                  {filteredLoras.length}
                </span>
              </div>
              <div className="divide-y divide-[#222630] max-h-72 overflow-y-auto">
                {filteredLoras.map((l) => (
                  <div key={l.name} className="px-4 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F3F4F6]">{l.title}</span>
                      <span className="text-[11px] font-mono tabular-nums text-[#E5A93B]">
                        Weight {l.recommendedWeight ?? 0.8}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#7D8594]">{l.name}</div>
                    <p className="text-xs text-[#949BA8]">{l.description}</p>
                    {l.triggerWords && l.triggerWords.length > 0 && (
                      <div className="text-[11px] font-mono text-[#B0B7C3]">
                        Triggers: {l.triggerWords.join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Samplers & Schedulers Summary Line */}
          {catalog.params && (
            <div className="px-4 py-3 border border-[#262A33] rounded-lg bg-[#16181D] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[#949BA8] font-medium">Supported Samplers: </span>
                <span className="font-mono text-[#E5E7EB]">
                  {catalog.params.samplers.join(' · ')}
                </span>
              </div>
              <div>
                <span className="text-[#949BA8] font-medium">Supported Schedulers: </span>
                <span className="font-mono text-[#E5E7EB]">
                  {catalog.params.schedulers.join(' · ')}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Live MCP JSON-RPC Explorer & Invocation History */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 border border-[#262A33] rounded-lg bg-[#16181D] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-[#E5A93B]" />
                <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
                  MCP Tool Explorer
                </h2>
              </div>
              <button
                type="button"
                disabled={runningRpc}
                onClick={() => void handleExecuteMcpTool()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] disabled:opacity-40 rounded-md whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                {runningRpc ? 'Calling…' : 'Execute tools/call'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5 space-y-1">
                {mcpTools.map((tool) => {
                  const active = tool.name === selectedTool;
                  return (
                    <button
                      key={tool.name}
                      type="button"
                      onClick={() => handleSelectTool(tool.name)}
                      className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors ${
                        active
                          ? 'bg-[#1D2028] border-[#E5A93B] text-[#F3F4F6]'
                          : 'bg-[#0E0F12] border-[#262A33] text-[#949BA8] hover:text-[#F3F4F6]'
                      }`}
                    >
                      <div className="font-mono text-[11px] truncate">{tool.name}</div>
                    </button>
                  );
                })}
              </div>

              <div className="sm:col-span-7 space-y-3">
                <p className="text-xs text-[#949BA8]">
                  {mcpTools.find((t) => t.name === selectedTool)?.description}
                </p>
                <label className="block space-y-1">
                  <span className="text-[11px] font-mono text-[#949BA8]">JSON Arguments</span>
                  <textarea
                    rows={8}
                    value={argsJson}
                    onChange={(e) => setArgsJson(e.target.value)}
                    className="w-full bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded-md p-3 text-xs font-mono text-[#E5E7EB] outline-none"
                  />
                </label>

                {rpcOutput && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-mono text-[#949BA8]">JSON-RPC Response</span>
                    <pre className="max-h-56 overflow-auto bg-[#0B0C0F] border border-[#262A33] rounded-md p-3 text-[11px] font-mono text-[#D1D5DB]">
                      {rpcOutput}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Live MCP Call Log */}
          <div className="lg:col-span-5 border border-[#262A33] rounded-lg bg-[#16181D] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#262A33] flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#F3F4F6]">Recent MCP Invocations</h2>
              <span className="text-xs font-mono tabular-nums text-[#949BA8]">
                {mcpLogs.length} calls
              </span>
            </div>

            <div className="flex-1 max-h-[420px] overflow-y-auto divide-y divide-[#222630]">
              {mcpLogs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#949BA8]">
                  Tool calls made by the Art Director or MCP Explorer will appear here with latency and results.
                </div>
              ) : (
                mcpLogs.map((log) => (
                  <div key={log.id} className="px-4 py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="text-[#E5A93B] truncate">{log.toolName}</span>
                      <span className="text-[#7D8594] tabular-nums shrink-0">
                        {log.source} · {log.durationMs}ms
                      </span>
                    </div>
                    <p className="text-[#D1D5DB]">{log.summary}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Exportable Python FastMCP SwarmUI Bridge */}
        <section className="border border-[#262A33] rounded-lg bg-[#16181D] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#262A33] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F3F4F6]">
                Python SwarmUI MCP Bridge (FastMCP)
              </h2>
              <p className="text-xs text-[#949BA8]">
                Download and run locally next to your SwarmUI GPU server for direct MCP tool exposure.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadAllPython}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] rounded-md whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download All Files
            </button>
          </div>

          <div className="px-5 py-2.5 border-b border-[#262A33] bg-[#13151A] flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1 overflow-x-auto">
              {pythonFiles.map((file) => (
                <button
                  key={file.filename}
                  type="button"
                  onClick={() => setActivePyFile(file.filename)}
                  className={`px-3 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap ${
                    activePyFile === file.filename
                      ? 'bg-[#262A33] text-[#F3F4F6]'
                      : 'text-[#949BA8] hover:text-[#F3F4F6]'
                  }`}
                >
                  {file.filename}
                </button>
              ))}
            </div>

            {currentPyFile && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyFile(currentPyFile)}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-[#D1D5DB] hover:text-[#F3F4F6] border border-[#262A33] rounded whitespace-nowrap"
                >
                  {copiedFile === currentPyFile.filename ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedFile === currentPyFile.filename ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadFile(currentPyFile)}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-[#D1D5DB] hover:text-[#F3F4F6] border border-[#262A33] rounded whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
              </div>
            )}
          </div>

          {currentPyFile && (
            <div className="p-5 space-y-2 bg-[#0B0C0F]">
              <p className="text-xs text-[#949BA8]">{currentPyFile.description}</p>
              <pre className="max-h-[420px] overflow-auto text-xs font-mono text-[#E5E7EB] leading-relaxed">
                {currentPyFile.content}
              </pre>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
