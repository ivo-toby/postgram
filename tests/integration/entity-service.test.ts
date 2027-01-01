import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  createEmbeddingService,
} from '../../src/services/embedding-service.js';
import {
  createEnrichmentWorker
} from '../../src/services/enrichment-worker.js';
import {
  bulkArchiveEntities,
  listEntities,
  recallEntity,
  softDeleteEntity,
  storeEntity,
  storeSessionContextMemory,
  updateEntity
} from '../../src/services/entity-service.js';
import { searchEntities } from '../../src/services/search-service.js';
import type { AuthContext } from '../../src/auth/types.js';
import { ErrorCode } from '../../src/util/errors.js';
import {
  createTestDatabase,
  resetTestDatabase,
  seedApiKey,
  type TestDatabase
} from '../helpers/postgres.js';

function makeAuthContext(
  overrides: Partial<AuthContext> = {}
): AuthContext {
  return {
    apiKeyId: '00000000-0000-0000-0000-000000000101',
    keyName: 'service-key',
    clientId: 'service-key',
    scopes: ['read', 'write', 'delete'],
    allowedTypes: null,
    allowedVisibility: ['personal', 'work', 'shared'],
    allowedTags: null,
    ...overrides
  };
}

describe('entity-service', () => {
  let database: TestDatabase | undefined;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    await resetTestDatabase(database.pool);
    await seedApiKey(database.pool, {
      id: '00000000-0000-0000-0000-000000000101',
      name: 'service-key'
    });
  });

  afterAll(async () => {
    if (database) {
      await database.close();
    }
  });

  it('stores and recalls entities with pending enrichment', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const stored = await storeEntity(database.pool, makeAuthContext(), {
      type: 'memory',
      content: 'decided to use pgvector',
      visibility: 'shared',
      tags: ['decisions', 'architecture'],
      metadata: { source: 'test' }
    });
    expect(stored.isOk()).toBe(true);

    const entity = stored._unsafeUnwrap();
    expect(entity).toMatchObject({
      type: 'memory',
      content: 'decided to use pgvector',
      visibility: 'shared',
      enrichmentStatus: 'pending',
      version: 1,
      tags: ['decisions', 'architecture']
    });

    const recalled = await recallEntity(
      database.pool,
      makeAuthContext(),
      entity.id
    );
    expect(recalled.isOk()).toBe(true);
    expect(recalled._unsafeUnwrap()).toEqual(entity);
  }, 120_000);

  it('stores session context with client-scoped metadata', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const auth = makeAuthContext({ clientId: 'codex-desktop' });
    const result = await storeSessionContextMemory(database.pool, auth, {
      content: 'We are discussing memory lifecycle roles.',
      visibility: 'personal',
      topic: 'postgram-memory',
      agentId: 'codex'
    });

    expect(result.isOk()).toBe(true);
    const entity = result._unsafeUnwrap();
    expect(entity.type).toBe('memory');
    expect(entity.metadata).toMatchObject({
      memory_role: 'session_context',
      session_scope: { kind: 'client', client_id: 'codex-desktop' },
      topic: 'postgram-memory',
      agent_id: 'codex'
    });
    expect(entity.tags).toContain('session-context');
  });

  it('stores entities with skipped extraction while keeping enrichment pending', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const stored = await storeEntity(database.pool, makeAuthContext(), {
      type: 'interaction',
      content: 'large imported transcript that should only be embedded',
      visibility: 'personal',
      skipExtraction: true
    } as never);
    expect(stored.isOk()).toBe(true);

    const entity = stored._unsafeUnwrap();
    expect(entity.enrichmentStatus).toBe('pending');

    const row = await database.pool.query<{
      enrichment_status: string | null;
      extraction_status: string | null;
    }>(
      'SELECT enrichment_status, extraction_status FROM entities WHERE id = $1',
      [entity.id]
    );

    expect(row.rows[0]).toMatchObject({
      enrichment_status: 'pending',
      extraction_status: 'skipped'
    });
  }, 120_000);

  it('returns a conflict with the current entity when the version is stale', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const stored = (await storeEntity(database.pool, makeAuthContext(), {
      type: 'memory',
      content: 'initial content'
    }))._unsafeUnwrap();

    const updated = await updateEntity(database.pool, makeAuthContext(), {
      id: stored.id,
      version: stored.version,
      content: 'updated content'
    });
    expect(updated.isOk()).toBe(true);

    const stale = await updateEntity(database.pool, makeAuthContext(), {
      id: stored.id,
      version: stored.version,
      content: 'stale write'
    });

    expect(stale.isErr()).toBe(true);
    const error = stale._unsafeUnwrapErr();
    expect(error.code).toBe(ErrorCode.CONFLICT);
    expect(error.details.current).toMatchObject({
      id: stored.id,
      content: 'updated content',
      version: 2
    });
  }, 120_000);

  it('archives deleted entities and lists using filters', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const sharedMemory = (await storeEntity(database.pool, makeAuthContext(), {
      type: 'memory',
      content: 'ship the CLI',
      visibility: 'shared',
      tags: ['roadmap']
    }))._unsafeUnwrap();

    const workTask = (await storeEntity(database.pool, makeAuthContext(), {
      type: 'task',
      content: 'write tests',
      visibility: 'work',
      status: 'next',
      tags: ['roadmap', 'gtd']
    }))._unsafeUnwrap();

    const deleted = await softDeleteEntity(
      database.pool,
      makeAuthContext(),
      sharedMemory.id
    );
    expect(deleted.isOk()).toBe(true);

    const recalledDeleted = await recallEntity(
      database.pool,
      makeAuthContext(),
      sharedMemory.id
    );
    expect(recalledDeleted.isOk()).toBe(true);
    expect(recalledDeleted._unsafeUnwrap().status).toBe('archived');

    const listed = await listEntities(database.pool, makeAuthContext(), {
      type: 'task',
      status: 'next',
      tags: ['roadmap']
    });

    expect(listed.isOk()).toBe(true);
    expect(listed._unsafeUnwrap()).toMatchObject({
      total: 1,
      items: [
        {
          id: workTask.id,
          type: 'task',
          status: 'next',
          visibility: 'work'
        }
      ]
    });
  }, 120_000);

  it('filters owner-scoped list and search results while keeping shared entities visible', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const auth = makeAuthContext();
    const embeddingService = createEmbeddingService();

    const shared = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'shared planning notes for the whole team',
      tags: ['owner-scope']
    }))._unsafeUnwrap();
    const productManager = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'product manager planning notes for sprint goals',
      tags: ['owner-scope'],
      owner: 'product-manager'
    } as never))._unsafeUnwrap();
    await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'developer planning notes for implementation spikes',
      tags: ['owner-scope'],
      owner: 'developer'
    } as never);

    await createEnrichmentWorker({
      pool: database.pool,
      embeddingService
    }).runOnce();

    const listed = await listEntities(database.pool, auth, {
      tags: ['owner-scope'],
      owner: 'product-manager'
    } as never);

    expect(listed.isOk()).toBe(true);
    expect(listed._unsafeUnwrap().items.map((entity) => entity.id).sort()).toEqual(
      [shared.id, productManager.id].sort()
    );

    const searched = await searchEntities(
      database.pool,
      auth,
      {
        query: 'planning notes',
        owner: 'product-manager',
        threshold: 0
      } as never,
      {
        embeddingService
      }
    );

    expect(searched.isOk()).toBe(true);
    expect(searched._unsafeUnwrap().results.map((entry) => entry.entity.id).sort()).toEqual(
      [shared.id, productManager.id].sort()
    );
  }, 120_000);

  it('filters listed memories by memory role', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const auth = makeAuthContext();
    const sessionContext = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Session context that should be listed separately.',
      visibility: 'personal',
      metadata: {
        memory_role: 'session_context',
        session_scope: { kind: 'client', client_id: auth.clientId }
      }
    }))._unsafeUnwrap();
    await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Durable memory that should not match the session filter.',
      visibility: 'personal',
      metadata: {
        memory_role: 'durable_memory'
      }
    });

    const listed = await listEntities(database.pool, auth, {
      type: 'memory',
      memoryRole: 'session_context'
    } as never);

    expect(listed.isOk()).toBe(true);
    expect(listed._unsafeUnwrap().items.map((entry) => entry.id)).toEqual([
      sessionContext.id
    ]);
  }, 120_000);

  it('limits memory role list filters to memory entities', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const auth = makeAuthContext();
    const durableMemory = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Durable memory that should match the durable role filter.',
      visibility: 'personal',
      metadata: {
        memory_role: 'durable_memory'
      }
    }))._unsafeUnwrap();
    await storeEntity(database.pool, auth, {
      type: 'document',
      content: 'Document without a memory role must not match durable memory filtering.',
      visibility: 'personal'
    });

    const listed = await listEntities(database.pool, auth, {
      memoryRole: 'durable_memory'
    } as never);

    expect(listed.isOk()).toBe(true);
    expect(listed._unsafeUnwrap().items.map((entry) => entry.id)).toEqual([
      durableMemory.id
    ]);
  }, 120_000);

  it('allows delete-only keys to soft delete accessible entities', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    await seedApiKey(database.pool, {
      id: '00000000-0000-0000-0000-000000000105',
      name: 'delete-only-key',
      scopes: ['delete'],
      allowedVisibility: ['shared']
    });

    const stored = (await storeEntity(database.pool, makeAuthContext(), {
      type: 'memory',
      content: 'delete me',
      visibility: 'shared'
    }))._unsafeUnwrap();

    const deleted = await softDeleteEntity(
      database.pool,
      makeAuthContext({
        apiKeyId: '00000000-0000-0000-0000-000000000105',
        keyName: 'delete-only-key',
        scopes: ['delete'],
        allowedVisibility: ['shared']
      }),
      stored.id
    );

    expect(deleted.isOk()).toBe(true);

    const recalled = await recallEntity(
      database.pool,
      makeAuthContext(),
      stored.id
    );
    expect(recalled.isOk()).toBe(true);
    expect(recalled._unsafeUnwrap().status).toBe('archived');
  }, 120_000);

  it('bulk archives accessible deduped IDs and reports missing and inaccessible IDs', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const fullAuth = makeAuthContext();
    const bulkAuth = makeAuthContext({
      scopes: ['delete'],
      allowedTypes: ['memory'],
      allowedVisibility: ['shared']
    });
    const missingId = '00000000-0000-0000-0000-000000000404';

    const firstAllowed = (await storeEntity(database.pool, fullAuth, {
      type: 'memory',
      content: 'bulk archive first',
      visibility: 'shared'
    }))._unsafeUnwrap();
    const secondAllowed = (await storeEntity(database.pool, fullAuth, {
      type: 'memory',
      content: 'bulk archive second',
      visibility: 'shared'
    }))._unsafeUnwrap();
    const inaccessibleType = (await storeEntity(database.pool, fullAuth, {
      type: 'project',
      content: 'type-restricted entity',
      visibility: 'shared'
    }))._unsafeUnwrap();
    const inaccessibleVisibility = (await storeEntity(database.pool, fullAuth, {
      type: 'memory',
      content: 'visibility-restricted entity',
      visibility: 'work'
    }))._unsafeUnwrap();

    const result = await bulkArchiveEntities(database.pool, bulkAuth, {
      ids: [
        firstAllowed.id,
        firstAllowed.id,
        missingId,
        inaccessibleType.id,
        inaccessibleVisibility.id,
        secondAllowed.id
      ]
    });

    expect(result.isOk()).toBe(true);
    expect(result._unsafeUnwrap()).toMatchObject({
      archived: [
        { id: firstAllowed.id },
        { id: secondAllowed.id }
      ],
      failed: [
        {
          id: missingId,
          code: ErrorCode.NOT_FOUND,
          message: 'Entity not found'
        },
        {
          id: inaccessibleType.id,
          code: ErrorCode.FORBIDDEN
        },
        {
          id: inaccessibleVisibility.id,
          code: ErrorCode.FORBIDDEN
        }
      ]
    });

    await expect(
      recallEntity(database.pool, fullAuth, firstAllowed.id)
        .then((recalled) => recalled._unsafeUnwrap().status)
    ).resolves.toBe('archived');
    await expect(
      recallEntity(database.pool, fullAuth, secondAllowed.id)
        .then((recalled) => recalled._unsafeUnwrap().status)
    ).resolves.toBe('archived');
    await expect(
      recallEntity(database.pool, fullAuth, inaccessibleType.id)
        .then((recalled) => recalled._unsafeUnwrap().status)
    ).resolves.toBeNull();
    await expect(
      recallEntity(database.pool, fullAuth, inaccessibleVisibility.id)
        .then((recalled) => recalled._unsafeUnwrap().status)
    ).resolves.toBeNull();

    const auditRows = await database.pool.query<{
      operation: string;
      entity_id: string | null;
    }>(
      `
        SELECT operation, entity_id
        FROM audit_log
        WHERE operation = 'delete'
        ORDER BY timestamp ASC
      `
    );

    expect(auditRows.rows).toEqual([
      { operation: 'delete', entity_id: firstAllowed.id },
      { operation: 'delete', entity_id: secondAllowed.id }
    ]);
  }, 120_000);

  it('rejects bulk archive when auth lacks delete scope', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const auth = makeAuthContext();
    const stored = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'bulk archive needs delete scope',
      visibility: 'shared'
    }))._unsafeUnwrap();

    const result = await bulkArchiveEntities(
      database.pool,
      makeAuthContext({ scopes: ['read', 'write'] }),
      { ids: [stored.id] }
    );

    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr().code).toBe(ErrorCode.FORBIDDEN);

    const recalled = await recallEntity(database.pool, auth, stored.id);
    expect(recalled.isOk()).toBe(true);
    expect(recalled._unsafeUnwrap().status).toBeNull();

    const auditRows = await database.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM audit_log WHERE operation = 'delete'"
    );
    expect(auditRows.rows[0]?.count).toBe('0');
  }, 120_000);

  it('removes stale chunks when content is cleared', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const stored = (await storeEntity(database.pool, makeAuthContext(), {
      type: 'memory',
      content: 'pgvector keeps old chunks around'
    }))._unsafeUnwrap();

    await createEnrichmentWorker({
      pool: database.pool,
      embeddingService: createEmbeddingService()
    }).runOnce();

    const before = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM chunks WHERE entity_id = $1',
      [stored.id]
    );
    expect(Number(before.rows[0]?.count ?? '0')).toBeGreaterThan(0);

    const updated = await updateEntity(database.pool, makeAuthContext(), {
      id: stored.id,
      version: stored.version,
      content: ''
    });
    expect(updated.isOk()).toBe(true);

    const after = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM chunks WHERE entity_id = $1',
      [stored.id]
    );
    expect(Number(after.rows[0]?.count ?? '0')).toBe(0);
  }, 120_000);

  it('emits audit rows for mutating operations but not recall, list, or search', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const auth = makeAuthContext();
    const stored = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'audit trail content'
    }))._unsafeUnwrap();

    await recallEntity(database.pool, auth, stored.id);
    await listEntities(database.pool, auth, { type: 'memory' });
    await updateEntity(database.pool, auth, {
      id: stored.id,
      version: stored.version,
      content: 'audit trail updated'
    });

    const worker = createEnrichmentWorker({
      pool: database.pool,
      embeddingService: createEmbeddingService()
    });
    await worker.runOnce();
    await searchEntities(
      database.pool,
      auth,
      { query: 'audit trail' },
      { embeddingService: createEmbeddingService() }
    );

    await softDeleteEntity(database.pool, auth, stored.id);

    const auditRows = await database.pool.query<{
      operation: string;
      entity_id: string | null;
    }>(
      `
        SELECT operation, entity_id
        FROM audit_log
        ORDER BY timestamp ASC
      `
    );

    expect(auditRows.rows).toEqual([
      { operation: 'store', entity_id: stored.id },
      { operation: 'update', entity_id: stored.id },
      { operation: 'delete', entity_id: stored.id }
    ]);
  }, 120_000);

  it('excludes archived entities from listEntities by default', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();

    await storeEntity(database.pool, auth, {
      type: 'memory', content: 'active entity', visibility: 'personal'
    });
    const archivedResult = await storeEntity(database.pool, auth, {
      type: 'memory', content: 'archived entity', visibility: 'personal'
    });
    expect(archivedResult.isOk()).toBe(true);
    const archived = archivedResult._unsafeUnwrap();
    expect((await softDeleteEntity(database.pool, auth, archived.id)).isOk()).toBe(true);

    const result = await listEntities(database.pool, auth, {});
    expect(result.isOk()).toBe(true);
    const ids = result._unsafeUnwrap().items.map(e => e.id);
    expect(ids).not.toContain(archived.id);
  }, 120_000);

  it('includes archived entities when includeArchived is true', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();

    const archivedResult = await storeEntity(database.pool, auth, {
      type: 'memory', content: 'archived entity', visibility: 'personal'
    });
    expect(archivedResult.isOk()).toBe(true);
    const archived = archivedResult._unsafeUnwrap();
    expect((await softDeleteEntity(database.pool, auth, archived.id)).isOk()).toBe(true);

    const result = await listEntities(database.pool, auth, { includeArchived: true });
    expect(result.isOk()).toBe(true);
    const ids = result._unsafeUnwrap().items.map(e => e.id);
    expect(ids).toContain(archived.id);
  }, 120_000);
});
