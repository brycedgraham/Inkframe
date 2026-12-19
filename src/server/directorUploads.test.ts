/**
 * Offline verification of creator image uploads reaching the Art Director:
 * attachment IDs and uploaded files survive persistence, both director loops
 * inject attachments as multimodal parts into model history, and the attached
 * bytes reach SwarmUI as ordered edit references. Mocks the OpenAI/Gemini HTTP
 * layers and the SwarmUI backend — no GPU, no live server.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { GenerationParams } from '../shared/types.ts';

// studioStore derives DATA_DIR from process.cwd() at import time; these dynamic
// imports are load-boundary tests: static import would bake the repo's real ./data.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'inkframe-uploads-test-')));
process.env.SWARMUI_BASE_URL = 'http://127.0.0.1:8888';
delete process.env.SWARMUI_API_KEY;
delete process.env.SWARMUI_EDIT_MODEL;
process.env.OPENAI_API_KEY = 'test-openai-key';
process.env.OPENAI_BASE_URL = 'http://127.0.0.1:8899/v1';
process.env.OPENAI_MODEL = 'gpt-test-mini';
process.env.GEMINI_API_KEY = 'test-gemini-key';

const store = await import('./studioStore.ts');
const { runDirectorTurn } = await import('./directorAgent.ts');

// ---- mocked HTTP layers ---------------------------------------------------------

const OK_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const EDIT_MODELS = [
  { name: 'Qwen/Qwen-Image-Edit-2511.safetensors', title: 'Qwen Image Edit 2511', architecture: 'Qwen-Image' },
];

let swarmCalls: Array<{ route: string; body: Record<string, unknown> }> = [];
let chatBodies: Array<Record<string, unknown>> = [];
let geminiBodies: Array<Record<string, unknown>> = [];
let openaiReplyQueue: Array<Record<string, unknown>> = [];
let geminiPartsQueue: Array<Array<Record<string, unknown>>> = [];

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    // The Gemini SDK's HttpResponse wrapper reads headers.entries() on every response.
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

globalThis.fetch = (async (url: string | URL | RequestInfo, init?: RequestInit) => {
  const u = String(url);
  const host = new URL(u).host;
  const rawBody = init?.body ? String(init.body) : '{}';
  if (host === '127.0.0.1:8899') {
    // Snapshot at call time: directorAgent reuses and mutates the same chat array.
    chatBodies.push(JSON.parse(rawBody));
    return jsonResponse(
      openaiReplyQueue.shift() ?? { choices: [{ message: { role: 'assistant', content: 'Nothing more.' } }] },
    );
  }
  if (host === 'generativelanguage.googleapis.com') {
    geminiBodies.push(JSON.parse(rawBody));
    const parts = geminiPartsQueue.shift() ?? [{ text: 'Nothing more.' }];
    return jsonResponse({
      candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }],
      modelVersion: 'gemini-4-hydrogen',
      responseId: 'mock-turn',
    });
  }
  const route = new URL(u).pathname.replace(/^\/API\//, '');
  const body = JSON.parse(rawBody) as Record<string, unknown>;
  swarmCalls.push({ route, body });
  switch (route) {
    case 'GetNewSession':
      return jsonResponse({ session_id: 'mock-session', version: 'mock' });
    case 'ListT2IParams':
      return jsonResponse({
        list: ['sampler', 'scheduler', 'steps', 'cfgscale', 'smartimagepromptresizing'].map((id) => ({ id })),
      });
    case 'ListModels':
      return jsonResponse({ files: body.subtype === 'LoRA' ? [] : EDIT_MODELS });
    case 'GenerateText2Image':
      return jsonResponse({ images: [`data:image/png;base64,${OK_PNG_B64}`] });
    default:
      throw new Error(`unexpected fetch to ${u}`);
  }
}) as typeof fetch;

// ---- helpers ---------------------------------------------------------------------

function baseParams(overrides: Partial<GenerationParams>): GenerationParams {
  return {
    prompt: 'seed',
    negativePrompt: '',
    model: 'Qwen/Qwen-Image-Edit-2511.safetensors',
    loras: [],
    cfgScale: 1.0,
    steps: 20,
    sampler: 'euler',
    scheduler: 'simple',
    seed: -1,
    ...overrides,
  };
}

/** Persist an upload exactly as POST /api/assets does: data-URL asset row + file on disk. */
async function seedUpload(id: string): Promise<string> {
  const buf = await sharp({
    create: { width: 300, height: 200, channels: 3, background: { r: 90, g: 140, b: 200 } },
  })
    .png()
    .toBuffer();
  store.saveAssets([
    {
      id,
      title: `upload ${id}`,
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      prompt: 'creator upload',
      params: baseParams({ width: 300, height: 200 }),
      provider: 'starter',
      favorite: false,
      tags: [],
      createdAt: new Date().toISOString(),
    },
  ]);
  const file = store.getAssetFile(id);
  assert.ok(file, `upload ${id} must resolve via getAssetFile`);
  return `data:image/png;base64,${fs.readFileSync(file.absPath).toString('base64')}`;
}

function lastGenCall(): { route: string; body: Record<string, unknown> } {
  const call = [...swarmCalls].reverse().find((c) => c.route === 'GenerateText2Image');
  assert.ok(call, 'expected a GenerateText2Image call');
  return call;
}

const MARKER_RE = /\[Creator-uploaded image\(s\) attached: ([a-z0-9-]+)\./;

test.beforeEach(() => {
  swarmCalls = [];
  chatBodies = [];
  geminiBodies = [];
  openaiReplyQueue = [];
  geminiPartsQueue = [];
});

// ---- persistence -------------------------------------------------------------------

await test('uploaded asset files and per-message attachment IDs survive a save/getState round-trip', () => {
  store.saveProject({
    id: 'project-1',
    title: 'Uploads',
    subtitle: '',
    format: 'comic',
    defaultStylePrompt: '',
    systemPrompt: 'sp',
    pages: [],
    updatedAt: new Date().toISOString(),
  });
  store.saveProjectMessages('project-1', [
    {
      id: 'msg-1',
      role: 'user',
      content: 'make it night',
      attachmentAssetIds: ['upload-roundtrip'],
      timestamp: new Date().toISOString(),
    },
    {
      id: 'msg-2',
      role: 'assistant',
      content: 'On it.',
      createdAssetIds: ['gen-1'],
      providerUsed: 'OpenAI (gpt-test-mini)',
      timestamp: new Date().toISOString(),
    },
  ]);

  const state = store.getState();
  assert.ok(!('messages' in state), 'getState payload must stay message-free');
  const messages = store.listMessages('project-1', 100);
  assert.deepEqual(messages.map((m) => m.id), ['msg-1', 'msg-2']);
  assert.deepEqual(messages[0].attachmentAssetIds, ['upload-roundtrip']);
  assert.equal(messages[1].attachmentAssetIds, undefined);
  assert.deepEqual(messages[1].createdAssetIds, ['gen-1']);
  assert.equal(messages[1].providerUsed, 'OpenAI (gpt-test-mini)');

  store.saveAssets([
    {
      id: 'upload-roundtrip',
      title: 'round trip upload',
      dataUrl: `data:image/png;base64,${OK_PNG_B64}`,
      prompt: 'creator upload',
      params: baseParams({ width: 8, height: 8 }),
      provider: 'starter',
      favorite: false,
      tags: [],
      createdAt: new Date().toISOString(),
    },
  ]);
  const file = store.getAssetFile('upload-roundtrip');
  assert.ok(file, 'uploaded asset file must exist after saveAssets');
  assert.equal(file.mime, 'image/png');
  assert.equal(fs.readFileSync(file.absPath).toString('base64'), OK_PNG_B64);
});

await test('saveAssets rejects a non-image data URL instead of writing it into the library', () => {
  assert.throws(
    () =>
      store.saveAssets([
        {
          id: 'upload-bad',
          title: 'mislabeled pdf',
          dataUrl: 'data:text/plain;base64,SGk=',
          prompt: '',
          params: baseParams({}),
          provider: 'starter',
          favorite: false,
          tags: [],
          createdAt: new Date().toISOString(),
        },
      ]),
    /must be an image/,
  );
  assert.equal(store.getAssetFile('upload-bad'), null);
});

// ---- OpenAI director loop ------------------------------------------------------------

await test('OpenAI loop attaches creator images as multimodal parts and edits them via swarm_edit_image', async () => {
  const uri = await seedUpload('upload-oai');
  openaiReplyQueue = [
    {
      choices: [
        {
          message: {
            role: 'assistant',
            content: 'Editing now.',
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: {
                  name: 'swarm_edit_image',
                  arguments: JSON.stringify({
                    prompt: 'turn the daylight into night; keep the subject and composition',
                    reference_asset_ids: ['upload-oai'],
                  }),
                },
              },
            ],
          },
        },
      ],
    },
    { choices: [{ message: { role: 'assistant', content: 'Night version done.' } }] },
  ];

  const result = await runDirectorTurn({
    messages: [{ role: 'user', content: 'make it night', attachmentAssetIds: ['upload-oai'] }],
    preferredLlm: 'openai',
  });

  assert.equal(result.reply, 'Night version done.');
  assert.match(result.providerUsed, /^OpenAI/);
  assert.equal(result.toolCalls[0]?.name, 'swarm_edit_image');
  assert.equal(result.toolCalls[0]?.status, 'ok');

  type ContentPart = { type?: string; text?: string; image_url?: { url?: string } };
  const firstUserTurn = (chatBodies[0].messages as Array<{ role: string; content: unknown }>).find(
    (m) => m.role === 'user' && Array.isArray(m.content),
  );
  assert.ok(firstUserTurn, 'first call must carry the attachment as a multimodal user turn');
  const parts = firstUserTurn.content as ContentPart[];
  const textPart = parts.find((p) => p.type === 'text')?.text ?? '';
  assert.ok(textPart.startsWith('make it night'));
  assert.match(textPart, MARKER_RE);
  assert.equal(MARKER_RE.exec(textPart)![1], 'upload-oai');
  const imagePart = parts.find((p) => p.type === 'image_url');
  assert.ok(imagePart?.image_url?.url?.startsWith('data:image/jpeg;base64,'), 'attachment re-encoded for vision');

  // Second call: the tool result and the edited artwork's vision pass are in history.
  const followUp = chatBodies[1].messages as Array<{ role: string }>;
  assert.ok(followUp.some((m) => m.role === 'tool'), 'tool result must be fed back');

  // The uploaded bytes reached SwarmUI as the primary edit reference.
  assert.deepEqual(lastGenCall().body.promptimages, [uri]);
});

// ---- Gemini director loop ------------------------------------------------------------

await test('Gemini loop attaches creator images as inlineData and edits them via swarm_edit_image', async () => {
  const uri = await seedUpload('upload-gem');
  geminiPartsQueue = [
    [
      {
        functionCall: {
          id: 'fc-1',
          name: 'swarm_edit_image',
          args: {
            prompt: 'turn the daylight into night; keep the subject and composition',
            reference_asset_ids: ['upload-gem'],
          },
        },
      },
    ],
    [{ text: 'Night pass complete.' }],
  ];

  const result = await runDirectorTurn({
    messages: [{ role: 'user', content: 'night please', attachmentAssetIds: ['upload-gem'] }],
    preferredLlm: 'gemini',
  });

  assert.equal(result.reply, 'Night pass complete.');
  assert.match(result.providerUsed, /Gemini/);
  assert.equal(result.toolCalls[0]?.status, 'ok');

  type GeminiPart = { text?: string; inlineData?: { mimeType?: string; data?: string } };
  const contents = geminiBodies[0].contents as Array<{ role: string; parts: GeminiPart[] }>;
  const attachTurn = contents.find((c) => c.role === 'user' && c.parts.some((p) => p.inlineData));
  assert.ok(attachTurn, 'first request must carry the attachment as an inlineData part');
  const textPart = attachTurn.parts.find((p) => p.text)?.text ?? '';
  assert.ok(textPart.startsWith('night please'));
  assert.match(textPart, MARKER_RE);
  assert.equal(MARKER_RE.exec(textPart)![1], 'upload-gem');
  assert.equal(attachTurn.parts.find((p) => p.inlineData)!.inlineData!.mimeType, 'image/jpeg');

  // Second request: the function response is in contents.
  const followUp = geminiBodies[1].contents as Array<{ role: string; parts: Array<{ functionResponse?: unknown }> }>;
  assert.ok(
    followUp.some((c) => c.parts.some((p) => p.functionResponse)),
    'function response must be fed back',
  );

  assert.deepEqual(lastGenCall().body.promptimages, [uri]);
});
