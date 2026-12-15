# Stage 2 Handoff — Live-GPU Verification of Editing & Init-Image Support

Stage 1 (offline implementation + mocked unit tests) is complete and green. This stage runs the real SwarmUI backend (GPU must be free; `.env` points at `SWARMUI_BASE_URL=http://127.0.0.1:7801`).

## What changed in Stage 1

| File | Change |
|---|---|
| `src/shared/types.ts` | `GenerationParams`: removed dead `referenceAssetId`; added `mode`, `referenceAssetIds` (≤4, ordered), `initAssetId`, `initImageCreativity`; `width`/`height` now optional. `WorkflowPreset.mode`. |
| `src/shared/workflows.ts` | 3 `mode:'edit'` presets (Qwen-Image 2.1 Base 20 steps, Turbo 8 steps, MiniMax-H3-Image 6 steps — all CFG 1.0 / euler / simple); `matchModelFromCatalog()` scores a preset's desired checkpoint against live `swarm_list_models` output; per-preset megapixel budgets (`defaultMegapixels` 1.0 Anima/Krea2, 2.0 Qwen edit (cap 4096), 4.0 MiniMax H3 (cap 6272); sides snap to 32). |
| `src/server/studioStore.ts` | `workflows.mode` column + migration; mode persisted/loaded. |
| `src/server/queueManager.ts` | Validates ≤4 refs and that every `referenceAssetIds`/`initAssetId` resolves via `getAssetFile` **before** enqueue; preserves them in job params; adds `"edit"` tag to edit-job assets; derives size from source only for edit/init jobs (plain generate keeps 1024×768 default). |
| `src/server/swarmuiClient.ts` | `promptimages[]` as ordered `data:image/<mime>;base64,…` URIs; omitted width/height → primary reference (or init) image's aspect ratio scaled to the megapixel budget via `scaleToMegapixels()` — precedence explicit `width`+`height` > `target_megapixels` > preset `defaultMegapixels`, sides snapped to 32 under the checkpoint cap; `negativeprompt` omitted at CFG ≤ 1.0 when empty; forwards `smartimagepromptresizing` only if the backend advertises it; `initimage` + `initimagecreativity` (default 0 when prompt contains `<segment`, else 0.6); `GenerateText2Image` timeout now 300 s default, env `SWARMUI_GEN_TIMEOUT_MS`. |
| `src/server/mcpServer.ts` | New `swarm_edit_image` tool (defaults to an edit preset + live catalog model match, never Anima; `SWARMUI_EDIT_MODEL` env override). `swarm_generate_image` gains `init_asset_id` / `init_image_creativity`; both tools accept `target_megapixels` (up to 4.0 for finals) — with `init_asset_id` it scales the source image, without one it scales the workflow default size. |
| `src/server/directorAgent.ts` | Prompt rules for both flows; vision attach also on `swarm_edit_image` results. |
| `src/server/imageProviders.ts` | Null-safe size compare (width/height now optional). |

## Run Stage 2

```bash
cd ~/AI/Inkframe
npx tsx scripts/verify-edit-gpu.ts            # seed → edit → <segment> fix → explicit-creativity tweak
# options: --model <checkpoint>  --asset <existingAssetId>  --multi (adds a 2-reference composition test)
```

Exit 0 = all structural checks pass. The script prints per-generation durations — compare against `SWARMUI_GEN_TIMEOUT_MS` (default 300 000 ms) and report if any generation exceeds ~60% of it. It also prints, before generating anything:
- the edit-capable checkpoints found on the backend,
- whether each edit preset **matched** a live checkpoint or fell back to its hardcoded default,
- whether `smartimagepromptresizing` is advertised.

Every created asset is saved into the studio library — visually review in the app:
1. **Stage2 seed** → baseline panel.
2. **Stage2 edit** → lantern light must change warm→cold while pose/rain/background stay; dimensions inherit the seed's aspect ratio.
3. **Stage2 segment fix** → only the hood/face region changes; output follows the source aspect ratio scaled to the Anima workflow's 1.0 MP budget (sides divisible by 32).
4. **Stage2 init tweak** → global repaint at creativity 0.6 with `target_megapixels: 1.0` override — output area must land near 1 MP.

If a preset reports `NO MATCH`, set `SWARMUI_EDIT_MODEL=<checkpoint name from swarm_list_models>` in `.env` and re-run; report the exact installed filenames either way so presets can be pinned.

Also worth exercising interactively (not scripted): >4 references and unknown asset ids via MCP calls (unit-tested offline), and a director turn that chooses `swarm_edit_image` for a restyle request.

## Stage 1 verification results (already run)

- `npm run lint` (`tsc --noEmit`): clean for all Stage 1 files; one **pre-existing** error remains in untouched `vite.config.ts` (`server.allowedHosts: true` vs Vite 8 `UserConfigFn` typing).
- `npm test` (`tsx --test src/server/editGeneration.test.ts`): 7/7 pass — ordered promptimages URIs + MIME detection, size derivation (1000×750 → 992×736), negative-prompt omission at CFG 1.0, smart-resize presence/absence, creativity defaults (0 with `<segment>`, 0.6 without, explicit respected), queue rejection of unknown/>4 refs, edit tag + params persistence, catalog model matching, `SWARMUI_EDIT_MODEL` override.
- `npm run build`: green.
