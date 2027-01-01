import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  completeTask,
  createTask,
  listTasks,
  updateTask
} from '../../src/services/task-service.js';
import { softDeleteEntity } from '../../src/services/entity-service.js';
import type { AuthContext } from '../../src/auth/types.js';
import {
  createTestDatabase,
  resetTestDatabase,
  seedApiKey,
  type TestDatabase
} from '../helpers/postgres.js';

function makeAuthContext(): AuthContext {
  return {
    apiKeyId: '00000000-0000-0000-0000-000000000102',
    keyName: 'task-key',
    clientId: 'task-key',
    scopes: ['read', 'write', 'delete'],
    allowedTypes: null,
    allowedVisibility: ['personal', 'work', 'shared'],
    allowedTags: null
  };
}

describe('task-service', () => {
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
      id: '00000000-0000-0000-0000-000000000102',
      name: 'task-key'
    });
  });

  afterAll(async () => {
    if (database) {
      await database.close();
    }
  });

  it('creates tasks with inbox status by default and merges arbitrary metadata', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const created = await createTask(database.pool, makeAuthContext(), {
      content: 'write MCP transport',
      context: '@dev',
      dueDate: '2026-03-25',
      metadata: {
        priority: 'high'
      } as never
    });

    expect(created.isOk()).toBe(true);
    expect(created._unsafeUnwrap()).toMatchObject({
      type: 'task',
      status: 'inbox',
      metadata: {
        context: '@dev',
        due_date: '2026-03-25',
        priority: 'high'
      }
    });
  }, 120_000);

  it('lists tasks filtered by status and context', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    await createTask(database.pool, makeAuthContext(), {
      content: 'write MCP transport',
      context: '@dev',
      status: 'next'
    });
    await createTask(database.pool, makeAuthContext(), {
      content: 'buy groceries',
      context: '@home',
      status: 'inbox'
    });

    const listed = await listTasks(database.pool, makeAuthContext(), {
      status: 'next',
      context: '@dev'
    });

    expect(listed.isOk()).toBe(true);
    expect(listed._unsafeUnwrap()).toMatchObject({
      total: 1,
      items: [
        {
          type: 'task',
          status: 'next',
          metadata: {
            context: '@dev'
          }
        }
      ]
    });
  }, 120_000);

  it('updates and completes tasks with a completion timestamp', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const created = (await createTask(database.pool, makeAuthContext(), {
      content: 'write tests',
      context: '@dev'
    }))._unsafeUnwrap();

    const updated = await updateTask(database.pool, makeAuthContext(), {
      id: created.id,
      version: created.version,
      status: 'next',
      context: '@deep-work',
      metadata: {
        owner: 'ivo'
      } as never
    });

    expect(updated.isOk()).toBe(true);
    expect(updated._unsafeUnwrap()).toMatchObject({
      status: 'next',
      metadata: {
        context: '@deep-work',
        owner: 'ivo'
      }
    });

    const completed = await completeTask(database.pool, makeAuthContext(), {
      id: created.id,
      version: updated._unsafeUnwrap().version
    });

    expect(completed.isOk()).toBe(true);
    const completedTask = completed._unsafeUnwrap();
    expect(completedTask.status).toBe('done');
    expect(typeof completedTask.metadata.completed_at).toBe('string');

    const auditRows = await database.pool.query<{ operation: string }>(
      `
        SELECT operation
        FROM audit_log
        ORDER BY timestamp ASC
      `
    );

    expect(auditRows.rows.map((row) => row.operation)).toContain('task_complete');
  }, 120_000);

  it('lists context-filtered tasks correctly beyond 500 rows', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    for (let index = 0; index < 600; index += 1) {
      await database.pool.query(
        `
          INSERT INTO entities (type, content, visibility, status, metadata)
          VALUES ('task', $1, 'shared', 'next', $2)
        `,
        [
          `task-${index}`,
          JSON.stringify({
            context: index < 550 ? '@dev' : '@other'
          })
        ]
      );
    }

    const listed = await listTasks(database.pool, makeAuthContext(), {
      status: 'next',
      context: '@dev',
      limit: 600
    });

    expect(listed.isOk()).toBe(true);
    expect(listed._unsafeUnwrap()).toMatchObject({
      total: 550
    });
    expect(listed._unsafeUnwrap().items).toHaveLength(550);
  }, 120_000);

  it('excludes archived tasks from listTasks by default', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();

    await createTask(database.pool, auth, {
      content: 'active task', visibility: 'personal'
    });
    const archivedResult = await createTask(database.pool, auth, {
      content: 'archived task', visibility: 'personal'
    });
    expect(archivedResult.isOk()).toBe(true);
    const archived = archivedResult._unsafeUnwrap();
    expect((await softDeleteEntity(database.pool, auth, archived.id)).isOk()).toBe(true);

    const result = await listTasks(database.pool, auth, {});
    expect(result.isOk()).toBe(true);
    const ids = result._unsafeUnwrap().items.map(e => e.id);
    expect(ids).not.toContain(archived.id);
  }, 120_000);

  it('filters features in or out with kind', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();
    const plain = (
      await createTask(database.pool, auth, { content: 'plain task', visibility: 'personal' })
    )._unsafeUnwrap();
    const feature = (
      await createTask(database.pool, auth, {
        content: 'a feature',
        visibility: 'personal',
        metadata: { kind: 'feature' }
      })
    )._unsafeUnwrap();

    const ids = async (kind?: 'task' | 'feature' | 'all') =>
      (await listTasks(database!.pool, auth, { kind, limit: 500 }))
        ._unsafeUnwrap()
        .items.map((entity) => entity.id);

    expect(await ids('task')).toContain(plain.id);
    expect(await ids('task')).not.toContain(feature.id);
    expect(await ids('feature')).toContain(feature.id);
    expect(await ids('feature')).not.toContain(plain.id);
    expect(await ids()).toEqual(expect.arrayContaining([plain.id, feature.id]));
  }, 120_000);

  it('includes archived tasks when includeArchived is true', async () => {
    if (!database) throw new Error('test database not initialized');
    const auth = makeAuthContext();

    const archivedResult = await createTask(database.pool, auth, {
      content: 'archived task', visibility: 'personal'
    });
    expect(archivedResult.isOk()).toBe(true);
    const archived = archivedResult._unsafeUnwrap();
    expect((await softDeleteEntity(database.pool, auth, archived.id)).isOk()).toBe(true);

    const result = await listTasks(database.pool, auth, { includeArchived: true });
    expect(result.isOk()).toBe(true);
    const ids = result._unsafeUnwrap().items.map(e => e.id);
    expect(ids).toContain(archived.id);
  }, 120_000);
});
