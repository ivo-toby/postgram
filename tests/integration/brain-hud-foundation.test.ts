import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createKey, validateKey } from '../../src/auth/key-service.js';
import type { AuthContext } from '../../src/auth/types.js';
import {
  listRecentActivity,
  resolveVisibleActivityEvent
} from '../../src/services/activity-service.js';
import {
  createEdge,
  findShortestPath,
  getGraphHubs
} from '../../src/services/edge-service.js';
import {
  listEntities,
  recallEntity,
  storeEntity
} from '../../src/services/entity-service.js';
import { subscribeAuditEvents, type AuditEvent } from '../../src/util/audit.js';
import { ErrorCode } from '../../src/util/errors.js';
import {
  createTestDatabase,
  resetTestDatabase,
  seedApiKey,
  type TestDatabase
} from '../helpers/postgres.js';

function makeAuthContext(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    apiKeyId: '00000000-0000-0000-0000-000000000401',
    keyName: 'hud-key',
    clientId: 'hud-key',
    scopes: ['read', 'write', 'delete'],
    allowedTypes: null,
    allowedVisibility: ['personal', 'work', 'shared'],
    allowedTags: null,
    ...overrides
  };
}

describe('brain-hud-foundation', () => {
  let database: TestDatabase | undefined;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    if (!database) throw new Error('test database not initialized');
    await resetTestDatabase(database.pool);
    await seedApiKey(database.pool, {
      id: '00000000-0000-0000-0000-000000000401',
      name: 'hud-key'
    });
  });

  afterAll(async () => {
    if (database) await database.close();
  });

  it('computes graph hubs ordered by total degree with in/out breakdown', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();

    const hub = (
      await storeEntity(database.pool, auth, {
        type: 'project',
        content: 'Core Hub Project',
        tags: ['call-safe']
      })
    )._unsafeUnwrap();
    const leafA = (
      await storeEntity(database.pool, auth, {
        type: 'person',
        content: 'Alice',
        tags: ['call-safe']
      })
    )._unsafeUnwrap();
    const leafB = (
      await storeEntity(database.pool, auth, {
        type: 'task',
        content: 'Ship HUD API',
        tags: ['call-safe']
      })
    )._unsafeUnwrap();
    const secret = (
      await storeEntity(database.pool, auth, {
        type: 'memory',
        content: 'Private finance note',
        tags: ['finance']
      })
    )._unsafeUnwrap();

    (await createEdge(database.pool, auth, {
      sourceId: leafA.id,
      targetId: hub.id,
      relation: 'involves'
    }))._unsafeUnwrap();
    (await createEdge(database.pool, auth, {
      sourceId: hub.id,
      targetId: leafB.id,
      relation: 'part_of'
    }))._unsafeUnwrap();
    (await createEdge(database.pool, auth, {
      sourceId: hub.id,
      targetId: secret.id,
      relation: 'references'
    }))._unsafeUnwrap();

    const hubs = (await getGraphHubs(database.pool, auth, { limit: 10 }))._unsafeUnwrap();
    expect(hubs[0]?.id).toBe(hub.id);
    expect(hubs[0]?.degree).toBe(3);
    expect(hubs[0]?.inDegree).toBe(1);
    expect(hubs[0]?.outDegree).toBe(2);

    // Restricted key with allowedTags=['call-safe'] should not count edge to secret
    const restrictedAuth = makeAuthContext({ allowedTags: ['call-safe'] });
    const scopedHubs = (
      await getGraphHubs(database.pool, restrictedAuth, { limit: 10 })
    )._unsafeUnwrap();
    expect(scopedHubs[0]?.id).toBe(hub.id);
    expect(scopedHubs[0]?.degree).toBe(2);
    expect(scopedHubs.find((h) => h.id === secret.id)).toBeUndefined();
  }, 120_000);

  it('finds shortest path between entities and respects tag/visibility scoping', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();

    const a = (
      await storeEntity(database.pool, auth, {
        type: 'person',
        content: 'Node A',
        tags: ['public']
      })
    )._unsafeUnwrap();
    const b = (
      await storeEntity(database.pool, auth, {
        type: 'project',
        content: 'Node B',
        tags: ['public']
      })
    )._unsafeUnwrap();
    const c = (
      await storeEntity(database.pool, auth, {
        type: 'task',
        content: 'Node C',
        tags: ['public']
      })
    )._unsafeUnwrap();
    const isolated = (
      await storeEntity(database.pool, auth, {
        type: 'memory',
        content: 'Isolated node',
        tags: ['public']
      })
    )._unsafeUnwrap();

    (await createEdge(database.pool, auth, {
      sourceId: a.id,
      targetId: b.id,
      relation: 'involves'
    }))._unsafeUnwrap();
    (await createEdge(database.pool, auth, {
      sourceId: b.id,
      targetId: c.id,
      relation: 'part_of'
    }))._unsafeUnwrap();

    const path = (
      await findShortestPath(database.pool, auth, a.id, c.id)
    )._unsafeUnwrap();
    expect(path.found).toBe(true);
    expect(path.distance).toBe(2);
    expect(path.nodeIds).toEqual([a.id, b.id, c.id]);
    expect(path.edges).toHaveLength(2);

    const same = (
      await findShortestPath(database.pool, auth, a.id, a.id)
    )._unsafeUnwrap();
    expect(same.found).toBe(true);
    expect(same.distance).toBe(0);
    expect(same.nodeIds).toEqual([a.id]);

    const none = (
      await findShortestPath(database.pool, auth, a.id, isolated.id)
    )._unsafeUnwrap();
    expect(none.found).toBe(false);
    expect(none.distance).toBeNull();
  }, 120_000);

  it('persists allowed_tags on API keys and enforces tag scoping on store/recall/list', async () => {
    if (!database) throw new Error('test database not initialized');
    const adminAuth = makeAuthContext();

    const created = (
      await createKey(database.pool, {
        name: 'voice-call-safe',
        scopes: ['read', 'write'],
        allowedVisibility: ['shared'],
        allowedTags: ['call-safe']
      })
    )._unsafeUnwrap();

    expect(created.record.allowedTags).toEqual(['call-safe']);

    const validated = (
      await validateKey(database.pool, created.plaintextKey)
    )._unsafeUnwrap();
    expect(validated.allowedTags).toEqual(['call-safe']);

    const publicEntity = (
      await storeEntity(database.pool, adminAuth, {
        type: 'memory',
        content: 'Public scheduling preference',
        visibility: 'shared',
        tags: ['call-safe']
      })
    )._unsafeUnwrap();
    const privateEntity = (
      await storeEntity(database.pool, adminAuth, {
        type: 'memory',
        content: 'Sensitive internal note',
        visibility: 'shared',
        tags: ['internal']
      })
    )._unsafeUnwrap();

    // Scoped key can read call-safe entity, rejected on internal entity
    const okRecall = await recallEntity(database.pool, validated, publicEntity.id);
    expect(okRecall.isOk()).toBe(true);

    const blockedRecall = await recallEntity(database.pool, validated, privateEntity.id);
    expect(blockedRecall.isErr()).toBe(true);
    expect(blockedRecall._unsafeUnwrapErr().code).toBe(ErrorCode.FORBIDDEN);

    // Scoped key cannot store without an allowed tag
    const blockedStore = await storeEntity(database.pool, validated, {
      type: 'memory',
      content: 'Unlabeled note',
      visibility: 'shared',
      tags: ['other']
    });
    expect(blockedStore.isErr()).toBe(true);
    expect(blockedStore._unsafeUnwrapErr().code).toBe(ErrorCode.FORBIDDEN);

    // List only returns call-safe entities
    const listed = (await listEntities(database.pool, validated))._unsafeUnwrap();
    expect(listed.items.map((e) => e.id)).toEqual([publicEntity.id]);
  }, 120_000);

  it('streams live audit events and lists recent activity scoped to auth', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();
    const received: AuditEvent[] = [];
    const unsubscribe = subscribeAuditEvents((event) => received.push(event));

    try {
      const entity = (
        await storeEntity(database.pool, auth, {
          type: 'memory',
          content: 'Live activity test',
          tags: ['call-safe']
        })
      )._unsafeUnwrap();

      expect(received.some((e) => e.entityId === entity.id && e.operation === 'store')).toBe(
        true
      );

      const recent = (
        await listRecentActivity(database.pool, auth, { limit: 10 })
      )._unsafeUnwrap();
      const match = recent.find((e) => e.entityId === entity.id);
      expect(match).toBeDefined();
      expect(match?.clientName).toBe('hud-key');
      expect(match?.entityType).toBe('memory');

      // Restricted key without matching tag should not see the event
      const otherTagAuth = makeAuthContext({ allowedTags: ['unrelated'] });
      const rawEvent = received.find((e) => e.entityId === entity.id)!;
      const filtered = await resolveVisibleActivityEvent(
        database.pool,
        otherTagAuth,
        rawEvent
      );
      expect(filtered).toBeNull();
    } finally {
      unsubscribe();
    }
  }, 120_000);
});
