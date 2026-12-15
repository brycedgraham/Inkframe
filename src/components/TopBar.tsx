import React, { useRef, useState } from 'react';
import { Download, FileJson, FilePlus, Image as ImageIcon, RotateCcw, Upload, X } from 'lucide-react';
import { useStudio, type NavTab } from '../store/StudioContext.tsx';
import { exportPageAsPng } from '../utils/exportPagePng.ts';

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'simple', label: 'Simple' },
  { id: 'studio', label: 'Studio' },
  { id: 'canvas', label: 'Page Canvas' },
  { id: 'queue', label: 'Queue & Assets' },
  { id: 'mcp', label: 'MCP & Bridge' },
];

export function TopBar() {
  const {
    activeTab,
    setActiveTab,
    project,
    activePage,
    assetsById,
    exportProjectJson,
    importProjectJson,
    resetDemoProject,
    startBlankProject,
    showToast,
  } = useStudio();
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExportCurrentPng = async () => {
    setExportingPng(true);
    try {
      await exportPageAsPng(activePage, assetsById, project.title);
      showToast(`Exported Page ${activePage.pageNumber} as high-resolution PNG.`);
      setExportOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export PNG.');
    } finally {
      setExportingPng(false);
    }
  };

  const handleExportAllPngs = async () => {
    setExportingPng(true);
    try {
      for (const page of project.pages) {
        await exportPageAsPng(page, assetsById, project.title);
      }
      showToast(`Exported all ${project.pages.length} pages as PNG.`);
      setExportOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export pages.');
    } finally {
      setExportingPng(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importProjectJson(text);
    e.target.value = '';
    setExportOpen(false);
  };

  return (
    <>
      <header className="h-14 shrink-0 border-b border-[#262A33] bg-[#0E0F12] px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('studio')}
          className="font-display text-lg font-bold tracking-tight text-[#F3F4F6] hover:text-[#E5A93B] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93B] focus-visible:outline-offset-4"
        >
          Inkframe
        </button>

        {/* Zone 2: 4 clean single-line text nav links */}
        <nav aria-label="Primary" className="flex items-center gap-6 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E5A93B] focus-visible:outline-offset-2 ${
                  isActive ? 'text-[#F3F4F6]' : 'text-[#949BA8] hover:text-[#F3F4F6]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[#E5A93B]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary CTA */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="px-4 py-2 text-xs font-semibold text-[#0E0F12] bg-[#E5A93B] hover:bg-[#F0B84E] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#F3F4F6] focus-visible:outline-offset-2"
          >
            Export Book
          </button>
        </div>
      </header>

      {exportOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-dialog-title"
        >
          <div className="w-full max-w-md bg-[#16181D] border border-[#262A33] rounded-lg p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="export-dialog-title" className="font-display text-lg font-semibold text-[#F3F4F6]">
                  Export & Project Archive
                </h2>
                <p className="mt-1 text-xs text-[#949BA8]">
                  {project.title} · {project.pages.length} page{project.pages.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                aria-label="Close export modal"
                className="p-1.5 text-[#949BA8] hover:text-[#F3F4F6] rounded-md hover:bg-[#1D2028] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={exportingPng || !activePage}
                onClick={handleExportCurrentPng}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left bg-[#1D2028] hover:bg-[#252934] border border-[#262A33] rounded-md transition-colors disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ImageIcon className="w-4 h-4 text-[#E5A93B] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#F3F4F6] truncate">
                      Export Current Page as PNG
                    </div>
                    <div className="text-xs text-[#949BA8] truncate">
                      {activePage
                        ? `Page ${activePage.pageNumber} — ${activePage.mode === 'storybook' ? '1800×1200 Spread' : '1200×1650 Comic'}`
                        : 'No page open'}
                    </div>
                  </div>
                </div>
                <Download className="w-4 h-4 text-[#949BA8] shrink-0" />
              </button>

              <button
                type="button"
                disabled={exportingPng}
                onClick={handleExportAllPngs}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left bg-[#1D2028] hover:bg-[#252934] border border-[#262A33] rounded-md transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ImageIcon className="w-4 h-4 text-[#949BA8] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#F3F4F6] truncate">
                      Export All Pages as PNG
                    </div>
                    <div className="text-xs text-[#949BA8] truncate">
                      Downloads {project.pages.length} print-ready page file{project.pages.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>
                <Download className="w-4 h-4 text-[#949BA8] shrink-0" />
              </button>

              <div className="pt-2 border-t border-[#262A33] grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    exportProjectJson();
                    setExportOpen(false);
                  }}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#252934] border border-[#262A33] rounded-md transition-colors whitespace-nowrap"
                >
                  <FileJson className="w-3.5 h-3.5 text-[#E5A93B]" />
                  Save Project JSON
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-[#F3F4F6] bg-[#1D2028] hover:bg-[#252934] border border-[#262A33] rounded-md transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 text-[#949BA8]" />
                  Load Project JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={handleImportFile}
                />
              </div>

              <div className="pt-2 border-t border-[#262A33] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void startBlankProject();
                    setExportOpen(false);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#949BA8] hover:text-[#F3F4F6] transition-colors whitespace-nowrap"
                >
                  <FilePlus className="w-3.5 h-3.5" />
                  New Blank Project
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void resetDemoProject();
                    setExportOpen(false);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#949BA8] hover:text-[#F3F4F6] transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore Starter Project
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
