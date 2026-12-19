import React, { memo, useEffect, useState } from 'react';
import { CanvasWorkspace as CanvasWorkspaceBase } from './components/CanvasWorkspace.tsx';
import { McpBridgeView as McpBridgeViewBase } from './components/McpBridgeView.tsx';
import { QueueAssetsDashboard as QueueAssetsDashboardBase } from './components/QueueAssetsDashboard.tsx';
import { SimpleChat as SimpleChatBase } from './components/SimpleChat.tsx';
import { StudioWorkspace } from './components/StudioWorkspace.tsx';
import { TopBar as TopBarBase } from './components/TopBar.tsx';
import { getApiToken, setApiToken } from './store/apiAuth.ts';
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
  // Studio & Canvas are declared desktop-only (improvement plan mobile posture):
  // below the lg breakpoint they open behind an explainer with an explicit opt-in.
  const [narrowOverride, setNarrowOverride] = useState(false);

  return (
    <div className="relative h-screen w-screen overflow-hidden flex flex-col bg-[#0E0F12] text-[#F3F4F6]">
      <TopBar />

      {activeTab === 'studio' && <StudioWorkspace />}
      {activeTab === 'canvas' && (activePage ? <CanvasWorkspace /> : <EmptyProjectNote />)}
      {activeTab === 'queue' && <QueueAssetsDashboard />}
      {activeTab === 'mcp' && <McpBridgeView />}
      {activeTab === 'simple' && <SimpleChat />}

      {(activeTab === 'studio' || activeTab === 'canvas') && !narrowOverride && (
        <div className="lg:hidden absolute inset-0 z-30 bg-[#0E0F12] flex flex-col items-center justify-center gap-4 p-8 text-center">
          <svg viewBox="0 0 24 24" className="w-10 h-10 text-[#E5A93B]" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <rect x="2.5" y="4" width="19" height="13" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
          <h2 className="font-display text-lg font-semibold">Studio &amp; Canvas are desktop views</h2>
          <p className="text-sm text-[#949BA8] max-w-sm leading-relaxed">
            Panel dragging, artboard placement, and the workflow toolbar need a wider screen.
            Simple mode gives you the full Art Director, generation queue, and asset viewer on a phone.
          </p>
          <button
            type="button"
            onClick={() => setNarrowOverride(true)}
            className="px-4 py-2 text-sm font-medium bg-[#1D2028] hover:bg-[#252934] border border-[#262A33] rounded-md text-[#F3F4F6] transition-colors"
          >
            Continue here anyway
          </button>
        </div>
      )}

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

// When the server runs with INKFRAME_TOKEN, mutating calls need a bearer token.
// Probe once at boot; if required and none is stored yet, ask for it (or accept a
// ?token=... URL, which is captured and stripped before anything else loads).
function AuthGate({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<'probing' | 'locked' | 'ready'>('probing');
  const [entry, setEntry] = useState('');

  useEffect(() => {
    void (async () => {
      const url = new URL(window.location.href);
      const passed = url.searchParams.get('token');
      if (passed) {
        setApiToken(passed);
        url.searchParams.delete('token');
        window.history.replaceState(null, '', url.pathname + url.hash);
      }
      try {
        const res = await fetch('/api/auth/status');
        const status = (await res.json()) as { required: boolean };
        setPhase(status.required && !getApiToken() ? 'locked' : 'ready');
      } catch {
        setPhase('ready');
      }
    })();
  }, []);

  if (phase === 'probing') return null;
  if (phase === 'ready') return <>{children}</>;
  return (
    <div className="h-screen w-screen overflow-hidden flex items-center justify-center bg-[#0E0F12] text-[#F3F4F6]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const token = entry.trim();
          if (!token) return;
          setApiToken(token);
          setPhase('ready');
        }}
        className="w-[min(92vw,380px)] p-6 bg-[#1D2028] border border-[#262A33] rounded-lg shadow-xl"
      >
        <h1 className="text-base font-semibold mb-1">Inkframe is access-controlled</h1>
        <p className="text-xs text-[#949BA8] mb-4 leading-relaxed">
          This studio runs with a bearer token for LAN use. Paste the INKFRAME_TOKEN value to
          unlock writing, queuing, and MCP calls (read-only browsing works without it).
        </p>
        <label className="block text-xs text-[#949BA8] mb-1">Bearer token</label>
        <input
          type="password"
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
          autoFocus
          className="w-full px-3 py-2 text-sm bg-[#0E0F12] border border-[#262A33] rounded-md text-[#F3F4F6] focus:outline-none focus:border-[#E5A93B]"
        />
        <button
          type="submit"
          className="mt-4 w-full px-3 py-2 text-sm font-medium bg-[#E5A93B] text-[#0E0F12] rounded-md hover:bg-[#F0B84D]"
        >
          Unlock studio
        </button>
      </form>
    </div>
  );
}

export default function App() {
  return (
    <AuthGate>
      <StudioProvider>
        <InkframeShell />
      </StudioProvider>
    </AuthGate>
  );
}
