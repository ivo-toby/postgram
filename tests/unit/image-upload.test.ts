import { createHash } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Pool } from 'pg';
import type { Logger } from 'pino';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';

import type { AuthContext } from '../../src/auth/types.js';
import {
  bulkArchiveEntities,
  softDeleteEntity,
  storeEntity,
  updateEntity
} from '../../src/services/entity-service.js';
import {
  decodeImageUpload,
  inspectImage,
  resolveImageContentType,
  sniffImageContentType,
  storeImage
} from '../../src/services/image-service.js';
import {
  createFsImageStorage,
  imageFileExtension,
  imageFileKey,
  type ImageStorage
} from '../../src/services/image-storage.js';
import { AppError, ErrorCode } from '../../src/util/errors.js';

const ENTITY_ID = '11111111-1111-4111-8111-111111111111';

type TestEntityRow = {
  id: string;
  type: 'image' | 'memory';
  content: string | null;
  visibility: 'personal' | 'work' | 'shared';
  owner: string | null;
  status: null;
  enrichment_status: 'pending' | 'completed' | 'failed' | null;
  version: number;
  tags: string[];
  source: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
};

type QueryCall = { sql: string; params: unknown[] | undefined };
type QueryAnswer = { rows?: unknown[]; rowCount?: number };
type Responder = (sql: string, params?: unknown[]) => QueryAnswer;

function makeAuthContext(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    apiKeyId: '00000000-0000-0000-0000-000000000101',
    keyName: 'service-key',
    clientId: 'service-key',
    scopes: ['read', 'write', 'delete'],
    allowedTypes: null,
    allowedVisibility: ['personal', 'work', 'shared'],
    ...overrides
  };
}

function makeEntityRow(overrides: Partial<TestEntityRow> = {}): TestEntityRow {
  return {
    id: ENTITY_ID,
    type: 'image',
    content: null,
    visibility: 'shared',
    owner: null,
    status: null,
    enrichment_status: 'pending',
    version: 1,
    tags: [],
    source: null,
    metadata: { image: { contentType: 'image/png', sha256: 'real-sha' } },
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    updated_at: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides
  };
}

function makeStubPool(respond: Responder): {
  pool: Pool;
  calls: QueryCall[];
} {
  const calls: QueryCall[] = [];
  const query = async (
    sql: string,
    params?: unknown[]
  ): Promise<QueryAnswer> => {
    calls.push({ sql, params });
    return await Promise.resolve(respond(sql, params));
  };
  return { pool: { query } as unknown as Pool, calls };
}

function makeStubPoolWithConnect(respond: Responder): {
  pool: Pool;
  calls: QueryCall[];
  clientCalls: QueryCall[];
  state: { connects: number };
} {
  const calls: QueryCall[] = [];
  const clientCalls: QueryCall[] = [];
  const state = { connects: 0 };
  const pool = {
    query: async (
      sql: string,
      params?: unknown[]
    ): Promise<QueryAnswer> => {
      calls.push({ sql, params });
      return await Promise.resolve(respond(sql, params));
    },
    connect: () => {
      state.connects += 1;
      return Promise.resolve({
        query: async (
          sql: string,
          params?: unknown[]
        ): Promise<QueryAnswer> => {
          clientCalls.push({ sql, params });
          return await Promise.resolve(respond(sql, params));
        },
        release: () => {
          // no-op for the stub client
        }
      });
    }
  } as unknown as Pool;
  return { pool, calls, clientCalls, state };
}

type RecordingStorage = ImageStorage & {
  puts: Array<{ key: string; bytes: Buffer }>;
  deletes: string[];
};

function makeRecordingStorage(
  options: { failDelete?: boolean } = {}
): RecordingStorage {
  const puts: Array<{ key: string; bytes: Buffer }> = [];
  const deletes: string[] = [];
  return {
    puts,
    deletes,
    put: (key: string, bytes: Buffer) => {
      puts.push({ key, bytes });
      return Promise.resolve();
    },
    get: () => Promise.resolve(Buffer.alloc(0)),
    delete: (key: string) => {
      deletes.push(key);
      if (options.failDelete === true) {
        return Promise.reject(new Error('unlink failed'));
      }
      return Promise.resolve();
    }
  };
}

function makeWarnLogger(
  calls: Array<Record<string, unknown>>
): Pick<Logger, 'warn'> {
  const logger = {
    warn: (obj: unknown) => {
      calls.push(obj as Record<string, unknown>);
    }
  };
  return logger as unknown as Pick<Logger, 'warn'>;
}

function expectValidationError(fn: () => unknown, message: string): void {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) {
      expect(error.code).toBe(ErrorCode.VALIDATION);
      expect(error.message).toBe(message);
      return;
    }
    throw error;
  }
  throw new Error(`expected a VALIDATION AppError: ${message}`);
}

async function expectValidationErrorAsync(
  fn: () => Promise<unknown>,
  message: string
): Promise<void> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof AppError) {
      expect(error.code).toBe(ErrorCode.VALIDATION);
      expect(error.message).toBe(message);
      return;
    }
    throw error;
  }
  throw new Error(`expected a VALIDATION AppError: ${message}`);
}

function jpegBytes(): Buffer {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00, 0x00, 0x00]);
}

function pngMagicBytes(): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
}

function heicBytes(brand: string): Buffer {
  return Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x00]),
    Buffer.from('ftyp', 'latin1'),
    Buffer.from(brand, 'latin1')
  ]);
}

async function makePng(): Promise<Buffer> {
  return await sharp({
    create: {
      width: 2,
      height: 2,
      channels: 3,
      background: { r: 0, g: 0, b: 0 }
    }
  })
    .png()
    .toBuffer();
}

describe('sniffImageContentType', () => {
  it('recognises the JPEG, PNG and HEIC families', () => {
    expect(sniffImageContentType(jpegBytes())).toBe('image/jpeg');
    expect(sniffImageContentType(pngMagicBytes())).toBe('image/png');
    expect(sniffImageContentType(heicBytes('heic'))).toBe('image/heic');
    expect(sniffImageContentType(heicBytes('mif1'))).toBe('image/heic');
  });

  it('returns null for unknown bytes and short buffers', () => {
    expect(sniffImageContentType(Buffer.from('hello world!!'))).toBeNull();
    expect(sniffImageContentType(Buffer.alloc(2))).toBeNull();
    expect(sniffImageContentType(Buffer.alloc(0))).toBeNull();
  });
});

describe('resolveImageContentType', () => {
  it('normalises image/heif to image/heic', () => {
    expect(resolveImageContentType('image/heif', heicBytes('heic'))).toBe(
      'image/heic'
    );
  });

  it('accepts a declared type that matches the sniffed family', () => {
    expect(resolveImageContentType('image/png', pngMagicBytes())).toBe(
      'image/png'
    );
    expect(resolveImageContentType('image/jpeg', jpegBytes())).toBe(
      'image/jpeg'
    );
  });

  it('rejects an unsupported declared type', () => {
    expectValidationError(
      () => resolveImageContentType('image/gif', pngMagicBytes()),
      'unsupported image content type'
    );
  });

  it('rejects a mismatch between declared type and bytes', () => {
    expectValidationError(
      () => resolveImageContentType('image/jpeg', pngMagicBytes()),
      'image bytes do not match the declared content type'
    );
    expectValidationError(
      () => resolveImageContentType('image/png', Buffer.from('junk!!')),
      'image bytes do not match the declared content type'
    );
  });

  it('sniffs when no declared type is given', () => {
    expect(resolveImageContentType(undefined, pngMagicBytes())).toBe(
      'image/png'
    );
    expectValidationError(
      () => resolveImageContentType(undefined, Buffer.from('junk!!')),
      'unsupported or unrecognized image type'
    );
  });
});

describe('decodeImageUpload', () => {
  it('decodes valid base64', () => {
    const bytes = Buffer.from('hello image');
    expect(decodeImageUpload(bytes.toString('base64'), 1024)).toEqual(bytes);
  });

  it('rejects malformed base64', () => {
    expectValidationError(
      () => decodeImageUpload('not-base64!!', 1024),
      'image is not valid base64'
    );
    expectValidationError(
      () => decodeImageUpload('abc', 1024),
      'image is not valid base64'
    );
  });

  it('rejects an empty payload', () => {
    expectValidationError(
      () => decodeImageUpload('', 1024),
      'image must not be empty'
    );
  });

  it('rejects a decoded payload above maxBytes', () => {
    const bytes = Buffer.alloc(11, 7);
    expectValidationError(
      () => decodeImageUpload(bytes.toString('base64'), 10),
      'image exceeds maximum size'
    );
  });

  it('rejects an oversized body via the encoded-length pre-check', () => {
    // maxBytes 10 gives an encoded bound of ceil(10/3)*4+8 = 24 characters.
    // This string is length-aligned base64, so only the pre-check can catch it.
    expectValidationError(
      () => decodeImageUpload('A'.repeat(100), 10),
      'image exceeds maximum size'
    );
  });
});

describe('inspectImage', () => {
  it('returns the dimensions of a real PNG', async () => {
    const png = await makePng();
    await expect(inspectImage(png)).resolves.toEqual({
      width: 2,
      height: 2
    });
  });

  it('rejects truncated bytes with image_undecodable', async () => {
    const png = await makePng();
    const truncated = png.subarray(0, 20);
    await expectValidationErrorAsync(
      () => inspectImage(truncated),
      'image_undecodable'
    );
  });

  it('rejects junk bytes with image_undecodable', async () => {
    await expectValidationErrorAsync(
      () => inspectImage(Buffer.from('definitely not an image')),
      'image_undecodable'
    );
  });
});

describe('imageFileExtension and imageFileKey', () => {
  it('maps the accepted content types to extensions', () => {
    expect(imageFileExtension('image/jpeg')).toBe('jpg');
    expect(imageFileExtension('image/png')).toBe('png');
    expect(imageFileExtension('image/heic')).toBe('heic');
    expect(imageFileExtension('image/heif')).toBe('heic');
    expect(imageFileExtension('image/gif')).toBeNull();
    expect(imageFileExtension('text/plain')).toBeNull();
  });

  it('builds keys from the entity id and content type', () => {
    expect(imageFileKey('abc', 'image/jpeg')).toBe('abc/original.jpg');
    expect(imageFileKey('abc', 'image/png')).toBe('abc/original.png');
    expect(imageFileKey('abc', 'image/heic')).toBe('abc/original.heic');
    expect(imageFileKey('abc', 'image/heif')).toBe('abc/original.heic');
    expect(imageFileKey('abc', 'image/gif')).toBeNull();
  });
});

describe('createFsImageStorage', () => {
  let dir = '';

  afterAll(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('round-trips bytes and creates the root with mode 0700', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'postgram-image-storage-'));
    const storage = createFsImageStorage(dir);
    const bytes = Buffer.from([1, 2, 3, 4]);

    await storage.put('entity-1/original.png', bytes);
    await expect(storage.get('entity-1/original.png')).resolves.toEqual(
      bytes
    );

    const rootStat = await stat(dir);
    expect(rootStat.mode & 0o777).toBe(0o700);
  });

  it('rejects keys with a .. segment', async () => {
    const storage = createFsImageStorage(dir);
    await expectValidationErrorAsync(
      () => storage.put('../escape.png', Buffer.alloc(1)),
      'invalid image storage key'
    );
    await expectValidationErrorAsync(
      () => storage.get('entity-1/../../escape.png'),
      'invalid image storage key'
    );
    await expectValidationErrorAsync(
      () => storage.delete('/absolute/key.png'),
      'invalid image storage key'
    );
  });

  it('throws NOT_FOUND when getting a missing key', async () => {
    const storage = createFsImageStorage(dir);
    try {
      await storage.get('missing/original.png');
      throw new Error('expected a NOT_FOUND AppError');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe(ErrorCode.NOT_FOUND);
    }
  });

  it('treats deleting a missing key as a no-op', async () => {
    const storage = createFsImageStorage(dir);
    await expect(
      storage.delete('missing/original.png')
    ).resolves.toBeUndefined();
  });
});

describe('storeImage', () => {
  it('writes the file before the insert and stores a pending image row', async () => {
    const png = await makePng();
    const storage = makeRecordingStorage();
    const events: string[] = [];
    const orderedStorage: RecordingStorage = {
      ...storage,
      put: (key: string, bytes: Buffer) => {
        events.push('put');
        storage.puts.push({ key, bytes });
        return Promise.resolve();
      }
    };

    const { pool, calls } = makeStubPool((sql, params) => {
      if (sql.includes('INSERT INTO entities')) {
        events.push('insert');
        return { rows: [makeEntityRow({ id: params?.[0] as string })] };
      }
      return { rows: [] };
    });

    const result = await storeImage(
      pool,
      makeAuthContext(),
      {
        image: png.toString('base64'),
        contentType: 'image/png'
      },
      { imageStorage: orderedStorage, maxBytes: 4 * 1024 * 1024 }
    );

    expect(result.isOk()).toBe(true);
    const entity = result._unsafeUnwrap();
    expect(entity.type).toBe('image');

    expect(events).toEqual(['put', 'insert']);
    expect(storage.puts).toHaveLength(1);

    const insert = calls.find((call) =>
      call.sql.includes('INSERT INTO entities')
    );
    const insertedId = insert?.params?.[0] as string;
    expect(typeof insertedId).toBe('string');
    expect(entity.id).toBe(insertedId);
    expect(storage.puts[0]?.key).toBe(`${insertedId}/original.png`);
    expect(storage.puts[0]?.bytes.equals(png)).toBe(true);

    expect(insert?.params?.[1]).toBe('image');
    expect(insert?.params?.[2]).toBeNull();
    expect(insert?.params?.[6]).toBe('pending');

    const metadata = insert?.params?.[10] as {
      image?: {
        contentType?: string;
        sizeBytes?: number;
        sha256?: string;
        width?: number;
        height?: number;
      };
    };
    expect(metadata?.image?.contentType).toBe('image/png');
    expect(metadata?.image?.sizeBytes).toBe(png.length);
    expect(metadata?.image?.sha256).toBe(
      createHash('sha256').update(png).digest('hex')
    );
    expect(metadata?.image?.width).toBe(2);
    expect(metadata?.image?.height).toBe(2);
  });

  it('deletes the written file when the insert fails', async () => {
    const png = await makePng();
    const storage = makeRecordingStorage();
    const { pool } = makeStubPool((sql) => {
      if (sql.includes('INSERT INTO entities')) {
        throw new Error('insert exploded');
      }
      return { rows: [] };
    });

    const result = await storeImage(
      pool,
      makeAuthContext(),
      {
        image: png.toString('base64'),
        contentType: 'image/png'
      },
      { imageStorage: storage, maxBytes: 4 * 1024 * 1024 }
    );

    expect(result.isErr()).toBe(true);
    expect(storage.puts).toHaveLength(1);
    expect(storage.deletes).toEqual([storage.puts[0]?.key]);
  });

  it('rejects an invalid upload before touching storage or the pool', async () => {
    const storage = makeRecordingStorage();
    const { pool, calls } = makeStubPool(() => ({ rows: [] }));

    const result = await storeImage(
      pool,
      makeAuthContext(),
      {
        image: 'not-base64!!',
        contentType: 'image/png'
      },
      { imageStorage: storage, maxBytes: 1024 }
    );

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.code).toBe(ErrorCode.VALIDATION);
    }
    expect(storage.puts).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});

describe('storeEntity image guard', () => {
  it('rejects type image and never queries', async () => {
    const { pool, calls } = makeStubPool(() => ({ rows: [] }));

    const result = await storeEntity(pool, makeAuthContext(), {
      type: 'image',
      content: 'should not be stored'
    });

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.code).toBe(ErrorCode.VALIDATION);
      expect(result.error.message).toContain('store_image');
    }
    expect(calls).toHaveLength(0);
  });
});

describe('archive paths delete image bytes', () => {
  function archiveResponder(row: TestEntityRow): Responder {
    return (sql) => {
      if (sql.includes('SELECT * FROM entities')) {
        return { rows: [row] };
      }
      if (sql.includes('UPDATE entities')) {
        return { rowCount: 1 };
      }
      return { rows: [] };
    };
  }

  it('soft delete removes the image file', async () => {
    const row = makeEntityRow();
    const storage = makeRecordingStorage();
    const { pool } = makeStubPool(archiveResponder(row));

    const result = await softDeleteEntity(pool, makeAuthContext(), row.id, {
      imageStorage: storage
    });

    expect(result.isOk()).toBe(true);
    expect(storage.deletes).toEqual([`${row.id}/original.png`]);
  });

  it('bulk archive removes the image file', async () => {
    const row = makeEntityRow();
    const storage = makeRecordingStorage();
    const { pool } = makeStubPool(archiveResponder(row));

    const result = await bulkArchiveEntities(
      pool,
      makeAuthContext(),
      { ids: [row.id] },
      { imageStorage: storage }
    );

    expect(result.isOk()).toBe(true);
    const bulk = result._unsafeUnwrap();
    expect(bulk.archived).toEqual([{ id: row.id }]);
    expect(storage.deletes).toEqual([`${row.id}/original.png`]);
  });

  it('a failing unlink is logged and does not fail the delete', async () => {
    const row = makeEntityRow();
    const storage = makeRecordingStorage({ failDelete: true });
    const warnCalls: Array<Record<string, unknown>> = [];
    const { pool } = makeStubPool(archiveResponder(row));

    const result = await softDeleteEntity(pool, makeAuthContext(), row.id, {
      imageStorage: storage,
      logger: makeWarnLogger(warnCalls)
    });

    expect(result.isOk()).toBe(true);
    expect(storage.deletes).toEqual([`${row.id}/original.png`]);
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]?.entityId).toBe(row.id);
    expect(warnCalls[0]?.key).toBe(`${row.id}/original.png`);
  });

  it('succeeds without a storage instance', async () => {
    const row = makeEntityRow();
    const { pool } = makeStubPool(archiveResponder(row));

    const result = await softDeleteEntity(pool, makeAuthContext(), row.id);

    expect(result.isOk()).toBe(true);
  });

  it('does not delete anything for a memory row', async () => {
    const row = makeEntityRow({ type: 'memory', metadata: {} });
    const storage = makeRecordingStorage();
    const { pool } = makeStubPool(archiveResponder(row));

    const result = await bulkArchiveEntities(
      pool,
      makeAuthContext(),
      { ids: [row.id] },
      { imageStorage: storage }
    );

    expect(result.isOk()).toBe(true);
    expect(storage.deletes).toHaveLength(0);
  });

  it('skips the delete when the image row has no usable content type', async () => {
    const missing = makeEntityRow({ metadata: {} });
    const notAnObject = makeEntityRow({ metadata: { image: 'nope' } });
    const unmapped = makeEntityRow({
      metadata: { image: { contentType: 'image/gif' } }
    });

    for (const row of [missing, notAnObject, unmapped]) {
      const storage = makeRecordingStorage();
      const { pool } = makeStubPool(archiveResponder(row));

      const result = await softDeleteEntity(pool, makeAuthContext(), row.id, {
        imageStorage: storage
      });

      expect(result.isOk()).toBe(true);
      expect(storage.deletes).toHaveLength(0);
    }
  });
});

describe('updateEntity image rules', () => {
  function updateResponder(row: TestEntityRow): Responder {
    return (sql) => {
      if (sql.includes('SELECT * FROM entities')) {
        return { rows: [row] };
      }
      if (sql.includes('UPDATE entities')) {
        return { rows: [row] };
      }
      return { rows: [] };
    };
  }

  it('rejects content on an image row before connecting', async () => {
    const row = makeEntityRow();
    const { pool, clientCalls, state } = makeStubPoolWithConnect(
      updateResponder(row)
    );

    const result = await updateEntity(pool, makeAuthContext(), {
      id: row.id,
      version: 1,
      content: 'text on an image'
    });

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.code).toBe(ErrorCode.VALIDATION);
      expect(result.error.message).toBe('image entities cannot carry content');
    }
    expect(state.connects).toBe(0);
    expect(clientCalls).toHaveLength(0);
  });

  it('keeps enrichment_status pending across a tags-only edit', async () => {
    const row = makeEntityRow();
    const { pool, clientCalls } = makeStubPoolWithConnect(
      updateResponder(row)
    );

    const result = await updateEntity(pool, makeAuthContext(), {
      id: row.id,
      version: 1,
      tags: ['bike']
    });

    expect(result.isOk()).toBe(true);
    const update = clientCalls.find((call) =>
      call.sql.includes('UPDATE entities')
    );
    // $5 is enrichment_status.
    expect(update?.params?.[4]).toBe('pending');
  });

  it('strips a client metadata.image key before the merge', async () => {
    const row = makeEntityRow();
    const { pool, clientCalls } = makeStubPoolWithConnect(
      updateResponder(row)
    );

    const result = await updateEntity(pool, makeAuthContext(), {
      id: row.id,
      version: 1,
      metadata: { image: { contentType: 'x' }, note: 'a' }
    });

    expect(result.isOk()).toBe(true);
    const update = clientCalls.find((call) =>
      call.sql.includes('UPDATE entities')
    );
    // $8 is metadata.
    const metadata = update?.params?.[7] as {
      image?: { contentType?: string };
      note?: string;
    };
    expect(metadata?.image?.contentType).toBe('image/png');
    expect(metadata?.note).toBe('a');
  });
});