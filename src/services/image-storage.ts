import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { AppError, ErrorCode } from '../util/errors.js';

export const IMAGE_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/heic'
] as const;

export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];

export interface ImageStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

const EXTENSIONS = new Map<string, 'jpg' | 'png' | 'heic'>([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/heic', 'heic'],
  ['image/heif', 'heic']
]);

export function imageFileExtension(
  contentType: string
): 'jpg' | 'png' | 'heic' | null {
  return EXTENSIONS.get(contentType) ?? null;
}

export function imageFileKey(
  entityId: string,
  contentType: string
): string | null {
  const extension = imageFileExtension(contentType);
  if (extension === null) {
    return null;
  }

  return `${entityId}/original.${extension}`;
}

function assertValidKey(key: string): void {
  const segments = key.split(path.sep);
  if (
    key.length === 0 ||
    path.isAbsolute(key) ||
    segments.includes('..') ||
    key.split('/').includes('..')
  ) {
    throw new AppError(ErrorCode.VALIDATION, 'invalid image storage key');
  }
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  );
}

export function createFsImageStorage(root: string): ImageStorage {
  async function put(key: string, bytes: Buffer): Promise<void> {
    assertValidKey(key);

    const target = path.join(root, key);
    const directory = path.dirname(target);

    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });

    const temporary = path.join(directory, `.tmp-${randomUUID()}`);
    const handle = await fs.open(temporary, 'wx');
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }

    await fs.rename(temporary, target);
  }

  async function get(key: string): Promise<Buffer> {
    assertValidKey(key);

    try {
      return await fs.readFile(path.join(root, key));
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new AppError(ErrorCode.NOT_FOUND, 'image file not found');
      }
      throw error;
    }
  }

  async function remove(key: string): Promise<void> {
    assertValidKey(key);

    try {
      await fs.unlink(path.join(root, key));
    } catch (error) {
      if (isNotFoundError(error)) {
        return;
      }
      throw error;
    }
  }

  return { put, get, delete: remove };
}