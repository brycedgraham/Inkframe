import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_LIMIT, pushPast, redoStep, undoStep } from './history.ts';

const seq = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));

describe('pushPast', () => {
  test('caps the stack at the limit, dropping the oldest snapshots', () => {
    let past: { id: string }[] = [];
    const states = seq(HISTORY_LIMIT + 7);
    for (const s of states) past = pushPast(past, s);
    assert.equal(past.length, HISTORY_LIMIT);
    assert.equal(past[0].id, '7');
    assert.equal(past[past.length - 1].id, String(HISTORY_LIMIT + 6));
  });

  test('identical snapshots are no-ops and reuse the same array', () => {
    const pages = [{ id: 'a' }];
    const past = pushPast([], pages);
    assert.equal(pushPast(past, pages), past, 'same-top push must not grow or copy');
    assert.equal(past.length, 1);
  });

  test('distinct snapshots with equal content still stack', () => {
    let past: { id: string }[][] = [];
    past = pushPast(past, [{ id: 'a' }]);
    past = pushPast(past, [{ id: 'a' }]);
    assert.equal(past.length, 2);
  });
});

describe('undoStep / redoStep', () => {
  test('walking back replays snapshots in reverse and enables redo', () => {
    const s1 = [{ n: 1 }];
    const s2 = [{ n: 2 }];
    let past = pushPast([], s1);
    past = pushPast(past, s2);
    const current = [{ n: 3 }];

    const first = undoStep(past, [], current);
    assert.ok(first);
    assert.deepEqual(first.state, s2);
    assert.equal(first.future.length, 1);

    const second = undoStep(first.past, first.future, first.state);
    assert.ok(second);
    assert.deepEqual(second.state, s1);

    assert.equal(undoStep(second.past, second.future, second.state), null);
  });

  test('redo returns the undone states and then runs out', () => {
    const s1 = [{ n: 1 }];
    const current = [{ n: 2 }];
    const back = undoStep(pushPast([], s1), [], current);
    assert.ok(back);
    const fwd = redoStep(back.past, back.future, back.state);
    assert.ok(fwd);
    assert.deepEqual(fwd.state, current);
    assert.equal(redoStep(fwd.past, fwd.future, fwd.state), null);
  });

  test('undo on an empty stack is null', () => {
    assert.equal(undoStep([], [{ n: 1 }], [{ n: 2 }]), null);
  });
});
