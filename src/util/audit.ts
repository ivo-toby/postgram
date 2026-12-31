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

export async function appendAuditEntry(
  pool: Pool | PoolClient,
  input: AuditEntryInput
): Promise<void> {
  const result = await pool.query<{ id: string; timestamp: Date }>(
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
    [
      input.apiKeyId ?? null,
      input.operation,
      input.entityId ?? null,
      input.details ?? {}
    ]
  );

  const row = result.rows[0];
  if (row && auditBus.listenerCount('audit') > 0) {
    const event: AuditEvent = {
      id: row.id,
      apiKeyId: input.apiKeyId ?? null,
      operation: input.operation,
      entityId: input.entityId ?? null,
      details: input.details ?? {},
      timestamp: row.timestamp.toISOString()
    };
    try {
      auditBus.emit('audit', event);
    } catch {
      // Never let an activity subscriber break a write operation.
    }
  }
}
