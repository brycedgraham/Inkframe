import React, { memo } from 'react';
import { CanvasWorkspace as CanvasWorkspaceBase } from './components/CanvasWorkspace.tsx';
import { McpBridgeView as McpBridgeViewBase } from './components/McpBridgeView.tsx';
import { QueueAssetsDashboard as QueueAssetsDashboardBase } from './components/QueueAssetsDashboard.tsx';
import { SimpleChat as SimpleChatBase } from './components/SimpleChat.tsx';
import { StudioWorkspace } from './components/StudioWorkspace.tsx';
import { TopBar as TopBarBase } from './components/TopBar.tsx';
import { StudioProvider, useStudio } from './store/StudioContext.tsx';

// The shell reads the merged facade and re-renders on any domain change; memo
// keeps that from cascading into screens, which subscribe to their own domains.
const TopBar = memo(TopBarBase);
const CanvasWorkspace = memo(CanvasWorkspaceBase);
const QueueAssetsDashboard = memo(QueueAssetsDashboardBase);
const McpBridgeView = memo(McpBridgeViewBase);
const SimpleChat = memo(SimpleChatBase);

function EmptyProjectNote() {
  return (
    <div className="flex-1 flex items-center justify-center px-6">
      <p className="max-w-md text-center text-sm text-[#949BA8]">
        This project has no pages yet. Ask the Art Director to lay out a comic page or storybook
        spread, or load a project JSON from the export menu.
      </p>
    </div>
  );
}

function InkframeShell() {
  const { activeTab, activePage, toastMessage } = useStudio();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0E0F12] text-[#F3F4F6]">
      <TopBar />

      {activeTab === 'studio' && <StudioWorkspace />}
      {activeTab === 'canvas' && (activePage ? <CanvasWorkspace /> : <EmptyProjectNote />)}
      {activeTab === 'queue' && <QueueAssetsDashboard />}
      {activeTab === 'mcp' && <McpBridgeView />}
      {activeTab === 'simple' && <SimpleChat />}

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
