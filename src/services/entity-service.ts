import { ResultAsync } from 'neverthrow';
import type { Pool } from 'pg';
import type { Logger } from 'pino';

import {
  checkEntityAccess,
  entityAccessParams,
  entityAccessSql
} from '../auth/entity-access.js';
import {
  checkTagAccess,
  checkTypeAccess,
  checkVisibilityAccess,
  requireScope
} from '../auth/key-service.js';
import type { AuthContext } from '../auth/types.js';
import type { PaginatedResult, ServiceResult } from '../types/common.js';
import type {
  Entity,
  EntityStatus,
  EntityType,
  EnrichmentStatus,
  Visibility
} from '../types/entities.js';
import { appendAuditEntry } from '../util/audit.js';
import { AppError, ErrorCode } from '../util/errors.js';
import {
  matchesOwnerFilter,
  normalizeOwner,
  ownerSqlCondition
} from './owner-filter.js';
import {
  buildSessionContextMetadata,
  type MemoryRole,
  type SessionContextInput
} from './memory-role-service.js';
import { imageFileKey } from './image-storage.js';
import type { ImageStorage } from './image-storage.js';

type EntityRow = {
  id: string;
  type: EntityType;
  content: string | null;
  visibility: Visibility;
  owner: string | null;
  status: EntityStatus | null;
  enrichment_status: EnrichmentStatus;
  version: number;
  tags: string[];
  source: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
  total_count?: string;
};

type StoreEntityInput = {
  type: EntityType;
  content?: string | null | undefined;
  visibility?: Visibility | undefined;
  owner?: string | null | undefined;
  status?: EntityStatus | null | undefined;
  tags?: string[] | undefined;
  source?: string | null | undefined;
  metadata?: Record<string, unknown> | undefined;
  skipExtraction?: boolean | undefined;
};

type UpdateEntityInput = {
  id: string;
  version: number;
  content?: string | null | undefined;
  visibility?: Visibility | undefined;
  status?: EntityStatus | null | undefined;
  tags?: string[] | undefined;
  source?: string | null | undefined;
  metadata?: Record<string, unknown> | undefined;
};

type ListEntitiesInput = {
  type?: EntityType | undefined;
  status?: EntityStatus | undefined;
  visibility?: Visibility | undefined;
  owner?: string | undefined;
  memoryRole?: MemoryRole | undefined;
  tags?: string[] | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
  includeArchived?: boolean | undefined;
};

export type BulkArchiveEntitiesInput = {
  ids: string[];
};

export type BulkArchiveEntitiesResult = {
  archived: Array<{ id: string }>;
  failed: Array<{ id: string; code: string; message: string }>;
};

export type EntityDeleteOptions = {
  imageStorage?: ImageStorage | undefined;
  logger?: Pick<Logger, 'warn'> | undefined;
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

function mapEntity(row: EntityRow): Entity {
  return {
    id: row.id,
    type: row.type,
    content: row.content,
    visibility: row.visibility,
    owner: row.owner,
    status: row.status,
    enrichmentStatus: row.enrichment_status,
    version: row.version,
    tags: row.tags,
    source: row.source,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

function hasContent(content: string | null | undefined): boolean {
  return typeof content === 'string' && content.trim().length > 0;
}

const ENTITY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchEntityRow(
  pool: Pool,
  id: string
): Promise<EntityRow | null> {
  // Postgres rejects a non-UUID with a syntax error, which would surface as INTERNAL.
  if (!ENTITY_ID_RE.test(id)) {
    throw new AppError(ErrorCode.VALIDATION, 'entity id must be a full UUID');
  }
  const result = await pool.query<EntityRow>(
    'SELECT * FROM entities WHERE id = $1 LIMIT 1',
    [id]
  );

  return result.rows[0] ?? null;
}

function assertEntityAccess(
  auth: AuthContext,
  entity: Entity,
  scope: 'read' | 'write' | 'delete'
): void {
  requireScope(auth, scope);
  checkEntityAccess(auth, entity);
}

async function archiveEntityForDelete(
  pool: Pool,
  auth: AuthContext,
  id: string,
  options: EntityDeleteOptions = {}
): Promise<void> {
  requireScope(auth, 'delete');

  const existingRow = await fetchEntityRow(pool, id);
  if (!existingRow) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Entity not found');
  }

  const existing = mapEntity(existingRow);

  assertEntityAccess(auth, existing, 'delete');

  const result = await pool.query(
    `
      UPDATE entities
      SET status = 'archived'
      WHERE id = $1
    `,
    [id]
  );

  if (result.rowCount !== 1) {
    throw new AppError(ErrorCode.NOT_FOUND, 'Entity not found');
  }

  await appendAuditEntry(pool, {
    apiKeyId: auth.apiKeyId,
    operation: 'delete',
    entityId: id,
    details: {
      type: existing.type
    }
  });

  if (existing.type === 'image' && options.imageStorage) {
    const imageMeta: unknown = existing.metadata['image'];
    const contentType =
      typeof imageMeta === 'object' && imageMeta !== null
        ? (imageMeta as { contentType?: unknown }).contentType
        : undefined;
    if (typeof contentType !== 'string') {
      return;
    }

    const key = imageFileKey(id, contentType);
    if (key === null) {
      return;
    }

    try {
      await options.imageStorage.delete(key);
    } catch (err) {
      options.logger?.warn(
        { err, entityId: id, key },
        'image file delete failed'
      );
    }
  }
}

export function storeEntity(
  pool: Pool,
  auth: AuthContext,
  input: StoreEntityInput
): ServiceResult<Entity> {
  return ResultAsync.fromPromise(
    (async () => {
      if (input.type === 'image') {
        throw new AppError(
          ErrorCode.VALIDATION,
          'image entities are created with store_image (POST /api/images), not store'
        );
      }

      requireScope(auth, 'write');
      checkTypeAccess(auth, input.type);
      checkVisibilityAccess(auth, input.visibility ?? 'shared');
      checkTagAccess(auth, input.tags ?? []);

      const result = await pool.query<EntityRow>(
        `
          INSERT INTO entities (
            type,
            content,
            visibility,
            owner,
            status,
            enrichment_status,
            extraction_status,
            tags,
            source,
            metadata
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          RETURNING *
        `,
        [
          input.type,
          input.content ?? null,
          input.visibility ?? 'shared',
          normalizeOwner(input.owner),
          input.status ?? null,
          hasContent(input.content) ? 'pending' : null,
          input.skipExtraction ? 'skipped' : null,
          input.tags ?? [],
          input.source ?? null,
          input.metadata ?? {}
        ]
      );

      const row = result.rows[0];
      if (!row) {
        throw new AppError(ErrorCode.INTERNAL, 'Failed to store entity');
      }

      const entity = mapEntity(row);
      await appendAuditEntry(pool, {
        apiKeyId: auth.apiKeyId,
        operation: 'store',
        entityId: entity.id,
        details: {
          type: entity.type
        }
      });

      return entity;
    })(),
    (error) => toAppError(error, 'Failed to store entity')
  );
}

export function storeSessionContextMemory(
  pool: Pool,
  auth: AuthContext,
  input: SessionContextInput
): ServiceResult<Entity> {
  return storeEntity(pool, auth, {
    type: 'memory',
    content: input.content,
    visibility: input.visibility,
    owner: input.owner,
    tags: ['session-context', ...(input.tags ?? [])],
    metadata: buildSessionContextMetadata({
      auth,
      input: {
        sessionId: input.sessionId,
        agentId: input.agentId,
        topic: input.topic,
        promotable: input.promotable,
        groomAfter: input.groomAfter,
        expiresAt: input.expiresAt
      }
    })
  });
}

export function recallEntity(
  pool: Pool,
  auth: AuthContext,
  id: string,
  options: {
    owner?: string | undefined;
  } = {}
): ServiceResult<Entity> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'read');

      const row = await fetchEntityRow(pool, id);
      if (!row) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Entity not found');
      }

      const entity = mapEntity(row);
      checkEntityAccess(auth, entity);
      if (!matchesOwnerFilter(entity.owner, options.owner)) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Entity not found');
      }
      return entity;
    })(),
    (error) => toAppError(error, 'Failed to recall entity')
  );
}

export function updateEntity(
  pool: Pool,
  auth: AuthContext,
  input: UpdateEntityInput
): ServiceResult<Entity> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'write');

      const existingRow = await fetchEntityRow(pool, input.id);
      if (!existingRow) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Entity not found');
      }

      const existing = mapEntity(existingRow);
      // Before the version check: a conflict returns the current entity.
      checkEntityAccess(auth, existing);

      const nextVisibility = input.visibility ?? existing.visibility;
      checkVisibilityAccess(auth, nextVisibility);
      if (input.tags !== undefined) {
        checkTagAccess(auth, input.tags);
      }

      if (existing.version !== input.version) {
        throw new AppError(ErrorCode.CONFLICT, 'Version conflict', {
          current: existing
        });
      }

      if (existing.type === 'image' && input.content !== undefined) {
        throw new AppError(
          ErrorCode.VALIDATION,
          'image entities cannot carry content'
        );
      }

      const nextContent =
        input.content === undefined ? existing.content : input.content;
      const contentChanged =
        input.content !== undefined && input.content !== existing.content;

      let nextMetadata = existing.metadata;
      if (input.metadata) {
        const clientMetadata: Record<string, unknown> = { ...input.metadata };
        if (existing.type === 'image') {
          // The server-owned metadata.image block must survive client edits.
          delete clientMetadata['image'];
        }
        nextMetadata = { ...existing.metadata, ...clientMetadata };
      }

      const client = await pool.connect();
      let updatedRow: EntityRow | undefined;

      try {
        await client.query('BEGIN');
        const result = await client.query<EntityRow>(
          `
            UPDATE entities
            SET
              content = $2,
              visibility = $3,
              status = $4,
              enrichment_status = $5,
              tags = $6,
              source = $7,
              metadata = $8,
              version = version + 1,
              enrichment_attempts = CASE WHEN $10 THEN 0 ELSE enrichment_attempts END
            WHERE id = $1
              AND version = $9
            RETURNING *
          `,
          [
            input.id,
            nextContent ?? null,
            nextVisibility,
            input.status === undefined ? existing.status : input.status,
            existing.type === 'image'
              ? existing.enrichmentStatus
              : hasContent(nextContent)
                ? contentChanged
                  ? 'pending'
                  : existing.enrichmentStatus
                : null,
            input.tags ?? existing.tags,
            input.source === undefined ? existing.source : input.source,
            nextMetadata,
            input.version,
            contentChanged
          ]
        );

        updatedRow = result.rows[0];
        if (!updatedRow) {
          await client.query('ROLLBACK');
          const currentRow = await fetchEntityRow(pool, input.id);
          const current = currentRow ? mapEntity(currentRow) : existing;
          // The other update may have moved the entity out of scope.
          checkEntityAccess(auth, current);
          throw new AppError(ErrorCode.CONFLICT, 'Version conflict', {
            current
          });
        }

        if (contentChanged) {
          await client.query('DELETE FROM chunks WHERE entity_id = $1', [
            input.id
          ]);
        }

        await client.query('COMMIT');
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback errors so the original failure is preserved.
        }
        throw error;
      } finally {
        client.release();
      }

      if (!updatedRow) {
        throw new AppError(ErrorCode.INTERNAL, 'Failed to update entity');
      }

      const updatedEntity = mapEntity(updatedRow);
      await appendAuditEntry(pool, {
        apiKeyId: auth.apiKeyId,
        operation: 'update',
        entityId: updatedEntity.id,
        details: {
          type: updatedEntity.type
        }
      });

      return updatedEntity;
    })(),
    (error) => toAppError(error, 'Failed to update entity')
  );
}

export function softDeleteEntity(
  pool: Pool,
  auth: AuthContext,
  id: string,
  options: EntityDeleteOptions = {}
): ServiceResult<{ id: string; deleted: true }> {
  return ResultAsync.fromPromise(
    (async () => {
      await archiveEntityForDelete(pool, auth, id, options);

      return {
        id,
        deleted: true as const
      };
    })(),
    (error) => toAppError(error, 'Failed to delete entity')
  );
}

export function bulkArchiveEntities(
  pool: Pool,
  auth: AuthContext,
  input: BulkArchiveEntitiesInput,
  options: EntityDeleteOptions = {}
): ServiceResult<BulkArchiveEntitiesResult> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'delete');

      const archived: BulkArchiveEntitiesResult['archived'] = [];
      const failed: BulkArchiveEntitiesResult['failed'] = [];
      const seen = new Set<string>();

      for (const id of input.ids) {
        if (seen.has(id)) {
          continue;
        }
        seen.add(id);

        try {
          await archiveEntityForDelete(pool, auth, id, options);
          archived.push({ id });
        } catch (error) {
          const appError = toAppError(error, 'Failed to archive entity');
          failed.push({
            id,
            code: appError.code,
            message: appError.message
          });
        }
      }

      return {
        archived,
        failed
      };
    })(),
    (error) => toAppError(error, 'Failed to bulk archive entities')
  );
}

export function listEntities(
  pool: Pool,
  auth: AuthContext,
  input: ListEntitiesInput = {}
): ServiceResult<PaginatedResult<Entity>> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'read');

      const limit = input.limit ?? 50;
      const offset = input.offset ?? 0;

      const result = await pool.query<EntityRow>(
        `
          SELECT
            *,
            COUNT(*) OVER()::text AS total_count
          FROM entities
          WHERE ($1::text IS NULL OR type = $1)
            AND ($2::text IS NULL OR status = $2)
            AND ($3::boolean = true OR status IS DISTINCT FROM 'archived')
            AND ($4::text IS NULL OR visibility = $4)
            AND ${ownerSqlCondition('owner', '$5')}
            AND ($6::text[] IS NULL OR tags @> $6)
            AND ${entityAccessSql('', ['$10', '$11', '$12'])}
            AND (
              $9::text IS NULL
              OR (
                type = 'memory'
                AND COALESCE(metadata->>'memory_role', 'durable_memory') = $9
              )
            )
          ORDER BY created_at DESC
          LIMIT $7
          OFFSET $8
        `,
        [
          input.type ?? null,
          input.status ?? null,
          (input.includeArchived ?? false) || input.status === 'archived',
          input.visibility ?? null,
          input.owner ?? null,
          input.tags?.length ? input.tags : null,
          limit,
          offset,
          input.memoryRole ?? null,
          ...entityAccessParams(auth)
        ]
      );

      const items = result.rows.map(mapEntity);
      const total = result.rows[0]?.total_count
        ? Number(result.rows[0].total_count)
        : 0;

      return {
        items,
        total,
        limit,
        offset
      };
    })(),
    (error) => toAppError(error, 'Failed to list entities')
  );
}
