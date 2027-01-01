import { createHash, randomUUID } from 'node:crypto';

import { ResultAsync } from 'neverthrow';
import type { Pool } from 'pg';
import sharp from 'sharp';

import {
  checkTypeAccess,
  checkVisibilityAccess,
  requireScope
} from '../auth/key-service.js';
import type { AuthContext } from '../auth/types.js';
import type { ServiceResult } from '../types/common.js';
import type {
  Entity,
  EntityStatus,
  EntityType,
  EnrichmentStatus,
  Visibility
} from '../types/entities.js';
import { appendAuditEntry } from '../util/audit.js';
import { AppError, ErrorCode } from '../util/errors.js';
import { normalizeOwner } from './owner-filter.js';
import type { ImageContentType, ImageStorage } from './image-storage.js';
import {
  IMAGE_CONTENT_TYPES,
  imageFileKey
} from './image-storage.js';

type ImageEntityRow = {
  id: string;
  type: EntityType;
  content: string | null;
  visibility: Visibility;
  owner: string | null;
  status: EntityStatus | null;
  enrichment_status: EnrichmentStatus;
  version: number;
  tags: string[];
  source: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
};

export type StoreImageInput = {
  image: string;
  contentType: string;
  filename?: string | undefined;
  tags?: string[] | undefined;
  visibility?: Visibility | undefined;
  owner?: string | null | undefined;
  source?: string | null | undefined;
  metadata?: Record<string, unknown> | undefined;
};

export type StoreImageOptions = {
  imageStorage: ImageStorage;
  maxBytes: number;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'heif',
  'mif1',
  'msf1'
]);

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

function toAppError(error: unknown, fallbackMessage: string): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof Error) {
    return new AppError(ErrorCode.INTERNAL, fallbackMessage, {
      cause: error.message
    });
  }

  return new AppError(ErrorCode.INTERNAL, fallbackMessage);
}

function mapImageEntity(row: ImageEntityRow): Entity {
  return {
    id: row.id,
    type: row.type,
    content: row.content,
    visibility: row.visibility,
    owner: row.owner,
    status: row.status,
    enrichmentStatus: row.enrichment_status,
    version: row.version,
    tags: row.tags,
    source: row.source,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

export function decodeImageUpload(image: string, maxBytes: number): Buffer {
  // Reject an oversized body before decoding it into memory.
  const encodedBound = Math.ceil(maxBytes / 3) * 4 + 8;
  if (image.length > encodedBound) {
    throw new AppError(ErrorCode.VALIDATION, 'image exceeds maximum size');
  }

  if (!BASE64_RE.test(image) || image.length % 4 !== 0) {
    throw new AppError(ErrorCode.VALIDATION, 'image is not valid base64');
  }

  const bytes = Buffer.from(image, 'base64');

  if (bytes.length === 0) {
    throw new AppError(ErrorCode.VALIDATION, 'image must not be empty');
  }

  if (bytes.length > maxBytes) {
    throw new AppError(ErrorCode.VALIDATION, 'image exceeds maximum size');
  }

  return bytes;
}

export function sniffImageContentType(
  bytes: Buffer
): ImageContentType | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  if (
    bytes.length >= PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  ) {
    return 'image/png';
  }

  if (
    bytes.length >= 12 &&
    bytes.toString('latin1', 4, 8) === 'ftyp' &&
    HEIC_BRANDS.has(bytes.toString('latin1', 8, 12))
  ) {
    return 'image/heic';
  }

  return null;
}

function normalizeDeclaredContentType(
  declaredType: string
): ImageContentType | null {
  if (declaredType === 'image/heif') {
    return 'image/heic';
  }

  for (const accepted of IMAGE_CONTENT_TYPES) {
    if (accepted === declaredType) {
      return accepted;
    }
  }

  return null;
}

export function resolveImageContentType(
  declaredType: string | undefined,
  bytes: Buffer
): ImageContentType {
  if (declaredType === undefined) {
    const sniffed = sniffImageContentType(bytes);
    if (sniffed === null) {
      throw new AppError(
        ErrorCode.VALIDATION,
        'unsupported or unrecognized image type'
      );
    }
    return sniffed;
  }

  const normalized = normalizeDeclaredContentType(declaredType);
  if (normalized === null) {
    throw new AppError(
      ErrorCode.VALIDATION,
      'unsupported image content type'
    );
  }

  const sniffed = sniffImageContentType(bytes);
  if (sniffed !== normalized) {
    throw new AppError(
      ErrorCode.VALIDATION,
      'image bytes do not match the declared content type'
    );
  }

  return sniffed;
}

export async function inspectImage(
  bytes: Buffer
): Promise<{ width: number; height: number }> {
  try {
    const image = sharp(bytes, { limitInputPixels: 40_000_000 });
    const metadata = await image.metadata();
    const { width, height } = metadata;
    if (width === undefined || height === undefined) {
      throw new AppError(ErrorCode.VALIDATION, 'image_undecodable');
    }

    // Full decode so truncated or corrupt data is rejected; the pixels are
    // discarded and the stored bytes stay the original upload.
    await image.stats();

    return { width, height };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(ErrorCode.VALIDATION, 'image_undecodable');
  }
}

export function storeImage(
  pool: Pool,
  auth: AuthContext,
  input: StoreImageInput,
  options: StoreImageOptions
): ServiceResult<Entity> {
  return ResultAsync.fromPromise(
    (async () => {
      requireScope(auth, 'write');
      checkTypeAccess(auth, 'image');
      checkVisibilityAccess(auth, input.visibility ?? 'shared');

      const bytes = decodeImageUpload(input.image, options.maxBytes);
      const contentType = resolveImageContentType(input.contentType, bytes);
      const { width, height } = await inspectImage(bytes);

      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const id = randomUUID();
      const key = imageFileKey(id, contentType);
      if (key === null) {
        throw new AppError(
          ErrorCode.VALIDATION,
          'unsupported image content type'
        );
      }

      await options.imageStorage.put(key, bytes);

      const originalName = input.filename?.trim().slice(0, 120);
      const clientMetadata: Record<string, unknown> = input.metadata
        ? { ...input.metadata }
        : {};
      delete clientMetadata['image'];

      const metadata: Record<string, unknown> = {
        ...clientMetadata,
        image: {
          contentType,
          sizeBytes: bytes.length,
          sha256,
          width,
          height,
          ...(originalName ? { originalName } : {})
        }
      };

      let row: ImageEntityRow | undefined;
      try {
        const result = await pool.query<ImageEntityRow>(
          `
            INSERT INTO entities (
              id,
              type,
              content,
              visibility,
              owner,
              status,
              enrichment_status,
              extraction_status,
              tags,
              source,
              metadata
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING *
          `,
          [
            id,
            'image',
            null,
            input.visibility ?? 'shared',
            normalizeOwner(input.owner),
            null,
            'pending',
            null,
            input.tags ?? [],
            input.source ?? null,
            metadata
          ]
        );

        row = result.rows[0];
      } catch (error) {
        try {
          await options.imageStorage.delete(key);
        } catch {
          // Best-effort cleanup; the original insert failure is preserved.
        }
        throw error;
      }

      if (!row) {
        try {
          await options.imageStorage.delete(key);
        } catch {
          // Best-effort cleanup; the original failure is preserved.
        }
        throw new AppError(ErrorCode.INTERNAL, 'Failed to store image entity');
      }

      const entity = mapImageEntity(row);
      await appendAuditEntry(pool, {
        apiKeyId: auth.apiKeyId,
        operation: 'store',
        entityId: entity.id,
        details: {
          type: 'image'
        }
      });

      return entity;
    })(),
    (error) => toAppError(error, 'Failed to store image')
  );
}