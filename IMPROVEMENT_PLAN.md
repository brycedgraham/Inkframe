# Inkframe improvement plan

Derived from an architectural + UI design review on 2026-12-19. All findings are static
(read-only) evidence; no live tests were run (agent shares GPU/VRAM with the app).
Baseline check: `tsc --noEmit` (TS 7.0.2 native) passes clean across 334 files.

## Execution status (2026-12-19)

- **P0 pressure removal — done** (all six items; each landed with unit tests and live UI checks).
- **P1 structural — done**: job persistence + boot recovery, god-context split into four providers,
  shared chat components + cross-project race fix + AbortController, undo/redo stack, message delta
  writes + `/api/state` split, LAN bearer auth (`INKFRAME_TOKEN`, mutating routes only).
- **P2 polish — done**: SSE `: ping` heartbeat, shared `Modal` (focus trap / Esc / focus restore)
  adopted by all four overlays, artboard keyboard placement + rAF-coalesced drag with exact commit,
  StudioImage skeleton, inline SVG favicon + `theme-color`, third webfont dropped.
- **Mobile posture (decided: declare desktop)**: below `lg`, Studio and Canvas open behind an
  explainer with a "Continue here anyway" opt-in; header stays clickable above it (`z-40`), page-edit
  undo/redo hides on phones, Export Book collapses to an icon below `sm`. Verified at 375×812:
  Simple chat, Queue & Assets grid, and the asset lightbox all fit with no horizontal overflow.
- **Open**: live GPU verification — `scripts/verify-edit-gpu.ts`, full test suite on the GPU box,
  observing a `: ping` on a >15 s director SSE turn. Needs a smaller loaded model to free VRAM first.

## Review snapshot (evidence for the items below)

### Server
- **Unbounded base64 asset retention.** `queueManager.ts:107` keeps every completed asset's full
  `dataUrl` (`:244`) in a Map forever; jobs are capped at 80 (`:154`), assets never. `GET /api/queue`
  re-serializes the whole map per response (`server.ts:168-173`) and the client polls it every 1.5 s
  while any job is active (`StudioContext.tsx:424-440`). Most plausible OOM source.
- **Base64 echo loop.** Poll delivers fresh assets *with* `dataUrl`; `mergeServerAssets` stores them;
  the row-diff sync effect (`StudioContext.tsx:345-358`) re-POSTs the same base64 to `/api/assets`,
  parsed as 15 MB JSON and rewritten via sync `writeAssetFile` (`studioStore.ts:353,148-152`) even
  though queue completion already persisted it (`queueManager.ts:261`).
- **No crash recovery for in-flight jobs.** Jobs live only in memory; persistence happens at
  completion only. Restart silently drops queued/running jobs and turns awaiting `completion`.
- **Path joins from unvalidated ids.** MCP `render_page` writes `path.join(RENDERS_DIR, pageId + '.png')`
  (`mcpServer.ts:963,995`); thumb route joins `req.params.id` (`server.ts:353`, `%2F` decodes to `/`);
  asset ids are client-chosen via `POST /api/assets` into `writeAssetFile` (`studioStore.ts:148-152`).
- Whole-DB dump per `GET /api/state` (`studioStore.ts:178-230`); whole-table rewrite of messages +
  workflows on every debounced save (`delMessages.run()` ~`:384`), and one changed field fires all
  four PUTs (`StudioContext.tsx:322-343`).
- Single-slot queue (GPU-safe) but OpenAI image fetch has **no timeout** (`imageProviders.ts:154-167`)
  → head-of-line stall; interrupt can't cancel an in-flight Gemini call — `generateContent` gets no
  signal (`directorAgent.ts:601-608`).
- No auth anywhere, bound to `0.0.0.0` (`server.ts:408`) + Vite `allowedHosts: true`.
- Minor: silent SwarmUI catalog fallback masks dead backend; no SSE heartbeat; `/api/import` and
  `/api/settings` unvalidated; `retryJob` drops title (`queueManager.ts:196-204`); id collisions
  (`msg-${Date.now()}`, `page-${Date.now()}` — `shortId()` only used for uploads); `setState` inside
  another setter's updater (`StudioContext.tsx:481,1090`); blocking sync fs on hot paths.

### Client / UI
- **God-context:** one context value with 83 fields, rebuilt every render, no `useMemo`
  (`StudioContext.tsx:1476`). Zero `React.memo` and zero virtualization across all components;
  every keystroke / SSE event re-renders TopBar + artboard + full chat feed + grids.
- **Full-res images decoded into thumbnail-sized tiles:** `assetSrc`/`assetThumbSrc` are
  dataUrl-first (`studioApi.ts:95-96`); full-res used at `CanvasWorkspace.tsx:256`,
  `StudioWorkspace.tsx:492,568`, `PageArtboard.tsx:200`. No `loading="lazy"` anywhere.
- **Cross-project reply race in SimpleChat:** director fetch has no signal; late SSE chunks append
  into the *new* project's thread after a project switch (`SimpleChat.tsx:150,218-240,:123-128`).
- **Artboard is pointer-only:** `onClick` divs, `role="presentation"` handles (`PageArtboard.tsx:227,389`),
  no keyboard nudge, no undo/redo anywhere; incoming `applyExternalMutations` (whole-page replace)
  can silently clobber a user mid-drag.
- **Duplication:** byte-identical `handleAttachFiles` (`StudioWorkspace.tsx:99` / `SimpleChat.tsx:277`);
  workflow/subflow select pair ×3; telemetry strips ×2; verbose+context controls ×2; page switchers ×2.
- Giant mixed-concern components: StudioWorkspace 873 ln, QueueAssetsDashboard 849, CanvasWorkspace 735,
  WorkflowPresetManager 705, SimpleChat 609, McpBridgeView 606.
- Modal a11y gaps: Projects/Export dialogs lack Esc/focus trap (`TopBar.tsx:202,317`); place-asset modal
  lacks `aria-labelledby` (`QueueAssetsDashboard.tsx:799`); AssetViewer lightbox lacks `role="dialog"`
  (`AssetViewer.tsx:131`).
- Effectively desktop-only: panes stack below `lg`; SimpleChat has zero responsive prefixes.
- Drag fires `onUpdatePanel` per pointermove, no rAF throttle (`PageArtboard.tsx:67-90,106`).

### Worth keeping (don't refactor away)
- `sanitizeGenerationParams` clamps everything at the queue boundary (`queueManager.ts:16-100`).
- SwarmUI client abort/timeout plumbing is leak-free (`swarmuiClient.ts:172-205`).
- Bounded aux structures: jobs 80, MCP logs 60, director turns 8 × 10 min, vision window 6, tool
  results truncated to 8 KB — the asset Map is the outlier.
- SSE reattach design (turn records + `/api/director/active`); per-project thread scoping with
  legacy-row visibility (`shared/visibility.ts`).

## P0 — small diffs, remove the pressure (~150 lines total)

| # | Change | Where | Why it pays |
|---|--------|-------|-------------|
| 1 | Drop `dataUrl` from assets **after** `saveAssets()` succeeds; keep it only in the waiter resolution for the current turn | `queueManager.ts:244-265` | Kills the unbounded Map, shrinks every `/api/queue` poll to metadata-only. Vision already has thumb/file fallbacks (`directorAgent.ts:186-207`). |
| 2 | Strip `dataUrl` in `mergeServerAssets`; seed `syncedAssetsRef` at merge time | `StudioContext.tsx:345,~360` | Ends the echo POST and stops browser retention growth. |
| 3 | Make URL helpers file-first for server-stored assets: use `dataUrl` only when it is not a `data:image` blob (starter `/src/...` paths) or has no server copy; add `loading="lazy" decoding="async"` on grid imgs | `studioApi.ts:95-96` + grid `<img>`s | Tray, chat grids, artboard render 480 px JPEGs with immutable ETags instead of full-res base64. |
| 4 | One `safeId()` regex (`/^[a-zA-Z0-9._-]+$/`) at the three join sites | `studioStore.ts:148`, `server.ts:353`, `mcpServer.ts:963,995` | Closes all path-traversal joins with one helper. |
| 5 | Timeout on OpenAI image fetch (mirror SwarmUI pattern); pass abort signal into Gemini `generateContent` (`config.abortSignal`, `@google/genai` v3) | `imageProviders.ts:154-167`, `directorAgent.ts:601` | Unwedges the single-slot queue; makes Stop actually stop. |
| 6 | Preserve `title` through `retryJob`; reuse `shortId()` for `msg-`/`page-` ids | `queueManager.ts:196-204`, `StudioContext.tsx:928,~700` | Two latent-bug freebies. |

## P1 — structural (after P0 stabilizes; one PR each)

1. **Persist jobs.** New `jobs` table written on enqueue/status transitions; on boot mark stale
   `running` rows `interrupted`; turns awaiting `completion` get a terminal state
   (`queueManager.ts:106`).
2. **Split the god-context** (`StudioContext.tsx:1476`) into 4 providers: ProjectCtx (pages/panels),
   DirectorCtx (chat/liveEvents/orphan), QueueCtx (jobs/assets), WorkflowCtx (+catalog/settings).
   Interim: `React.memo` the three list renderers (`StudioWorkspace.tsx:447`,
   `QueueAssetsDashboard.tsx:689`, Canvas tray) and hoist inline props.
3. **One chat implementation.** Extract shared `ChatThread`/`Composer`/`WorkflowStrip`/`TelemetryBar`
   for StudioWorkspace + SimpleChat; deletes duplicated `handleAttachFiles`, 3× selects, 2× telemetry,
   2× page switchers. Fixes the cross-project race structurally: capture `project.id` at send, discard
   late SSE chunks on mismatch, `AbortController` aborted on unmount/project-switch.
4. **Undo/redo cheaply.** All project mutations flow through `setProject`; keep a bounded stack
   (~50) of `pages` snapshots, Ctrl+Z to pop. Same stack enables director-conflict handling: when
   `applyExternalMutations` replaces the page being dragged, surface "Director changed this page"
   instead of silent last-write-wins (`StudioContext.tsx:648-730`).
5. **Message writes as deltas.** Upsert-by-id of new rows instead of whole-table rewrite
   (`studioStore.ts:384`); hydrate messages per-project with LIMIT; split `/api/state` into
   state-without-messages + `GET /api/messages/:projectId?limit=200`.
6. **LAN auth.** `INKFRAME_TOKEN` env + bearer middleware on mutating routes (`server.ts:408` binds
   `0.0.0.0`; Vite `allowedHosts: true`; MCP endpoint is advertised for external RPC).

## P2 — polish / product

- SSE heartbeat (`: ping` every 15 s) so half-open streams fail fast.
- Shared `Modal` with focus trap + Esc + focus restore; AssetViewer `role="dialog"`;
  `aria-labelledby` on the place-asset modal.
- Artboard keyboard: `tabIndex={0} role="button"`, arrow-key nudge (Shift = 1 %), Delete removes
  selection — trivially enabled by the undo stack from P1.4.
- rAF-throttle pointermove (`PageArtboard.tsx:67-90`); commit exact value on pointerup.
- Decide mobile posture: today half-supported (stack below `lg`, SimpleChat zero breakpoints).
  Either declare Canvas desktop-only and polish Simple+Viewer for phones, or invest in breakpoints.
- Skeleton state in `StudioImage`; favicon + `theme-color`; drop one of three font families.

## Test additions (when VRAM frees up)

Existing `tsx --test src/server/*.test.ts src/shared/*.test.ts` is GPU-free and safe to run. Gaps,
in priority order:
- `queueManager`: cap/evict behavior after P0-1, cancel-mid-run, waiter resolution.
- `server.ts` route test for the id-validation helper (P0-4).
- `imageProviders`: provider resolution + OpenAI timeout (currently untested).
- Director turn-record reattach-after-disconnect end to end.

## If picking only three

1. **P0-1+2+3 together** — one coherent theme (base64-as-state); addresses both the resource
   pressure and most UI jank (~50 lines of behavior change).
2. **P1-3 shared chat** — biggest duplication in the repo, plus fixes a correctness bug
   (cross-project replies).
3. **Undo/redo before any more editor features** — every new artboard capability makes retrofitting
   history harder.
