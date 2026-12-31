import type { ActivityEntry } from './types.ts';

/** The other end of a new edge; the server only reports it in the details. */
export function edgeTargetId(entry: ActivityEntry): string | null {
  const target = entry.details['targetId'];
  return entry.operation === 'edge.create' && typeof target === 'string' ? target : null;
}

export function touchedIds(entry: ActivityEntry): string[] {
  return [entry.entity_id, edgeTargetId(entry)].filter((id): id is string => id !== null);
}

export function removesEntity(entry: ActivityEntry): boolean {
  return entry.operation === 'delete';
}
