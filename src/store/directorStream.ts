import type { DirectorTurnEvent } from '../shared/types.ts';
import { authHeaders } from './apiAuth.ts';

/**
 * POST one Art Director turn and pump its SSE frames until the stream ends.
 * Throws on a non-OK response (server error message extracted when possible)
 * or when fetch itself fails/aborts; frame payloads are handed to onEvent as
 * they arrive so callers keep their own state handling.
 */
export async function streamDirectorTurn(
  body: unknown,
  signal: AbortSignal,
  onEvent: (ev: DirectorTurnEvent) => void,
): Promise<{ done: boolean; errored: boolean }> {
  const res = await fetch('/api/director/chat', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json', Accept: 'text/event-stream' }),
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    let message = `Director request failed (${res.status}).`;
    try {
      message = (JSON.parse(text).error as string) || message;
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  let done = false;
  let errored = false;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done: streamDone, value } = await reader.read();
    if (streamDone) break;
    buf += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buf.indexOf('\n\n')) !== -1) {
      const chunk = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const ev = JSON.parse(line.slice(6)) as DirectorTurnEvent;
        if (ev.type === 'done') done = true;
        else if (ev.type === 'error') errored = true;
        onEvent(ev);
      }
    }
  }
  return { done, errored };
}
