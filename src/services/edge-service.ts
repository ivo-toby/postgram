import { ResultAsync } from 'neverthrow';
import type { Pool } from 'pg';

import {
  checkTagAccess,
  checkTypeAccess,
  checkVisibilityAccess,
  normalizeAllowedTags,
  requireScope
} from '../auth/key-service.js';
import type { AuthContext } from '../auth/types.js';
import type { ServiceResult } from '../types/common.js';
import type {
  EntityStatus,
  EntityType,
  Visibility
} from '../types/entities.js';
import { appendAuditEntry } from '../util/audit.js';
import { AppError, ErrorCode } from '../util/errors.js';
import {
  matchesOwnerFilter,
  ownerSqlCondition
} from './owner-filter.js';
import { scopedMemoryVisibilitySql } from './search-service.js';

export type Edge = {
  id: string;
  sourceId: string;
  targetId: string;
  relation: string;
  confidence: number;
  source: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

type EdgeRow = {
  id: string;
  source_id: string;
  target_id: string;
  relation: string;
  confidence: number;
  source: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
};

type EntityAccessRow = {
  id: string;
  type: EntityType;
  visibility: Visibility;
  owner: string | null;
  status: EntityStatus | null;
  tags: string[];
};

type CreateEdgeInput = {
  sourceId: string;
  targetId: string;
  relation: string;
  confidence?: number | undefined;
  source?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
};

function mapEdge(row: EdgeRow): Edge {
  return {
    id: row.id,
    sourceId: row.source_id,
    targetId: row.target_id,
    relation: row.relation,
    confidence: row.confidence,
    source: row.source,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString()
  };
}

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

function validateConfidence(confidence?: number): number {
  const resolved = confidence ?? 1.0;

  if (!Number.isFinite(resolved) || resolved < 0 || resolved > 1) {
    throw new AppError(
      ErrorCode.VALIDATION,
      'Confidence must be between 0 and 1'
    );
  }

  return resolved;
}

function validateDirection(
  direction: 'source' | 'target' | 'both' | undefined
): 'source' | 'target' | 'both' {
  const resolved = direction ?? 'both';
  if (!['source', 'target', 'both'].includes(resolved)) {
    throw new AppError(
      ErrorCode.VALIDATION,
      'Direction must be source, target, or both'
    );
  }

  return resolved;
}

function validateDepth(depth: number | undefined): number {
  const resolved = depth ?? 1;

  if (!Number.isInteger(resolved) || resolved < 1 || resolved > 3) {
    throw new AppError(
      ErrorCode.VALIDATION,
      'Depth must be an integer between 1 and 3'
    );
  }

  return resolved;
}

async function enforceEntityAccess(
  pool: Pool,
  auth: AuthContext,
  entityIds: string[],
  scope: 'read' | 'write' | 'delete',
  owner?: string
): Promise<Map<string, EntityAccessRow>> {
  requireScope(auth, scope);

  const uniqueIds = [...new Set(entityIds)];
  const rows = await pool.query<EntityAccessRow>(
    `
      SELECT id, type, visibility, owner, status, tags
      FROM entities
      WHERE id = ANY($1)
    `,
    [uniqueIds]
  );

  const entityMap = new Map(rows.rows.map((row) => [row.id, row]));

  for (const entityId of uniqueIds) {
    const entity = entityMap.get(entityId);
    if (!entity || entity.status === 'archived') {
      throw new AppError(ErrorCode.NOT_FOUND, 'Entity not found');
    }

    checkTypeAccess(auth, entity.type);
    checkVisibilityAccess(auth, entity.visibility);
    checkTagAccess(auth, entity.tags);
    if (!matchesOwnerFilter(entity.owner, owner)) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Entity not found');
    }
  }

  return entityMap;
}

export function createEdge(
  pool: Pool,
  auth: AuthContext,
  input: CreateEdgeInput
): ServiceResult<Edge> {
  return ResultAsync.fromPromise(
    (async () => {
      if (input.sourceId === input.targetId) {
        throw new AppError(
          ErrorCode.VALIDATION,
          'Self-edges are not supported'
        );
      }

      await enforceEntityAccess(
        pool,
        auth,
        [input.sourceId, input.targetId],
        'write'
      );

      const confidence = validateConfidence(input.confidence);

      const result = await pool.query<EdgeRow>(
        `
          INSERT INTO edges (source_id, target_id, relation, confidence, source, metadata)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (source_id, target_id, relation)
          DO UPDATE SET confidence = $4, metadata = $6, source = $5
          RETURNING *
        `,
        [
          input.sourceId,
          input.targetId,
          input.relation,
          confidence,
          input.source ?? 'manual',
          input.metadata ?? {}
        ]
      );

      const row = result.rows[0];
      if (!row) {
        throw new AppError(ErrorCode.INTERNAL, 'Failed to create edge');
      }

      await appendAuditEntry(pool, {
        apiKeyId: auth.apiKeyId,
        operation: 'edge.create',
        entityId: input.sourceId,
        details: { targetId: input.targetId, relation: input.relation }
      });

      return mapEdge(row);
    })(),
    (error) => toAppError(error, 'Failed to create edge')
  );
}

export function deleteEdge(
  pool: Pool,
  auth: AuthContext,
  edgeId: string
): ServiceResult<{ id: string; deleted: true }> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'delete');

      const edge = await pool.query<EdgeRow>(
        'SELECT * FROM edges WHERE id = $1',
        [edgeId]
      );
      const existing = edge.rows[0];
      if (!existing) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Edge not found');
      }

      await enforceEntityAccess(
        pool,
        auth,
        [existing.source_id, existing.target_id],
        'delete'
      );

      await pool.query('DELETE FROM edges WHERE id = $1', [edgeId]);

      await appendAuditEntry(pool, {
        apiKeyId: auth.apiKeyId,
        operation: 'edge.delete',
        details: { edgeId }
      });

      return { id: edgeId, deleted: true as const };
    })(),
    (error) => toAppError(error, 'Failed to delete edge')
  );
}

export function listEdges(
  pool: Pool,
  auth: AuthContext,
  entityId: string,
  options: {
    relation?: string | undefined;
    direction?: 'source' | 'target' | 'both' | undefined;
    owner?: string | undefined;
  } = {}
): ServiceResult<Edge[]> {
  return ResultAsync.fromPromise(
    (async () => {
      await enforceEntityAccess(pool, auth, [entityId], 'read', options.owner);

      const direction = validateDirection(options.direction);
      const conditions: string[] = [];
      const params: unknown[] = [entityId];

      if (direction === 'source') {
        conditions.push('edges.source_id = $1');
      } else if (direction === 'target') {
        conditions.push('edges.target_id = $1');
      } else {
        conditions.push('(edges.source_id = $1 OR edges.target_id = $1)');
      }

      let whereClause = conditions[0]!;
      if (options.relation) {
        params.push(options.relation);
        whereClause = `${whereClause} AND edges.relation = $${params.length}`;
      }

      const result = await pool.query<EdgeRow>(
        `
          SELECT edges.*
          FROM edges
          JOIN entities src ON src.id = edges.source_id
          JOIN entities tgt ON tgt.id = edges.target_id
          WHERE ${whereClause}
            AND src.status IS DISTINCT FROM 'archived'
            AND tgt.status IS DISTINCT FROM 'archived'
            AND ($${params.length + 1}::text[] IS NULL OR src.type = ANY($${params.length + 1}))
            AND ($${params.length + 1}::text[] IS NULL OR tgt.type = ANY($${params.length + 1}))
            AND src.visibility = ANY($${params.length + 2})
            AND tgt.visibility = ANY($${params.length + 2})
            AND ${ownerSqlCondition('src.owner', `$${params.length + 3}`)}
            AND ${ownerSqlCondition('tgt.owner', `$${params.length + 3}`)}
            AND ($${params.length + 4}::text[] IS NULL OR src.tags && $${params.length + 4})
            AND ($${params.length + 4}::text[] IS NULL OR tgt.tags && $${params.length + 4})
          ORDER BY edges.created_at DESC
        `,
        [
          ...params,
          auth.allowedTypes,
          auth.allowedVisibility,
          options.owner ?? null,
          normalizeAllowedTags(auth.allowedTags)
        ]
      );

      return result.rows.map(mapEdge);
    })(),
    (error) => toAppError(error, 'Failed to list edges')
  );
}

export type ExpandResult = {
  entities: Array<{
    id: string;
    type: string;
    content: string | null;
    metadata: Record<string, unknown>;
  }>;
  edges: Edge[];
};

export function expandGraph(
  pool: Pool,
  auth: AuthContext,
  entityId: string,
  options: {
    depth?: number | undefined;
    relationTypes?: string[] | undefined;
    owner?: string | undefined;
  } = {}
): ServiceResult<ExpandResult> {
  return ResultAsync.fromPromise(
    (async () => {
      await enforceEntityAccess(pool, auth, [entityId], 'read', options.owner);

      const depth = validateDepth(options.depth);
      const relationFilter = options.relationTypes?.length
        ? options.relationTypes
        : null;

      const nodesResult = await pool.query<{ id: string }>(
        `
          WITH RECURSIVE reachable AS (
            SELECT $1::uuid AS id, 0 AS depth

            UNION

            SELECT
              CASE WHEN e.source_id = r.id THEN tgt.id ELSE src.id END AS id,
              r.depth + 1
            FROM edges e
            JOIN reachable r ON (e.source_id = r.id OR e.target_id = r.id)
            JOIN entities src ON src.id = e.source_id
            JOIN entities tgt ON tgt.id = e.target_id
            WHERE r.depth < $2
              AND ($3::text[] IS NULL OR e.relation = ANY($3))
              AND src.status IS DISTINCT FROM 'archived'
              AND tgt.status IS DISTINCT FROM 'archived'
              AND ($4::text[] IS NULL OR src.type = ANY($4))
              AND ($4::text[] IS NULL OR tgt.type = ANY($4))
              AND src.visibility = ANY($5)
              AND tgt.visibility = ANY($5)
              AND ${ownerSqlCondition('src.owner', '$6')}
              AND ${ownerSqlCondition('tgt.owner', '$6')}
              AND ${scopedMemoryVisibilitySql('src.metadata', '$7')}
              AND ${scopedMemoryVisibilitySql('tgt.metadata', '$7')}
              AND ($8::text[] IS NULL OR src.tags && $8)
              AND ($8::text[] IS NULL OR tgt.tags && $8)
          )
          SELECT DISTINCT id FROM reachable
        `,
        [
          entityId,
          depth,
          relationFilter,
          auth.allowedTypes,
          auth.allowedVisibility,
          options.owner ?? null,
          auth.clientId,
          normalizeAllowedTags(auth.allowedTags)
        ]
      );

      const reachableIds = nodesResult.rows.map((row) => row.id);

      const edgeRows = await pool.query<EdgeRow>(
        `
          SELECT *
          FROM edges
          WHERE source_id = ANY($1)
            AND target_id = ANY($1)
            AND ($2::text[] IS NULL OR relation = ANY($2))
        `,
        [reachableIds, relationFilter]
      );

      const entityRows = await pool.query<{
        id: string;
        type: string;
        content: string | null;
        metadata: Record<string, unknown>;
      }>(
        `
          SELECT id, type, content, metadata
          FROM entities
          WHERE id = ANY($1)
            AND status IS DISTINCT FROM 'archived'
            AND ($2::text[] IS NULL OR type = ANY($2))
            AND visibility = ANY($3)
            AND ${ownerSqlCondition('owner', '$4')}
            AND ($5::text[] IS NULL OR tags && $5)
        `,
        [
          reachableIds,
          auth.allowedTypes,
          auth.allowedVisibility,
          options.owner ?? null,
          normalizeAllowedTags(auth.allowedTags)
        ]
      );

      return {
        entities: entityRows.rows,
        edges: edgeRows.rows.map(mapEdge)
      };
    })(),
    (error) => toAppError(error, 'Failed to expand graph')
  );
}

export type GraphHub = {
  id: string;
  type: EntityType;
  content: string | null;
  visibility: Visibility;
  tags: string[];
  metadata: Record<string, unknown>;
  degree: number;
  inDegree: number;
  outDegree: number;
};

export function getGraphHubs(
  pool: Pool,
  auth: AuthContext,
  options: {
    limit?: number | undefined;
    type?: EntityType | undefined;
    visibility?: Visibility | undefined;
    owner?: string | undefined;
  } = {}
): ServiceResult<GraphHub[]> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'read');

      const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
      const allowedTags = normalizeAllowedTags(auth.allowedTags);

      const result = await pool.query<{
        id: string;
        type: EntityType;
        content: string | null;
        visibility: Visibility;
        tags: string[];
        metadata: Record<string, unknown>;
        in_degree: string;
        out_degree: string;
        degree: string;
      }>(
        `
          WITH visible_entities AS (
            SELECT id, type, content, visibility, tags, metadata
            FROM entities
            WHERE status IS DISTINCT FROM 'archived'
              AND ($1::text[] IS NULL OR type = ANY($1))
              AND visibility = ANY($2)
              AND ${ownerSqlCondition('owner', '$3')}
              AND ${scopedMemoryVisibilitySql('metadata', '$4')}
              AND ($5::text[] IS NULL OR tags && $5)
          ),
          visible_edges AS (
            SELECT e.source_id, e.target_id
            FROM edges e
            JOIN visible_entities src ON src.id = e.source_id
            JOIN visible_entities tgt ON tgt.id = e.target_id
          ),
          degrees AS (
            SELECT
              ve.id,
              COUNT(CASE WHEN ed.target_id = ve.id THEN 1 END) AS in_degree,
              COUNT(CASE WHEN ed.source_id = ve.id THEN 1 END) AS out_degree
            FROM visible_entities ve
            LEFT JOIN visible_edges ed
              ON ed.source_id = ve.id OR ed.target_id = ve.id
            GROUP BY ve.id
          )
          SELECT
            ve.id,
            ve.type,
            ve.content,
            ve.visibility,
            ve.tags,
            ve.metadata,
            d.in_degree::text,
            d.out_degree::text,
            (d.in_degree + d.out_degree)::text AS degree
          FROM visible_entities ve
          JOIN degrees d ON d.id = ve.id
          WHERE ($6::text IS NULL OR ve.type = $6)
            AND ($7::text IS NULL OR ve.visibility = $7)
            AND (d.in_degree + d.out_degree) > 0
          ORDER BY (d.in_degree + d.out_degree) DESC, ve.id ASC
          LIMIT $8
        `,
        [
          auth.allowedTypes,
          auth.allowedVisibility,
          options.owner ?? null,
          auth.clientId,
          allowedTags,
          options.type ?? null,
          options.visibility ?? null,
          limit
        ]
      );

      return result.rows.map((row) => ({
        id: row.id,
        type: row.type,
        content: row.content,
        visibility: row.visibility,
        tags: row.tags,
        metadata: row.metadata,
        degree: Number(row.degree),
        inDegree: Number(row.in_degree),
        outDegree: Number(row.out_degree)
      }));
    })(),
    (error) => toAppError(error, 'Failed to compute graph hubs')
  );
}

export type ShortestPathResult = {
  found: boolean;
  distance: number | null;
  nodeIds: string[];
  entities: Array<{
    id: string;
    type: string;
    content: string | null;
    metadata: Record<string, unknown>;
  }>;
  edges: Edge[];
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function findShortestPath(
  pool: Pool,
  auth: AuthContext,
  fromId: string,
  toId: string,
  options: {
    maxDepth?: number | undefined;
    relationTypes?: string[] | undefined;
    owner?: string | undefined;
  } = {}
): ServiceResult<ShortestPathResult> {
  return ResultAsync.fromPromise(
    (async () => {
      if (!UUID_RE.test(fromId) || !UUID_RE.test(toId)) {
        throw new AppError(
          ErrorCode.VALIDATION,
          'from and to must be full UUIDs'
        );
      }

      const maxDepth = options.maxDepth ?? 6;
      if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 10) {
        throw new AppError(
          ErrorCode.VALIDATION,
          'max_depth must be an integer between 1 and 10'
        );
      }

      await enforceEntityAccess(pool, auth, [fromId, toId], 'read', options.owner);

      const allowedTags = normalizeAllowedTags(auth.allowedTags);
      const relationFilter = options.relationTypes?.length
        ? options.relationTypes
        : null;

      if (fromId === toId) {
        const entityRows = await pool.query<{
          id: string;
          type: string;
          content: string | null;
          metadata: Record<string, unknown>;
        }>('SELECT id, type, content, metadata FROM entities WHERE id = $1', [
          fromId
        ]);
        return {
          found: true,
          distance: 0,
          nodeIds: [fromId],
          entities: entityRows.rows,
          edges: []
        };
      }

      const pathResult = await pool.query<{ path: string[]; depth: number }>(
        `
          WITH RECURSIVE search(node_id, depth, path) AS (
            SELECT $1::uuid, 0, ARRAY[$1::uuid]

            UNION ALL

            SELECT
              CASE WHEN e.source_id = s.node_id THEN tgt.id ELSE src.id END AS next_id,
              s.depth + 1,
              s.path || CASE WHEN e.source_id = s.node_id THEN tgt.id ELSE src.id END
            FROM search s
            JOIN edges e ON (e.source_id = s.node_id OR e.target_id = s.node_id)
            JOIN entities src ON src.id = e.source_id
            JOIN entities tgt ON tgt.id = e.target_id
            WHERE s.depth < $3
              AND NOT (
                (CASE WHEN e.source_id = s.node_id THEN tgt.id ELSE src.id END) = ANY(s.path)
              )
              AND ($4::text[] IS NULL OR e.relation = ANY($4))
              AND src.status IS DISTINCT FROM 'archived'
              AND tgt.status IS DISTINCT FROM 'archived'
              AND ($5::text[] IS NULL OR src.type = ANY($5))
              AND ($5::text[] IS NULL OR tgt.type = ANY($5))
              AND src.visibility = ANY($6)
              AND tgt.visibility = ANY($6)
              AND ${ownerSqlCondition('src.owner', '$7')}
              AND ${ownerSqlCondition('tgt.owner', '$7')}
              AND ${scopedMemoryVisibilitySql('src.metadata', '$8')}
              AND ${scopedMemoryVisibilitySql('tgt.metadata', '$8')}
              AND ($9::text[] IS NULL OR src.tags && $9)
              AND ($9::text[] IS NULL OR tgt.tags && $9)
          )
          SELECT path, depth
          FROM search
          WHERE node_id = $2::uuid
          ORDER BY depth ASC
          LIMIT 1
        `,
        [
          fromId,
          toId,
          maxDepth,
          relationFilter,
          auth.allowedTypes,
          auth.allowedVisibility,
          options.owner ?? null,
          auth.clientId,
          allowedTags
        ]
      );

      const best = pathResult.rows[0];
      if (!best) {
        return {
          found: false,
          distance: null,
          nodeIds: [],
          entities: [],
          edges: []
        };
      }

      const nodeIds = best.path;

      const entityRows = await pool.query<{
        id: string;
        type: string;
        content: string | null;
        metadata: Record<string, unknown>;
      }>(
        'SELECT id, type, content, metadata FROM entities WHERE id = ANY($1)',
        [nodeIds]
      );
      const entityById = new Map(entityRows.rows.map((e) => [e.id, e]));
      const orderedEntities = nodeIds
        .map((id) => entityById.get(id))
        .filter((e): e is NonNullable<typeof e> => e !== undefined);

      const edgeRows = await pool.query<EdgeRow>(
        `
          SELECT *
          FROM edges
          WHERE source_id = ANY($1)
            AND target_id = ANY($1)
            AND ($2::text[] IS NULL OR relation = ANY($2))
        `,
        [nodeIds, relationFilter]
      );

      // Keep only edges connecting consecutive nodes along the shortest path
      const hopPairs = new Set<string>();
      for (let i = 0; i < nodeIds.length - 1; i++) {
        const a = nodeIds[i]!;
        const b = nodeIds[i + 1]!;
        hopPairs.add(`${a}:${b}`);
        hopPairs.add(`${b}:${a}`);
      }
      const pathEdges = edgeRows.rows
        .filter((row) => hopPairs.has(`${row.source_id}:${row.target_id}`))
        .map(mapEdge);

      return {
        found: true,
        distance: best.depth,
        nodeIds,
        entities: orderedEntities,
        edges: pathEdges
      };
    })(),
    (error) => toAppError(error, 'Failed to find shortest path')
  );
}
