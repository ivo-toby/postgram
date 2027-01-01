import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import path from 'node:path';
import type { Pool } from 'pg';

import { createKey } from '../../src/auth/key-service.js';
import type { AuthContext } from '../../src/auth/types.js';
import { chunkText } from '../../src/services/chunking-service.js';
import {
  createEmbeddingService,
  vectorToSql,
  type EmbeddingService
} from '../../src/services/embedding-service.js';
import { saveProviderConfiguration } from '../../src/services/admin-provider-config-service.js';
import { storeEntity } from '../../src/services/entity-service.js';
import type { Entity } from '../../src/types/entities.js';
import {
  createTestDatabase,
  resetTestDatabase,
  type TestDatabase
} from '../helpers/postgres.js';

const execFileAsync = promisify(execFile);
const TSX_BIN = path.resolve('node_modules/.bin/tsx');
const PGM_ADMIN_ENTRYPOINT = path.resolve('src/cli/admin/pgm-admin.ts');

function parseJson(stdout: string): unknown {
  return JSON.parse(stdout.trim());
}

function getCliErrorOutput(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return '';
  }

  const err = error as { stdout?: string; stderr?: string };
  return `${err.stdout ?? ''}\n${err.stderr ?? ''}`;
}

async function runAdmin(args: string[], env: NodeJS.ProcessEnv) {
  return execFileAsync(TSX_BIN, [PGM_ADMIN_ENTRYPOINT, ...args], {
    env: {
      ...process.env,
      ...env
    },
    cwd: process.cwd(),
    maxBuffer: 10_000_000,
    timeout: 120_000
  });
}

async function runAdminFailureOutput(args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  try {
    await runAdmin(args, env);
  } catch (error) {
    return getCliErrorOutput(error);
  }

  throw new Error(`Expected pgm-admin ${args.join(' ')} to fail`);
}

function makeAuthContext(apiKeyId = '00000000-0000-0000-0000-000000000000'): AuthContext {
  return {
    apiKeyId,
    keyName: 'admin-seed',
    clientId: 'admin-seed',
    scopes: ['read', 'write', 'delete'],
    allowedTypes: null,
    allowedVisibility: ['personal', 'work', 'shared'],
    allowedTags: null
  };
}

function getDatabaseUrl(database: TestDatabase): string {
  const options = database.pool.options as {
    host?: string;
    port?: number;
    database?: string;
    user?: string;
    password?: string;
  };

  if (!options.host || !options.port || !options.database || !options.user) {
    throw new Error('test database connection options are incomplete');
  }

  const password = options.password ?? '';
  return `postgresql://${encodeURIComponent(options.user)}:${encodeURIComponent(password)}@${options.host}:${options.port}/${options.database}`;
}

async function seedGroomCandidate(
  database: TestDatabase,
  input: {
    keyId: string;
    clientId: string;
    content: string;
    groomAfter: string;
  }
): Promise<{ id: string }> {
  const auth: AuthContext = {
    ...makeAuthContext(input.keyId),
    clientId: input.clientId,
    allowedVisibility: ['personal']
  };

  const stored = (await storeEntity(database.pool, auth, {
    type: 'memory',
    content: input.content,
    visibility: 'personal',
    metadata: {
      memory_role: 'session_context',
      session_scope: { kind: 'client', client_id: input.clientId },
      groom_after: input.groomAfter
    }
  }))._unsafeUnwrap();

  return { id: stored.id };
}

async function seedChunksFor(
  pool: Pool,
  embeddingService: EmbeddingService,
  entity: Pick<Entity, 'id' | 'content'>
): Promise<void> {
  const drafts = chunkText(entity.content ?? '');
  if (drafts.length === 0) return;

  const modelResult = await pool.query<{ id: string }>(
    'SELECT id FROM embedding_models WHERE is_active = true LIMIT 1'
  );
  const modelId = modelResult.rows[0]?.id;
  if (!modelId) throw new Error('no active embedding model in test db');

  const embeddings = await embeddingService.embedBatch(drafts.map((draft) => draft.content));
  for (const draft of drafts) {
    const embedding = embeddings[draft.chunkIndex];
    if (!embedding) throw new Error('missing embedding for chunk');
    await pool.query(
      `
        INSERT INTO chunks (entity_id, chunk_index, content, embedding, model_id, token_count)
        VALUES ($1, $2, $3, $4::vector, $5, $6)
      `,
      [
        entity.id,
        draft.chunkIndex,
        draft.content,
        vectorToSql(embedding),
        modelId,
        draft.tokenCount
      ]
    );
  }
}

type StubOllamaChat = {
  url: string;
  calls: Array<{ model: string; messages: Array<{ role: string; content: string }> }>;
  close: () => Promise<void>;
};

async function startStubOllamaChat(responseContent: string): Promise<StubOllamaChat> {
  const calls: StubOllamaChat['calls'] = [];

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      if (req.method !== 'POST' || req.url !== '/api/chat') {
        res.statusCode = 404;
        res.end();
        return;
      }

      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
      };
      calls.push(body);

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ message: { content: responseContent } }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('stub Ollama chat server failed to bind');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    calls,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      })
  };
}

describe('pgm-admin CLI', () => {
  let database: TestDatabase | undefined;

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    await resetTestDatabase(database.pool);
  });

  afterAll(async () => {
    if (database) {
      await database.close();
    }
  });

  it('uses the last applied admin embedding settings as the migration target', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const saved = await saveProviderConfiguration(database.pool, {
      settings: {
        EMBEDDING_PROVIDER: 'openai',
        EMBEDDING_MODEL: 'text-embedding-3-small',
        EMBEDDING_DIMENSIONS: 1536
      }
    });
    expect(saved.isOk()).toBe(true);

    await database.pool.query(
      `
        UPDATE admin_runtime_settings
        SET state = 'applied',
            applied_value = value,
            applied_version = applied_version + 1,
            applied_at = now()
        WHERE key = ANY($1::text[])
      `,
      [
        [
          'EMBEDDING_PROVIDER',
          'EMBEDDING_MODEL',
          'EMBEDDING_DIMENSIONS'
        ]
      ]
    );

    const pendingEdit = await saveProviderConfiguration(database.pool, {
      settings: {
        EMBEDDING_PROVIDER: 'ollama',
        EMBEDDING_MODEL: 'bge-m3',
        EMBEDDING_DIMENSIONS: 1024
      }
    });
    expect(pendingEdit.isOk()).toBe(true);

    const result = await runAdmin(
      [
        '--json',
        'embeddings',
        'migrate',
        '--target-dimensions',
        '1536',
        '--dry-run'
      ],
      {
        DATABASE_URL: getDatabaseUrl(database),
        OPENAI_API_KEY: 'sk-admin-migration-target-test',
        EMBEDDING_PROVIDER: 'ollama',
        EMBEDDING_MODEL: 'bge-m3',
        EMBEDDING_DIMENSIONS: '1024'
      }
    );

    expect(parseJson(result.stdout)).toMatchObject({
      dryRun: true,
      target: {
        provider: 'openai',
        name: 'text-embedding-3-small',
        dimensions: 1536
      }
    });
  }, 15_000);

  it('refuses an empty --tags instead of creating an unrestricted key', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }
    const env = { DATABASE_URL: database.connectionString };

    for (const tags of [',', '']) {
      const output = await runAdminFailureOutput(
        ['key', 'create', '--name', 'empty-tags', '--tags', tags],
        env
      );
      expect(output).toContain('at least one tag');
    }
    const keys = await database.pool.query(
      "SELECT 1 FROM api_keys WHERE name = 'empty-tags'"
    );
    expect(keys.rowCount).toBe(0);
  }, 120_000);

  it('creates, lists, revokes keys, and emits audit rows for admin actions', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const createResult = await runAdmin(
      [
        'key',
        'create',
        '--name',
        'admin-alpha',
        '--client-id',
        'codex-desktop',
        '--scopes',
        'read,write',
        '--visibility',
        'shared,work',
        '--json'
      ],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const createdBody = parseJson(createResult.stdout) as {
      plaintextKey: string;
      record: { id: string; clientId: string; keyHash: string; isActive: boolean };
    };
    expect(createdBody.plaintextKey).toMatch(/^pgm-admin-alpha-/);
    expect(createdBody.record.clientId).toBe('codex-desktop');
    expect(createdBody.record.keyHash).not.toContain(createdBody.plaintextKey);
    expect(createdBody.record.isActive).toBe(true);

    const listResult = await runAdmin(
      ['key', 'list', '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const listBody = parseJson(listResult.stdout) as {
      keys: Array<{ id: string; name: string; clientId: string; isActive: boolean }>;
    };
    expect(listBody.keys).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: createdBody.record.id,
          name: 'admin-alpha',
          clientId: 'codex-desktop',
          isActive: true
        })
      ])
    );

    const auditBefore = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM audit_log'
    );

    const revokeResult = await runAdmin(
      ['key', 'revoke', createdBody.record.id, '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const revokeBody = parseJson(revokeResult.stdout) as {
      revoked: boolean;
      id: string;
    };
    expect(revokeBody).toEqual({
      revoked: true,
      id: createdBody.record.id
    });

    const auditResult = await runAdmin(
      ['audit', '--operation', 'key.create,key.revoke', '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const auditBody = parseJson(auditResult.stdout) as {
      entries: Array<{ operation: string }>;
    };
    expect(auditBody.entries.map((entry) => entry.operation)).toEqual(
      expect.arrayContaining(['key.create', 'key.revoke'])
    );

    const auditAfter = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM audit_log'
    );
    expect(Number(auditAfter.rows[0]?.count ?? '0')).toBeGreaterThanOrEqual(
      Number(auditBefore.rows[0]?.count ?? '0') + 2
    );

    const revokedRow = await database.pool.query<{ is_active: boolean }>(
      'SELECT is_active FROM api_keys WHERE id = $1',
      [createdBody.record.id]
    );
    expect(revokedRow.rows[0]?.is_active).toBe(false);
  }, 120_000);

  it('lists and switches embedding models and reports system stats', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `stats-${crypto.randomUUID()}`,
      scopes: ['read']
    }))._unsafeUnwrap();
    const seededEntity = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'seeded memory for stats'
    }))._unsafeUnwrap();

    const insertedModel = await database.pool.query<{ id: string }>(
      `
        INSERT INTO embedding_models (
          name,
          provider,
          dimensions,
          chunk_size,
          chunk_overlap,
          is_active
        )
        VALUES ($1, $2, $3, $4, $5, false)
        RETURNING id
      `,
      ['alternate-model', 'openai', 1536, 300, 100]
    );
    const targetModelId = insertedModel.rows[0]?.id;
    if (!targetModelId) {
      throw new Error('failed to seed embedding model');
    }

    const listBeforeResult = await runAdmin(
      ['model', 'list', '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const listBefore = parseJson(listBeforeResult.stdout) as {
      models: Array<{ id: string; isActive: boolean }>;
    };
    expect(listBefore.models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ isActive: true })
      ])
    );

    const auditBefore = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM audit_log'
    );

    const setActiveResult = await runAdmin(
      ['model', 'set-active', targetModelId, '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const setActiveBody = parseJson(setActiveResult.stdout) as {
      model: { id: string; isActive: boolean; name: string };
    };
    expect(setActiveBody.model.id).toBe(targetModelId);
    expect(setActiveBody.model.isActive).toBe(true);

    const listAfterResult = await runAdmin(
      ['model', 'list', '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const listAfter = parseJson(listAfterResult.stdout) as {
      models: Array<{ id: string; isActive: boolean }>;
    };
    expect(listAfter.models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: targetModelId, isActive: true })
      ])
    );

    const statsResult = await runAdmin(
      ['stats', '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    const statsBody = parseJson(statsResult.stdout) as {
      entityCounts: Record<string, number>;
      chunkCount: number;
      keyCount: number;
    };
    expect(statsBody).toMatchObject({
      entityCounts: {
        memory: 1
      },
      chunkCount: 0,
      keyCount: 1
    });

    const auditAfter = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM audit_log'
    );
    expect(Number(auditAfter.rows[0]?.count ?? '0')).toBe(
      Number(auditBefore.rows[0]?.count ?? '0') + 3
    );

    expect(seededKey.record.id).toBeTruthy();
    expect(seededEntity.id).toBeTruthy();
  }, 120_000);

  it('re-embeds entities by clearing chunks and marking them pending', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `reembed-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const stored = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'memory that needs re-embedding'
    }))._unsafeUnwrap();

    const { createEnrichmentWorker } = await import(
      '../../src/services/enrichment-worker.js'
    );
    const { createEmbeddingService } = await import(
      '../../src/services/embedding-service.js'
    );
    const worker = createEnrichmentWorker({
      pool: database.pool,
      embeddingService: createEmbeddingService()
    });
    await worker.runOnce();

    const chunksBefore = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM chunks WHERE entity_id = $1',
      [stored.id]
    );
    expect(Number(chunksBefore.rows[0]?.count ?? '0')).toBeGreaterThan(0);

    const reembedResult = await runAdmin(
      ['reembed', '--all', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const reembedBody = parseJson(reembedResult.stdout) as {
      markedCount: number;
    };
    expect(reembedBody.markedCount).toBeGreaterThanOrEqual(1);

    const chunksAfter = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM chunks WHERE entity_id = $1',
      [stored.id]
    );
    expect(Number(chunksAfter.rows[0]?.count ?? '0')).toBe(0);

    const entityRow = await database.pool.query<{
      enrichment_status: string;
      enrichment_attempts: number;
    }>(
      'SELECT enrichment_status, enrichment_attempts FROM entities WHERE id = $1',
      [stored.id]
    );
    expect(entityRow.rows[0]?.enrichment_status).toBe('pending');
    expect(entityRow.rows[0]?.enrichment_attempts).toBe(0);

    const auditRows = await database.pool.query<{ operation: string }>(
      "SELECT operation FROM audit_log WHERE operation = 'reembed.start' ORDER BY timestamp DESC LIMIT 1"
    );
    expect(auditRows.rows[0]?.operation).toBe('reembed.start');
  }, 120_000);

  it('re-extracts entities by resetting extraction_status and clearing errors', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `reextract-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const stored = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'memory that needs re-extraction'
    }))._unsafeUnwrap();

    // Simulate a prior failed extraction with an error message.
    await database.pool.query(
      `UPDATE entities
       SET extraction_status = 'failed',
           extraction_error = 'llm timed out'
       WHERE id = $1`,
      [stored.id]
    );

    const reextractResult = await runAdmin(
      ['reextract', '--all', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const reextractBody = parseJson(reextractResult.stdout) as {
      markedCount: number;
    };
    expect(reextractBody.markedCount).toBeGreaterThanOrEqual(1);

    const entityRow = await database.pool.query<{
      extraction_status: string;
      extraction_error: string | null;
    }>(
      'SELECT extraction_status, extraction_error FROM entities WHERE id = $1',
      [stored.id]
    );
    expect(entityRow.rows[0]?.extraction_status).toBe('pending');
    expect(entityRow.rows[0]?.extraction_error).toBeNull();

    const auditRows = await database.pool.query<{ operation: string }>(
      "SELECT operation FROM audit_log WHERE operation = 'reextract.start' ORDER BY timestamp DESC LIMIT 1"
    );
    expect(auditRows.rows[0]?.operation).toBe('reextract.start');
  }, 120_000);

  it('reextract skips archived and auto-created entities', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `scope-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const active = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'normal entity that should be reextracted'
    }))._unsafeUnwrap();
    const archived = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'archived entity that should NOT be touched'
    }))._unsafeUnwrap();
    await database.pool.query(
      "UPDATE entities SET status = 'archived', extraction_status = 'completed' WHERE id = $1",
      [archived.id]
    );

    // Simulate an auto-created stub — should also be skipped to prevent loop.
    const autoStub = await database.pool.query<{ id: string }>(
      `INSERT INTO entities (type, content, visibility, enrichment_status, extraction_status, tags)
       VALUES ('person', 'Alice', 'shared', 'completed', NULL, ARRAY['auto-created'])
       RETURNING id`
    );

    // Ensure the active entity is in a post-extraction state so we can verify it resets.
    await database.pool.query(
      "UPDATE entities SET extraction_status = 'completed' WHERE id = $1",
      [active.id]
    );

    const result = await runAdmin(
      ['reextract', '--all', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as { markedCount: number };
    expect(body.markedCount).toBe(1);

    const rows = await database.pool.query<{
      id: string;
      extraction_status: string | null;
    }>(
      'SELECT id, extraction_status FROM entities WHERE id = ANY($1)',
      [[active.id, archived.id, autoStub.rows[0]!.id]]
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r]));
    expect(byId[active.id]?.extraction_status).toBe('pending');
    expect(byId[archived.id]?.extraction_status).toBe('completed');
    expect(byId[autoStub.rows[0]!.id]?.extraction_status).toBeNull();

    // --include-auto-created re-queues auto-created stubs (archived still skipped).
    const forced = await runAdmin(
      ['reextract', '--all', '--include-auto-created', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const forcedBody = parseJson(forced.stdout) as { markedCount: number };
    expect(forcedBody.markedCount).toBe(2);

    const after = await database.pool.query<{
      id: string;
      extraction_status: string | null;
    }>(
      'SELECT id, extraction_status FROM entities WHERE id = ANY($1)',
      [[archived.id, autoStub.rows[0]!.id]]
    );
    const afterById = Object.fromEntries(after.rows.map((r) => [r.id, r]));
    expect(afterById[archived.id]?.extraction_status).toBe('completed');
    expect(afterById[autoStub.rows[0]!.id]?.extraction_status).toBe('pending');
  }, 120_000);

  it('reextract --show-skipped reports per-category skipped counts', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `skipped-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    // 1 normal entity (will be marked), 1 archived, 1 auto-created, 1 skipped.
    // The
    // no-content bucket is harder to seed via storeEntity (it requires
    // content), so a direct insert with NULL content covers that case.
    const active = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'normal entity that should be reextracted'
    }))._unsafeUnwrap();
    const archived = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'archived entity'
    }))._unsafeUnwrap();
    await database.pool.query(
      "UPDATE entities SET status = 'archived' WHERE id = $1",
      [archived.id]
    );
    await database.pool.query(
      `INSERT INTO entities (type, content, visibility, enrichment_status, extraction_status, tags)
       VALUES ('memory', 'Bob', 'shared', 'completed', 'completed', ARRAY['auto-created'])`
    );
    await database.pool.query(
      `INSERT INTO entities (type, content, visibility, enrichment_status, extraction_status)
       VALUES ('memory', NULL, 'shared', 'completed', 'completed')`
    );
    await database.pool.query(
      `INSERT INTO entities (type, content, visibility, enrichment_status, extraction_status)
       VALUES ('memory', 'opted out of extraction', 'shared', 'completed', 'skipped')`
    );

    const result = await runAdmin(
      ['reextract', '--type', 'memory', '--show-skipped', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as {
      markedCount: number;
      skipped: {
        noContent: number;
        archived: number;
        autoCreated: number;
        skippedExtraction: number;
      };
    };
    expect(body.markedCount).toBeGreaterThanOrEqual(1);
    expect(body.skipped.archived).toBeGreaterThanOrEqual(1);
    expect(body.skipped.autoCreated).toBeGreaterThanOrEqual(1);
    expect(body.skipped.noContent).toBeGreaterThanOrEqual(1);
    expect(body.skipped.skippedExtraction).toBeGreaterThanOrEqual(1);

    // Ensure the active entity was the one marked.
    const entityRow = await database.pool.query<{ extraction_status: string }>(
      'SELECT extraction_status FROM entities WHERE id = $1',
      [active.id]
    );
    expect(entityRow.rows[0]?.extraction_status).toBe('pending');
  }, 120_000);

  it('validate-edges returns a structured --json error when extraction is not configured', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    // EXTRACTION_ENABLED unset → handleCliFailure should produce a
    // structured JSON payload on stdout and exit non-zero. Without the fix,
    // loadConfig/createLlmProvider failures would throw uncaught.
    let exitCode: number | null = null;
    let stdout = '';
    try {
      await runAdmin(['validate-edges', '--json'], {
        DATABASE_URL: databaseUrl,
        EXTRACTION_ENABLED: 'false',
        OPENAI_API_KEY: 'sk-test-fake' // satisfy loadConfig's superRefine
      });
    } catch (error) {
      const err = error as { code: number; stdout: string };
      exitCode = err.code;
      stdout = err.stdout;
    }
    expect(exitCode).toBe(1);
    const parsed = JSON.parse(stdout.trim()) as {
      error: { code: string; message: string };
    };
    expect(parsed.error.message).toMatch(/EXTRACTION_ENABLED/);
  }, 120_000);

  it('reextract --clean-edges deletes prior llm-extraction edges', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `clean-edges-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const src = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory', content: 'source'
    }))._unsafeUnwrap();
    const tgt = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'project', content: 'target'
    }))._unsafeUnwrap();

    await database.pool.query(
      `INSERT INTO edges (source_id, target_id, relation, source, confidence)
       VALUES ($1, $2, 'involves', 'llm-extraction', 0.9),
              ($1, $2, 'part_of',  'manual',         1.0)`,
      [src.id, tgt.id]
    );

    const result = await runAdmin(
      ['reextract', '--all', '--clean-edges', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as {
      markedCount: number;
      deletedEdges: number;
    };
    expect(body.deletedEdges).toBe(1);

    const remaining = await database.pool.query<{ source: string }>(
      'SELECT source FROM edges'
    );
    expect(remaining.rows).toHaveLength(1);
    expect(remaining.rows[0]?.source).toBe('manual');
  }, 120_000);

  it('reextract --only-failed re-queues only failed entities', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `reextract-failed-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const failed = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'entity that failed extraction'
    }))._unsafeUnwrap();
    const completed = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'entity that succeeded extraction'
    }))._unsafeUnwrap();
    const failedTask = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'task',
      content: 'task that failed extraction'
    }))._unsafeUnwrap();

    await database.pool.query(
      `UPDATE entities
       SET extraction_status = 'failed',
           extraction_error = 'llm timed out'
       WHERE id = $1`,
      [failed.id]
    );
    await database.pool.query(
      "UPDATE entities SET extraction_status = 'completed' WHERE id = $1",
      [completed.id]
    );
    await database.pool.query(
      "UPDATE entities SET extraction_status = 'failed' WHERE id = $1",
      [failedTask.id]
    );

    const result = await runAdmin(
      ['reextract', '--type', 'memory', '--only-failed', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as { markedCount: number };
    expect(body.markedCount).toBe(1);

    const rows = await database.pool.query<{
      id: string;
      extraction_status: string | null;
      extraction_error: string | null;
    }>(
      'SELECT id, extraction_status, extraction_error FROM entities WHERE id = ANY($1)',
      [[failed.id, completed.id, failedTask.id]]
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r]));
    expect(byId[failed.id]?.extraction_status).toBe('pending');
    expect(byId[failed.id]?.extraction_error).toBeNull();
    expect(byId[completed.id]?.extraction_status).toBe('completed');
    expect(byId[failedTask.id]?.extraction_status).toBe('failed');

    const auditRows = await database.pool.query<{
      details: { onlyFailed: boolean; type: string };
    }>(
      "SELECT details FROM audit_log WHERE operation = 'reextract.start' ORDER BY timestamp DESC LIMIT 1"
    );
    expect(auditRows.rows[0]?.details.onlyFailed).toBe(true);
    expect(auditRows.rows[0]?.details.type).toBe('memory');
  }, 120_000);

  it('reextract --id re-queues a single entity', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `reextract-id-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const target = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'this single entity should be re-extracted'
    }))._unsafeUnwrap();
    const other = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'this entity should NOT be touched'
    }))._unsafeUnwrap();
    await database.pool.query(
      "UPDATE entities SET extraction_status = 'completed' WHERE id IN ($1, $2)",
      [target.id, other.id]
    );

    const result = await runAdmin(
      ['reextract', '--id', target.id, '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as { markedCount: number };
    expect(body.markedCount).toBe(1);

    const rows = await database.pool.query<{
      id: string;
      extraction_status: string | null;
    }>(
      'SELECT id, extraction_status FROM entities WHERE id = ANY($1)',
      [[target.id, other.id]]
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r]));
    expect(byId[target.id]?.extraction_status).toBe('pending');
    expect(byId[other.id]?.extraction_status).toBe('completed');
  }, 120_000);

  it('reextract does not re-queue skipped extraction entities', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `reextract-skipped-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const skipped = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'interaction',
      content: 'this import is a permanent extraction opt-out',
      skipExtraction: true
    } as never))._unsafeUnwrap();

    const allResult = await runAdmin(
      ['reextract', '--all', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const allBody = parseJson(allResult.stdout) as { markedCount: number };
    expect(allBody.markedCount).toBe(0);

    const idResult = await runAdmin(
      ['reextract', '--id', skipped.id, '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const idBody = parseJson(idResult.stdout) as { markedCount: number };
    expect(idBody.markedCount).toBe(0);

    const row = await database.pool.query<{ extraction_status: string | null }>(
      'SELECT extraction_status FROM entities WHERE id = $1',
      [skipped.id]
    );
    expect(row.rows[0]?.extraction_status).toBe('skipped');
  }, 120_000);

  it('reextract --id rejects malformed UUIDs before touching the DB', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    let stdout = '';
    try {
      await runAdmin(['reextract', '--id', 'not-a-uuid', '--json'], {
        DATABASE_URL: databaseUrl
      });
      throw new Error('expected non-zero exit');
    } catch (err) {
      stdout = (err as { stdout?: string }).stdout ?? '';
    }
    expect(stdout).toMatch(/must be a valid UUID/);
  }, 120_000);

  it('reextract --limit caps the number of entities marked', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `reextract-limit-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    // Create five entities; --limit 2 should mark only two.
    for (let i = 0; i < 5; i++) {
      (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
        type: 'memory',
        content: `entity ${i}`
      }))._unsafeUnwrap();
    }
    await database.pool.query(
      "UPDATE entities SET extraction_status = 'completed'"
    );

    const result = await runAdmin(
      ['reextract', '--all', '--limit', '2', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as { markedCount: number };
    expect(body.markedCount).toBe(2);

    const pendingCount = await database.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM entities WHERE extraction_status = 'pending'"
    );
    expect(Number(pendingCount.rows[0]!.count)).toBe(2);
  }, 120_000);

  it('reextract --limit rejects non-positive values', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    let stdout = '';
    try {
      await runAdmin(['reextract', '--all', '--limit', '0', '--json'], {
        DATABASE_URL: databaseUrl
      });
      throw new Error('expected non-zero exit');
    } catch (err) {
      stdout = (err as { stdout?: string }).stdout ?? '';
    }
    expect(stdout).toMatch(/must be a positive integer/);
  }, 120_000);

  it('improve-graph queues selected entities and stores model/provider override', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `improve-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const source = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'Alice helped review the change to the auth subsystem and signed off'
    }))._unsafeUnwrap();
    const other = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'unrelated entity'
    }))._unsafeUnwrap();
    await database.pool.query(
      "UPDATE entities SET extraction_status = 'completed'"
    );

    const result = await runAdmin(
      [
        'improve-graph',
        '--id', source.id,
        '--model', 'claude-sonnet-4-6',
        '--provider', 'anthropic',
        '--json'
      ],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as {
      markedCount: number;
      model: string | null;
      provider: string | null;
    };
    expect(body.markedCount).toBe(1);
    expect(body.model).toBe('claude-sonnet-4-6');
    expect(body.provider).toBe('anthropic');

    const rows = await database.pool.query<{
      id: string;
      extraction_status: string | null;
      extraction_model_override: string | null;
      extraction_provider_override: string | null;
    }>(
      `SELECT id, extraction_status,
              extraction_model_override, extraction_provider_override
       FROM entities WHERE id = ANY($1)`,
      [[source.id, other.id]]
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r]));
    expect(byId[source.id]).toMatchObject({
      extraction_status: 'pending',
      extraction_model_override: 'claude-sonnet-4-6',
      extraction_provider_override: 'anthropic'
    });
    // Other entity untouched: still completed, no override.
    expect(byId[other.id]).toMatchObject({
      extraction_status: 'completed',
      extraction_model_override: null,
      extraction_provider_override: null
    });

    const auditRows = await database.pool.query<{
      operation: string;
      details: { markedCount: number; model: string };
    }>(
      "SELECT operation, details FROM audit_log WHERE operation = 'improve-graph.queue' ORDER BY timestamp DESC LIMIT 1"
    );
    expect(auditRows.rows[0]?.operation).toBe('improve-graph.queue');
    expect(auditRows.rows[0]?.details.model).toBe('claude-sonnet-4-6');
  }, 120_000);

  it('improve-graph without --model leaves override columns null (worker uses env default)', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `improve-noopt-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const source = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'entity to be improved with default model'
    }))._unsafeUnwrap();
    await database.pool.query(
      "UPDATE entities SET extraction_status = 'completed' WHERE id = $1",
      [source.id]
    );

    await runAdmin(
      ['improve-graph', '--id', source.id, '--json'],
      { DATABASE_URL: databaseUrl }
    );

    const row = await database.pool.query<{
      extraction_status: string | null;
      extraction_model_override: string | null;
      extraction_provider_override: string | null;
    }>(
      `SELECT extraction_status, extraction_model_override, extraction_provider_override
       FROM entities WHERE id = $1`,
      [source.id]
    );
    expect(row.rows[0]).toMatchObject({
      extraction_status: 'pending',
      extraction_model_override: null,
      extraction_provider_override: null
    });
  }, 120_000);

  it('improve-graph does not queue skipped extraction entities', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `improve-skipped-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const skipped = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'interaction',
      content: 'this import should not be improved into graph extraction',
      skipExtraction: true
    } as never))._unsafeUnwrap();

    const allResult = await runAdmin(
      ['improve-graph', '--all', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const allBody = parseJson(allResult.stdout) as { markedCount: number };
    expect(allBody.markedCount).toBe(0);

    const idResult = await runAdmin(
      ['improve-graph', '--id', skipped.id, '--model', 'local-test', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const idBody = parseJson(idResult.stdout) as { markedCount: number };
    expect(idBody.markedCount).toBe(0);

    const row = await database.pool.query<{
      extraction_status: string | null;
      extraction_model_override: string | null;
    }>(
      'SELECT extraction_status, extraction_model_override FROM entities WHERE id = $1',
      [skipped.id]
    );
    expect(row.rows[0]).toMatchObject({
      extraction_status: 'skipped',
      extraction_model_override: null
    });
  }, 120_000);

  it('improve-graph --clean-edges deletes prior llm-extraction edges for queued rows', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `improve-clean-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const source = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'source for improve-graph clean-edges test'
    }))._unsafeUnwrap();
    const target = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'person',
      content: 'Alice'
    }))._unsafeUnwrap();
    await database.pool.query(
      `INSERT INTO edges (source_id, target_id, relation, confidence, source)
       VALUES ($1, $2, 'mentioned_in', 0.9, 'llm-extraction')`,
      [source.id, target.id]
    );

    const result = await runAdmin(
      ['improve-graph', '--id', source.id, '--clean-edges', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as {
      markedCount: number;
      deletedEdges: number;
    };
    expect(body.markedCount).toBe(1);
    expect(body.deletedEdges).toBe(1);

    const remaining = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM edges WHERE source_id = $1`,
      [source.id]
    );
    expect(Number(remaining.rows[0]!.count)).toBe(0);
  }, 120_000);

  it('improve-graph rejects --provider values outside the allowed list', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    let stdout = '';
    try {
      await runAdmin(
        ['improve-graph', '--all', '--provider', 'mistral', '--json'],
        { DATABASE_URL: databaseUrl }
      );
      throw new Error('expected non-zero exit');
    } catch (err) {
      stdout = (err as { stdout?: string }).stdout ?? '';
    }
    expect(stdout).toMatch(/--provider must be one of/);
  }, 120_000);

  it('reembed --only-failed re-queues only failed entities', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `reembed-failed-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const failed = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'entity that failed enrichment'
    }))._unsafeUnwrap();
    const completed = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory',
      content: 'entity that succeeded enrichment'
    }))._unsafeUnwrap();
    const failedTask = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'task',
      content: 'task that failed enrichment'
    }))._unsafeUnwrap();

    await database.pool.query(
      `UPDATE entities
       SET enrichment_status = 'failed',
           enrichment_attempts = 3
       WHERE id = $1`,
      [failed.id]
    );
    await database.pool.query(
      `UPDATE entities
       SET enrichment_status = 'completed',
           enrichment_attempts = 1
       WHERE id = $1`,
      [completed.id]
    );
    await database.pool.query(
      `UPDATE entities
       SET enrichment_status = 'failed',
           enrichment_attempts = 3
       WHERE id = $1`,
      [failedTask.id]
    );

    const result = await runAdmin(
      ['reembed', '--type', 'memory', '--only-failed', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as { markedCount: number };
    expect(body.markedCount).toBe(1);

    const rows = await database.pool.query<{
      id: string;
      enrichment_status: string | null;
      enrichment_attempts: number;
    }>(
      'SELECT id, enrichment_status, enrichment_attempts FROM entities WHERE id = ANY($1)',
      [[failed.id, completed.id, failedTask.id]]
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r]));
    expect(byId[failed.id]?.enrichment_status).toBe('pending');
    expect(byId[failed.id]?.enrichment_attempts).toBe(0);
    expect(byId[completed.id]?.enrichment_status).toBe('completed');
    expect(byId[completed.id]?.enrichment_attempts).toBe(1);
    expect(byId[failedTask.id]?.enrichment_status).toBe('failed');
    expect(byId[failedTask.id]?.enrichment_attempts).toBe(3);

    const auditRows = await database.pool.query<{
      details: { onlyFailed: boolean; type: string };
    }>(
      "SELECT details FROM audit_log WHERE operation = 'reembed.start' ORDER BY timestamp DESC LIMIT 1"
    );
    expect(auditRows.rows[0]?.details.onlyFailed).toBe(true);
    expect(auditRows.rows[0]?.details.type).toBe('memory');
  }, 120_000);

  it('memory groom archives eligible session context for one client', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    const seededKey = (await createKey(database.pool, {
      name: `memory-groom-${crypto.randomUUID()}`,
      clientId: 'codex',
      scopes: ['read', 'write', 'delete'],
      allowedVisibility: ['personal']
    }))._unsafeUnwrap();
    const auth: AuthContext = {
      ...makeAuthContext(seededKey.record.id),
      clientId: 'codex',
      allowedVisibility: ['personal']
    };

    const eligible = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'eligible session context',
      visibility: 'personal',
      metadata: {
        memory_role: 'session_context',
        session_scope: { kind: 'client', client_id: 'codex' },
        groom_after: '2026-01-01T00:00:00.000Z'
      }
    }))._unsafeUnwrap();
    const otherClient = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'other client context',
      visibility: 'personal',
      metadata: {
        memory_role: 'session_context',
        session_scope: { kind: 'client', client_id: 'talon' },
        groom_after: '2026-01-01T00:00:00.000Z'
      }
    }))._unsafeUnwrap();

    const dryRun = await runAdmin(
      ['memory', 'groom', '--client-id', 'codex', '--dry-run', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const dryRunBody = parseJson(dryRun.stdout) as {
      dryRun: boolean;
      archived: number;
      promoted: number;
      skipped: number;
      mode: string;
      eligible: Array<{ id: string }>;
    };
    expect(dryRunBody).toMatchObject({
      dryRun: true,
      archived: 0,
      promoted: 0,
      skipped: 0,
      mode: 'archive'
    });
    expect(dryRunBody.eligible.map((entry) => entry.id)).toEqual([eligible.id]);

    const result = await runAdmin(
      ['memory', 'groom', '--client-id', 'codex', '--yes', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as {
      dryRun: boolean;
      archived: number;
      promoted: number;
      skipped: number;
      mode: string;
      scope: { kind: string; clientId?: string };
      olderThan: string;
      limit: number | null;
      promotions: Array<{ sourceId: string; durableId: string }>;
    };
    expect(body).toMatchObject({
      dryRun: false,
      archived: 1,
      promoted: 0,
      skipped: 0,
      mode: 'archive',
      olderThan: '7d',
      limit: null,
      scope: { kind: 'client', clientId: 'codex' },
      promotions: []
    });

    const rows = await database.pool.query<{ id: string; status: string | null }>(
      'SELECT id, status FROM entities WHERE id = ANY($1)',
      [[eligible.id, otherClient.id]]
    );
    const byId = Object.fromEntries(rows.rows.map((row) => [row.id, row.status]));
    expect(byId[eligible.id]).toBe('archived');
    expect(byId[otherClient.id]).toBeNull();
  }, 120_000);

  it('memory groom requires exactly one scope flag', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const neitherError = await runAdminFailureOutput(['memory', 'groom', '--dry-run', '--json'], {
      DATABASE_URL: databaseUrl
    });
    expect(neitherError).toContain('Specify exactly one of --client-id <id> or --all-clients');

    const bothError = await runAdminFailureOutput(
      ['memory', 'groom', '--client-id', 'codex', '--all-clients', '--dry-run', '--json'],
      {
        DATABASE_URL: databaseUrl
      }
    );
    expect(bothError).toContain('Specify exactly one of --client-id <id> or --all-clients');
  }, 120_000);

  it('memory groom dry-run can assess all clients with an explicit age window', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    const codexKey = (await createKey(database.pool, {
      name: `memory-groom-codex-${crypto.randomUUID()}`,
      clientId: 'codex',
      scopes: ['read', 'write', 'delete'],
      allowedVisibility: ['personal']
    }))._unsafeUnwrap();
    const talonKey = (await createKey(database.pool, {
      name: `memory-groom-talon-${crypto.randomUUID()}`,
      clientId: 'talon',
      scopes: ['read', 'write', 'delete'],
      allowedVisibility: ['personal']
    }))._unsafeUnwrap();

    const codexCandidate = await seedGroomCandidate(database, {
      keyId: codexKey.record.id,
      clientId: 'codex',
      content: 'codex session context eligible for all-client grooming',
      groomAfter: '2026-01-01T00:00:00.000Z'
    });
    const talonCandidate = await seedGroomCandidate(database, {
      keyId: talonKey.record.id,
      clientId: 'talon',
      content: 'talon session context eligible for all-client grooming',
      groomAfter: '2026-01-01T00:00:00.000Z'
    });

    const dryRun = await runAdmin(
      ['memory', 'groom', '--all-clients', '--older-than', '0d', '--dry-run', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(dryRun.stdout) as {
      dryRun: boolean;
      scope: { kind: string };
      olderThan: string;
      eligible: Array<{ id: string; metadata: Record<string, unknown> }>;
    };

    expect(body).toMatchObject({
      dryRun: true,
      scope: { kind: 'all_clients' },
      olderThan: '0d'
    });
    expect(body.eligible.map((entry) => entry.id)).toEqual(
      expect.arrayContaining([codexCandidate.id, talonCandidate.id])
    );
    expect(
      new Set(
        body.eligible.map((entry) => {
          const sessionScope = entry.metadata.session_scope as { client_id?: string } | undefined;
          return sessionScope?.client_id;
        })
      )
    ).toEqual(new Set(['codex', 'talon']));
  }, 120_000);

  it('memory groom rejects invalid older-than durations with guidance', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const negativeError = await runAdminFailureOutput(
      ['memory', 'groom', '--client-id', 'codex', '--older-than', '-1d', '--dry-run', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    expect(negativeError).toContain("Invalid duration '-1d'");
    expect(negativeError).toContain("Use format like '30m', '4h', or '7d'");

    const weekError = await runAdminFailureOutput(
      ['memory', 'groom', '--client-id', 'codex', '--older-than', '1w', '--dry-run', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    expect(weekError).toContain("Invalid duration '1w'");
    expect(weekError).toContain("Use format like '30m', '4h', or '7d'");
  }, 120_000);

  it('memory groom-durable previews durable candidates in dry-run mode', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    const seededKey = (await createKey(database.pool, {
      name: `durable-groom-preview-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete'],
      allowedVisibility: ['personal']
    }))._unsafeUnwrap();
    const auth = makeAuthContext(seededKey.record.id);

    const eligible = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Durable memory eligible for CLI preview.',
      visibility: 'personal',
      tags: ['postgram', 'cleanup'],
      metadata: {
        memory_role: 'durable_memory',
        topic: 'cli-durable-preview'
      }
    }))._unsafeUnwrap();
    await database.pool.query(
      "UPDATE entities SET created_at = '2026-04-01T00:00:00.000Z' WHERE id = $1",
      [eligible.id]
    );

    await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Session context excluded from durable CLI preview.',
      visibility: 'personal',
      tags: ['postgram', 'cleanup'],
      metadata: {
        memory_role: 'session_context',
        session_scope: { kind: 'client', client_id: 'codex' },
        topic: 'cli-durable-preview'
      }
    });

    const dryRun = await runAdmin(
      [
        'memory',
        'groom-durable',
        '--dry-run',
        '--older-than',
        '0d',
        '--topic',
        'cli-durable-preview',
        '--tag',
        'cleanup',
        '--json'
      ],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(dryRun.stdout) as {
      dryRun: boolean;
      mode: string;
      eligible: Array<{ id: string }>;
      outcomes: Array<{ id: string; outcome: string }>;
    };

    expect(body).toMatchObject({
      dryRun: true,
      mode: 'review'
    });
    expect(body.eligible.map((entry) => entry.id)).toEqual([eligible.id]);
    expect(body.outcomes).toEqual([]);
  }, 120_000);

  it('memory groom-durable marks durable candidates and emits audit rows', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    const stub = await startStubOllamaChat(
      JSON.stringify({
        outcome: 'needs_grooming',
        reason: 'Stable outcome is mixed with stale execution detail.',
        suggested_action: 'distill',
        suggested_content: 'Postgram durable grooming should mark noisy memory before rewriting it.',
        suggested_tags: ['postgram', 'memory-grooming']
      })
    );

    try {
      const seededKey = (await createKey(database.pool, {
        name: `durable-groom-mark-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete'],
        allowedVisibility: ['personal']
      }))._unsafeUnwrap();
      const auth = makeAuthContext(seededKey.record.id);

      const eligible = (await storeEntity(database.pool, auth, {
        type: 'memory',
        content: 'Durable memory eligible for CLI mark mode.',
        visibility: 'personal',
        tags: ['postgram'],
        metadata: {
          memory_role: 'durable_memory',
          topic: 'cli-durable-mark'
        }
      }))._unsafeUnwrap();
      await database.pool.query(
        "UPDATE entities SET created_at = '2026-04-01T00:00:00.000Z' WHERE id = $1",
        [eligible.id]
      );

      const result = await runAdmin(
        [
          'memory',
          'groom-durable',
          '--mode',
          'mark',
          '--yes',
          '--older-than',
          '0d',
          '--topic',
          'cli-durable-mark',
          '--json'
        ],
        {
          DATABASE_URL: databaseUrl,
          EXTRACTION_ENABLED: 'true',
          EXTRACTION_PROVIDER: 'ollama',
          EXTRACTION_MODEL: 'llama3',
          OPENAI_API_KEY: 'sk-test-fake',
          OLLAMA_BASE_URL: stub.url
        }
      );
      const body = parseJson(result.stdout) as {
        dryRun: boolean;
        mode: string;
        marked: number;
        outcomes: Array<{ id: string; outcome: string }>;
      };

      expect(body).toMatchObject({
        dryRun: false,
        mode: 'mark',
        marked: 1
      });
      expect(body.outcomes).toEqual([
        expect.objectContaining({
          id: eligible.id,
          outcome: 'needs_grooming'
        })
      ]);
      expect(stub.calls).toHaveLength(1);

      const row = await database.pool.query<{
        status: string | null;
        metadata: Record<string, unknown>;
      }>('SELECT status, metadata FROM entities WHERE id = $1', [eligible.id]);

      expect(row.rows[0]?.status).toBeNull();
      expect(row.rows[0]?.metadata.durable_grooming).toMatchObject({
        status: 'needs_grooming',
        reason: 'Stable outcome is mixed with stale execution detail.',
        suggested_action: 'distill'
      });

      const auditRows = await database.pool.query<{
        operation: string;
        details: Record<string, unknown>;
      }>(
        "SELECT operation, details FROM audit_log WHERE operation = 'memory.groom_durable' ORDER BY timestamp DESC LIMIT 1"
      );
      expect(auditRows.rows[0]?.operation).toBe('memory.groom_durable');
      expect(auditRows.rows[0]?.details).toMatchObject({
        mode: 'mark',
        marked: 1
      });
    } finally {
      await stub.close();
    }
  }, 120_000);

  it('memory groom-durable rejects invalid modes', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    let error: unknown;
    try {
      await runAdmin(
        ['memory', 'groom-durable', '--mode', 'rewrite', '--dry-run', '--json'],
        { DATABASE_URL: databaseUrl }
      );
    } catch (caught) {
      error = caught;
    }

    expect(getCliErrorOutput(error)).toContain('--mode must be review or mark');
  }, 120_000);

  it('memory apply-durable-grooming previews rewrite and archive actions', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    const seededKey = (await createKey(database.pool, {
      name: `durable-apply-preview-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete'],
      allowedVisibility: ['personal']
    }))._unsafeUnwrap();
    const auth = makeAuthContext(seededKey.record.id);

    const rewrite = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Noisy durable memory for CLI apply preview.',
      visibility: 'personal',
      metadata: {
        memory_role: 'durable_memory',
        topic: 'cli-durable-apply-preview',
        durable_grooming: {
          status: 'needs_grooming',
          reason: 'Noisy but useful.',
          reviewed_at: '2026-06-17T00:00:00.000Z',
          suggested_content: 'Clean durable memory for CLI apply preview.'
        }
      }
    }))._unsafeUnwrap();
    const archive = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Obsolete durable memory for CLI apply preview.',
      visibility: 'personal',
      metadata: {
        memory_role: 'durable_memory',
        topic: 'cli-durable-apply-preview',
        durable_grooming: {
          status: 'archive',
          reason: 'Obsolete.',
          reviewed_at: '2026-06-17T00:00:00.000Z'
        }
      }
    }))._unsafeUnwrap();

    const dryRun = await runAdmin(
      [
        'memory',
        'apply-durable-grooming',
        '--dry-run',
        '--topic',
        'cli-durable-apply-preview',
        '--json'
      ],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(dryRun.stdout) as {
      dryRun: boolean;
      reviewed: number;
      outcomes: Array<{ id: string; action: string; status: string }>;
    };

    expect(body).toMatchObject({
      dryRun: true,
      reviewed: 2
    });
    expect(body.outcomes).toEqual([
      { id: rewrite.id, status: 'needs_grooming', action: 'rewrite', reason: 'Noisy but useful.' },
      { id: archive.id, status: 'archive', action: 'archive', reason: 'Obsolete.' }
    ]);
  }, 120_000);

  it('memory apply-durable-grooming rewrites and archives labeled durable memories', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    const seededKey = (await createKey(database.pool, {
      name: `durable-apply-mutate-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete'],
      allowedVisibility: ['personal']
    }))._unsafeUnwrap();
    const auth = makeAuthContext(seededKey.record.id);

    const rewrite = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Noisy durable memory for CLI apply mutation.',
      visibility: 'personal',
      tags: ['postgram'],
      metadata: {
        memory_role: 'durable_memory',
        topic: 'cli-durable-apply-mutate',
        durable_grooming: {
          status: 'needs_grooming',
          reason: 'Noisy but useful.',
          reviewed_at: '2026-06-17T00:00:00.000Z',
          suggested_content: 'Clean durable memory for CLI apply mutation.',
          suggested_tags: ['memory-grooming']
        }
      }
    }))._unsafeUnwrap();
    const archive = (await storeEntity(database.pool, auth, {
      type: 'memory',
      content: 'Superseded durable memory for CLI apply mutation.',
      visibility: 'personal',
      metadata: {
        memory_role: 'durable_memory',
        topic: 'cli-durable-apply-mutate',
        durable_grooming: {
          status: 'superseded',
          reason: 'Covered by a newer memory.',
          reviewed_at: '2026-06-17T00:00:00.000Z'
        }
      }
    }))._unsafeUnwrap();

    const result = await runAdmin(
      [
        'memory',
        'apply-durable-grooming',
        '--yes',
        '--topic',
        'cli-durable-apply-mutate',
        '--json'
      ],
      { DATABASE_URL: databaseUrl }
    );
    const body = parseJson(result.stdout) as {
      dryRun: boolean;
      rewritten: number;
      archived: number;
      skipped: number;
    };

    expect(body).toMatchObject({
      dryRun: false,
      rewritten: 1,
      archived: 1,
      skipped: 0
    });

    const rows = await database.pool.query<{
      id: string;
      status: string | null;
      content: string | null;
      tags: string[];
      metadata: Record<string, unknown>;
    }>(
      'SELECT id, status, content, tags, metadata FROM entities WHERE id = ANY($1)',
      [[rewrite.id, archive.id]]
    );
    const byId = Object.fromEntries(rows.rows.map((row) => [row.id, row]));
    expect(byId[rewrite.id]?.content).toBe(
      'Clean durable memory for CLI apply mutation.'
    );
    expect(byId[rewrite.id]?.tags).toEqual(
      expect.arrayContaining(['postgram', 'memory-grooming'])
    );
    expect(byId[rewrite.id]?.metadata.durable_grooming).toMatchObject({
      status: 'keep',
      previous_status: 'needs_grooming',
      applied_action: 'rewrite',
      applied_by: 'pgm-admin memory apply-durable-grooming'
    });
    expect(byId[archive.id]?.status).toBe('archived');

    const auditRows = await database.pool.query<{
      operation: string;
      details: Record<string, unknown>;
    }>(
      "SELECT operation, details FROM audit_log WHERE operation = 'memory.apply_durable_grooming' ORDER BY timestamp DESC LIMIT 1"
    );
    expect(auditRows.rows[0]?.operation).toBe(
      'memory.apply_durable_grooming'
    );
    expect(auditRows.rows[0]?.details).toMatchObject({
      mode: 'auto',
      rewritten: 1,
      archived: 1
    });
  }, 120_000);

  it('memory apply-durable-grooming rejects invalid statuses', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const output = await runAdminFailureOutput(
      [
        'memory',
        'apply-durable-grooming',
        '--dry-run',
        '--status',
        'nope',
        '--json'
      ],
      { DATABASE_URL: getDatabaseUrl(database) }
    );

    expect(output).toContain('--status must be one of keep, needs_grooming, archive, superseded');
  }, 120_000);

  describe('purge command', () => {
    it('permanently deletes archived entities', async () => {
      if (!database) throw new Error('test database not initialized');
      const seededKey = (await createKey(database.pool, {
        name: `purge-all-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete']
      }))._unsafeUnwrap();
      const auth = makeAuthContext(seededKey.record.id);
      const dbUrl = getDatabaseUrl(database);

      const r1 = await storeEntity(database.pool, auth, {
        type: 'memory', content: 'to be purged', visibility: 'personal'
      });
      const r2 = await storeEntity(database.pool, auth, {
        type: 'memory', content: 'also purged', visibility: 'personal'
      });
      expect(r1.isOk()).toBe(true);
      expect(r2.isOk()).toBe(true);
      const e1 = r1._unsafeUnwrap();
      const e2 = r2._unsafeUnwrap();

      await database.pool.query(
        "UPDATE entities SET status = 'archived' WHERE id = ANY($1)",
        [[e1.id, e2.id]]
      );

      const { stdout } = await runAdmin(['purge', '--all'], { DATABASE_URL: dbUrl });
      expect(stdout).toMatch(/Permanently deleted 2/);

      const check = await database.pool.query(
        'SELECT id FROM entities WHERE id = ANY($1)', [[e1.id, e2.id]]
      );
      expect(check.rows).toHaveLength(0);
    }, 120_000);

    it('respects --type filter', async () => {
      if (!database) throw new Error('test database not initialized');
      const seededKey = (await createKey(database.pool, {
        name: `purge-type-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete']
      }))._unsafeUnwrap();
      const auth = makeAuthContext(seededKey.record.id);
      const dbUrl = getDatabaseUrl(database);

      const r1 = await storeEntity(database.pool, auth, {
        type: 'memory', content: 'memory entity', visibility: 'personal'
      });
      const r2 = await storeEntity(database.pool, auth, {
        type: 'document', content: 'document entity', visibility: 'personal'
      });
      expect(r1.isOk()).toBe(true);
      expect(r2.isOk()).toBe(true);
      const e1 = r1._unsafeUnwrap();
      const e2 = r2._unsafeUnwrap();

      await database.pool.query(
        "UPDATE entities SET status = 'archived' WHERE id = ANY($1)",
        [[e1.id, e2.id]]
      );

      const { stdout } = await runAdmin(['purge', '--all', '--type', 'memory'], { DATABASE_URL: dbUrl });
      expect(stdout).toMatch(/Permanently deleted 1/);

      const check = await database.pool.query<{ id: string; type: string }>(
        'SELECT id, type FROM entities WHERE id = ANY($1)',
        [[e1.id, e2.id]]
      );
      expect(check.rows).toHaveLength(1);
      expect(check.rows[0]?.type).toBe('document');
    }, 120_000);

    it('dry-run does not delete anything', async () => {
      if (!database) throw new Error('test database not initialized');
      const seededKey = (await createKey(database.pool, {
        name: `purge-dry-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete']
      }))._unsafeUnwrap();
      const auth = makeAuthContext(seededKey.record.id);
      const dbUrl = getDatabaseUrl(database);

      const r1 = await storeEntity(database.pool, auth, {
        type: 'memory', content: 'dry run target', visibility: 'personal'
      });
      expect(r1.isOk()).toBe(true);
      const e1 = r1._unsafeUnwrap();

      await database.pool.query(
        "UPDATE entities SET status = 'archived' WHERE id = $1", [e1.id]
      );

      const { stdout } = await runAdmin(['purge', '--all', '--dry-run'], { DATABASE_URL: dbUrl });
      expect(stdout).toMatch(/Would delete 1/);

      const check = await database.pool.query('SELECT id FROM entities WHERE id = $1', [e1.id]);
      expect(check.rows).toHaveLength(1);
    }, 120_000);

    it('requires --all or --type or --older-than to confirm scope', async () => {
      if (!database) throw new Error('test database not initialized');
      const dbUrl = getDatabaseUrl(database);

      let exitCode: number | null = null;
      let stdout = '';
      try {
        await runAdmin(['purge'], { DATABASE_URL: dbUrl });
      } catch (error) {
        const err = error as { code: number; stdout: string };
        exitCode = err.code;
        stdout = err.stdout;
      }
      expect(exitCode).toBe(1);
      expect(stdout).toMatch(/Specify --all/);
    }, 120_000);

    it('respects --older-than filter', async () => {
      if (!database) throw new Error('test database not initialized');
      const seededKey = (await createKey(database.pool, {
        name: `purge-older-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete']
      }))._unsafeUnwrap();
      const auth = makeAuthContext(seededKey.record.id);
      const dbUrl = getDatabaseUrl(database);

      // Create and archive two entities
      const r1 = await storeEntity(database.pool, auth, {
        type: 'memory', content: 'old archived', visibility: 'personal'
      });
      const r2 = await storeEntity(database.pool, auth, {
        type: 'memory', content: 'recent archived', visibility: 'personal'
      });
      expect(r1.isOk()).toBe(true);
      expect(r2.isOk()).toBe(true);
      const e1 = r1._unsafeUnwrap();
      const e2 = r2._unsafeUnwrap();

      // Archive both, then backdate e1's updated_at to 40 days ago.
      // The trigger trg_entities_updated_at fires on every UPDATE, so we
      // disable it for the backdate operation and re-enable immediately after.
      await database.pool.query(
        "UPDATE entities SET status = 'archived' WHERE id = ANY($1)",
        [[e1.id, e2.id]]
      );
      await database.pool.query('ALTER TABLE entities DISABLE TRIGGER trg_entities_updated_at');
      await database.pool.query(
        "UPDATE entities SET updated_at = NOW() - INTERVAL '40 days' WHERE id = $1",
        [e1.id]
      );
      await database.pool.query('ALTER TABLE entities ENABLE TRIGGER trg_entities_updated_at');

      // Purge --all --older-than 30d should only delete e1
      const { stdout } = await runAdmin(['purge', '--all', '--older-than', '30d'], { DATABASE_URL: dbUrl });
      expect(stdout).toMatch(/Permanently deleted 1/);

      const check = await database.pool.query<{ id: string }>(
        'SELECT id FROM entities WHERE id = ANY($1)',
        [[e1.id, e2.id]]
      );
      expect(check.rows).toHaveLength(1);
      expect(check.rows[0]?.id).toBe(e2.id);
    }, 120_000);
  });

  it('prune-edges deletes edges below threshold and supports --dry-run', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);

    const seededKey = (await createKey(database.pool, {
      name: `prune-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();

    const src = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'memory', content: 'source'
    }))._unsafeUnwrap();
    const tgt = (await storeEntity(database.pool, makeAuthContext(seededKey.record.id), {
      type: 'project', content: 'target'
    }))._unsafeUnwrap();

    await database.pool.query(
      `INSERT INTO edges (source_id, target_id, relation, source, confidence)
       VALUES ($1, $2, 'involves',  'llm-extraction', 0.2),
              ($1, $2, 'part_of',   'llm-extraction', 0.5),
              ($1, $2, 'related_to', 'manual',         0.1)`,
      [src.id, tgt.id]
    );

    const dryRun = await runAdmin(
      ['prune-edges', '--below', '0.4', '--json', '--dry-run'],
      { DATABASE_URL: databaseUrl }
    );
    const dryBody = parseJson(dryRun.stdout) as { wouldDelete: number };
    expect(dryBody.wouldDelete).toBe(1);

    const countBefore = await database.pool.query<{ count: string }>(
      'SELECT count(*)::text FROM edges'
    );
    expect(Number(countBefore.rows[0]?.count)).toBe(3);

    const actual = await runAdmin(
      ['prune-edges', '--below', '0.4', '--json'],
      { DATABASE_URL: databaseUrl }
    );
    const actualBody = parseJson(actual.stdout) as { deleted: number };
    expect(actualBody.deleted).toBe(1);

    const remaining = await database.pool.query<{ relation: string; source: string }>(
      'SELECT relation, source FROM edges ORDER BY relation'
    );
    expect(remaining.rows).toEqual([
      { relation: 'part_of', source: 'llm-extraction' },
      { relation: 'related_to', source: 'manual' }
    ]);
  }, 120_000);

  it('link-neighbors dry-run uses entity titles without requiring a name column', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const databaseUrl = getDatabaseUrl(database);
    const seededKey = (await createKey(database.pool, {
      name: `link-neighbors-${crypto.randomUUID()}`,
      scopes: ['read', 'write', 'delete']
    }))._unsafeUnwrap();
    const auth = makeAuthContext(seededKey.record.id);
    const embeddingService = createEmbeddingService();

    const source = (await storeEntity(database.pool, auth, {
      type: 'document',
      content: 'knowledge graph maintenance semantic neighbor dry run',
      metadata: { title: 'Graph Maintenance Source' }
    }))._unsafeUnwrap();
    const target = (await storeEntity(database.pool, auth, {
      type: 'document',
      content: 'knowledge graph maintenance semantic neighbor candidate',
      metadata: { title: 'Graph Maintenance Target' }
    }))._unsafeUnwrap();

    await seedChunksFor(database.pool, embeddingService, source);
    await seedChunksFor(database.pool, embeddingService, target);

    const dryRun = await runAdmin(
      [
        'link-neighbors',
        '--all',
        '--dry-run',
        '--json',
        '--min-similarity',
        '0.1',
        '--max-neighbors',
        '1'
      ],
      { DATABASE_URL: databaseUrl }
    );

    const body = parseJson(dryRun.stdout) as {
      dryRun: true;
      wouldProcess: Array<{
        sourceId: string;
        sourceName: string;
        wouldLink: Array<{ targetId: string; targetName: string }>;
      }>;
    };

    expect(body.dryRun).toBe(true);
    const sourceEntry = body.wouldProcess.find((entry) => entry.sourceId === source.id);
    expect(sourceEntry?.sourceName).toBe('Graph Maintenance Source');
    expect(
      sourceEntry?.wouldLink.some(
        (entry) => entry.targetId === target.id && entry.targetName === 'Graph Maintenance Target'
      )
    ).toBe(true);
  }, 120_000);
});
