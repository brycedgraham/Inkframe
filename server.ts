import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_DIRECTOR_SYSTEM_PROMPT,
  getDirectorTurnRecords,
  interruptDirectorTurns,
  runDirectorTurn,
} from './src/server/directorAgent.ts';
import { authorizeRequest } from './src/server/auth.ts';
import { handleMcpJsonRpc, getMcpLogs, MCP_TOOLS } from './src/server/mcpServer.ts';
import { getPythonBridgeFiles } from './src/server/pythonBridgeBundle.ts';
import { queueManager } from './src/server/queueManager.ts';
import {
  deleteAsset,
  deleteProject,
  getAssetFile,
  getProjectById,
  getState,
  importState,
  listMessages,
  listProjects,
  safeId,
  saveAssets,
  saveProjectMessages,
  saveProject,
  saveWorkflows,
  setSetting,
  THUMBS_DIR,
} from './src/server/studioStore.ts';
import { swarmuiClient } from './src/server/swarmuiClient.ts';
import type {
  DirectorTurnEvent,
  ImageProviderId,
  LlmProviderId,
  ProviderStatus,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function sendImage(
  res: express.Response,
  absPath: string,
  mime: string,
  mtimeMs: number,
  etagId: string,
) {
  const etag = `"${etagId}-${mtimeMs}"`;
  if (res.req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('ETag', etag);
  const stream = fs.createReadStream(absPath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

async function startServer() {
  queueManager.recoverFromDisk();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // LAN bearer gate: the studio binds 0.0.0.0, so when INKFRAME_TOKEN is set every
  // mutating /api call (queue, persistence, import, MCP RPC, director turns) must
  // present `Authorization: Bearer <token>`. Reads stay open; unset token = local dev.
  const inkframeToken = process.env.INKFRAME_TOKEN?.trim() || null;
  app.get('/api/auth/status', (_req, res) => {
    res.json({ required: Boolean(inkframeToken) });
  });
  app.use('/api', (req, res, next) => {
    const decision = authorizeRequest(
      { method: req.method, headers: req.headers as Record<string, string | undefined> },
      inkframeToken,
    );
    if (!decision.ok) return void res.status(decision.status).json({ error: decision.error });
    next();
  });

  // 1. Provider & System Status
  app.get('/api/status', async (_req, res) => {
    const swarmStatus = await swarmuiClient.checkConnection();
    const openaiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
    const openaiModel = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY',
    );

    const status: ProviderStatus = {
      swarmui: swarmStatus,
      openai: {
        configured: openaiConfigured,
        model: openaiModel,
        message: openaiConfigured
          ? `OpenAI API configured (${openaiModel}).`
          : 'Set OPENAI_API_KEY in server secrets for OpenAI LLM & Images.',
      },
      gemini: {
        configured: geminiConfigured,
        model: 'gemini-4-hydrogen',
        message: geminiConfigured
          ? 'Built-in Gemini Art Director active (gemini-4-hydrogen).'
          : 'GEMINI_API_KEY not detected in server environment.',
      },
      defaultLlm: openaiConfigured ? 'openai' : 'gemini',
      defaultImageProvider: swarmStatus.connected
        ? 'swarmui'
        : openaiConfigured
          ? 'openai'
          : 'storyboard_draft',
    };
    res.json(status);
  });

  // 2. Art Director System Prompt & Conversational Agent Loop
  app.get('/api/director/default-prompt', (_req, res) => {
    res.json({ systemPrompt: DEFAULT_DIRECTOR_SYSTEM_PROMPT });
  });

  app.post('/api/director/chat', async (req, res) => {
    const body = req.body as {
      messages?: Array<{ role: 'user' | 'assistant'; content: string; attachmentAssetIds?: string[] }>;
      systemPrompt?: string;
      workspace?: unknown;
      preferredLlm?: LlmProviderId;
      preferredImageProvider?: ImageProviderId;
    };
    const turnArgs = {
      messages: body.messages ?? [],
      systemPrompt: body.systemPrompt,
      workspace: body.workspace as Parameters<typeof runDirectorTurn>[0]['workspace'],
      preferredLlm: body.preferredLlm,
      preferredImageProvider: body.preferredImageProvider,
    };

    if (!(req.headers.accept ?? '').includes('text/event-stream')) {
      try {
        const result = await runDirectorTurn(turnArgs);
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Art Director request failed.';
        res.status(500).json({ error: message });
      }
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    // `: ping` comment frames every 15 s: proxies keep the stream warm, a half-open
    // socket fails fast on a dead write, and clients notice silence without waiting
    // for a turn event that may be minutes away. Parsers skip comment lines.
    const heartbeat = setInterval(() => {
      if (res.writableEnded) {
        clearInterval(heartbeat);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 15_000);
    const send = (ev: DirectorTurnEvent) => {
      if (res.writableEnded) return;
      try {
        res.write(`data: ${JSON.stringify(ev)}\n\n`);
      } catch {
        // Client dropped mid-turn; the turn record stays for reattachment.
      }
    };
    try {
      const result = await runDirectorTurn(turnArgs, send);
      send({ type: 'done', result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Art Director request failed.';
      send({ type: 'error', message });
    }
    clearInterval(heartbeat);
    res.end();
  });

  // 2b. Stop the in-flight Art Director turn (LLM calls + jobs it owns)
  app.post('/api/director/interrupt', (_req, res) => {
    res.json({ interrupted: interruptDirectorTurns() });
  });

  // 2c. Recent director turns (newest first), so a dropped SSE stream can reattach.
  app.get('/api/director/active', (_req, res) => {
    res.json({ turns: getDirectorTurnRecords() });
  });

  // 3. Generation Queue & Direct Enqueue
  app.get('/api/queue', (_req, res) => {
    res.json({
      jobs: queueManager.listJobs(),
      assets: queueManager.listAssets(),
    });
  });

  app.post('/api/queue/enqueue', async (req, res) => {
    try {
      const body = req.body as {
        params?: Record<string, unknown>;
        provider?: ImageProviderId;
        title?: string;
        targetPageId?: string;
        targetPanelId?: string;
        wait?: boolean;
      };
      const { job, completion } = queueManager.enqueue(body.params ?? {}, {
        triggeredBy: 'manual',
        provider: body.provider,
        title: body.title,
        targetPageId: body.targetPageId,
        targetPanelId: body.targetPanelId,
      });

      if (body.wait) {
        const finished = await completion;
        res.json(finished);
      } else {
        res.status(202).json({ job });
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid generation parameters.',
      });
    }
  });

  app.post('/api/queue/:id/cancel', (req, res) => {
    const cancelled = queueManager.cancelJob(req.params.id);
    if (!cancelled) {
      res.status(404).json({ error: 'Job not found or already finished.' });
      return;
    }
    res.json({ job: cancelled });
  });

  app.post('/api/queue/cancel-all', (_req, res) => {
    res.json({ jobs: queueManager.cancelAll() });
  });

  app.post('/api/queue/:id/retry', (req, res) => {
    const retried = queueManager.retryJob(req.params.id);
    if (!retried) {
      res.status(404).json({ error: 'Original job not found.' });
      return;
    }
    res.status(202).json({ job: retried.job });
  });

  // 4. SwarmUI Catalog Introspection
  app.get('/api/swarm/catalog', async (req, res) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      const [models, loras, params] = await Promise.all([
        swarmuiClient.listModels('Stable-Diffusion', query),
        swarmuiClient.listModels('LoRA', query),
        swarmuiClient.listT2IParams(),
      ]);
      res.json({ models, loras, params });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load SwarmUI catalog.',
      });
    }
  });

  // 5. Built-In MCP JSON-RPC 2.0 Endpoint & Inspector Logs
  app.get('/api/mcp/tools', (_req, res) => {
    res.json({ tools: MCP_TOOLS });
  });

  app.get('/api/mcp/logs', (_req, res) => {
    res.json({ logs: getMcpLogs() });
  });

  app.post('/api/mcp', async (req, res) => {
    try {
      const sourceHeader = req.header('X-Inkframe-Source');
      const source = sourceHeader === 'explorer' ? 'explorer' : 'external_rpc';
      const rpcResponse = await handleMcpJsonRpc(req.body ?? {}, source);
      res.json(rpcResponse);
    } catch (err) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP error',
        },
      });
    }
  });

  // 6. Exportable Python SwarmUI MCP Bridge Bundle
  app.get('/api/python-bridge', (_req, res) => {
    res.json({ files: getPythonBridgeFiles() });
  });

  // 7. SQLite-backed studio persistence (projects, workflows, assets, messages, settings)
  app.get('/api/state', (_req, res) => {
    res.json(getState());
  });

  app.put('/api/project', (req, res) => {
    const body = req.body as { project?: unknown };
    if (!body.project) return void res.status(400).json({ error: 'project required' });
    saveProject(body.project as Parameters<typeof saveProject>[0]);
    res.json({ ok: true });
  });

  app.get('/api/projects', (_req, res) => {
    res.json({ projects: listProjects() });
  });

  app.get('/api/projects/:id', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project });
  });

  app.delete('/api/projects/:id', (req, res) => {
    deleteProject(req.params.id);
    res.json({ ok: true });
  });

  app.put('/api/workflows', (req, res) => {
    const body = req.body as {
      workflows?: unknown;
      activeWorkflowId?: string | null;
      activeSubflowId?: string | null;
    };
    if (!Array.isArray(body.workflows)) return void res.status(400).json({ error: 'workflows required' });
    saveWorkflows(
      body.workflows as Parameters<typeof saveWorkflows>[0],
      body.activeWorkflowId ?? null,
      body.activeSubflowId ?? null,
    );
    res.json({ ok: true });
  });

  app.post('/api/assets', (req, res) => {
    const body = req.body as { asset?: { id?: unknown; dataUrl?: unknown } };
    if (!body.asset) return void res.status(400).json({ error: 'asset required' });
    if (typeof body.asset.id !== 'string' || !safeId(body.asset.id)) {
      res.status(400).json({ error: 'asset.id must be a safe filename' });
      return;
    }
    if (typeof body.asset.dataUrl === 'string' && !/^data:image\//.test(body.asset.dataUrl)) {
      res.status(400).json({ error: 'asset.dataUrl must be an image data URL' });
      return;
    }
    saveAssets([body.asset as Parameters<typeof saveAssets>[0][0]]);
    res.json({ ok: true });
  });

  app.delete('/api/assets/:id', (req, res) => {
    deleteAsset(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/assets/:id/file', (req, res) => {
    const asset = getAssetFile(req.params.id);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    sendImage(res, asset.absPath, asset.mime, fs.statSync(asset.absPath).mtimeMs, req.params.id);
  });

  app.get('/api/assets/:id/thumb', async (req, res) => {
    if (!safeId(req.params.id)) {
      res.status(400).json({ error: 'Unsafe asset id.' });
      return;
    }
    const asset = getAssetFile(req.params.id);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    const thumbPath = path.join(THUMBS_DIR, `${req.params.id}.jpg`);
    try {
      const srcMtime = fs.statSync(asset.absPath).mtimeMs;
      if (!fs.existsSync(thumbPath) || fs.statSync(thumbPath).mtimeMs < srcMtime) {
        await sharp(asset.absPath)
          .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 78 })
          .toFile(thumbPath);
      }
      sendImage(res, thumbPath, 'image/jpeg', fs.statSync(thumbPath).mtimeMs, req.params.id);
    } catch {
      res.status(500).json({ error: 'Thumbnail generation failed.' });
    }
  });

  app.get('/api/messages/:projectId', (req, res) => {
    if (!safeId(req.params.projectId)) return void res.status(400).json({ error: 'unsafe project id' });
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
    res.json({ messages: listMessages(req.params.projectId, limit) });
  });

  app.put('/api/messages', (req, res) => {
    const body = req.body as { projectId?: unknown; messages?: unknown };
    if (typeof body.projectId !== 'string' || !safeId(body.projectId)) {
      return void res.status(400).json({ error: 'projectId required' });
    }
    if (!Array.isArray(body.messages)) return void res.status(400).json({ error: 'messages required' });
    saveProjectMessages(body.projectId, body.messages as Parameters<typeof saveProjectMessages>[1]);
    res.json({ ok: true });
  });

  app.put('/api/settings', (req, res) => {
    const body = req.body as Record<string, string>;
    for (const [k, v] of Object.entries(body)) if (typeof v === 'string') setSetting(k, v);
    res.json({ ok: true });
  });

  app.post('/api/import', (req, res) => {
    importState(req.body as Parameters<typeof importState>[0]);
    res.json({ ok: true });
  });

  // 8. Vite Dev Middleware or Production Static Files
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3001;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Inkframe Studio listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Inkframe server:', err);
  process.exit(1);
});
