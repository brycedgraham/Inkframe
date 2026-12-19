import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  Grid2x2,
  MessageSquarePlus,
  Plus,
  Sparkles,
  Trash2,
  Type as TypeIcon,
  Upload,
} from 'lucide-react';
import { LAYOUT_TEMPLATES } from '../shared/templates.ts';
import type { TailDirection, TextElement, TextElementKind } from '../shared/types.ts';
import {
  useDirectorStudio,
  useProjectStudio,
  useQueueStudio,
  useSharedStudio,
} from '../store/StudioContext.tsx';
import { assetSrc } from '../store/studioApi.ts';
import { exportPageAsPng } from '../utils/exportPagePng.ts';
import { PageArtboard } from './PageArtboard.tsx';
import { StudioImage } from './StudioImage.tsx';

export function CanvasWorkspace() {
  const {
    project,
    activePage,
    setActivePageId,
    addPage,
    deletePage,
    updatePage,
    applyPageTemplate,
    assignAssetToPanel,
    updatePanel,
    addTextElement,
    updateTextElement,
    deleteTextElement,
  } = useProjectStudio();
  const { assets, assetsById, uploadLocalAsset } = useQueueStudio();
  const { iteratePanelInDirector } = useDirectorStudio();
  const { showToast } = useSharedStudio();

  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(
    activePage.panels[0]?.id ?? null,
  );
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const selectedPanel = activePage.panels.find((p) => p.id === selectedPanelId) ?? null;
  const selectedText = activePage.textElements.find((t) => t.id === selectedTextId) ?? null;

  const modeTemplates = LAYOUT_TEMPLATES.filter((t) => t.mode === activePage.mode);

  const handleAddText = (kind: TextElementKind) => {
    const el: TextElement = {
      id: `txt-${Date.now().toString(36)}`,
      kind,
      x: kind === 'prose' ? 54 : 12,
      y: kind === 'prose' ? 20 : 12,
      width: kind === 'prose' ? 38 : 28,
      height: kind === 'prose' ? 40 : 14,
      text:
        kind === 'prose'
          ? 'Write your storybook paragraph here. Double-click directly on the page to edit.'
          : kind === 'caption'
            ? 'MEANWHILE, ABOVE THE BELL TOWER...'
            : kind === 'shout'
              ? 'WATCH OUT!'
              : 'Double-click to edit dialogue.',
      tailDirection: kind === 'caption' || kind === 'prose' ? 'none' : 'bottom-left',
      fontSize: kind === 'prose' ? 15 : 12,
      align: kind === 'prose' ? 'left' : 'center',
    };
    addTextElement(activePage.id, el);
    setSelectedPanelId(null);
    setSelectedTextId(el.id);
  };

  const handleAddBlankPanel = () => {
    const idx = activePage.panels.length + 1;
    updatePage(activePage.id, (page) => ({
      ...page,
      panels: [
        ...page.panels,
        {
          id: `panel-${Date.now().toString(36)}`,
          label: `Panel ${idx}`,
          x: 10,
          y: 10,
          width: 36,
          height: 32,
          imageTransform: { scale: 1, offsetX: 0, offsetY: 0 },
          borderWidth: 2,
          zIndex: idx,
        },
      ],
    }));
  };

  const handleExportCurrent = async () => {
    try {
      await exportPageAsPng(activePage, assetsById, project.title);
      showToast(`Downloaded Page ${activePage.pageNumber} PNG.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0E0F12]">
      {/* Canvas Contextual Toolbar */}
      <div className="shrink-0 px-5 py-3 border-b border-[#262A33] bg-[#16181D] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <input
            type="text"
            aria-label="Page title"
            value={activePage.title}
            onChange={(e) =>
              updatePage(activePage.id, (p) => ({ ...p, title: e.target.value }))
            }
            className="bg-[#0E0F12] border border-[#262A33] focus:border-[#E5A93B] rounded-md px-3 py-1.5 text-xs font-medium text-[#F3F4F6] w-64 outline-none"
          />

          {/* Mode Toggle: Comic Grid vs Storybook Spread */}
          <div className="flex items-center p-0.5 bg-[#0E0F12] border border-[#262A33] rounded-md">
            <button
              type="button"
              onClick={() => applyPageTemplate(activePage.id, 'comic', 'comic-establishing-3')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activePage.mode === 'comic'
                  ? 'bg-[#1D2028] text-[#E5A93B]'
                  : 'text-[#949BA8] hover:text-[#F3F4F6]'
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              Comic Grid
            </button>
            <button
              type="button"
              onClick={() =>
                applyPageTemplate(activePage.id, 'storybook', 'storybook-facing-spread')
              }
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activePage.mode === 'storybook'
                  ? 'bg-[#1D2028] text-[#E5A93B]'
                  : 'text-[#949BA8] hover:text-[#F3F4F6]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Storybook Spread
            </button>
          </div>

          <select
            aria-label="Layout template"
            value={activePage.templateId}
            onChange={(e) => applyPageTemplate(activePage.id, activePage.mode, e.target.value)}
            className="bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none focus:border-[#E5A93B]"
          >
            {modeTemplates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleAddBlankPanel}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#E5A93B]" />
            Add Panel
          </button>
          <button
            type="button"
            onClick={() => handleAddText('speech')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="w-3.5 h-3.5 text-[#949BA8]" />
            Speech Bubble
          </button>
          <button
            type="button"
            onClick={() => handleAddText(activePage.mode === 'storybook' ? 'prose' : 'caption')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <TypeIcon className="w-3.5 h-3.5 text-[#949BA8]" />
            {activePage.mode === 'storybook' ? 'Prose Block' : 'Caption'}
          </button>
          <button
            type="button"
            onClick={handleExportCurrent}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#0E0F12] hover:bg-[#1D2028] border border-[#262A33] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[#E5A93B]" />
            Export PNG
          </button>
        </div>
      </div>

      {/* Main 3-column Canvas Workspace: Asset Tray | Interactive Board | Element Inspector */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* Left Asset Tray */}
        <aside className="lg:col-span-3 border-r border-[#262A33] bg-[#13151A] flex flex-col min-h-0">
          <div className="shrink-0 px-4 py-3 border-b border-[#262A33] flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#F3F4F6]">
              Asset Tray · <span className="font-mono tabular-nums text-[#949BA8]">{assets.length}</span>
            </span>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#949BA8] hover:text-[#F3F4F6] border border-[#262A33] rounded transition-colors whitespace-nowrap"
            >
              <Upload className="w-3 h-3" />
              Import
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
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            <p className="text-[11px] text-[#949BA8] px-1">
              Drag any asset onto a panel, or click to place into the selected panel.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {assets.map((asset) => (
                <div
                  key={asset.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/inkframe-asset-id', asset.id);
                  }}
                  onClick={() => {
                    if (selectedPanel) {
                      assignAssetToPanel(activePage.id, selectedPanel.id, asset.id);
                      showToast(`Placed "${asset.title}" in ${selectedPanel.label}.`);
                    } else {
                      showToast('Select a panel on the canvas first, or drag directly onto one.');
                    }
                  }}
                  className="group cursor-pointer border border-[#262A33] hover:border-[#E5A93B] rounded-md overflow-hidden bg-[#16181D] transition-colors"
                >
                  <div className="aspect-[4/3] bg-[#0E0F12] overflow-hidden">
                    <StudioImage
                      src={assetSrc(asset)}
                      alt={asset.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                    />
                  </div>
                  <div className="px-2 py-1.5">
                    <div className="text-[11px] font-medium text-[#E5E7EB] truncate">
                      {asset.title}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-[#7D8594] truncate">
                      {asset.params.seed}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Interactive Artboard */}
        <main className="lg:col-span-6 overflow-y-auto p-6 flex flex-col items-center justify-center bg-[#0B0C0F]">
          <div className={activePage.mode === 'storybook' ? 'w-full max-w-2xl' : 'w-full max-w-md'}>
            <PageArtboard
              page={activePage}
              assetsById={assetsById}
              interactive={true}
              selectedPanelId={selectedPanelId}
              selectedTextId={selectedTextId}
              onSelectPanel={setSelectedPanelId}
              onSelectText={setSelectedTextId}
              onUpdatePanel={(pid, patch) => updatePanel(activePage.id, pid, patch)}
              onUpdateText={(tid, patch) => updateTextElement(activePage.id, tid, patch)}
              onDropAssetOnPanel={(pid, aid) => {
                assignAssetToPanel(activePage.id, pid, aid);
                setSelectedPanelId(pid);
              }}
              onDeletePanel={(pid) => {
                updatePage(activePage.id, (p) => ({
                  ...p,
                  panels: p.panels.filter((pan) => pan.id !== pid),
                }));
                setSelectedPanelId(null);
              }}
              onDeleteText={(tid) => {
                deleteTextElement(activePage.id, tid);
                setSelectedTextId(null);
              }}
            />
          </div>
          <p className="mt-4 text-xs text-[#7D8594]">
            Drag panels or bubbles to arrange · Corner handles resize · Double-click text edits inline · Tab focuses an element, arrows nudge (Shift = 1%), Delete removes
          </p>
        </main>

        {/* Right Element Inspector */}
        <aside className="lg:col-span-3 border-l border-[#262A33] bg-[#13151A] overflow-y-auto p-4 space-y-5">
          {selectedPanel ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#262A33]">
                <div>
                  <h2 className="text-xs font-semibold text-[#F3F4F6]">Panel Inspector</h2>
                  <p className="text-[11px] font-mono text-[#949BA8]">{selectedPanel.id}</p>
                </div>
                <button
                  type="button"
                  onClick={() => iteratePanelInDirector(activePage.id, selectedPanel)}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] rounded-md transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Iterate
                </button>
              </div>

              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs text-[#949BA8]">Panel Label</span>
                  <input
                    type="text"
                    value={selectedPanel.label}
                    onChange={(e) =>
                      updatePanel(activePage.id, selectedPanel.id, { label: e.target.value })
                    }
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none focus:border-[#E5A93B]"
                  />
                </label>

                <div className="space-y-2 pt-2 border-t border-[#262A33]">
                  <div className="flex justify-between text-xs text-[#949BA8]">
                    <span>Artwork Zoom</span>
                    <span className="font-mono tabular-nums text-[#F3F4F6]">
                      {Math.round(selectedPanel.imageTransform.scale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={2.4}
                    step={0.05}
                    value={selectedPanel.imageTransform.scale}
                    onChange={(e) =>
                      updatePanel(activePage.id, selectedPanel.id, {
                        imageTransform: {
                          ...selectedPanel.imageTransform,
                          scale: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full accent-[#E5A93B]"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[11px] text-[#949BA8]">Pan X ({selectedPanel.imageTransform.offsetX}%)</span>
                      <input
                        type="range"
                        min={-40}
                        max={40}
                        step={1}
                        value={selectedPanel.imageTransform.offsetX}
                        onChange={(e) =>
                          updatePanel(activePage.id, selectedPanel.id, {
                            imageTransform: {
                              ...selectedPanel.imageTransform,
                              offsetX: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-[#E5A93B]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-[#949BA8]">Pan Y ({selectedPanel.imageTransform.offsetY}%)</span>
                      <input
                        type="range"
                        min={-40}
                        max={40}
                        step={1}
                        value={selectedPanel.imageTransform.offsetY}
                        onChange={(e) =>
                          updatePanel(activePage.id, selectedPanel.id, {
                            imageTransform: {
                              ...selectedPanel.imageTransform,
                              offsetY: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-[#E5A93B]"
                      />
                    </label>
                  </div>
                </div>

                <label className="block space-y-1 pt-2 border-t border-[#262A33]">
                  <div className="flex justify-between text-xs text-[#949BA8]">
                    <span>Frame Ink Border</span>
                    <span className="font-mono tabular-nums text-[#F3F4F6]">
                      {selectedPanel.borderWidth}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={1}
                    value={selectedPanel.borderWidth}
                    onChange={(e) =>
                      updatePanel(activePage.id, selectedPanel.id, {
                        borderWidth: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#E5A93B]"
                  />
                </label>

                <div className="pt-2 border-t border-[#262A33] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!selectedPanel.assetId}
                    onClick={() => assignAssetToPanel(activePage.id, selectedPanel.id, undefined)}
                    className="px-2.5 py-1.5 text-xs text-[#949BA8] hover:text-[#F3F4F6] disabled:opacity-40 border border-[#262A33] rounded-md transition-colors"
                  >
                    Clear Artwork
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updatePage(activePage.id, (p) => ({
                        ...p,
                        panels: p.panels.filter((pan) => pan.id !== selectedPanel.id),
                      }));
                      setSelectedPanelId(null);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#DC2626] hover:bg-[#DC2626]/10 rounded-md transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Panel
                  </button>
                </div>
              </div>
            </>
          ) : selectedText ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#262A33]">
                <h2 className="text-xs font-semibold text-[#F3F4F6]">Lettering & Prose</h2>
                <button
                  type="button"
                  onClick={() => {
                    deleteTextElement(activePage.id, selectedText.id);
                    setSelectedTextId(null);
                  }}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-[#DC2626] hover:bg-[#DC2626]/10 rounded transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>

              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs text-[#949BA8]">Element Style</span>
                  <select
                    value={selectedText.kind}
                    onChange={(e) =>
                      updateTextElement(activePage.id, selectedText.id, {
                        kind: e.target.value as TextElementKind,
                      })
                    }
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none"
                  >
                    <option value="speech">Speech Bubble</option>
                    <option value="thought">Thought Bubble</option>
                    <option value="shout">Shout Burst</option>
                    <option value="caption">Comic Caption Box</option>
                    <option value="prose">Storybook Prose Block</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[#949BA8]">Copy</span>
                  <textarea
                    rows={4}
                    value={selectedText.text}
                    onChange={(e) =>
                      updateTextElement(activePage.id, selectedText.id, { text: e.target.value })
                    }
                    className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md p-2.5 text-xs text-[#F3F4F6] outline-none focus:border-[#E5A93B]"
                  />
                </label>

                {selectedText.kind !== 'caption' && selectedText.kind !== 'prose' && (
                  <label className="block space-y-1">
                    <span className="text-xs text-[#949BA8]">Bubble Tail</span>
                    <select
                      value={selectedText.tailDirection}
                      onChange={(e) =>
                        updateTextElement(activePage.id, selectedText.id, {
                          tailDirection: e.target.value as TailDirection,
                        })
                      }
                      className="w-full bg-[#0E0F12] border border-[#262A33] rounded-md px-2.5 py-1.5 text-xs text-[#F3F4F6] outline-none"
                    >
                      <option value="bottom-left">Bottom Left</option>
                      <option value="bottom-right">Bottom Right</option>
                      <option value="top-left">Top Left</option>
                      <option value="top-right">Top Right</option>
                      <option value="none">No Tail</option>
                    </select>
                  </label>
                )}

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs text-[#949BA8]">
                    <span>Font Size</span>
                    <span className="font-mono tabular-nums text-[#F3F4F6]">
                      {selectedText.fontSize}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={24}
                    step={1}
                    value={selectedText.fontSize}
                    onChange={(e) =>
                      updateTextElement(activePage.id, selectedText.id, {
                        fontSize: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#E5A93B]"
                  />
                </label>

                <div className="block space-y-1.5">
                  <span className="text-xs text-[#949BA8]">Text Color</span>
                  <div className="flex items-center gap-2">
                    {(
                      [
                        ['black', '#111318'],
                        ['white', '#FFFFFF'],
                        ['gray', '#6B7280'],
                      ] as const
                    ).map(([value, hex]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() =>
                          updateTextElement(activePage.id, selectedText.id, { textColor: value })
                        }
                        aria-label={`Set text color ${value}`}
                        className={`w-7 h-7 rounded border ${
                          (selectedText.textColor ?? 'black') === value
                            ? 'border-[#E5A93B] ring-1 ring-[#E5A93B]'
                            : 'border-[#363C49]'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        updateTextElement(activePage.id, selectedText.id, { textColor: 'outline' })
                      }
                      aria-label="Set text color outline (white with black outline)"
                      title="White with black outline — readable on any background"
                      className={`w-7 h-7 rounded border flex items-center justify-center text-xs font-bold ${
                        selectedText.textColor === 'outline'
                          ? 'border-[#E5A93B] ring-1 ring-[#E5A93B]'
                          : 'border-[#363C49]'
                      }`}
                      style={{
                        backgroundColor: '#FFFFFF',
                        color: '#FFFFFF',
                        WebkitTextStroke: '1px #111318',
                        paintOrder: 'stroke',
                      }}
                     >
                      A
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#949BA8]">
                  <input
                    type="checkbox"
                    checked={selectedText.textShadow ?? false}
                    onChange={(e) =>
                      updateTextElement(activePage.id, selectedText.id, {
                        textShadow: e.target.checked,
                      })
                    }
                    className="accent-[#E5A93B]"
                  />
                  Drop Shadow
                </label>

                {selectedText.kind === 'prose' && (
                  <div className="space-y-2 pt-2 border-t border-[#262A33]">
                    <label className="flex items-center gap-2 text-xs text-[#949BA8]">
                      <input
                        type="checkbox"
                        checked={selectedText.proseBackdrop ?? false}
                        onChange={(e) =>
                          updateTextElement(activePage.id, selectedText.id, {
                            proseBackdrop: e.target.checked,
                          })
                        }
                        className="accent-[#E5A93B]"
                      />
                      White Backdrop
                    </label>
                    {(selectedText.proseBackdrop ?? false) && (
                      <label className="block space-y-1">
                        <div className="flex justify-between text-xs text-[#949BA8]">
                          <span>Backdrop Opacity</span>
                          <span className="font-mono tabular-nums text-[#F3F4F6]">
                            {Math.round((selectedText.proseBackdropOpacity ?? 0.85) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={selectedText.proseBackdropOpacity ?? 0.85}
                          onChange={(e) =>
                            updateTextElement(activePage.id, selectedText.id, {
                              proseBackdropOpacity: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#E5A93B]"
                        />
                      </label>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <h2 className="text-xs font-semibold text-[#F3F4F6]">Page Properties</h2>
              <label className="block space-y-1">
                <span className="text-xs text-[#949BA8]">Paper Tone</span>
                <div className="flex items-center gap-2">
                  {['#F6F3EC', '#F4EFE6', '#FFFFFF', '#181A20'].map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() =>
                        updatePage(activePage.id, (p) => ({ ...p, backgroundColor: swatch }))
                      }
                      aria-label={`Set paper color ${swatch}`}
                      className={`w-7 h-7 rounded border ${
                        activePage.backgroundColor === swatch
                          ? 'border-[#E5A93B] ring-1 ring-[#E5A93B]'
                          : 'border-[#363C49]'
                      }`}
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </div>
              </label>
              <p className="text-xs text-[#949BA8] leading-relaxed">
                Select any panel or speech bubble on the canvas to adjust framing, zoom, borders, bubble tails, or send it back to the Art Director for iteration.
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Page Navigator Strip */}
      <div className="shrink-0 px-5 py-2.5 border-t border-[#262A33] bg-[#16181D] flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-2">
          {project.pages.map((p) => {
            const active = p.id === activePage.id;
            return (
              <div
                key={p.id}
                className={`flex items-center rounded-md border transition-colors ${
                  active
                    ? 'bg-[#1D2028] border-[#E5A93B]'
                    : 'bg-[#0E0F12] border-[#262A33] hover:border-[#363C49]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActivePageId(p.id);
                    setSelectedPanelId(p.panels[0]?.id ?? null);
                    setSelectedTextId(null);
                  }}
                  className="px-3 py-1.5 text-xs font-mono tabular-nums text-[#F3F4F6] whitespace-nowrap"
                >
                  P{p.pageNumber} · {p.mode === 'storybook' ? 'Spread' : 'Comic'}
                </button>
                {project.pages.length > 1 && active && (
                  <button
                    type="button"
                    onClick={() => deletePage(p.id)}
                    aria-label={`Delete page ${p.pageNumber}`}
                    className="pr-2 text-[#949BA8] hover:text-[#DC2626]"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => addPage('comic', 'comic-classic-2x2')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#E5A93B]" />
            Comic Page
          </button>
          <button
            type="button"
            onClick={() => addPage('storybook', 'storybook-facing-spread')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#262B36] border border-[#262A33] rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#E5A93B]" />
            Storybook Spread
          </button>
        </div>
      </div>
    </div>
  );
}
