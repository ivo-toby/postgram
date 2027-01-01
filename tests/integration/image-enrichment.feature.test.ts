import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createKey } from '../../src/auth/key-service.js';
import { createApp } from '../../src/index.js';
import { createEmbeddingService } from '../../src/services/embedding-service.js';
import { createEnrichmentWorker } from '../../src/services/enrichment-worker.js';
import { createFsImageStorage } from '../../src/services/image-storage.js';
import {
  createTestDatabase,
  resetTestDatabase,
  type TestDatabase
} from '../helpers/postgres.js';

const IMAGE_DIMENSIONS = 3072;
const IMAGE_MAX_BYTES = 4 * 1024 * 1024;

type App = ReturnType<typeof createApp>;

function constantVector(): number[] {
  return new Array<number>(IMAGE_DIMENSIONS).fill(0.05);
}

function workingProvider() {
  return {
    name: 'google' as const,
    model: 'test-image-model',
    dimensions: IMAGE_DIMENSIONS,
    embedImage: () => Promise.resolve(constantVector()),
    embedQuery: () => Promise.resolve(constantVector())
  };
}

function failingProvider() {
  return {
    name: 'google' as const,
    model: 'test-image-model',
    dimensions: IMAGE_DIMENSIONS,
    embedImage: () => Promise.reject(new Error('image provider unavailable')),
    embedQuery: () => Promise.reject(new Error('image provider unavailable'))
  };
}

describe('image enrichment', () => {
  let database: TestDatabase | undefined;
  let storageDir = '';
  let png: Buffer;

  beforeAll(async () => {
    database = await createTestDatabase();
    png = await sharp({
      create: {
        width: 5,
        height: 5,
        channels: 3,
        background: { r: 3, g: 200, b: 90 }
      }
    })
      .png()
      .toBuffer();
  }, 240_000);

  beforeEach(async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    await resetTestDatabase(database.pool);
    storageDir = await mkdtemp(join(tmpdir(), 'postgram-image-enrich-'));
  });

  afterAll(async () => {
    if (database) {
      await database.close();
    }
  });

  async function appWithKey(): Promise<{ app: App; apiKey: string }> {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const created = (
      await createKey(database.pool, {
        name: `image-enrich-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete'],
        allowedVisibility: ['personal', 'work', 'shared']
      })
    )._unsafeUnwrap();

    return {
      app: createApp({
        pool: database.pool,
        imageStorage: createFsImageStorage(storageDir),
        imageEmbeddingProvider: workingProvider(),
        imageMaxBytes: IMAGE_MAX_BYTES
      }),
      apiKey: created.plaintextKey
    };
  }

  async function uploadImage(app: App, apiKey: string): Promise<string> {
    const response = await app.request('/api/images', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        image: png.toString('base64'),
        content_type: 'image/png'
      })
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { entity: { id: string } };
    return body.entity.id;
  }

  async function entityRow(id: string): Promise<{
    enrichment_status: string | null;
    enrichment_attempts: number;
    extraction_status: string | null;
    content: string | null;
  }> {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const result = await database.pool.query<{
      enrichment_status: string | null;
      enrichment_attempts: number;
      extraction_status: string | null;
      content: string | null;
    }>(
      `
        SELECT enrichment_status, enrichment_attempts, extraction_status, content
        FROM entities
        WHERE id = $1
      `,
      [id]
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error(`entity ${id} not found`);
    }
    return row;
  }

  function worker(provider = workingProvider()) {
    if (!database) {
      throw new Error('test database not initialized');
    }

    return createEnrichmentWorker({
      pool: database.pool,
      embeddingService: createEmbeddingService(),
      imageStorage: createFsImageStorage(storageDir),
      imageEmbeddingProvider: provider
    });
  }

  it('embeds a pending image into image_embeddings and completes it', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const { app, apiKey } = await appWithKey();
    const entityId = await uploadImage(app, apiKey);

    await worker().runOnce();

    const row = await entityRow(entityId);
    expect(row.enrichment_status).toBe('completed');
    expect(row.extraction_status).toBeNull();
    expect(row.content).toBeNull();

    const embeddings = await database.pool.query<{
      dimensions: number;
      provider: string;
      model: string;
    }>(
      'SELECT dimensions, provider, model FROM image_embeddings WHERE entity_id = $1',
      [entityId]
    );
    expect(embeddings.rows).toEqual([
      { dimensions: IMAGE_DIMENSIONS, provider: 'google', model: 'test-image-model' }
    ]);

    const chunks = await database.pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM chunks WHERE entity_id = $1',
      [entityId]
    );
    expect(chunks.rows[0]?.count).toBe('0');
  });

  it('reports pending image work in the queue', async () => {
    const { app, apiKey } = await appWithKey();
    await uploadImage(app, apiKey);

    const response = await app.request('/api/queue', {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      embedding: { pending: number };
    };
    expect(body.embedding.pending).toBeGreaterThanOrEqual(1);
  });

  it('marks a failed image embedding as failed inside the retry budget', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const { app, apiKey } = await appWithKey();
    const entityId = await uploadImage(app, apiKey);

    await worker(failingProvider()).runOnce();

    const row = await entityRow(entityId);
    expect(row.enrichment_status).toBe('failed');
    expect(row.enrichment_attempts).toBe(1);

    const embeddings = await database.pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM image_embeddings WHERE entity_id = $1',
      [entityId]
    );
    expect(embeddings.rows[0]?.count).toBe('0');

    const chunks = await database.pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM chunks WHERE entity_id = $1',
      [entityId]
    );
    expect(chunks.rows[0]?.count).toBe('0');
  });

  it('leaves text enrichment unchanged', async () => {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const { app, apiKey } = await appWithKey();
    const stored = await app.request('/api/entities', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ type: 'memory', content: 'the red bike on the bridge' })
    });
    expect(stored.status).toBe(201);
    const memoryId = ((await stored.json()) as { entity: { id: string } }).entity
      .id;

    await worker().runOnce();

    const row = await entityRow(memoryId);
    expect(row.enrichment_status).toBe('completed');
    const chunks = await database.pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM chunks WHERE entity_id = $1',
      [memoryId]
    );
    expect(Number(chunks.rows[0]?.count ?? '0')).toBeGreaterThan(0);
  });
});
