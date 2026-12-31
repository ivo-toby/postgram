import { ResultAsync } from 'neverthrow';
import type { Pool } from 'pg';

import {
  normalizeAllowedTags,
  requireScope
} from '../auth/key-service.js';
import type { AuthContext } from '../auth/types.js';
import type { ServiceResult } from '../types/common.js';
import type { AuditEvent } from '../util/audit.js';
import { AppError, ErrorCode } from '../util/errors.js';

export type ActivityEntry = {
  id: string;
  operation: string;
  entityId: string | null;
  entityType: string | null;
  clientName: string | null;
  details: Record<string, unknown>;
  timestamp: string;
};

type ActivityRow = {
  id: string;
  operation: string;
  entity_id: string | null;
  entity_type: string | null;
  client_name: string | null;
  details: Record<string, unknown>;
  timestamp: Date;
};

type ListActivityOptions = {
  limit?: number | undefined;
  since?: string | undefined;
  operation?: string | undefined;
};

function toAppError(error: unknown, fallbackMessage: string): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof Error) {
    return new AppError(ErrorCode.INTERNAL, fallbackMessage, {
      cause: error.message
    });
  }
  return new AppError(ErrorCode.INTERNAL, fallbackMessage);
}

function mapActivityRow(row: ActivityRow): ActivityEntry {
  return {
    id: row.id,
    operation: row.operation,
    entityId: row.entity_id,
    entityType: row.entity_type,
    clientName: row.client_name,
    details: row.details,
    timestamp: row.timestamp.toISOString()
  };
}

export function listRecentActivity(
  pool: Pool,
  auth: AuthContext,
  options: ListActivityOptions = {}
): ServiceResult<ActivityEntry[]> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'read');

      const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
      let sinceDate: Date | null = null;
      if (options.since) {
        const parsed = new Date(options.since);
        if (Number.isNaN(parsed.getTime())) {
          throw new AppError(
            ErrorCode.VALIDATION,
            'since must be a valid ISO-8601 timestamp'
          );
        }
        sinceDate = parsed;
      }

      const allowedTags = normalizeAllowedTags(auth.allowedTags);

      const result = await pool.query<ActivityRow>(
        `
          SELECT
            a.id,
            a.operation,
            a.entity_id,
            e.type AS entity_type,
            k.name AS client_name,
            a.details,
            a.timestamp
          FROM audit_log a
          LEFT JOIN entities e ON e.id = a.entity_id
          LEFT JOIN api_keys k ON k.id = a.api_key_id
          WHERE ($1::timestamptz IS NULL OR a.timestamp > $1)
            AND ($2::text IS NULL OR a.operation = $2)
            AND (
              a.entity_id IS NULL
              OR (
                e.id IS NOT NULL
                AND ($3::text[] IS NULL OR e.type = ANY($3))
                AND e.visibility = ANY($4)
                AND ($5::text[] IS NULL OR e.tags && $5)
              )
            )
          ORDER BY a.timestamp DESC
          LIMIT $6
        `,
        [
          sinceDate,
          options.operation ?? null,
          auth.allowedTypes,
          auth.allowedVisibility,
          allowedTags,
          limit
        ]
      );

      return result.rows.map(mapActivityRow);
    })(),
    (error) => toAppError(error, 'Failed to list recent activity')
  );
}

/**
 * Resolves a live in-process AuditEvent against the caller's AuthContext.
 * Returns null if the event references an entity outside the caller's scope.
 */
export async function resolveVisibleActivityEvent(
  pool: Pool,
  auth: AuthContext,
  event: AuditEvent
): Promise<ActivityEntry | null> {
  const allowedTags = normalizeAllowedTags(auth.allowedTags);

  let entityType: string | null = null;
  if (event.entityId) {
    const entityResult = await pool.query<{ type: string }>(
      `
        SELECT type
        FROM entities
        WHERE id = $1
          AND ($2::text[] IS NULL OR type = ANY($2))
          AND visibility = ANY($3)
          AND ($4::text[] IS NULL OR tags && $4)
        LIMIT 1
      `,
      [event.entityId, auth.allowedTypes, auth.allowedVisibility, allowedTags]
    );
    const row = entityResult.rows[0];
    if (!row) {
      return null;
    }
    entityType = row.type;
  }

  let clientName: string | null = null;
  if (event.apiKeyId) {
    const keyResult = await pool.query<{ name: string }>(
      'SELECT name FROM api_keys WHERE id = $1 LIMIT 1',
      [event.apiKeyId]
    );
    clientName = keyResult.rows[0]?.name ?? null;
  }

  return {
    id: event.id,
    operation: event.operation,
    entityId: event.entityId,
    entityType,
    clientName,
    details: event.details,
    timestamp: event.timestamp
  };
}
