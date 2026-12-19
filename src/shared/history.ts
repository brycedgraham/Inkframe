/** Bounded undo/redo history helpers. Pure so they are testable without React. */

export const HISTORY_LIMIT = 50;

/**
 * Push `current` onto the past stack (capped at `limit`, oldest dropped first).
 * Returns the previous array unchanged when the snapshot is identical to the
 * top of the stack, which marks no-op edits.
 */
export function pushPast<T>(past: readonly T[], current: T, limit = HISTORY_LIMIT): T[] {
  if (past.length > 0 && past[past.length - 1] === current) return past as T[];
  const next = past.length >= limit ? past.slice(past.length - limit + 1) : [...past];
  next.push(current);
  return next;
}

export interface HistoryStep<T> {
  past: T[];
  future: T[];
  state: T;
}

/** Step one back. Returns null when there is nothing to undo. */
export function undoStep<T>(
  past: readonly T[],
  future: readonly T[],
  current: T,
): HistoryStep<T> | null {
  if (past.length === 0) return null;
  return {
    past: past.slice(0, -1),
    future: [...future, current],
    state: past[past.length - 1],
  };
}

/** Step one forward. Returns null when there is nothing to redo. */
export function redoStep<T>(
  past: readonly T[],
  future: readonly T[],
  current: T,
): HistoryStep<T> | null {
  if (future.length === 0) return null;
  return {
    past: [...past, current],
    future: future.slice(0, -1),
    state: future[future.length - 1],
  };
}
