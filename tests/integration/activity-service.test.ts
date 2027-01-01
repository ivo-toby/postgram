import { serve } from '@hono/node-server';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createKey, revokeKey } from '../../src/auth/key-service.js';
import type { AuthContext } from '../../src/auth/types.js';
import { createApp, stopHttpServer } from '../../src/index.js';
import {
  listRecentActivity,
  resolveVisibleActivityEvent,
  type ActivityEntry
} from '../../src/services/activity-service.js';
import { createEdge, deleteEdge } from '../../src/services/edge-service.js';
import {
  storeEntity,
  storeSessionContextMemory
} from '../../src/services/entity-service.js';
import { deleteWorkspace } from '../../src/services/workspace-delete.js';
import { reportWorkspace } from '../../src/services/workspace-service.js';
import {
  appendAuditEntry,
  subscribeAuditEvents,
  type AuditEvent
} from '../../src/util/audit.js';
import {
  createTestDatabase,
  resetTestDatabase,
  seedApiKey,
  type TestDatabase
} from '../helpers/postgres.js';

const MINE = '00000000-0000-0000-0000-000000000601';
const OTHER = '00000000-0000-0000-0000-000000000602';
const OPTIONS = { dormantAfterDays: 30 };

const me: AuthContext = {
  apiKeyId: MINE,
  keyName: 'mine',
  clientId: 'mine',
  scopes: ['read', 'write', 'delete'],
  allowedTypes: null,
  allowedVisibility: ['personal', 'work', 'shared'],
  allowedTags: null
};
const other: AuthContext = { ...me, apiKeyId: OTHER, keyName: 'other', clientId: 'other' };

describe('activity feed', () => {
  let database: TestDatabase;
  let events: AuditEvent[] = [];
  let unsubscribe = () => {};

  beforeAll(async () => {
    database = await createTestDatabase();
    unsubscribe = subscribeAuditEvents((event) => events.push(event));
  }, 120_000);

  beforeEach(async () => {
    await resetTestDatabase(database.pool);
    await seedApiKey(database.pool, { id: MINE, name: 'mine' });
    await seedApiKey(database.pool, { id: OTHER, name: 'other' });
    events = [];
  });

  afterAll(async () => {
    unsubscribe();
    await database?.close();
  });

  /** The feed for `auth`; also checks that the live stream shows the same. */
  const feed = async (
    auth: AuthContext,
    options: { owner?: string } = {}
  ): Promise<ActivityEntry[]> => {
    const listed = (
      await listRecentActivity(database.pool, auth, options)
    )._unsafeUnwrap();
    const live: ActivityEntry[] = [];
    for (const event of events) {
      const entry = await resolveVisibleActivityEvent(database.pool, auth, event, options);
      if (entry) live.push(entry);
    }
    const sort = (entries: ActivityEntry[]) =>
      [...entries].sort((a, b) => a.id.localeCompare(b.id));
    expect(sort(live)).toEqual(sort(listed));
    return listed;
  };

  const store = async (auth: AuthContext, extra: Partial<Parameters<typeof storeEntity>[2]> = {}) =>
    (
      await storeEntity(database.pool, auth, { type: 'memory', content: 'x', ...extra })
    )._unsafeUnwrap();

  it('shows restricted keys only their own actions when no entity is involved', async () => {
    const { pool } = database;
    await appendAuditEntry(pool, { apiKeyId: MINE, operation: 'sync.complete', details: { repo: 'mine' } });
    await appendAuditEntry(pool, { apiKeyId: OTHER, operation: 'sync.complete', details: { repo: 'theirs' } });
    // Admin actions have no API key and are not part of anybody's feed.
    await appendAuditEntry(pool, { operation: 'key.list', details: { admin: true } });

    const repos = async (auth: AuthContext) =>
      (await feed(auth)).map((entry) => entry.details.repo).sort();
    expect(await repos(me)).toEqual(['mine', 'theirs']);
    for (const limits of [
      { allowedTags: ['a'] },
      { allowedTypes: ['memory' as const] },
      { allowedVisibility: ['shared' as const] }
    ]) {
      expect(await repos({ ...me, ...limits })).toEqual(['mine']);
    }
  });

  it('keeps details of other keys from restricted keys', async () => {
    const entity = await store(other, { tags: ['a'] });
    await appendAuditEntry(database.pool, {
      apiKeyId: OTHER,
      operation: 'edge.create',
      entityId: entity.id,
      details: { targetId: 'out-of-scope' }
    });
    expect(JSON.stringify(await feed(me))).toContain('out-of-scope');
    const limited = await feed({ ...me, allowedTags: ['a'] });
    expect(limited.map((entry) => entry.operation).sort()).toEqual(['edge.create', 'store']);
    expect(JSON.stringify(limited)).not.toContain('out-of-scope');
  });

  it("hides other clients' session context and applies the owner filter", async () => {
    (await storeSessionContextMemory(database.pool, other, { content: 'note' }))._unsafeUnwrap();
    expect(await feed(me)).toEqual([]);
    expect(await feed(other)).toHaveLength(1);

    const alice = await store(me, { owner: 'alice' });
    await store(me, { owner: 'bob' });
    const shared = await store(me);
    const ids = (await feed(me, { owner: 'alice' })).map((entry) => entry.entityId);
    expect(ids.sort()).toEqual([alice.id, shared.id].sort());
  });

  it('shows workspace actions to keys that may see the workspace', async () => {
    const { pool } = database;
    const feature = await store(me, { type: 'task', visibility: 'work', tags: ['a'] });
    const report = async (path: string, featureId?: string) =>
      (
        await reportWorkspace(
          pool,
          other,
          {
            source: 'hook',
            machine: { alias: 'laptop', hostname: 'laptop.local', boot_id: null },
            workspace: { path },
            ...(featureId ? { feature_id: featureId } : {})
          },
          OPTIONS
        )
      )._unsafeUnwrap().workspace!;
    const loose = await report('/w/loose');
    const linked = await report('/w/linked', feature.id);

    const workspaces = async (auth: AuthContext) => {
      const entries = (await feed(auth)).filter((entry) => entry.operation.startsWith('workspace_'));
      return [...new Set(entries.map((entry) => entry.entityId))].sort();
    };
    expect(await workspaces(me)).toEqual([loose.id, linked.id].sort());
    expect(await workspaces({ ...me, allowedTags: ['a'] })).toEqual([linked.id]);
    expect(await workspaces({ ...me, allowedVisibility: ['work'] })).toEqual([linked.id]);
    expect(await workspaces({ ...me, allowedTags: ['b'] })).toEqual([]);

    // The workspace is gone afterwards, so its scope can no longer be checked.
    (await deleteWorkspace(pool, other, { id: linked.id }, OPTIONS))._unsafeUnwrap();
    const deletes = async (auth: AuthContext) =>
      (await feed(auth)).filter((entry) => entry.operation === 'workspace_delete').length;
    expect(await deletes(me)).toBe(1);
    expect(await deletes({ ...me, allowedTags: ['a'] })).toBe(0);
  });

  it('ties a deleted edge to its source, so the feed can place it', async () => {
    const { pool } = database;
    const source = await store(me, { tags: ['a'] });
    const target = await store(me, { tags: ['b'] });
    const edge = (
      await createEdge(pool, me, { sourceId: source.id, targetId: target.id, relation: 'involves' })
    )._unsafeUnwrap();
    (await deleteEdge(pool, me, edge.id))._unsafeUnwrap();

    const deletes = async (auth: AuthContext) =>
      (await feed(auth)).filter((entry) => entry.operation === 'edge.delete');
    expect(await deletes(me)).toMatchObject([
      { entityId: source.id, details: { edgeId: edge.id, targetId: target.id, relation: 'involves' } }
    ]);
    expect(await deletes({ ...other, allowedTags: ['a'] })).toMatchObject([
      { entityId: source.id, details: {} }
    ]);
    expect(await deletes({ ...other, allowedTags: ['b'] })).toEqual([]);
  });

  it('publishes transaction events only after the commit', async () => {
    const { pool } = database;
    const report = (featureId: string) =>
      reportWorkspace(
        pool,
        me,
        {
          source: 'hook',
          machine: { alias: 'laptop', hostname: 'laptop.local', boot_id: null },
          workspace: { path: '/w/tx' },
          feature_id: featureId
        },
        OPTIONS
      );
    const missing = '00000000-0000-0000-0000-00000000dead';

    // Fails after the audit rows are written.
    await pool.query(`
      CREATE FUNCTION fail_commit() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'no commit'; END $$;
      CREATE CONSTRAINT TRIGGER fail_commit AFTER INSERT ON workspaces
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_commit();
    `);
    try {
      expect((await report(missing)).isErr()).toBe(true);
    } finally {
      await pool.query('DROP TRIGGER fail_commit ON workspaces; DROP FUNCTION fail_commit();');
    }
    expect(events).toEqual([]);

    (await report(missing))._unsafeUnwrap();
    expect(events.map((event) => event.operation)).toEqual(['machine_create', 'workspace_create']);
  });

  describe('stream', () => {
    const open = async (app: ReturnType<typeof createApp>, limits = {}) => {
      const key = (
        await createKey(database.pool, {
          name: 'streamer',
          allowedVisibility: ['personal', 'work', 'shared'],
          ...limits
        })
      )._unsafeUnwrap();
      const response = await app.request('/api/activity/stream', {
        headers: { Authorization: `Bearer ${key.plaintextKey}` }
      });
      expect(response.status).toBe(200);
      const reader = response.body!.getReader();
      const read = async () => {
        const { done, value } = await reader.read();
        return done ? null : new TextDecoder().decode(value as Uint8Array);
      };
      expect(await read()).toContain('connected');
      return { id: key.record.id, read };
    };

    it('sends events and stops as soon as the key is revoked', async () => {
      const stream = await open(createApp({ pool: database.pool }));
      const entity = await store(me);
      expect(await stream.read()).toContain(entity.id);

      (await revokeKey(database.pool, stream.id))._unsafeUnwrap();
      await store(me);
      expect(await stream.read()).toBeNull();
    });

    it('closes an idle stream on the next heartbeat after a revoke', async () => {
      const stream = await open(createApp({ pool: database.pool, activityHeartbeatMs: 20 }));
      expect(await stream.read()).toContain('ping');

      (await revokeKey(database.pool, stream.id))._unsafeUnwrap();
      let chunk = await stream.read();
      while (chunk?.includes('ping')) chunk = await stream.read();
      expect(chunk).toBeNull();
    });

    it('applies limits that were added after connecting', async () => {
      const stream = await open(createApp({ pool: database.pool }));
      await database.pool.query("UPDATE api_keys SET allowed_tags = '{a}' WHERE id = $1", [stream.id]);
      await store(me, { tags: ['b'] });
      const visible = await store(me, { tags: ['a'] });
      expect(await stream.read()).toContain(visible.id);
    });

    it('does not keep the server from stopping', async () => {
      const shutdown = new AbortController();
      const app = createApp({ pool: database.pool, shutdownSignal: shutdown.signal });
      const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
      await new Promise((resolve) => server.once('listening', resolve));
      const { port } = server.address() as AddressInfo;
      const key = (await createKey(database.pool, { name: 'streamer' }))._unsafeUnwrap();
      const response = await fetch(`http://127.0.0.1:${port}/api/activity/stream`, {
        headers: { Authorization: `Bearer ${key.plaintextKey}` }
      });
      const body = response.text();

      const started = Date.now();
      await stopHttpServer(server, shutdown);
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(await body).toContain('connected');
    }, 10_000);
  });
});
