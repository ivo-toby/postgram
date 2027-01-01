import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createKey } from '../../src/auth/key-service.js';
import { createApp } from '../../src/index.js';
import { createFsImageStorage } from '../../src/services/image-storage.js';
import type { EntityType } from '../../src/types/entities.js';
import {
  createTestDatabase,
  resetTestDatabase,
  type TestDatabase
} from '../helpers/postgres.js';

const IMAGE_DIMENSIONS = 3072;
const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
const PNG_CONTENT_TYPE = 'image/png';

type SearchResult = {
  entity: { id: string; type: string };
  chunk_content: string;
  similarity: number;
  score: number;
  image?: {
    contentType: string;
    sizeBytes: number;
    sha256: string;
    width: number;
    height: number;
    bytes?: string;
  };
};

type SearchBody = { results: SearchResult[] };

type App = ReturnType<typeof createApp>;

function constantVector(): number[] {
  return new Array<number>(IMAGE_DIMENSIONS).fill(0.05);
}

/** A vector with cosine similarity 0 against `constantVector()`. */
function orthogonalVector(): number[] {
  const vector = new Array<number>(IMAGE_DIMENSIONS).fill(0);
  vector[0] = 1;
  return vector;
}

function createImageEmbeddingProvider() {
  return {
    name: 'google' as const,
    model: 'test-image-model',
    dimensions: IMAGE_DIMENSIONS,
    embedImage: () => Promise.resolve(constantVector()),
    embedQuery: () => Promise.resolve(constantVector())
  };
}

describe('image search', () => {
  let database: TestDatabase | undefined;
  let storageDir = '';
  let png: Buffer;

  beforeAll(async () => {
    database = await createTestDatabase();
    png = await sharp({
      create: {
        width: 6,
        height: 4,
        channels: 3,
        background: { r: 200, g: 30, b: 40 }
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
    storageDir = await mkdtemp(join(tmpdir(), 'postgram-image-search-'));
  });

  afterAll(async () => {
    if (database) {
      await database.close();
    }
  });

  async function authorizedApp(
    allowedTypes: EntityType[] | null = null
  ): Promise<{ app: App; apiKey: string }> {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const created = (
      await createKey(database.pool, {
        name: `image-search-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete'],
        allowedVisibility: ['personal', 'work', 'shared'],
        ...(allowedTypes === null ? {} : { allowedTypes })
      })
    )._unsafeUnwrap();

    return {
      app: createApp({
        pool: database.pool,
        imageStorage: createFsImageStorage(storageDir),
        imageEmbeddingProvider: createImageEmbeddingProvider(),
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
        content_type: PNG_CONTENT_TYPE
      })
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { entity: { id: string } };
    return body.entity.id;
  }

  async function seedEmbedding(entityId: string, vector: number[]): Promise<void> {
    if (!database) {
      throw new Error('test database not initialized');
    }

    await database.pool.query(
      `
        INSERT INTO image_embeddings (entity_id, embedding, provider, model, dimensions)
        VALUES ($1, $2::vector, $3, $4, $5)
      `,
      [entityId, `[${vector.join(',')}]`, 'test', 'test-image-model', IMAGE_DIMENSIONS]
    );
  }

  async function searchImages(
    app: App,
    apiKey: string,
    body: Record<string, unknown>
  ): Promise<SearchBody> {
    const response = await app.request('/api/images/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
    expect(response.status).toBe(200);
    return (await response.json()) as SearchBody;
  }

  it('finds an image by text and by image bytes, attaching bytes only on request', async () => {
    const { app, apiKey } = await authorizedApp();
    const entityId = await uploadImage(app, apiKey);
    await seedEmbedding(entityId, constantVector());

    const byText = await searchImages(app, apiKey, { query: 'a red bike' });
    expect(byText.results).toHaveLength(1);
    expect(byText.results[0]?.entity.id).toBe(entityId);
    expect(byText.results[0]?.chunk_content).toBe('');
    expect(byText.results[0]?.similarity).toBeCloseTo(1, 5);
    expect(byText.results[0]?.score).toBeGreaterThan(0);
    expect(byText.results[0]?.image?.contentType).toBe(PNG_CONTENT_TYPE);
    expect(byText.results[0]?.image?.bytes).toBeUndefined();

    const byImage = await searchImages(app, apiKey, {
      image: png.toString('base64'),
      image_content_type: PNG_CONTENT_TYPE,
      include_bytes: true
    });
    expect(byImage.results).toHaveLength(1);
    expect(byImage.results[0]?.image?.bytes).toBe(png.toString('base64'));
  });

  it('accepts a query image without a declared content type', async () => {
    const { app, apiKey } = await authorizedApp();
    const entityId = await uploadImage(app, apiKey);
    await seedEmbedding(entityId, constantVector());

    const body = await searchImages(app, apiKey, {
      image: png.toString('base64')
    });

    expect(body.results.map((result) => result.entity.id)).toEqual([entityId]);
  });

  it('rejects a query without a query, and an unrecognisable query image', async () => {
    const { app, apiKey } = await authorizedApp();

    const empty = await app.request('/api/images/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    });
    expect(empty.status).toBe(400);

    const garbage = await app.request('/api/images/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ image: Buffer.from('not an image').toString('base64') })
    });
    expect(garbage.status).toBe(400);
  });

  it('excludes images below the cosine threshold', async () => {
    const { app, apiKey } = await authorizedApp();
    const matchingId = await uploadImage(app, apiKey);
    const distantId = await uploadImage(app, apiKey);
    await seedEmbedding(matchingId, constantVector());
    await seedEmbedding(distantId, orthogonalVector());

    const body = await searchImages(app, apiKey, { query: 'the red bike' });

    expect(body.results.map((result) => result.entity.id)).toEqual([matchingId]);
  });

  it('merges image hits into general search and isolates them for type=image', async () => {
    const { app, apiKey } = await authorizedApp();
    const entityId = await uploadImage(app, apiKey);
    await seedEmbedding(entityId, constantVector());

    const merged = await app.request('/api/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query: 'the red bike' })
    });
    expect(merged.status).toBe(200);
    const mergedBody = (await merged.json()) as SearchBody;
    const imageHit = mergedBody.results.find(
      (result) => result.entity.id === entityId
    );
    expect(imageHit).toBeDefined();
    expect(imageHit?.entity.type).toBe('image');
    expect(imageHit?.image?.bytes).toBeUndefined();

    const withBytes = await app.request('/api/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query: 'the red bike', include_bytes: true })
    });
    const withBytesBody = (await withBytes.json()) as SearchBody;
    expect(
      withBytesBody.results.find((result) => result.entity.id === entityId)?.image
        ?.bytes
    ).toBe(png.toString('base64'));

    const imagesOnly = await app.request('/api/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query: 'the red bike', type: 'image' })
    });
    const imagesOnlyBody = (await imagesOnly.json()) as SearchBody;
    expect(imagesOnlyBody.results.map((result) => result.entity.type)).toEqual([
      'image'
    ]);
  });

  it('refuses image search for a key whose allowed types exclude images', async () => {
    const { app, apiKey } = await authorizedApp(['memory']);
    const entityId = await uploadImage(app, await keyWithWrite());
    await seedEmbedding(entityId, constantVector());

    const dedicated = await app.request('/api/images/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query: 'the red bike' })
    });
    expect(dedicated.status).toBe(403);

    const merged = await app.request('/api/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ query: 'the red bike' })
    });
    const mergedBody = (await merged.json()) as SearchBody;
    expect(mergedBody.results).toHaveLength(0);
  });

  async function keyWithWrite(): Promise<string> {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const created = (
      await createKey(database.pool, {
        name: `image-writer-${crypto.randomUUID()}`,
        scopes: ['read', 'write', 'delete'],
        allowedVisibility: ['personal', 'work', 'shared']
      })
    )._unsafeUnwrap();
    return created.plaintextKey;
  }
});
