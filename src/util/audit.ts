import { EventEmitter } from 'node:events';

import type { Pool, PoolClient } from 'pg';

export type AuditEntryInput = {
  apiKeyId?: string | null;
  operation: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
};

export type AuditEvent = {
  id: string;
  apiKeyId: string | null;
  operation: string;
  entityId: string | null;
  details: Record<string, unknown>;
  timestamp: string;
};

const auditBus = new EventEmitter();
// Allow many concurrent SSE subscribers without Node warning noise.
auditBus.setMaxListeners(200);

export function subscribeAuditEvents(
  listener: (event: AuditEvent) => void
): () => void {
  auditBus.on('audit', listener);
  return () => {
    auditBus.off('audit', listener);
  };
}

/** Hands a committed audit entry to the live subscribers. */
export function publishAuditEvent(event: AuditEvent): void {
  try {
    auditBus.emit('audit', event);
  } catch {
    // Never let an activity subscriber break a write operation.
  }
}

/**
 * Writes an audit row without publishing it. For use inside a transaction:
 * call `publishAuditEvent` with the result once the transaction is committed.
 */
export async function insertAuditEntry(
  db: Pool | PoolClient,
  input: AuditEntryInput
): Promise<AuditEvent> {
  const entry = {
    apiKeyId: input.apiKeyId ?? null,
    operation: input.operation,
    entityId: input.entityId ?? null,
    details: input.details ?? {}
  };
  const result = await db.query<{ id: string; timestamp: Date }>(
    `
      INSERT INTO audit_log (
        api_key_id,
        operation,
        entity_id,
        details
      )
      VALUES ($1, $2, $3, $4)
      RETURNING id, timestamp
    `,
    [entry.apiKeyId, entry.operation, entry.entityId, entry.details]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error('audit insert returned no row');
  }
  return { ...entry, id: row.id, timestamp: row.timestamp.toISOString() };
}

/** Writes and publishes. Takes a pool only, so the row is already committed. */
export async function appendAuditEntry(
  pool: Pool,
  input: AuditEntryInput
): Promise<void> {
  publishAuditEvent(await insertAuditEntry(pool, input));
}
