# Slice brief: image-upload

Status: draft

## Outcome and boundaries

Add the storage seam, the validated upload path and the entity-service changes an image entity needs. No transport yet: nothing is reachable over REST or MCP after this slice, and no embedding happens.

### 1. `src/services/image-storage.ts` (new)

```ts
export const IMAGE_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/heic'] as const;
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number];

export interface ImageStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export function imageFileExtension(contentType: string): 'jpg' | 'png' | 'heic' | null;
export function imageFileKey(entityId: string, contentType: string): string | null;
export function createFsImageStorage(root: string): ImageStorage;
```

- `imageFileExtension`: `image/jpeg` → `jpg`, `image/png` → `png`, `image/heic` and `image/heif` → `heic`, anything else → `null`. `imageFileKey` returns `<entityId>/original.<ext>`, or `null` when the extension is unknown.
- `createFsImageStorage(root)`: `put` creates the root and the entity directory recursively with mode `0700`, writes a temporary file in the same directory, fsyncs it, then renames it onto the target; `get` reads the file and throws `AppError(NOT_FOUND)` when it is missing; `delete` removes the file and is a no-op when it is already gone.
- Every key is checked before use: an empty key, an absolute key or a key containing a `..` segment throws `AppError(VALIDATION, 'invalid image storage key')`.

### 2. `src/services/image-service.ts` (new)

Export these helpers plus `storeImage`:

- `decodeImageUpload(image: string, maxBytes: number): Buffer` — reject a base64 string that is not valid base64 (`VALIDATION`, `'image is not valid base64'`), whose decoded length is 0 (`VALIDATION`, `'image must not be empty'`) or whose decoded length is above `maxBytes` (`VALIDATION`, `'image exceeds maximum size'`). Check the encoded length against `Math.ceil(maxBytes / 3) * 4 + 8` before decoding so an oversized body is rejected without allocating it.
- `sniffImageContentType(bytes: Buffer): ImageContentType | null` — the magic-byte check on its own: the matching type (HEIC/HEIF gives `image/heic`), or `null` when no family matches.
- `resolveImageContentType(declaredType: string | undefined, bytes: Buffer): ImageContentType` — when `declaredType` is `undefined`, return `sniffImageContentType(bytes)` and reject `null` with `VALIDATION` `'unsupported or unrecognized image type'`. When it is given, normalise `image/heif` to `image/heic`; reject any other declared type with `VALIDATION` `'unsupported image content type'`; sniff the bytes and reject a mismatch (or unrecognisable bytes) with `VALIDATION` `'image bytes do not match the declared content type'`. `storeImage` always passes a declared type.
- `inspectImage(bytes: Buffer): Promise<{ width: number; height: number }>` — `sharp(bytes, { limitInputPixels: 40_000_000 }).metadata()` for the dimensions, then a full decode with `.stats()` so truncated data is rejected; any failure throws `AppError(VALIDATION, 'image_undecodable')`. The decoded pixels are discarded and the stored bytes stay the original upload.
- `storeImage(pool, auth, input, options): ServiceResult<Entity>` with `input = { image: string; contentType: string; filename?: string; tags?: string[]; visibility?: Visibility; owner?: string; source?: string; metadata?: Record<string, unknown> }` and `options = { imageStorage: ImageStorage; maxBytes: number }`. Steps, in order: `requireScope(auth, 'write')`, `checkTypeAccess(auth, 'image')`, `checkVisibilityAccess(auth, input.visibility ?? 'shared')`; decode; resolve the content type; inspect; compute the sha256 of the original bytes; generate the entity id with `crypto.randomUUID()`; `const key = imageFileKey(id, contentType)` (synchronous) and, if `key` is `null`, throw `AppError(VALIDATION, 'unsupported image content type')`; `await imageStorage.put(key, bytes)`; `INSERT INTO entities (...) VALUES (...)` with `type = 'image'`, `content = NULL`, `enrichment_status = 'pending'`, `extraction_status = NULL`, `metadata` = the client metadata with any `image` key removed plus the server-owned block `{ image: { contentType, sizeBytes, sha256, width, height, ...(originalName ? { originalName } : {}) } }`; on any insert failure delete the file just written and rethrow; then `appendAuditEntry` with operation `'store'` and `details: { type: 'image' }`. `originalName` is the caller filename trimmed to 120 characters.

### 3. `src/services/entity-service.ts` (changed)

- `archiveEntityForDelete` gains optional `options: { imageStorage?: ImageStorage; logger?: Pick<Logger, 'warn'> | undefined }` (`import type { Logger } from 'pino'`): after the successful `status = 'archived'` update and the audit entry, when the archived entity's `type` is `'image'` and a storage instance was supplied, derive the key with `imageFileKey(id, contentType)`, with `contentType` read from `metadata.image.contentType`. When that value is not a string or `imageFileKey` returns `null`, skip the file delete and return normally; the archive still succeeds. Otherwise await `imageStorage.delete(key)` with a catch that calls `options.logger?.warn({ err, entityId: id, key }, 'image file delete failed')` and still resolves, so a failed unlink never fails the delete.
- `storeEntity` (the shared path behind `POST /api/entities` and the MCP `store` tool) rejects `input.type === 'image'` with `AppError(VALIDATION, 'image entities are created with store_image (POST /api/images), not store')`, thrown first inside its async block, before any query. `storeImage` does its own insert and does not call `storeEntity`.
- `softDeleteEntity(pool, auth, id, options?: { imageStorage?: ImageStorage; logger?: Pick<Logger, 'warn'> | undefined })` and `bulkArchiveEntities(pool, auth, input, options?)` with the same options type forward them to the shared helper. Both optional, so every existing caller keeps compiling and behaving as today.
- `updateEntity` gains three image-only rules, applied when `existing.type === 'image'` and leaving non-image entities exactly as they are:
  - an `input.content` that is not `undefined` throws `AppError(VALIDATION, 'image entities cannot carry content')`, thrown after the existing row is fetched and after the access and version checks, and before `pool.connect()` / the `UPDATE`;
  - `enrichment_status` is written back unchanged instead of being recomputed from content (today's `hasContent(nextContent) ? ... : null` would clear `pending` and hide the row from the worker queue);
  - a client-supplied `metadata.image` key is removed from `input.metadata` before the merge, so the server-owned block already on the row is preserved.

### 4. `tests/unit/image-upload.test.ts` (new)

Cover, with no database: the three magic-byte families and a rejected buffer; `image/heif` normalised to `image/heic`; declared/actual mismatch; malformed base64; the empty and oversize rejections including the encoded-length pre-check; `inspectImage` on a real 2×2 PNG (accepted, width and height returned) and on truncated bytes (`image_undecodable`); `imageFileKey` for all four accepted content types plus `null` for an unknown one; and `createFsImageStorage` against a `mkdtemp` directory — put/get round-trip, root permissions `0700`, key with `..` rejected, `get` of a missing key `NOT_FOUND`, `delete` of a missing key harmless. Also cover `sniffImageContentType` returning the type or `null`, and `resolveImageContentType(undefined, ...)` returning the sniffed type or rejecting with `'unsupported or unrecognized image type'`.

Cover `storeImage`, `storeEntity` and the archive paths with a stub pool (`{ query } as unknown as Pool`, where `query` records each SQL string and answers by matching on it; none of these functions needs `pool.connect`) and a recording `ImageStorage`:

- `storeImage` happy path: `put` is called with `<id>/original.png` before the `INSERT INTO entities`; the insert carries type `image`, content `NULL`, `enrichment_status` `pending`.
- `storeImage` with a throwing insert: the result is an error and `delete` was called with the key that was put.
- `storeEntity` with `type: 'image'`: `VALIDATION` naming `store_image`, and `query` was never called.
- `softDeleteEntity` and `bulkArchiveEntities` on an image row: `delete` is called with its key; a rejecting `delete` calls the stub `logger.warn` once and the result is still success; without `imageStorage` they succeed; a `memory` row triggers no `delete`; an image row without a string `metadata.image.contentType`, or with an unmapped one, triggers no `delete` and still succeeds.

Cover `updateEntity` on a pending image row. This one function also calls `pool.connect`, so the stub adds `connect` returning `{ query, release }`:

- an input with `content`: `VALIDATION`, and `connect` was never called;
- a tags-only edit: the `UPDATE entities` parameters carry `enrichment_status` (`$5`) still `pending`;
- an input `metadata` of `{ image: { contentType: 'x' }, note: 'a' }`: the metadata parameter (`$8`) keeps the row's own `image` block and contains `note`.

Build the test image with `sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer()` rather than committing a binary fixture.

`sharp` is a dependency change, which the worker runtime may not make: it is installed outside the slices. If it does not resolve, stop and report.

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `src/auth/key-service.ts`, `src/util/errors.ts`, `src/types/common.ts`, `tests/integration/entity-service.test.ts`, `tests/contract/rest-api.test.ts`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- A place to keep the original picture files, one directory per picture, behind a small interface so a future cloud bucket can replace it.
- An upload is checked hard before anything is stored: real picture, allowed format, size limit. A mislabelled or broken file is rejected instead of stored.
- Deleting a picture, in the single or bulk path, now also removes its file.
- The ordinary "store a memory" path refuses to create picture records and points to the picture upload instead.
- Editing a picture record cannot inject text content, cannot silently lose its place in the embedding queue, and cannot overwrite the file details the server recorded.

Done when:
- The storage steps work on a temporary directory and every rejection happens before a write.
- The existing entity tests still pass unchanged.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `src/services/entity-service.ts`, `src/auth/key-service.ts`, `src/types/common.ts`, `src/util/errors.ts`, `src/types/entities.ts`.

Settled by this change and not open here: accepted formats and the 4 MB cap (configuration, passed in by callers), the `<entityId>/original.<ext>` layout, the server-owned `metadata.image` block, and best-effort byte deletion on archive. Duplicate detection by sha256 is explicitly out of scope: a re-upload creates a second entity with its own file.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| Malformed base64, empty payload, payload above `maxBytes`, encoded length above the pre-check bound | `VALIDATION` before any sharp call or storage write | img-02 | image-upload-check |
| Unsupported declared type; declared type contradicting the sniffed family; unrecognisable bytes | `VALIDATION` with the messages named above; sniffing accepts all three families and the heif alias | img-02 | image-upload-check |
| Truncated or undecodable bytes | `VALIDATION` with message `image_undecodable`; nothing is written | img-02 | image-upload-check |
| `storeImage` happy path and insert failure | file written under `<id>/original.<ext>` before the row; row is `type='image'`, `content NULL`, `enrichment_status='pending'`; on insert failure the file is gone again | img-02 | image-upload-check |
| `storeEntity` called with `type: 'image'` | `VALIDATION` naming `store_image`; no query runs | img-02 | image-upload-check |
| `createFsImageStorage` put/get/delete, root mode, traversal key | round-trip bytes, root `0700`, `..` key `VALIDATION`, missing `get` `NOT_FOUND`, missing `delete` silent | img-03 | image-upload-check |
| Archive of an image entity through soft delete and through bulk archive, with and without a storage instance | bytes deleted through the storage in both paths; a failing unlink does not fail the delete; non-image entities unchanged | img-03 | image-upload-check |
| `updateEntity` on an image row with `content`, with a tags-only edit, and with a client `metadata.image` | content is `VALIDATION` with no `UPDATE`; `enrichment_status` stays `pending`; the server-owned `image` block is kept | img-11 | image-upload-check |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop and report if `import sharp from 'sharp'` does not resolve.
- Stop if the work would need a change to a protected file, a file of another slice, or a deletion.
- Report every file you created or changed.

## Slice test review contract

The JSON block must exactly match slice.json.testReview.

```json
{
  "schemaVersion": 1,
  "workflow": "slice-tests",
  "criteria": [
    {
      "id": "image-upload-tests",
      "requirementIds": [
        "img-02",
        "img-03",
        "img-11"
      ],
      "question": "Does the test pin the upload validation order and every rejection (malformed base64, empty, over the byte cap, unsupported declared type, magic-byte mismatch, undecodable bytes) before any write, the fs storage contract (key derived from the entity id and sniffed type, 0700 root, round-trip, traversal key rejected, delete of a missing key harmless), and the image rules of updateEntity (content rejected, enrichment_status kept, client metadata.image stripped)?",
      "interfaces": [
        "src/services/entity-service.ts",
        "src/auth/key-service.ts",
        "src/types/common.ts",
        "src/util/errors.ts",
        "src/types/entities.ts"
      ],
      "testPaths": [
        "tests/unit/image-upload.test.ts"
      ]
    }
  ]
}
```

## Approved slice requirements

The JSON array must exactly match the requirement records referenced by slice.json.testReview.

```json
[
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-02",
    "text": "storeImage validates before any write, in this order: base64 decoding with malformed, empty and above-IMAGE_MAX_BYTES input rejected as VALIDATION; the declared content type must be image/jpeg, image/png or image/heic with image/heif normalized to image/heic; the leading magic bytes must match that family; a sharp metadata read plus a full decode must succeed. Only then does it write the original upload bytes to storage and insert an entity with type 'image', content NULL, enrichment_status 'pending' and a server-owned metadata.image block {contentType,sizeBytes,sha256,width,height,originalName?}, deleting the written file if the insert fails."
  },
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-03",
    "text": "ImageStorage offers put, get and delete over the key '<entityId>/original.<ext>' whose extension is derived from the sniffed content type, rejects keys containing '..', and ships one fs backend rooted at IMAGE_STORAGE_DIR (created 0700); the shared archiveEntityForDelete helper deletes the bytes of an archived image entity, best effort and logged, so soft delete and bulk archive behave identically."
  },
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-11",
    "text": "updateEntity on an image entity rejects a content field with VALIDATION, leaves enrichment_status unchanged across tag, status, visibility, owner, source and metadata edits, and strips a client-supplied metadata.image key before the merge, while non-image entities keep today's behaviour."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
