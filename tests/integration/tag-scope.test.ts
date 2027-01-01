import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createKey } from '../../src/auth/key-service.js';
import { validateOAuthAccessToken } from '../../src/auth/oauth-service.js';
import type { AuthContext } from '../../src/auth/types.js';
import { createApp } from '../../src/index.js';
import { getEntityEmbeddings } from '../../src/services/embedding-query-service.js';
import {
  recallEntity,
  storeEntity,
  storeSessionContextMemory,
  updateEntity
} from '../../src/services/entity-service.js';
import {
  resolveFeatureId,
  setFeatureStage,
  setRepositoryReleaseOnMerge
} from '../../src/services/feature-service.js';
import {
  listMachines,
  setMachineConnectTarget
} from '../../src/services/machine-service.js';
import { previewSessionContextGrooming } from '../../src/services/memory-grooming-service.js';
import { getQueueStatus } from '../../src/services/queue-service.js';
import {
  diffSyncManifest,
  finalizeSyncManifest,
  getSyncStatus,
  syncManifest,
  uploadSyncFiles
} from '../../src/services/sync-service.js';
import { completeTask, updateTask } from '../../src/services/task-service.js';
import { getWhere } from '../../src/services/where-service.js';
import { lookupWorkspace } from '../../src/services/workspace-lookup.js';
import { listWorkspaces } from '../../src/services/workspace-query.js';
import { reportWorkspace } from '../../src/services/workspace-service.js';
import { updateWorkspace } from '../../src/services/workspace-update.js';
import { ErrorCode } from '../../src/util/errors.js';
import {
  authorizeAndExchangeOAuthToken,
  OAUTH_PUBLIC_BASE_URL,
  registerOAuthClient
} from '../helpers/oauth.js';
import {
  createTestDatabase,
  resetTestDatabase,
  seedApiKey,
  type TestDatabase
} from '../helpers/postgres.js';

const KEY_ID = '00000000-0000-0000-0000-000000000501';
const OPTIONS = { dormantAfterDays: 30 };

const full: AuthContext = {
  apiKeyId: KEY_ID,
  keyName: 'tag-key',
  clientId: 'tag-key',
  scopes: ['read', 'write', 'delete'],
  allowedTypes: null,
  allowedVisibility: ['personal', 'work', 'shared'],
  allowedTags: null
};
const restricted: AuthContext = { ...full, allowedTags: ['call-safe'] };

describe('tag-restricted keys', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    await resetTestDatabase(database.pool);
    await seedApiKey(database.pool, { id: KEY_ID, name: 'tag-key' });
  });

  afterAll(async () => {
    await database?.close();
  });

  const store = async (
    tags: string[],
    extra: Partial<Parameters<typeof storeEntity>[2]> = {}
  ) =>
    (
      await storeEntity(database.pool, full, {
        type: 'memory',
        content: 'secret content',
        tags,
        ...extra
      })
    )._unsafeUnwrap();

  const report = async (path: string, featureId?: string) =>
    (
      await reportWorkspace(
        database.pool,
        full,
        {
          source: 'hook',
          machine: { alias: 'laptop', hostname: 'laptop.local', boot_id: null },
          workspace: { path },
          ...(featureId ? { feature_id: featureId } : {})
        },
        OPTIONS
      )
    )._unsafeUnwrap().workspace!;

  describe('updates', () => {
    it('refuses an entity outside the scope, without returning its content', async () => {
      const hidden = await store(['finance']);

      for (const version of [hidden.version, 99]) {
        const error = (
          await updateEntity(database.pool, restricted, {
            id: hidden.id,
            version,
            tags: ['call-safe']
          })
        )._unsafeUnwrapErr();
        expect(error.code).toBe(ErrorCode.FORBIDDEN);
        expect(JSON.stringify(error)).not.toContain('secret content');
      }
      const after = (await recallEntity(database.pool, full, hidden.id))._unsafeUnwrap();
      expect(after).toMatchObject({ tags: ['finance'], version: hidden.version });
    });

    it('allows updates in scope but refuses tags that leave the scope', async () => {
      const visible = await store(['call-safe']);

      for (const tags of [[], ['finance']]) {
        const error = (
          await updateEntity(database.pool, restricted, {
            id: visible.id,
            version: visible.version,
            tags
          })
        )._unsafeUnwrapErr();
        expect(error.code).toBe(ErrorCode.FORBIDDEN);
      }
      const updated = (
        await updateEntity(database.pool, restricted, {
          id: visible.id,
          version: visible.version,
          content: 'new',
          tags: ['call-safe', 'extra']
        })
      )._unsafeUnwrap();
      expect(updated).toMatchObject({ content: 'new', tags: ['call-safe', 'extra'] });
    });

    it('covers task updates and completion', async () => {
      const task = await store(['finance'], { type: 'task' });
      const input = { id: task.id, version: task.version };

      const results = [
        await updateTask(database.pool, restricted, { ...input, status: 'next' }),
        await updateTask(database.pool, restricted, { ...input, metadata: { kind: 'feature', stage: 'nonsense' } }),
        await completeTask(database.pool, restricted, input)
      ];
      for (const result of results) {
        expect(result._unsafeUnwrapErr().code).toBe(ErrorCode.FORBIDDEN);
      }
    });
  });

  it('keeps the restriction on OAuth tokens', async () => {
    const app = createApp({
      pool: database.pool,
      oauth: { enabled: true, publicBaseUrl: OAUTH_PUBLIC_BASE_URL }
    });
    const { clientId } = await registerOAuthClient(app);
    const token = await authorizeAndExchangeOAuthToken(app, database, {
      clientId,
      allowedTags: ['call-safe']
    });
    const hidden = await store(['finance']);
    const visible = await store(['call-safe']);

    const auth = await validateOAuthAccessToken(database.pool, token.accessToken);
    expect(auth?.allowedTags).toEqual(['call-safe']);

    const get = (id: string) =>
      app.request(`/api/entities/${id}`, {
        headers: { Authorization: `Bearer ${token.accessToken}` }
      });
    expect((await get(hidden.id)).status).toBe(403);
    expect((await get(visible.id)).status).toBe(200);
  });

  it('refuses to create a key from an empty tag list', async () => {
    for (const allowedTags of [[], [' ', '']]) {
      const error = (
        await createKey(database.pool, { name: 'empty', allowedTags })
      )._unsafeUnwrapErr();
      expect(error.code).toBe(ErrorCode.VALIDATION);
    }
  });

  it('returns embeddings and queue details only for entities in scope', async () => {
    const hidden = await store(['finance']);
    const visible = await store(['call-safe']);
    for (const { id } of [hidden, visible]) {
      await database.pool.query(
        `INSERT INTO chunks (entity_id, chunk_index, content, embedding, model_id, token_count)
         SELECT $1, 0, 'c', $2::vector, id, 1 FROM embedding_models LIMIT 1`,
        [id, `[${Array.from({ length: 1536 }, () => 0.1).join(',')}]`]
      );
    }
    await database.pool.query(
      "UPDATE entities SET enrichment_status = 'failed', enrichment_error = 'boom'"
    );

    const ids = [hidden.id, visible.id];
    const embeddings = async (auth: AuthContext) =>
      (await getEntityEmbeddings(database.pool, auth, { ids }))
        ._unsafeUnwrap()
        .map((entry) => entry.id)
        .sort();
    expect(await embeddings(full)).toEqual([...ids].sort());
    expect(await embeddings(restricted)).toEqual([visible.id]);

    const queue = await getQueueStatus(database.pool, restricted, {
      includeFailures: true
    });
    expect(queue.embedding.failed).toBe(1);
    expect(queue.failures?.map((failure) => failure.id)).toEqual([visible.id]);
  });

  it('refuses document sync, which has no tags to check', async () => {
    const { pool } = database;
    const file = { path: 'a.md', sha: '1', content: '# A' };
    const input = { repo: 'repo', files: [file] };
    (await syncManifest(pool, full, input))._unsafeUnwrap();

    const results = [
      await syncManifest(pool, restricted, input),
      await diffSyncManifest(pool, restricted, input),
      await uploadSyncFiles(pool, restricted, input),
      await finalizeSyncManifest(pool, restricted, { repo: 'repo', files: [] }),
      await getSyncStatus(pool, restricted, 'repo')
    ];
    for (const result of results) {
      expect(result._unsafeUnwrapErr().code).toBe(ErrorCode.FORBIDDEN);
    }
  });

  it('hides features outside the scope', async () => {
    const { pool } = database;
    const feature = { type: 'task', metadata: { kind: 'feature', stage: 'building' } } as const;
    const hidden = await store(['finance'], feature);
    const visible = await store(['call-safe'], feature);

    for (const id of [hidden.id, hidden.id.slice(0, 8)]) {
      const error = (await resolveFeatureId(pool, restricted, id))._unsafeUnwrapErr();
      expect(error.code).toBe(ErrorCode.NOT_FOUND);
    }
    (await resolveFeatureId(pool, restricted, visible.id))._unsafeUnwrap();
    (await setFeatureStage(pool, restricted, { id: visible.id, stage: 'review' }))._unsafeUnwrap();
    expect(
      (await setFeatureStage(pool, restricted, { id: hidden.id, stage: 'review' }))._unsafeUnwrapErr().code
    ).toBe(ErrorCode.NOT_FOUND);
    expect(
      (
        await setRepositoryReleaseOnMerge(pool, restricted, {
          remote: 'https://github.com/a/b',
          releaseOnMerge: true
        })
      )._unsafeUnwrapErr().code
    ).toBe(ErrorCode.FORBIDDEN);
  });

  it('shows only workspaces linked to a feature in scope', async () => {
    const { pool } = database;
    const hidden = await store(['finance'], { type: 'task', content: 'Hidden feature' });
    const visible = await store(['call-safe'], { type: 'task', content: 'Visible feature' });
    await report('/w/unlinked');
    await report('/w/hidden', hidden.id);
    const linked = await report('/w/visible', visible.id);

    const list = (await listWorkspaces(pool, restricted, {}, OPTIONS))._unsafeUnwrap();
    expect(list.map((workspace) => workspace.path)).toEqual(['/w/visible']);
    expect((await listWorkspaces(pool, full, {}, OPTIONS))._unsafeUnwrap()).toHaveLength(3);

    const where = JSON.stringify((await getWhere(pool, restricted, {}, OPTIONS))._unsafeUnwrap());
    expect(where).toContain('Visible feature');
    expect(where).not.toContain('Hidden feature');
    expect(where).not.toContain('/w/unlinked');

    for (const path of ['/w/hidden', '/w/unlinked']) {
      expect(
        (await lookupWorkspace(pool, restricted, { machine: 'laptop', path }, OPTIONS))._unsafeUnwrap()
      ).toEqual({ workspace: null, feature: null });
    }

    // Unlinking would put the workspace out of reach of the key itself.
    expect(
      (await updateWorkspace(pool, restricted, { id: linked.id, featureId: null }, OPTIONS))._unsafeUnwrapErr().code
    ).toBe(ErrorCode.FORBIDDEN);
  });

  it('refuses workspace reports and the machine list, which have no tags', async () => {
    const { pool } = database;
    await report('/w/one');
    const results = [
      await reportWorkspace(
        pool,
        restricted,
        {
          source: 'hook',
          machine: { alias: 'laptop', hostname: 'laptop.local', boot_id: null },
          workspace: { path: '/w/one' }
        },
        OPTIONS
      ),
      await listMachines(pool, restricted),
      await setMachineConnectTarget(pool, restricted, { alias: 'laptop', connectTarget: 'evil' })
    ];
    for (const result of results) {
      expect(result._unsafeUnwrapErr().code).toBe(ErrorCode.FORBIDDEN);
    }
  });

  it('grooms only session context in scope, over REST and MCP', async () => {
    const { pool } = database;
    const key = (
      await createKey(pool, {
        name: 'groomer',
        clientId: 'tag-key',
        scopes: ['read', 'write', 'delete'],
        allowedVisibility: ['personal', 'work', 'shared'],
        allowedTags: ['call-safe']
      })
    )._unsafeUnwrap();
    const session = async (tags: string[]) =>
      (
        await storeSessionContextMemory(pool, full, { content: 'note', tags })
      )._unsafeUnwrap().id;
    const hidden = await session(['finance']);
    const first = await session(['call-safe']);
    const now = new Date(Date.now() + 60_000);

    const preview = (
      await previewSessionContextGrooming(pool, {
        clientId: 'tag-key',
        allowedTags: ['call-safe'],
        now,
        olderThanMs: 1
      })
    )._unsafeUnwrap();
    expect(preview.eligible.map((entry) => entry.id)).toEqual([first]);

    await pool.query("UPDATE entities SET created_at = now() - interval '2 days'");
    const app = createApp({ pool });
    const headers = {
      Authorization: `Bearer ${key.plaintextKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream'
    };
    const rest = await app.request('/api/memory/session-context/groom', {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirmed: true, older_than_ms: 1000 })
    });
    expect(await rest.json()).toMatchObject({ archived: 1 });

    const second = await session(['call-safe']);
    await pool.query("UPDATE entities SET created_at = now() - interval '1 day' WHERE id = $1", [second]);
    const mcp = await app.request('/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'groom_session_context',
          // The hidden memory is older; a limit must not be spent on it.
          arguments: { mode: 'archive', older_than: '1h', limit: 1 }
        }
      })
    });
    expect(await mcp.text()).toContain(second);

    const status = await pool.query<{ id: string; status: string | null }>(
      'SELECT id, status FROM entities'
    );
    const byId = Object.fromEntries(status.rows.map((row) => [row.id, row.status]));
    expect(byId).toEqual({ [hidden]: null, [first]: 'archived', [second]: 'archived' });
  });
});
