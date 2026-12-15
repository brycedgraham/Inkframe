# Asset thumbnails + image viewer

## Context

Asset images are currently shipped to the client as base64 `dataUrl` inside `/api/state` (`studioStore.ts` `getState` re-encodes every file on disk), and the asset grid renders those full-res base64 images. Add a server-side thumbnail endpoint so the grid loads small JPEGs, serve originals as binary, and add a lightbox viewer that opens from asset cards with wheel/pinch zoom and pan. End state: grid uses ~480px thumbs, viewer opens full-res binary, `/api/state` no longer carries image bytes.

## Approach

### 1. Dependency

`bun add sharp` at repo root (no image library exists today; `node_modules` has no sharp/jimp).

### 2. `src/server/studioStore.ts` — expose files, stop base64-ing

- Delete `readAssetDataUrl` (lines ~127–131) and its only call site: in `getState`'s asset map, remove the `dataUrl: readAssetDataUrl(...)` line (line ~166). Keep `decodeDataUrl`/`writeAssetFile` (ingestion path, still used by `saveAssets`).
- After the `ASSETS_DIR` const (~line 10), add:
  ```ts
  export const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
  fs.mkdirSync(THUMBS_DIR, { recursive: true });
  ```
- Change `qAssetPath` SQL (line ~24) from `SELECT path FROM assets WHERE id = ?` to `SELECT path, mime FROM assets WHERE id = ?`, and add:
  ```ts
  export function getAssetFile(id: string): { absPath: string; mime: string } | null {
    const row = qAssetPath.get(id) as { path: string; mime: string } | undefined;
    if (!row) return null;
    const absPath = path.join(DATA_DIR, row.path);
    if (!fs.existsSync(absPath)) return null;
    return { absPath, mime: row.mime };
  }
  ```

### 3. `src/shared/types.ts` — `GeneratedAsset.dataUrl` becomes optional

`dataUrl: string` (line 49) → `dataUrl?: string`. Starter assets (`src/data/starterProject.ts`) keep their plain `/src/assets/images/*.jpg` values; DB-backed assets omit it.

### 4. `src/store/studioApi.ts` — URL helpers (no equivalents exist)

```ts
export const assetFileUrl = (id: string) => `/api/assets/${id}/file`;
export const assetThumbUrl = (id: string) => `/api/assets/${id}/thumb`;
export const assetSrc = (a: GeneratedAsset) => a.dataUrl ?? assetFileUrl(a.id);
export const assetThumbSrc = (a: GeneratedAsset) => a.dataUrl ?? assetThumbUrl(a.id);
```

### 5. `server.ts` — two image routes

Insert after the `DELETE /api/assets/:id` handler (line ~234). Import `getAssetFile`, `THUMBS_DIR` from `./src/server/studioStore.ts` and `sharp from 'sharp'`.

Shared responder:
```ts
function sendImage(res, absPath: string, mime: string, mtimeMs: number, etagId: string) {
  const etag = `"${etagId}-${mtimeMs}"`;
  if (res.req.headers['if-none-match'] === etag) { res.status(304).end(); return; }
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('ETag', etag);
  fs.createReadStream(absPath).pipe(res);
}
```

- `GET /api/assets/:id/file`: `getAssetFile(id)`; null → `res.status(404).json({ error: 'Asset not found.' })`; else `sendImage(res, absPath, mime, stat.mtimeMs, id)`.
- `GET /api/assets/:id/thumb`: `getAssetFile(id)`; null → 404 same shape. `thumbPath = path.join(THUMBS_DIR, `${id}.jpg`)`. If `!fs.existsSync(thumbPath)` or `fs.statSync(thumbPath).mtimeMs < fs.statSync(absPath).mtimeMs`, regenerate:
  ```ts
  await sharp(absPath).resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toFile(thumbPath);
  ```
  (wrap in try/catch → 500 `{ error: 'Thumbnail generation failed.' }`). Then `sendImage(res, thumbPath, 'image/jpeg', thumbMtime, id)`. SVG inputs rasterize fine through sharp; output is always JPEG. Concurrent first requests may double-write the same file — last write wins, harmless.

### 6. Swap image sources in consumers of `asset.dataUrl`

Exactly these five (grep `asset.dataUrl` returns them plus the type/starter definitions):

- `src/components/QueueAssetsDashboard.tsx:679` → `src={assetThumbSrc(asset)}` (grid = thumbs).
- `src/components/PageArtboard.tsx:199` → `src={assetSrc(asset)}`.
- `src/components/CanvasWorkspace.tsx:255` → `src={assetSrc(asset)}`.
- `src/components/StudioWorkspace.tsx:451` → `src={assetSrc(asset)}`.
- `src/utils/exportPagePng.ts:170-172`: replace `if (asset?.dataUrl) { ... loadImage(asset.dataUrl) ... }` with `const src = asset ? assetSrc(asset) : undefined; if (src) { ... loadImage(src) ... }` (canvas export needs full res).

Import the helpers from `../store/studioApi` (components) / `../store/studioApi` (exportPagePng).

### 7. New `src/components/AssetViewer.tsx` — the lightbox

Props: `{ assets: GeneratedAsset[]; index: number; onClose: () => void; onIndexChange: (i: number) => void }`. No equivalent exists.

- Overlay: `fixed inset-0 z-50 bg-black/85 flex items-center justify-center`; backdrop click (`e.target === e.currentTarget`) closes.
- Image: `src={assetSrc(assets[index])}`, `object-contain max-w-[92vw] max-h-[92vh]`, `draggable={false}`.
- Zoom/pan state `{ scale, tx, ty }`, applied as `transform: translate(tx, ty) scale(scale)` with `transition: transform 150ms` except while dragging.
- Wheel: `scale' = clamp(scale * Math.exp(-e.deltaY * 0.0015), 1, 8)`; anchor at cursor: `tx' = cx - (cx - tx) * (scale'/scale)`, same for ty (cx/cy = cursor offset from image center). `preventDefault` via non-passive listener (`ref` + `addEventListener('wheel', h, { passive: false })`).
- Double-click: toggle between `1` (reset tx/ty to 0) and `2.5`.
- Drag: pointerdown captures, pointermove adds delta to tx/ty, pointerup releases; only when `scale > 1`.
- Pinch: track active pointers in a Map; on two pointers, scale by `dist/lastDist` clamped [1,8], midpoint anchors like wheel.
- Keys (window listener while open): `Escape` → onClose; `ArrowLeft`/`ArrowRight` → `onIndexChange(clamp(index±1, 0, assets.length-1))` (clamp, no wrap).
- Body scroll lock: `useEffect` sets `document.body.style.overflow = 'hidden'`, restores on unmount.
- Caption bottom-center: `assets[index].title` + `${index + 1} / ${assets.length}`.
- Reset `{scale:1,tx:0,ty:0}` when `index` changes.

### 8. Wire viewer into `QueueAssetsDashboard.tsx`

- `const [viewerIndex, setViewerIndex] = useState<number | null>(null);`
- On the card's image wrapper div (the `aspect-[4/3]` div at ~line 677): add `onClick={() => setViewerIndex(i)}` and `cursor-zoom-in` (map callback already has index via `filteredAssets.map((asset) =>` — change to `(asset, i) =>`).
- After the grid: `{viewerIndex !== null && filteredAssets[viewerIndex] && (<AssetViewer assets={filteredAssets} index={viewerIndex} onClose={() => setViewerIndex(null)} onIndexChange={setViewerIndex} />)}` (guard covers filter changes invalidating the index).

## Critical files & anchors

- `src/server/studioStore.ts:127-131,166` — delete `readAssetDataUrl` + its getState call; add `THUMBS_DIR`/`getAssetFile`.
- `server.ts:234` — insert `/file` and `/thumb` routes after `DELETE /api/assets/:id`.
- `src/components/QueueAssetsDashboard.tsx:677-681` — thumb src + card onClick + viewer mount.
- `src/shared/types.ts:49` — `dataUrl` optional.

## Verification

1. `bun run lint` (tsc --noEmit) — clean.
2. `bun run dev` (port 3000). Real asset id exists: `ls data/assets` (e.g. `asset-036c70ee`, id without extension).
3. `curl -sI localhost:3000/api/assets/asset-036c70ee/thumb` → 200, `Content-Type: image/jpeg`, `Cache-Control: public, max-age=31536000, immutable`; repeat with `-H 'If-None-Match: <etag>'` → 304. `data/thumbs/asset-036c70ee.jpg` exists and is < 100 KB.
4. `curl -sI localhost:3000/api/assets/asset-036c70ee/file` → 200 with original mime (`image/jpeg`); unknown id (`/api/assets/nope/file`) → 404.
5. `curl -s localhost:3000/api/state | grep -c 'data:image'` → 0 (state no longer embeds image bytes).
6. Browser at localhost:3000, Queue Assets dashboard: grid images request `/api/assets/*/thumb` (DevTools Network, small payloads); click a card → viewer opens full-res; wheel zooms toward cursor, drag pans at zoom, ←/→ navigates, Esc closes.

## Assumptions & contingencies

- Thumb spec 480px/quality 78 JPEG is the chosen default; change only in the sharp call.
- If `bun add sharp` fails on this box (native build), fall back to `npm i sharp` and retry; do not switch libraries.
- Starter assets (`asset-starter-*`) are not in the DB: `/thumb` and `/file` 404 for them, but `assetSrc`/`assetThumbSrc` short-circuit on their existing `dataUrl`, so they keep working unchanged.
