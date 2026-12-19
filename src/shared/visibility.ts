/**
 * Rows visible for a project: its own rows plus legacy rows that predate
 * project stamping (projectId null/undefined), which render in every project.
 */
export function visibleForProject<T extends { projectId?: string | null }>(
  rows: T[],
  projectId: string,
): T[] {
  return rows.filter((r) => r.projectId == null || r.projectId === projectId);
}