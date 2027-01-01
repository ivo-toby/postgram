import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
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

type ImageMeta = {
  contentType?: string;
  sizeBytes?: number;
  sha256?: string;
  width?: number;
  height?: number;
};

type EntityBody = {
  entity: {
    id: string;
    type: string;
    content: string | null;
    enrichment_status: string | null;
    metadata: { image?: ImageMeta };
  };
};

type Body = ReturnType<typeof createApp>;

function constantVector(): number[] {
  return new Array<number>(IMAGE_DIMENSIONS).fill(0.05);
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

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('image API', () => {
  let database: TestDatabase | undefined;
  let storageDir = '';
  let png: Buffer;

  beforeAll(async () => {
    database = await createTestDatabase();
    png = await sharp({
      create: {
        width: 4,
        height: 3,
        channels: 3,
        background: { r: 12, g: 34, b: 56 }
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
    storageDir = await mkdtemp(join(tmpdir(), 'postgram-image-api-'));
  });

  afterAll(async () => {
    if (database) {
      await database.close();
    }
  });

  async function authorizedApp(
    options: {
      scopes?: Array<'read' | 'write' | 'delete'>;
      allowedTypes?: EntityType[] | null;
    } = {}
  ): Promise<{ app: Body; apiKey: string }> {
    if (!database) {
      throw new Error('test database not initialized');
    }

    const created = (
      await createKey(database.pool, {
        name: `image-${crypto.randomUUID()}`,
        scopes: options.scopes ?? ['read', 'write', 'delete'],
        allowedVisibility: ['personal', 'work', 'shared'],
        ...(options.allowedTypes === undefined
          ? {}
          : { allowedTypes: options.allowedTypes })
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

  async function upload(
    app: Body,
    apiKey: string,
    body: Record<string, unknown>
  ): Promise<Response> {
    return app.request('/api/images', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
  }

  async function uploadPng(
    app: Body,
    apiKey: string
  ): Promise<EntityBody['entity']> {
    const response = await upload(app, apiKey, {
      image: png.toString('base64'),
      content_type: PNG_CONTENT_TYPE
    });
    expect(response.status).toBe(200);
    return ((await response.json()) as EntityBody).entity;
  }

  it('rejects malformed, mislabelled and oversized uploads before writing anything', async () => {
    const { app, apiKey } = await authorizedApp();

    const malformed = await upload(app, apiKey, {
      image: 'not-base64!!',
      content_type: PNG_CONTENT_TYPE
    });
    expect(malformed.status).toBe(400);

    const mismatch = await upload(app, apiKey, {
      image: png.toString('base64'),
      content_type: 'image/jpeg'
    });
    expect(mismatch.status).toBe(400);

    const unsupported = await upload(app, apiKey, {
      image: png.toString('base64'),
      content_type: 'image/gif'
    });
    expect(unsupported.status).toBe(400);

    const oversizedBytes = Buffer.concat([
      png.subarray(0, 8),
      Buffer.alloc(IMAGE_MAX_BYTES, 7)
    ]);
    const oversized = await upload(app, apiKey, {
      image: oversizedBytes.toString('base64'),
      content_type: PNG_CONTENT_TYPE
    });
    expect(oversized.status).toBe(400);

    await expect(readdir(storageDir)).resolves.toEqual([]);
  });

  it('stores an uploaded image as a pending image entity with the original bytes on disk', async () => {
    const { app, apiKey } = await authorizedApp();
    const entity = await uploadPng(app, apiKey);

    expect(entity.type).toBe('image');
    expect(entity.content).toBeNull();
    expect(entity.enrichment_status).toBe('pending');
    expect(entity.metadata.image?.contentType).toBe(PNG_CONTENT_TYPE);
    expect(entity.metadata.image?.sizeBytes).toBe(png.length);
    expect(entity.metadata.image?.width).toBe(4);
    expect(entity.metadata.image?.height).toBe(3);
    expect(entity.metadata.image?.sha256).toBe(sha256Hex(png));

    const stored = await readFile(join(storageDir, entity.id, 'original.png'));
    expect(stored.equals(png)).toBe(true);
  });

  it('creates a second entity when the same bytes are uploaded twice', async () => {
    const { app, apiKey } = await authorizedApp();
    const first = await uploadPng(app, apiKey);
    const second = await uploadPng(app, apiKey);

    expect(second.id).not.toBe(first.id);
    expect(second.metadata.image?.sha256).toBe(first.metadata.image?.sha256);
    await expect(
      readFile(join(storageDir, second.id, 'original.png'))
    ).resolves.toBeDefined();
  });

  it('serves the original bytes back with the stored content type', async () => {
    const { app, apiKey } = await authorizedApp();
    const entity = await uploadPng(app, apiKey);

    const response = await app.request(`/api/images/${entity.id}/bytes`, {
      headers: { Authorization: `Bearer ${apiKey}` }
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('image/png');
    expect(response.headers.get('cache-control')).toContain('private');
    const returned = Buffer.from(await response.arrayBuffer());
    expect(returned.equals(png)).toBe(true);
  });

  it('answers 404 for a missing image, an unknown id and a non-image entity', async () => {
    const { app, apiKey } = await authorizedApp();

    const stored = await app.request('/api/entities', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ type: 'memory', content: 'a text memory' })
    });
    expect(stored.status).toBe(201);
    const memoryId = ((await stored.json()) as EntityBody).entity.id;

    const memoryBytes = await app.request(`/api/images/${memoryId}/bytes`, {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    expect(memoryBytes.status).toBe(404);

    const unknownBytes = await app.request(
      `/api/images/${crypto.randomUUID()}/bytes`,
      { headers: { Authorization: `Bearer ${apiKey}` } }
    );
    expect(unknownBytes.status).toBe(404);
  });

  it('requires the write scope to upload', async () => {
    const { app, apiKey } = await authorizedApp({ scopes: ['read'] });

    const response = await upload(app, apiKey, {
      image: png.toString('base64'),
      content_type: PNG_CONTENT_TYPE
    });

    expect(response.status).toBe(403);
    await expect(readdir(storageDir)).resolves.toEqual([]);
  });

  it('removes the stored file when the image entity is deleted', async () => {
    const { app, apiKey } = await authorizedApp();
    const entity = await uploadPng(app, apiKey);
    const filePath = join(storageDir, entity.id, 'original.png');
    await expect(readFile(filePath)).resolves.toBeDefined();

    const response = await app.request(`/api/entities/${entity.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    expect(response.status).toBe(200);
    await expect(readFile(filePath)).rejects.toThrow();
  });

  it('removes the stored file when the image entity is bulk archived', async () => {
    const { app, apiKey } = await authorizedApp();
    const entity = await uploadPng(app, apiKey);
    const filePath = join(storageDir, entity.id, 'original.png');

    const response = await app.request('/api/entities/bulk/archive', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ids: [entity.id] })
    });

    expect(response.status).toBe(200);
    await expect(readFile(filePath)).rejects.toThrow();
  });

  it('keeps a pending image pending across metadata edits and rejects content', async () => {
    const { app, apiKey } = await authorizedApp();
    const entity = await uploadPng(app, apiKey);

    const patched = await app.request(`/api/entities/${entity.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        version: 1,
        tags: ['bike'],
        metadata: { source: 'camera', image: { sha256: 'forged' } }
      })
    });
    expect(patched.status).toBe(200);
    const patchedBody = (await patched.json()) as EntityBody;
    expect(patchedBody.entity.enrichment_status).toBe('pending');
    expect(patchedBody.entity.metadata.image?.sha256).toBe(sha256Hex(png));

    const withContent = await app.request(`/api/entities/${entity.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ version: 2, content: 'text on an image' })
    });
    expect(withContent.status).toBe(400);
  });
});
