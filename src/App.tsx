import React from 'react';
import { CanvasWorkspace } from './components/CanvasWorkspace.tsx';
import { McpBridgeView } from './components/McpBridgeView.tsx';
import { QueueAssetsDashboard } from './components/QueueAssetsDashboard.tsx';
import { StudioWorkspace } from './components/StudioWorkspace.tsx';
import { TopBar } from './components/TopBar.tsx';
import { StudioProvider, useStudio } from './store/StudioContext.tsx';

function InkframeShell() {
  const { activeTab, toastMessage } = useStudio();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0E0F12] text-[#F3F4F6]">
      <TopBar />

      {activeTab === 'studio' && <StudioWorkspace />}
      {activeTab === 'canvas' && <CanvasWorkspace />}
      {activeTab === 'queue' && <QueueAssetsDashboard />}
      {activeTab === 'mcp' && <McpBridgeView />}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 bg-[#1D2028] border border-[#363C49] text-xs font-medium text-[#F3F4F6] rounded-md shadow-xl"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <StudioProvider>
      <InkframeShell />
    </StudioProvider>
  );
}
