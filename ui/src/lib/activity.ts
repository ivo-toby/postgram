import type { ActivityEntry, Edge } from './types.ts';

/**
 * The entity an action is about. Workspace and session actions carry a
 * workspace id instead; those have no entity type.
 */
export function entityIdOf(entry: ActivityEntry): string | null {
  return entry.entity_type ? entry.entity_id : null;
}

/**
 * The other end of a changed edge. Limited keys get no details about what
 * others did, so this can be missing.
 */
export function edgeTargetId(entry: ActivityEntry): string | null {
  const target = entry.details['targetId'];
  return changesEdges(entry) && typeof target === 'string' ? target : null;
}

/** The target of the edge that was just made, for when the details are missing. */
export function newestTargetId(entry: ActivityEntry, edges: Edge[]): string | null {
  const made = edges
    .filter(edge => edge.source_id === entry.entity_id && edge.created_at <= entry.timestamp)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return made[0]?.target_id ?? null;
}

export function touchedIds(entry: ActivityEntry): string[] {
  const id = entityIdOf(entry);
  return id ? [id, edgeTargetId(entry)].filter((touched): touched is string => touched !== null) : [];
}

export function changesEdges(entry: ActivityEntry): boolean {
  return entry.operation === 'edge.create' || entry.operation === 'edge.delete';
}

export function removesEntity(entry: ActivityEntry): boolean {
  return entry.operation === 'delete';
}
