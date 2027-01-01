import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import {
  createTestDatabase,
  resetTestDatabase,
  type TestDatabase
} from '../helpers/postgres.js';

const zeroVector = (dimensions: number): string =>
  `[${new Array<number>(dimensions).fill(0).join(',')}]`;

describe('image schema (migration 019)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  beforeEach(async () => {
    await resetTestDatabase(db.pool);
  });

  afterAll(async () => {
    await db.close();
  });

  async function insertImageEntity(pool: TestDatabase['pool']): Promise<string> {
    const result = await pool.query<{ id: string }>(
      "INSERT INTO entities (type, metadata) VALUES ('image', '{}') RETURNING id"
    );
    const id = result.rows[0]?.id;
    if (id === undefined) {
      throw new Error('expected an image entity id');
    }
    return id;
  }

  it('accepts type image and still rejects unknown types', async () => {
    await expect(
      db.pool.query(
        "INSERT INTO entities (type, metadata) VALUES ('image', '{}')"
      )
    ).resolves.toBeDefined();
    await expect(
      db.pool.query(
        "INSERT INTO entities (type, metadata) VALUES ('video', '{}')"
      )
    ).rejects.toThrow(/entities_type_check/);
  });

  it('pins image_embeddings.embedding to vector(3072)', async () => {
    const result = await db.pool.query<{ type: string }>(
      `SELECT format_type(atttypid, atttypmod) AS type
       FROM pg_attribute
       WHERE attrelid = 'image_embeddings'::regclass
         AND attname = 'embedding'`
    );
    expect(result.rows[0]?.type).toBe('vector(3072)');
  });

  it('cascades image_embeddings rows when the entity is deleted', async () => {
    const entityId = await insertImageEntity(db.pool);
    await db.pool.query(
      `INSERT INTO image_embeddings (entity_id, embedding, provider, model, dimensions)
       VALUES ($1, $2::vector, 'google', 'gemini-embedding-2', 3072)`,
      [entityId, zeroVector(3072)]
    );
    const before = await db.pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM image_embeddings'
    );
    expect(before.rows[0]?.count).toBe('1');

    await db.pool.query('DELETE FROM entities WHERE id = $1', [entityId]);

    const after = await db.pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM image_embeddings'
    );
    expect(after.rows[0]?.count).toBe('0');
  });

  it('rejects an image_embeddings row without dimensions', async () => {
    const entityId = await insertImageEntity(db.pool);
    await expect(
      db.pool.query(
        `INSERT INTO image_embeddings (entity_id, embedding, provider, model)
         VALUES ($1, $2::vector, 'google', 'gemini-embedding-2')`,
        [entityId, zeroVector(3072)]
      )
    ).rejects.toThrow(/dimensions/);
  });

  it('creates the partial sha256 index on entities', async () => {
    const result = await db.pool.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'entities'
         AND indexname = 'idx_entities_image_sha256'`
    );
    expect(result.rowCount).toBe(1);
  });

  it('applies migration 019 exactly once across repeated runs', async () => {
    await expect(runMigrations(db.pool)).resolves.toBeUndefined();
    const result = await db.pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM schema_migrations WHERE version = '019_image_entities.sql'"
    );
    expect(result.rows[0]?.count).toBe('1');
  });
});

describe('image configuration', () => {
  const baseEnv: NodeJS.ProcessEnv = {
    DATABASE_URL: 'postgres://localhost/postgram'
  };

  it('loads with only DATABASE_URL and returns every IMAGE_* default', () => {
    const cfg = loadConfig(baseEnv);
    expect(cfg.IMAGE_STORAGE_DIR).toBe('./data/images');
    expect(cfg.IMAGE_MAX_BYTES).toBe(4194304);
    expect(cfg.IMAGE_INPUT_SIZE).toBe(1024);
    expect(cfg.IMAGE_RESTORE_MAX_BYTES).toBe(2147483648);
    expect(cfg.IMAGE_EMBEDDING_PROVIDER).toBe('google');
    expect(cfg.IMAGE_EMBEDDING_MODEL).toBe('gemini-embedding-2');
    expect(cfg.IMAGE_EMBEDDING_DIMENSIONS).toBe(3072);
    expect(cfg.IMAGE_EMBEDDING_BASE_URL).toBe(
      'https://generativelanguage.googleapis.com/v1beta'
    );
    expect(cfg.IMAGE_EMBEDDING_API_KEY).toBeUndefined();
    expect(cfg.IMAGE_EMBEDDING_TIMEOUT_MS).toBe(30000);
  });

  it('honours a non-default override for every IMAGE_* key', () => {
    const cfg = loadConfig({
      ...baseEnv,
      IMAGE_STORAGE_DIR: '/data/pictures',
      IMAGE_MAX_BYTES: '8388608',
      IMAGE_INPUT_SIZE: '768',
      IMAGE_RESTORE_MAX_BYTES: '1073741824',
      IMAGE_EMBEDDING_PROVIDER: 'google',
      IMAGE_EMBEDDING_MODEL: 'gemini-embedding-3',
      IMAGE_EMBEDDING_DIMENSIONS: '1536',
      IMAGE_EMBEDDING_BASE_URL: 'https://example.com/v1beta',
      IMAGE_EMBEDDING_API_KEY: 'test-image-key',
      IMAGE_EMBEDDING_TIMEOUT_MS: '60000'
    });
    expect(cfg.IMAGE_STORAGE_DIR).toBe('/data/pictures');
    expect(cfg.IMAGE_MAX_BYTES).toBe(8388608);
    expect(cfg.IMAGE_INPUT_SIZE).toBe(768);
    expect(cfg.IMAGE_RESTORE_MAX_BYTES).toBe(1073741824);
    expect(cfg.IMAGE_EMBEDDING_PROVIDER).toBe('google');
    expect(cfg.IMAGE_EMBEDDING_MODEL).toBe('gemini-embedding-3');
    expect(cfg.IMAGE_EMBEDDING_DIMENSIONS).toBe(1536);
    expect(cfg.IMAGE_EMBEDDING_BASE_URL).toBe('https://example.com/v1beta');
    expect(cfg.IMAGE_EMBEDDING_API_KEY).toBe('test-image-key');
    expect(cfg.IMAGE_EMBEDDING_TIMEOUT_MS).toBe(60000);
  });

  it('treats blank IMAGE_* values like unset', () => {
    const cfg = loadConfig({
      ...baseEnv,
      IMAGE_STORAGE_DIR: '',
      IMAGE_MAX_BYTES: '',
      IMAGE_INPUT_SIZE: '',
      IMAGE_RESTORE_MAX_BYTES: '',
      IMAGE_EMBEDDING_PROVIDER: '',
      IMAGE_EMBEDDING_MODEL: '',
      IMAGE_EMBEDDING_DIMENSIONS: '',
      IMAGE_EMBEDDING_BASE_URL: '',
      IMAGE_EMBEDDING_API_KEY: '',
      IMAGE_EMBEDDING_TIMEOUT_MS: ''
    });
    expect(cfg.IMAGE_STORAGE_DIR).toBe('./data/images');
    expect(cfg.IMAGE_MAX_BYTES).toBe(4194304);
    expect(cfg.IMAGE_INPUT_SIZE).toBe(1024);
    expect(cfg.IMAGE_RESTORE_MAX_BYTES).toBe(2147483648);
    expect(cfg.IMAGE_EMBEDDING_PROVIDER).toBe('google');
    expect(cfg.IMAGE_EMBEDDING_MODEL).toBe('gemini-embedding-2');
    expect(cfg.IMAGE_EMBEDDING_DIMENSIONS).toBe(3072);
    expect(cfg.IMAGE_EMBEDDING_BASE_URL).toBe(
      'https://generativelanguage.googleapis.com/v1beta'
    );
    expect(cfg.IMAGE_EMBEDDING_API_KEY).toBeUndefined();
    expect(cfg.IMAGE_EMBEDDING_TIMEOUT_MS).toBe(30000);
  });
});
