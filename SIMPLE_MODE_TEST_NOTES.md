# Simple Mode Config Panel — Test Notes

Feature: `src/components/SimpleChat.tsx` now has a collapsible "Generation settings" panel
(base workflow + LoRA subflow selects, resolved-workflow telemetry, "Verbose agent feed"
checkbox). Each chat turn sends a minimal `workspace` snapshot (`activeWorkflowId`,
`activeSubflowId`, `workflows`) to `/api/director/chat` so the selected workflow drives
generation defaults, and appends an "Active Workflow" section to the Simple system prompt.
Verbose state is the shared `verboseDirector` context value (localStorage key
`inkframe-verbose-director`), so it syncs with the Studio tab checkbox.

## Already verified (headless browser against `bun run dev`, port 3001; no LLM/SwarmUI needed)

- [x] Panel renders on Simple tab; collapsed header shows `Workflow / Subflow` summary
      (e.g. "Krea2 / Sarah"); click expands/collapses (`aria-expanded` toggles).
- [x] Base workflow select populated from context (`Base: Anima`, `Base: Krea2`); switching
      base updates the subflow select's option list and auto-selects its first subflow.
- [x] Subflow select includes "Base Model Only (No LoRAs)" → sends `activeSubflowId: null`.
- [x] Resolved telemetry row shows model / sampler+scheduler / CFG / steps / size / LoRAs
      for the selection.
- [x] Verbose checkbox toggles, persists to localStorage, and flips the same state in the
      Studio tab (shared context).
- [x] `bun run lint` (tsc --noEmit): no errors in changed files. Pre-existing unrelated
      error in `vite.config.ts` (`server.allowedHosts` typing) — ignore.

## Remaining checks — need LLM server up (add SwarmUI for 2–4)

Run: `bun run dev`, open http://localhost:3001, Simple tab.

1. **Verbose feed renders live events.** Expand Generation settings, tick "Verbose agent
   feed", send `Generate an image of a red cube`. During the turn expect a "Live agent
   activity" block above the composer with `▸ swarm_generate_image (…args…)` then a green
   `✓` or red `✗` completion line per tool call. Block clears when the turn completes.
2. **Workflow selection reaches generation.** Select base Anima (+ a subflow), generate;
   the asset caption under the image (`params.model`, CFG, steps) must match the selected
   workflow's resolved config. Repeat with Krea2 + Sarah subflow: model/LoRA in caption
   must follow the selection.
3. **Overrides still work.** With Anima active, prompt `use Krea2 model at CFG 7` — agent
   should override defaults per request (caption shows overridden values).
4. **SwarmUI down path.** Stop SwarmUI, generate with verbose on: expect red `✗` tool_end
   line in the feed and a plain error banner in chat (no crash, composer re-enabled).
5. **Persistence.** Pick a workflow + subflow in Simple, reload the page: selection must
   survive via SQLite state (`/api/workflows`); verbose checkbox too (localStorage).
6. **Studio parity.** Toggle verbose in Simple → Studio tab's "Verbose agent feed" checkbox
   and its live feed follow the same state (verified for checkbox; feed content untested).
