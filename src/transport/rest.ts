import type { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { Pool } from 'pg';
import type { Logger } from 'pino';

import type { AuthContext } from '../auth/types.js';
import { validateBearerToken } from '../auth/bearer.js';
import { checkTypeAccess, requireScope } from '../auth/key-service.js';
import {
  listRecentActivity,
  resolveVisibleActivityEvent
} from '../services/activity-service.js';
import type { EmbeddingService } from '../services/embedding-service.js';
import {
  createEdge,
  deleteEdge,
  listEdges,
  expandGraph,
  getGraphHubs,
  findShortestPath
} from '../services/edge-service.js';
import { subscribeAuditEvents } from '../util/audit.js';
import { getEntityEmbeddings } from '../services/embedding-query-service.js';
import {
  bulkArchiveEntities,
  listEntities,
  recallEntity,
  softDeleteEntity,
  storeEntity,
  storeSessionContextMemory,
  updateEntity
} from '../services/entity-service.js';
import {
  groomSessionContext,
  previewSessionContextGrooming
} from '../services/memory-grooming-service.js';
import { getQueueStatus } from '../services/queue-service.js';
import { searchEntities } from '../services/search-service.js';
import {
  syncManifest,
  getSyncStatus,
  diffSyncManifest,
  uploadSyncFiles,
  finalizeSyncManifest
} from '../services/sync-service.js';
import {
  completeTask,
  createTask,
  listTasks,
  TASK_KIND_FILTERS,
  updateTask
} from '../services/task-service.js';
import type { TaskKindFilter } from '../services/task-service.js';
import type { Entity, EntityStatus, EntityType, Visibility } from '../types/entities.js';
import { AppError, ErrorCode } from '../util/errors.js';

const entityTypeSchema = z.enum([
  'memory',
  'person',
  'project',
  'task',
  'interaction',
  'document'
]);

const visibilitySchema = z.enum(['personal', 'work', 'shared']);
const ownerSchema = z.string().trim().min(1);
const memoryRoleSchema = z.enum(['durable_memory', 'session_context']);

const taskKindSchema = z.enum(TASK_KIND_FILTERS);

const statusSchema = z.enum([
  'active',
  'done',
  'archived',
  'inbox',
  'next',
  'waiting',
  'scheduled',
  'someday'
]);

const storeEntitySchema = z.object({
  type: entityTypeSchema,
  content: z.string().optional(),
  visibility: visibilitySchema.optional(),
  owner: ownerSchema.optional(),
  status: statusSchema.optional(),
  tags: z.array(z.string()).optional(),
  source: z.string().optional(),
  metadata: z.record(z.unknown()).optional(),
  skip_extraction: z.boolean().optional()
});

const storeSessionContextSchema = z.object({
  content: z.string().min(1),
  visibility: visibilitySchema.optional(),
  owner: ownerSchema.optional(),
  session_id: z.string().optional(),
  agent_id: z.string().optional(),
  topic: z.string().optional(),
  tags: z.array(z.string()).optional(),
  promotable: z.boolean().optional(),
  groom_after: z.string().optional(),
  expires_at: z.string().optional()
});

const selfGroomSessionContextSchema = z
  .object({
    dry_run: z.boolean().optional(),
    confirmed: z.boolean().optional(),
    older_than_ms: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().optional(),
    topic: z.string().optional(),
    session_id: z.string().optional(),
    tags: z.array(z.string()).optional()
  })
  .strict();

const updateEntitySchema = z.object({
  version: z.number().int().positive(),
  content: z.string().nullable().optional(),
  visibility: visibilitySchema.optional(),
  status: statusSchema.nullable().optional(),
  tags: z.array(z.string()).optional(),
  source: z.string().nullable().optional(),
  metadata: z.record(z.unknown()).optional()
});

const searchEntitiesSchema = z.object({
  query: z.string().min(1),
  type: entityTypeSchema.optional(),
  tags: z.array(z.string()).optional(),
  visibility: visibilitySchema.optional(),
  owner: ownerSchema.optional(),
  limit: z.number().int().positive().max(50).optional(),
  threshold: z.number().min(0).max(1).optional(),
  recency_weight: z.number().min(0).optional(),
  expand_graph: z.boolean().optional(),
  include_archived: z.boolean().optional(),
  memory_role: memoryRoleSchema.optional(),
  include_content: z.boolean().optional()
});

const taskCreateSchema = z.object({
  content: z.string().min(1),
  context: z.string().optional(),
  status: statusSchema.optional(),
  due_date: z.string().optional(),
  tags: z.array(z.string()).optional(),
  visibility: visibilitySchema.optional(),
  metadata: z.record(z.unknown()).optional()
});

const taskUpdateSchema = z.object({
  version: z.number().int().positive(),
  content: z.string().min(1).optional(),
  context: z.string().optional(),
  status: statusSchema.nullable().optional(),
  due_date: z.string().optional(),
  tags: z.array(z.string()).optional(),
  visibility: visibilitySchema.optional(),
  metadata: z.record(z.unknown()).optional()
});

const taskCompleteSchema = z.object({
  version: z.number().int().positive()
});

const createEdgeSchema = z.object({
  source_id: z.string().min(1),
  target_id: z.string().min(1),
  relation: z.string().min(1),
  confidence: z.number().min(0).max(1).optional(),
  metadata: z.record(z.unknown()).optional()
});

const MAX_EMBEDDING_IDS = 500;
const MAX_BULK_ARCHIVE_IDS = 500;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const embeddingsRequestSchema = z.object({
  ids: z
    .array(z.string().regex(UUID_REGEX, 'Invalid entity ID'))
    .min(1, 'ids must contain at least one entity ID')
    .max(MAX_EMBEDDING_IDS, `ids must contain at most ${MAX_EMBEDDING_IDS} entries`),
  owner: ownerSchema.optional()
});

const bulkArchiveEntitiesSchema = z.object({
  ids: z
    .array(z.string().regex(UUID_REGEX, 'Invalid entity ID'))
    .min(1, 'ids must contain at least one entity ID')
    .max(
      MAX_BULK_ARCHIVE_IDS,
      `ids must contain at most ${MAX_BULK_ARCHIVE_IDS} entries`
    )
});

const syncManifestSchema = z.object({
  repo: z.string().min(1),
  files: z.array(
    z.object({
      path: z.string().min(1),
      sha: z.string().min(1),
      content: z.string()
    })
  )
});

const syncDiffSchema = z.object({
  repo: z.string().min(1),
  files: z.array(
    z.object({
      path: z.string().min(1),
      sha: z.string().min(1)
    })
  )
});

const syncUploadSchema = z.object({
  repo: z.string().min(1),
  files: z
    .array(
      z.object({
        path: z.string().min(1),
        sha: z.string().min(1),
        content: z.string()
      })
    )
    .min(1)
});

const syncFinalizeSchema = z.object({
  repo: z.string().min(1),
  files: z.array(
    z.object({
      path: z.string().min(1),
      sha: z.string().min(1)
    })
  )
});

function toValidationError(message: string): AppError {
  return new AppError(ErrorCode.VALIDATION, message);
}

function parseJsonBody<T>(schema: z.ZodSchema<T>, value: unknown): T {
  const parsed = schema.safeParse(value);

  if (!parsed.success) {
    throw toValidationError(parsed.error.issues[0]?.message ?? 'Invalid request');
  }

  return parsed.data;
}

function parseQueryNumber(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw toValidationError('Query parameter must be a non-negative integer');
  }

  return parsed;
}

export function toStoredEntity(entity: Entity) {
  return {
    id: entity.id,
    type: entity.type,
    content: entity.content,
    visibility: entity.visibility,
    owner: entity.owner,
    status: entity.status,
    enrichment_status: entity.enrichmentStatus,
    version: entity.version,
    tags: entity.tags,
    source: entity.source,
    metadata: entity.metadata,
    created_at: entity.createdAt,
    updated_at: entity.updatedAt
  };
}

function toSearchStoredEntity(entity: Entity, includeContent: boolean) {
  const storedEntity = toStoredEntity(entity);
  if (includeContent) {
    return storedEntity;
  }

  return {
    id: storedEntity.id,
    type: storedEntity.type,
    visibility: storedEntity.visibility,
    owner: storedEntity.owner,
    status: storedEntity.status,
    enrichment_status: storedEntity.enrichment_status,
    version: storedEntity.version,
    tags: storedEntity.tags,
    source: storedEntity.source,
    metadata: storedEntity.metadata,
    created_at: storedEntity.created_at,
    updated_at: storedEntity.updated_at
  };
}

type RestApp = Hono<{ Variables: { auth: AuthContext } }>;

function parseOwnerQuery(owner: string | undefined): string | undefined {
  if (owner && !ownerSchema.safeParse(owner).success) {
    throw toValidationError('Invalid owner');
  }
  return owner || undefined;
}

export function registerRestRoutes(
  app: RestApp,
  pool: Pool,
  options: {
    embeddingService?: EmbeddingService | undefined;
    logger?: Pick<Logger, 'debug' | 'warn'> | undefined;
    extractionEnabled?: boolean | undefined;
    searchDefaultThreshold?: number | undefined;
    activityHeartbeatMs?: number | undefined;
    shutdownSignal?: AbortSignal | undefined;
  } = {}
): void {
  app.post('/api/entities', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(storeEntitySchema, await c.req.json());
    const result = await storeEntity(pool, auth, {
      type: body.type,
      content: body.content,
      visibility: body.visibility,
      owner: body.owner,
      status: body.status,
      tags: body.tags,
      source: body.source,
      metadata: body.metadata,
      skipExtraction: body.skip_extraction
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({ entity: toStoredEntity(result.value) }, 201);
  });

  app.post('/api/memory/session-context', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(storeSessionContextSchema, await c.req.json());
    const result = await storeSessionContextMemory(pool, auth, {
      content: body.content,
      visibility: body.visibility,
      owner: body.owner,
      sessionId: body.session_id,
      agentId: body.agent_id,
      topic: body.topic,
      tags: body.tags,
      promotable: body.promotable,
      groomAfter: body.groom_after,
      expiresAt: body.expires_at
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({ entity: toStoredEntity(result.value) }, 201);
  });

  app.post('/api/memory/session-context/groom', async (c) => {
    const auth = c.get('auth');
    if (!auth.clientId) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Authenticated client id is required for session-context grooming'
      );
    }

    requireScope(auth, 'read');
    checkTypeAccess(auth, 'memory');

    const body = parseJsonBody(selfGroomSessionContextSchema, await c.req.json());
    const now = new Date();
    const input = {
      clientId: auth.clientId,
      allowedVisibility: auth.allowedVisibility,
      allowedTags: auth.allowedTags,
      now,
      limit: body.limit,
      olderThanMs: body.older_than_ms,
      topic: body.topic,
      sessionId: body.session_id,
      tags: body.tags
    };

    if (body.dry_run === true) {
      const preview = await previewSessionContextGrooming(pool, input);
      if (preview.isErr()) {
        throw preview.error;
      }

      return c.json({
        dryRun: true,
        archived: 0,
        promoted: 0,
        skipped: 0,
        mode: 'archive',
        eligible: preview.value.eligible
      });
    }

    requireScope(auth, 'delete');

    const result = await groomSessionContext(pool, {
      ...input,
      mode: 'archive',
      dryRun: false,
      confirm: body.confirmed === true
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      ...result.value,
      mode: 'archive'
    });
  });

  app.post('/api/entities/embeddings', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(embeddingsRequestSchema, await c.req.json());

    const result = await getEntityEmbeddings(pool, auth, {
      ids: body.ids,
      ...(body.owner !== undefined ? { owner: body.owner } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      embeddings: result.value.map((entry) => ({
        id: entry.id,
        embedding: entry.embedding
      }))
    });
  });

  app.post('/api/entities/bulk/archive', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(bulkArchiveEntitiesSchema, await c.req.json());
    const result = await bulkArchiveEntities(pool, auth, {
      ids: body.ids
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json(result.value);
  });

  app.get('/api/entities/:id', async (c) => {
    const auth = c.get('auth');
    const owner = c.req.query('owner');

    if (owner && !ownerSchema.safeParse(owner).success) {
      throw toValidationError('Invalid owner');
    }

    const result = await recallEntity(pool, auth, c.req.param('id'), {
      ...(owner !== undefined ? { owner } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({ entity: toStoredEntity(result.value) });
  });

  app.patch('/api/entities/:id', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(updateEntitySchema, await c.req.json());
    const result = await updateEntity(pool, auth, {
      id: c.req.param('id'),
      ...body
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({ entity: toStoredEntity(result.value) });
  });

  app.delete('/api/entities/:id', async (c) => {
    const auth = c.get('auth');
    const result = await softDeleteEntity(pool, auth, c.req.param('id'));

    if (result.isErr()) {
      throw result.error;
    }

    return c.json(result.value);
  });

  app.get('/api/entities', async (c) => {
    const auth = c.get('auth');
    const tags = c.req.query('tags');
    const type = c.req.query('type');
    const status = c.req.query('status');
    const visibility = c.req.query('visibility');
    const owner = c.req.query('owner');
    const memoryRole = c.req.query('memory_role');

    if (type && !entityTypeSchema.safeParse(type).success) {
      throw toValidationError('Invalid entity type');
    }

    if (status && !statusSchema.safeParse(status).success) {
      throw toValidationError('Invalid entity status');
    }

    if (visibility && !visibilitySchema.safeParse(visibility).success) {
      throw toValidationError('Invalid visibility');
    }

    if (owner && !ownerSchema.safeParse(owner).success) {
      throw toValidationError('Invalid owner');
    }

    if (memoryRole && !memoryRoleSchema.safeParse(memoryRole).success) {
      throw toValidationError('Invalid memory role');
    }

    const includeArchived = c.req.query('include_archived') === 'true';

    const result = await listEntities(pool, auth, {
      type: type as EntityType | undefined,
      status: status as EntityStatus | undefined,
      visibility: visibility as Visibility | undefined,
      owner,
      memoryRole: memoryRole as
        | 'durable_memory'
        | 'session_context'
        | undefined,
      tags: tags ? tags.split(',').filter(Boolean) : undefined,
      limit: parseQueryNumber(c.req.query('limit'), 50),
      offset: parseQueryNumber(c.req.query('offset'), 0),
      includeArchived
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      items: result.value.items.map(toStoredEntity),
      total: result.value.total,
      limit: result.value.limit,
      offset: result.value.offset
    });
  });

  app.post('/api/search', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(searchEntitiesSchema, await c.req.json());
    const includeContent = body.include_content ?? true;
    const result = await searchEntities(
      pool,
      auth,
      {
        query: body.query,
        type: body.type,
        tags: body.tags,
        visibility: body.visibility,
        owner: body.owner,
        limit: body.limit,
        threshold: body.threshold,
        recencyWeight: body.recency_weight,
        expandGraph: body.expand_graph,
        includeArchived: body.include_archived,
        memoryRole: body.memory_role,
        includeContent
      },
      {
        embeddingService: options.embeddingService,
        logger: options.logger,
        defaultThreshold: options.searchDefaultThreshold
      }
    );

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      results: result.value.results.map((entry) => ({
        entity: toSearchStoredEntity(entry.entity, includeContent),
        chunk_content: entry.chunkContent,
        similarity: entry.similarity,
        score: entry.score,
        ...(entry.edges ? { edges: entry.edges } : {}),
        ...(entry.related
          ? {
              related: entry.related.map((related) => ({
                entity: {
                  id: related.entity.id,
                  type: related.entity.type,
                  ...(includeContent
                    ? { content: related.entity.content }
                    : {}),
                  metadata: related.entity.metadata
                },
                relation: related.relation,
                direction: related.direction
              }))
            }
          : {})
      }))
    });
  });

  app.post('/api/tasks', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(taskCreateSchema, await c.req.json());
    const result = await createTask(pool, auth, {
      content: body.content,
      context: body.context,
      status: body.status,
      dueDate: body.due_date,
      tags: body.tags,
      visibility: body.visibility,
      metadata: body.metadata
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({ entity: toStoredEntity(result.value) }, 201);
  });

  app.get('/api/tasks', async (c) => {
    const auth = c.get('auth');
    const status = c.req.query('status');

    if (status && !statusSchema.safeParse(status).success) {
      throw toValidationError('Invalid entity status');
    }

    const includeArchived = c.req.query('include_archived') === 'true';
    const kind = c.req.query('kind');
    if (kind !== undefined && !taskKindSchema.safeParse(kind).success) {
      throw toValidationError('Invalid task kind');
    }

    const result = await listTasks(pool, auth, {
      kind: kind as TaskKindFilter | undefined,
      status: status as EntityStatus | undefined,
      context: c.req.query('context') ?? undefined,
      limit: parseQueryNumber(c.req.query('limit'), 50),
      offset: parseQueryNumber(c.req.query('offset'), 0),
      includeArchived
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      items: result.value.items.map(toStoredEntity),
      total: result.value.total,
      limit: result.value.limit,
      offset: result.value.offset
    });
  });

  app.patch('/api/tasks/:id', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(taskUpdateSchema, await c.req.json());
    const result = await updateTask(pool, auth, {
      id: c.req.param('id'),
      version: body.version,
      content: body.content,
      context: body.context,
      status: body.status,
      dueDate: body.due_date,
      tags: body.tags,
      visibility: body.visibility,
      metadata: body.metadata
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({ entity: toStoredEntity(result.value) });
  });

  app.post('/api/tasks/:id/complete', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(taskCompleteSchema, await c.req.json());
    const result = await completeTask(pool, auth, {
      id: c.req.param('id'),
      version: body.version
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({ entity: toStoredEntity(result.value) });
  });

  app.get('/api/queue', async (c) => {
    const auth = c.get('auth');
    const includeFailures =
      (c.req.query('include_failures') ?? '').toLowerCase() === 'true';
    const failureLimitParam = c.req.query('failure_limit');
    const failureLimit = Math.max(
      1,
      Math.min(100, Number.parseInt(failureLimitParam ?? '20', 10) || 20)
    );

    const payload = await getQueueStatus(pool, auth, {
      includeFailures,
      failureLimit,
      ...(options.extractionEnabled !== undefined
        ? { extractionEnabled: options.extractionEnabled }
        : {})
    });
    return c.json(payload);
  });

  app.post('/api/sync', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(syncManifestSchema, await c.req.json());
    const result = await syncManifest(pool, auth, body);

    if (result.isErr()) {
      throw result.error;
    }

    return c.json(result.value);
  });

  app.post('/api/sync/diff', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(syncDiffSchema, await c.req.json());
    const result = await diffSyncManifest(pool, auth, body);

    if (result.isErr()) {
      throw result.error;
    }

    return c.json(result.value);
  });

  app.post('/api/sync/upload', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(syncUploadSchema, await c.req.json());
    const result = await uploadSyncFiles(pool, auth, body);

    if (result.isErr()) {
      throw result.error;
    }

    return c.json(result.value);
  });

  app.post('/api/sync/finalize', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(syncFinalizeSchema, await c.req.json());
    const result = await finalizeSyncManifest(pool, auth, body);

    if (result.isErr()) {
      throw result.error;
    }

    return c.json(result.value);
  });

  app.get('/api/sync/status/:repo', async (c) => {
    const auth = c.get('auth');
    const repo = c.req.param('repo');
    const result = await getSyncStatus(pool, auth, repo);

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      repo,
      files: result.value
    });
  });

  app.post('/api/edges', async (c) => {
    const auth = c.get('auth');
    const body = parseJsonBody(createEdgeSchema, await c.req.json());
    const result = await createEdge(pool, auth, {
      sourceId: body.source_id,
      targetId: body.target_id,
      relation: body.relation,
      ...(body.confidence !== undefined ? { confidence: body.confidence } : {}),
      ...(body.metadata !== undefined ? { metadata: body.metadata } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    const edge = result.value;
    return c.json({
      edge: {
        id: edge.id,
        source_id: edge.sourceId,
        target_id: edge.targetId,
        relation: edge.relation,
        confidence: edge.confidence,
        source: edge.source,
        metadata: edge.metadata,
        created_at: edge.createdAt
      }
    }, 201);
  });

  app.delete('/api/edges/:id', async (c) => {
    const auth = c.get('auth');
    const result = await deleteEdge(pool, auth, c.req.param('id'));

    if (result.isErr()) {
      throw result.error;
    }

    return c.json(result.value);
  });

  app.get('/api/entities/:id/edges', async (c) => {
    const auth = c.get('auth');
    const relation = c.req.query('relation');
    const direction = c.req.query('direction');
    const owner = c.req.query('owner');
    if (direction && !['source', 'target', 'both'].includes(direction)) {
      throw toValidationError('Invalid direction — must be source, target, or both');
    }
    if (owner && !ownerSchema.safeParse(owner).success) {
      throw toValidationError('Invalid owner');
    }
    const result = await listEdges(pool, auth, c.req.param('id'), {
      ...(relation !== undefined ? { relation } : {}),
      direction: (direction ?? 'both') as 'source' | 'target' | 'both',
      ...(owner !== undefined ? { owner } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      edges: result.value.map((edge) => ({
        id: edge.id,
        source_id: edge.sourceId,
        target_id: edge.targetId,
        relation: edge.relation,
        confidence: edge.confidence,
        source: edge.source,
        metadata: edge.metadata,
        created_at: edge.createdAt
      }))
    });
  });

  app.get('/api/entities/:id/graph', async (c) => {
    const auth = c.get('auth');
    const depth = c.req.query('depth') ? parseQueryNumber(c.req.query('depth'), 1) : undefined;
    const relationTypesRaw = c.req.query('relation_types');
    const owner = c.req.query('owner');
    const relationTypes = relationTypesRaw ? relationTypesRaw.split(',').filter(Boolean) : undefined;
    if (owner && !ownerSchema.safeParse(owner).success) {
      throw toValidationError('Invalid owner');
    }
    const result = await expandGraph(pool, auth, c.req.param('id'), {
      ...(depth !== undefined ? { depth } : {}),
      ...(relationTypes !== undefined ? { relationTypes } : {}),
      ...(owner !== undefined ? { owner } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    const graph = result.value;
    return c.json({
      entities: graph.entities,
      edges: graph.edges.map((edge) => ({
        id: edge.id,
        source_id: edge.sourceId,
        target_id: edge.targetId,
        relation: edge.relation,
        confidence: edge.confidence,
        source: edge.source,
        metadata: edge.metadata,
        created_at: edge.createdAt
      }))
    });
  });

  app.get('/api/graph/hubs', async (c) => {
    const auth = c.get('auth');
    const limit = c.req.query('limit')
      ? parseQueryNumber(c.req.query('limit'), 20)
      : undefined;
    const type = c.req.query('type');
    const visibility = c.req.query('visibility');
    const owner = c.req.query('owner');
    if (type && !entityTypeSchema.safeParse(type).success) {
      throw toValidationError('Invalid entity type');
    }
    if (visibility && !visibilitySchema.safeParse(visibility).success) {
      throw toValidationError('Invalid visibility');
    }
    if (owner && !ownerSchema.safeParse(owner).success) {
      throw toValidationError('Invalid owner');
    }

    const result = await getGraphHubs(pool, auth, {
      ...(limit !== undefined ? { limit } : {}),
      ...(type !== undefined ? { type: type as EntityType } : {}),
      ...(visibility !== undefined
        ? { visibility: visibility as Visibility }
        : {}),
      ...(owner !== undefined ? { owner } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      hubs: result.value.map((hub) => ({
        id: hub.id,
        type: hub.type,
        content: hub.content,
        visibility: hub.visibility,
        tags: hub.tags,
        metadata: hub.metadata,
        degree: hub.degree,
        in_degree: hub.inDegree,
        out_degree: hub.outDegree
      }))
    });
  });

  app.get('/api/graph/path', async (c) => {
    const auth = c.get('auth');
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (!from || !to) {
      throw toValidationError('Query parameters "from" and "to" are required');
    }
    const maxDepth = c.req.query('max_depth')
      ? parseQueryNumber(c.req.query('max_depth'), 6)
      : undefined;
    const relationTypesRaw = c.req.query('relation_types');
    const relationTypes = relationTypesRaw
      ? relationTypesRaw.split(',').filter(Boolean)
      : undefined;
    const owner = c.req.query('owner');
    if (owner && !ownerSchema.safeParse(owner).success) {
      throw toValidationError('Invalid owner');
    }

    const result = await findShortestPath(pool, auth, from, to, {
      ...(maxDepth !== undefined ? { maxDepth } : {}),
      ...(relationTypes !== undefined ? { relationTypes } : {}),
      ...(owner !== undefined ? { owner } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    const path = result.value;
    return c.json({
      found: path.found,
      distance: path.distance,
      node_ids: path.nodeIds,
      entities: path.entities,
      edges: path.edges.map((edge) => ({
        id: edge.id,
        source_id: edge.sourceId,
        target_id: edge.targetId,
        relation: edge.relation,
        confidence: edge.confidence,
        source: edge.source,
        metadata: edge.metadata,
        created_at: edge.createdAt
      }))
    });
  });

  app.get('/api/activity', async (c) => {
    const auth = c.get('auth');
    const limit = c.req.query('limit')
      ? parseQueryNumber(c.req.query('limit'), 50)
      : undefined;
    const since = c.req.query('since');
    const operation = c.req.query('operation');
    const owner = parseOwnerQuery(c.req.query('owner'));

    const result = await listRecentActivity(pool, auth, {
      ...(owner !== undefined ? { owner } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(since !== undefined ? { since } : {}),
      ...(operation !== undefined ? { operation } : {})
    });

    if (result.isErr()) {
      throw result.error;
    }

    return c.json({
      entries: result.value.map((entry) => ({
        id: entry.id,
        operation: entry.operation,
        entity_id: entry.entityId,
        entity_type: entry.entityType,
        client_name: entry.clientName,
        details: entry.details,
        timestamp: entry.timestamp
      }))
    });
  });

  app.get('/api/activity/stream', (c) => {
    requireScope(c.get('auth'), 'read');
    const token = (c.req.header('Authorization') ?? '').slice('Bearer '.length);
    const owner = parseOwnerQuery(c.req.query('owner'));

    const response = streamSSE(c, async (stream) => {
      let stop = () => {};
      const stopped = new Promise<void>((resolve) => {
        stop = resolve;
      });
      let open = true;
      let chain = Promise.resolve();

      // Everything is sent in order, and only after checking the token again:
      // it can be revoked, expire or get other limits while the stream is open.
      // Any failure ends the stream; the client can reconnect.
      const send = (write: (auth: AuthContext) => Promise<void>) => {
        chain = chain
          .then(async () => {
            if (!open) return;
            const auth = await validateBearerToken(pool, token);
            requireScope(auth, 'read');
            await write(auth);
          })
          .catch(() => stop());
      };

      const unsubscribe = subscribeAuditEvents((event) =>
        send(async (auth) => {
          const visible = await resolveVisibleActivityEvent(pool, auth, event, {
            owner
          });
          if (!visible) return;
          await stream.writeSSE({
            id: visible.id,
            event: 'activity',
            data: JSON.stringify({
              id: visible.id,
              operation: visible.operation,
              entity_id: visible.entityId,
              entity_type: visible.entityType,
              client_name: visible.clientName,
              details: visible.details,
              timestamp: visible.timestamp
            })
          });
        })
      );
      const heartbeat = setInterval(
        () =>
          send(async () => {
            await stream.write(': ping\n\n');
          }),
        options.activityHeartbeatMs ?? 15_000
      );
      stream.onAbort(() => stop());
      options.shutdownSignal?.addEventListener('abort', stop);
      if (options.shutdownSignal?.aborted) stop();

      try {
        await stream.writeSSE({
          event: 'connected',
          data: JSON.stringify({ timestamp: new Date().toISOString() })
        });
        await stopped;
      } finally {
        open = false;
        clearInterval(heartbeat);
        unsubscribe();
        options.shutdownSignal?.removeEventListener('abort', stop);
      }
    });
    // A connection kept open for reuse would hold up a server shutdown.
    response.headers.set('Connection', 'close');
    return response;
  });
}
