import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleForProject } from './visibility.ts';

test('legacy rows without a project stamp stay visible everywhere', () => {
  const rows = [{ id: 'a', projectId: null }, { id: 'b' }];
  assert.deepEqual(
    visibleForProject(rows, 'p1').map((r) => r.id),
    ['a', 'b'],
  );
});

test('stamped rows show only in their own project', () => {
  const rows = [{ id: 'a', projectId: 'p1' }, { id: 'b', projectId: 'p2' }];
  assert.deepEqual(
    visibleForProject(rows, 'p2').map((r) => r.id),
    ['b'],
  );
});