/**
 * Offline check of the bearer gate decision core: mutating methods need the
 * exact token, reads and unconfigured servers pass through. No GPU, no network.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { authorizeRequest } from './auth.ts';

const TOKEN = 'super-secret-inkframe-token';

await test('no token configured: every method passes', () => {
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.deepEqual(authorizeRequest({ method, headers: {} }, null), { ok: true }, `${method} must pass`);
  }
});

await test('reads pass without credentials when a token is set', () => {
  assert.deepEqual(authorizeRequest({ method: 'GET', headers: {} }, TOKEN), { ok: true });
  assert.deepEqual(authorizeRequest({ method: 'HEAD', headers: {} }, TOKEN), { ok: true });
});

await test('mutating methods reject missing, malformed, or wrong bearer tokens', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const headers of [
      {},
      { authorization: 'Token ' + TOKEN },
      { authorization: 'Bearer ' + TOKEN + '-extra' },
      { authorization: 'Bearer wrong-token' },
      { authorization: '' },
    ]) {
      const decision = authorizeRequest({ method, headers }, TOKEN);
      assert.equal(decision.ok, false, `${method} with ${JSON.stringify(headers)} must be rejected`);
      if (!decision.ok) assert.equal(decision.status, 401);
    }
  }
});

await test('exact bearer token admits mutating methods', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.deepEqual(
      authorizeRequest({ method, headers: { authorization: `Bearer ${TOKEN}` } }, TOKEN),
      { ok: true },
      `${method} must pass with the right token`,
    );
  }
});
