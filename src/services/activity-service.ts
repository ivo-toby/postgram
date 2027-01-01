import { ResultAsync } from 'neverthrow';
import type { Pool } from 'pg';

import {
  entityAccessParams,
  entityAccessSql,
  isUnrestricted
} from '../auth/entity-access.js';
import { requireScope } from '../auth/key-service.js';
import type { AuthContext } from '../auth/types.js';
import type { ServiceResult } from '../types/common.js';
import type { AuditEvent } from '../util/audit.js';
import { AppError, ErrorCode } from '../util/errors.js';
import { ownerSqlCondition } from './owner-filter.js';
import { scopedMemoryVisibilitySql } from './search-service.js';
import { workspaceAccessSql } from './workspace-query.js';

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
  owner?: string | undefined;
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

// These store a workspace id in `entity_id`, not an entity id.
const WORKSPACE_OPERATIONS = [
  'workspace_create',
  'workspace_link',
  'workspace_delete',
  'session_create',
  'session_end'
];

/**
 * The feed and the live stream share this query, so they always agree on what
 * a caller may see:
 * - an entity action follows the entity: key limits, session scope and owner;
 * - a workspace action follows the workspace;
 * - anything else (no entity, or a deleted workspace) has nothing to check, so
 *   a limited key sees only its own actions. Admin actions have no API key and
 *   are left out.
 * Details can name other entities, so limited keys get them only for their own
 * actions.
 */
async function queryActivity(
  pool: Pool,
  auth: AuthContext,
  filter: {
    id?: string;
    since?: Date | null;
    operation?: string | undefined;
    owner?: string | undefined;
    limit: number;
  }
): Promise<ActivityEntry[]> {
  const result = await pool.query<ActivityRow>(
    `
      SELECT
        a.id,
        a.operation,
        a.entity_id,
        e.type AS entity_type,
        k.name AS client_name,
        CASE WHEN $5::boolean OR a.api_key_id = $6 THEN a.details ELSE '{}' END AS details,
        a.timestamp
      FROM audit_log a
      LEFT JOIN entities e ON e.id = a.entity_id
      LEFT JOIN workspaces w
        ON w.id = a.entity_id AND a.operation = ANY($7::text[])
      LEFT JOIN entities feature ON feature.id = w.feature_id
      LEFT JOIN api_keys k ON k.id = a.api_key_id
      WHERE ($8::uuid IS NULL OR a.id = $8)
        AND ($9::timestamptz IS NULL OR a.timestamp > $9)
        AND ($10::text IS NULL OR a.operation = $10)
        AND CASE
          WHEN e.id IS NOT NULL THEN
            ${entityAccessSql('e', ['$1', '$2', '$3'])}
            AND ${ownerSqlCondition('e.owner', '$4')}
            AND ${scopedMemoryVisibilitySql('e.metadata', '$11')}
          WHEN w.id IS NOT NULL THEN
            ${workspaceAccessSql('w', 'feature', ['$1', '$2', '$3'])}
            AND ${ownerSqlCondition('feature.owner', '$4')}
          WHEN a.entity_id IS NULL OR a.operation = ANY($7::text[]) THEN
            a.api_key_id IS NOT NULL AND ($5::boolean OR a.api_key_id = $6)
          ELSE false
        END
      ORDER BY a.timestamp DESC
      LIMIT $12
    `,
    [
      ...entityAccessParams(auth),
      filter.owner ?? null,
      isUnrestricted(auth),
      auth.apiKeyId,
      WORKSPACE_OPERATIONS,
      filter.id ?? null,
      filter.since ?? null,
      filter.operation ?? null,
      auth.clientId,
      filter.limit
    ]
  );

  return result.rows.map(mapActivityRow);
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

      return queryActivity(pool, auth, {
        since: sinceDate,
        operation: options.operation,
        owner: options.owner,
        limit
      });
    })(),
    (error) => toAppError(error, 'Failed to list recent activity')
  );
}

/** The published event as the caller may see it, or null when it is hidden. */
export async function resolveVisibleActivityEvent(
  pool: Pool,
  auth: AuthContext,
  event: Pick<AuditEvent, 'id'>,
  options: { owner?: string | undefined } = {}
): Promise<ActivityEntry | null> {
  const [entry] = await queryActivity(pool, auth, {
    id: event.id,
    owner: options.owner,
    limit: 1
  });
  return entry ?? null;
}
