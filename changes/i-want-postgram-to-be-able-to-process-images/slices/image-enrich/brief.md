# Slice brief: image-enrich

Status: draft

## Outcome and boundaries

Make the background worker turn a pending image entity into an embedded image, and add the provider that does the embedding. Transports and `src/index.ts` are a later slice: after this slice nothing user-facing changes yet.

### 1. `src/services/embeddings/image-providers.ts` (new)

```ts
export const IMAGE_EMBEDDING_PINNED_DIMENSIONS = 3072;

export interface ImageEmbeddingProvider {
  readonly name: 'google';
  readonly model: string;
  readonly dimensions: number;
  embedImage(bytes: Buffer, contentType: string): Promise<number[]>;
  embedQuery(text: string): Promise<number[]>;
}

export function normalizeImageForEmbedding(bytes: Buffer, inputSize: number): Promise<Buffer>;
export function assertImageEmbeddingDimensions(dimensions: number): void;
export function createImageEmbeddingProvider(config: {
  provider: 'google';
  model: string;
  dimensions: number;
  baseUrl: string;
  apiKey: string;
  inputSize: number;
  timeoutMs?: number | undefined;
  fetchImpl?: ((input: string, init: RequestInit) => Promise<Response>) | undefined;
}): ImageEmbeddingProvider;
```

- `normalizeImageForEmbedding` is the single definition of the resize step: `rotate()` (EXIF), `resize({ width: inputSize, height: inputSize, fit: 'inside', withoutEnlargement: true })`, `toColorspace('srgb')`, `jpeg({ quality: 85 })`. It must produce byte-identical output for the same logical image supplied as JPEG and as PNG. On any decode failure it throws `AppError(VALIDATION, 'image_undecodable')`, and `embedImage` lets that error pass through unchanged (image search relies on it).
- `assertImageEmbeddingDimensions` throws `AppError(VALIDATION, ...)` when the argument differs from `IMAGE_EMBEDDING_PINNED_DIMENSIONS`; a previous migration is immutable, so the message must tell the operator that a dimension change needs a new migration.
- `createImageEmbeddingProvider` returns an adapter whose `embedImage` normalizes once and then posts base64 `inlineData: { mimeType: 'image/jpeg', data }`, whose `embedQuery` posts a `{ text }` part, both to `${baseUrl}/models/${model}:embedContent` with `taskType: 'SEMANTIC_SIMILARITY'` and `outputDimensionality: dimensions`, an `x-goog-api-key` header and an `AbortController` timeout (`timeoutMs`, default 30000) that rejects with an `AppError` whose message names the timeout. It reads the vector from `.embedding.values`, rejects a non-numeric result, rejects a vector length that differs from `dimensions`, and turns a non-2xx response into an `AppError(EMBEDDING_FAILED)` carrying the status.

### 2. `src/services/enrichment-worker.ts` (changed)

- `PendingEntityRow.content` becomes `string | null`.
- Keep the extraction row non-null: change its declaration to `type PendingExtractionRow = Omit<PendingEntityRow, 'content'> & { content: string; visibility: string; owner: string | null; extraction_model_override: string | null; extraction_provider_override: string | null };` (its query already filters `content IS NOT NULL`). Change nothing inside `processNextExtractionEntity`.
- `EnrichmentWorkerOptions` gains `imageStorage?: ImageStorage` and `imageEmbeddingProvider?: ImageEmbeddingProvider`.
- `hasPendingEnrichment` and the claim query use `(content IS NOT NULL OR type = 'image')` in place of `content IS NOT NULL`, keeping the pending/failed retry predicate and `FOR UPDATE SKIP LOCKED` unchanged. No new columns are needed: the claim select already returns `id`, `type`, `content` and `metadata`.
- In `processNextEnrichmentEntity`, immediately after the claim and before `chunkText`: when `entity.type === 'image'`, run the image branch and skip everything else. The branch reads the bytes with `options.imageStorage.get(key)` (key from `imageFileKey(entity.id, contentType)` where `contentType` comes from `metadata.image.contentType`), calls `options.imageEmbeddingProvider.embedImage(bytes, contentType)`, then `DELETE FROM image_embeddings WHERE entity_id = $1` and `INSERT INTO image_embeddings (entity_id, embedding, provider, model, dimensions) VALUES ($1, $2::vector, $3, $4, $5)` using the same `[${vector.join(',')}]` string form the chunk insert uses (`$3 = options.imageEmbeddingProvider.name`, `$4 = options.imageEmbeddingProvider.model`, `$5 = options.imageEmbeddingProvider.dimensions`; before the delete and insert, a vector whose `length` differs from `options.imageEmbeddingProvider.dimensions` throws), then sets `enrichment_status = 'completed'`, `enrichment_attempts = 0`, `enrichment_error = NULL` and commits. A missing storage or provider option, a missing file, a provider error or a dimension mismatch all fall through to the existing catch: rollback, `failed`, `enrichment_attempts + 1`, truncated error message. Image rows never call `chunkText`, never insert a chunk and never queue extraction.
- After the image branch returns, bind `const content = entity.content ?? ''` once and use it for both `chunkText(content)` and `contentHash(content)` in the text path (`contentHash` takes a `string`; the claim guarantees content for non-image rows). Make no other text-path change; the one allowed exception is the `PendingExtractionRow` declaration above.

### 3. `src/services/queue-service.ts` (changed)

`getQueueStatus`'s counts query uses the same `(content IS NOT NULL OR type = 'image')` predicate, so image work appears in the queue tool.

### 4. `src/services/admin-maintenance-service.ts` (changed)

`ENTITY_TYPES` gains `'image'`; `buildReembedSelection`'s base condition becomes `(content IS NOT NULL OR type = 'image')`. Leave the reextract selection and preview queries alone: images never reach extraction.

### 5. `src/transport/admin-maintenance.ts` (changed)

The admin maintenance `entityTypeSchema` gains `'image'`, so a maintenance scope of `{ kind: 'type', type: 'image' }` is accepted.

### 6. `tests/unit/image-providers.test.ts` (new)

Build fixtures with sharp, no committed binaries. Cover: JPEG and PNG of the same 4×4 picture normalizing to byte-identical output; a picture larger than the input size being downscaled with the aspect ratio kept and never enlarged below it; an EXIF orientation of 6 producing the rotated dimensions; `embedImage` posting `inlineData` and `embedQuery` posting `text` to a `models/<model>:embedContent` URL captured by a fake `fetchImpl`, including `outputDimensionality` and the API-key header; a response vector of the wrong length rejecting; a non-2xx response rejecting; `assertImageEmbeddingDimensions(3072)` passing while `1024` throws; `normalizeImageForEmbedding` on garbage bytes rejecting with `VALIDATION` `'image_undecodable'`; a `fetchImpl` that only rejects when its `AbortSignal` fires, with a small `timeoutMs`, rejecting with an `AppError`; and `previewAdminReembedMaintenance(pool, { scope: { kind: 'type', type: 'image' } })` against a stub pool (`{ query } as unknown as Pool`, returning `{ rows: [{ count: '1' }] }`) resolving, with the captured SQL containing `(content IS NOT NULL OR type = 'image')` and the params containing `'image'`.

`sharp` is a dependency change, which the worker runtime may not make: it is installed outside the slices. If it does not resolve, stop and report.

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `src/services/embeddings/providers.ts`, `src/services/embedding-service.ts`, `src/services/chunking-service.ts`, `tests/integration/enrichment-worker.test.ts`, `tests/integration/queue-service.test.ts`, `tests/unit/embedding-service.test.ts`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- An uploaded picture is now actually looked at by an external image model in the background, and its "fingerprint" is stored so text and pictures can be compared.
- Pictures are always prepared the same way first (rotated upright, shrunk to the configured size, standard colour and format), so the same picture always produces the same input whatever format it arrived in.
- A failed picture follows the same retry rules as text, and the queue tool reports picture work.
- The existing maintenance job can re-embed pictures after a model change.

Done when:
- The same picture as JPEG and as PNG yields the same prepared bytes, and the API call carries the expected fields.
- Existing text enrichment behaviour and its tests are unchanged.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `src/services/enrichment-worker.ts`, `src/services/queue-service.ts`, `src/services/embeddings/providers.ts`, `src/services/embedding-service.ts`, `src/services/admin-maintenance-service.ts`, `src/transport/admin-maintenance.ts`.

Unverified external fact carried by this slice: the `gemini-embedding-2` model id, its 3072 dimensions, the `:embedContent` request/response shape and whether `outputDimensionality` is honoured. They come from the proposal's operator decision and Google's published embeddings API (<https://ai.google.dev/api/embeddings>), and were not checked against the live API while preparing this change. Keep them in configuration, assert the returned length, and report anything that contradicts the shape instead of silently reshaping the response.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| Same picture as JPEG and as PNG; picture larger than `IMAGE_INPUT_SIZE`; EXIF orientation 6 | identical normalized bytes; downscaled with aspect kept and never enlarged; rotated dimensions | img-05 | image-enrich-check |
| `embedImage` / `embedQuery` against a fake `fetchImpl` | image part is `inlineData` with `mimeType` and base64 data, query part is `text`, URL is `models/<model>:embedContent`, body carries `taskType` and `outputDimensionality`, header carries the key | img-05 | image-enrich-check |
| Wrong-length vector; non-2xx response; timeout; `assertImageEmbeddingDimensions` mismatch | each rejects with an `AppError`; nothing is stored | img-05 | image-enrich-check |
| Claim of a pending image row with a provider that succeeds | `image_embeddings` row written with provider/model/dimensions, `enrichment_status='completed'`, no chunk row, no extraction status | img-04 | image-feature |
| Claim of a pending image row with a failing provider | `enrichment_status='failed'`, `enrichment_attempts` incremented, no image or chunk row | img-04 | image-feature |
| Reembed preview with `{ kind: 'type', type: 'image' }` | the service accepts the scope and its selection includes image rows | img-05a | image-enrich-check |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop and report if `import sharp from 'sharp'` does not resolve.
- Stop if the live API (only if credentials are available) shows that images and text cannot share one embedding space, or that `outputDimensionality` is rejected: that changes the product decision, so return to the operator instead of reshaping the adapter.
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
      "id": "image-providers-tests",
      "requirementIds": [
        "img-05",
        "img-04",
        "img-05a"
      ],
      "question": "Does the test prove that the same logical image supplied as JPEG and as PNG normalizes to byte-identical output, that EXIF orientation is applied, that an image above IMAGE_INPUT_SIZE is downscaled with its aspect ratio kept, and that the Google adapter posts inlineData for images and text for queries to models/{model}:embedContent with outputDimensionality and rejects a vector whose length differs from the configured dimension?",
      "interfaces": [
        "src/services/enrichment-worker.ts",
        "src/services/queue-service.ts",
        "src/services/embeddings/providers.ts",
        "src/services/embedding-service.ts",
        "src/services/admin-maintenance-service.ts",
        "src/transport/admin-maintenance.ts"
      ],
      "testPaths": [
        "tests/unit/image-providers.test.ts"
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
    "id": "img-05",
    "text": "A configurable image-embedding provider slot with one 'google' backend implements embedImage(bytes, contentType) and embedQuery(text) against models/{model}:embedContent, normalizes every image exactly once inside the adapter (EXIF rotate, resize to IMAGE_INPUT_SIZE with fit inside and no enlargement, sRGB, jpeg quality 85) and asserts that the returned vector length equals IMAGE_EMBEDDING_DIMENSIONS; config.ts gains IMAGE_STORAGE_DIR (./data/images), IMAGE_MAX_BYTES (4194304), IMAGE_INPUT_SIZE (1024), IMAGE_RESTORE_MAX_BYTES (2147483648), IMAGE_EMBEDDING_PROVIDER (google), IMAGE_EMBEDDING_MODEL (gemini-embedding-2), IMAGE_EMBEDDING_DIMENSIONS (3072), IMAGE_EMBEDDING_BASE_URL (https://generativelanguage.googleapis.com/v1beta), IMAGE_EMBEDDING_API_KEY and IMAGE_EMBEDDING_TIMEOUT_MS (30000)."
  },
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-04",
    "text": "The enrichment worker claims rows whose content is not null OR whose type is 'image'; for an image row it reads the stored bytes, embeds them through the image provider, replaces the row in image_embeddings (delete then insert with provider, model and dimensions) and sets enrichment_status 'completed', while a failure sets 'failed' and increments enrichment_attempts inside the existing three-attempt, five-minute retry budget; image rows never enter chunkText or extraction, and getQueueStatus uses the same content-or-image predicate so image work is reported."
  },
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-05a",
    "text": "Re-embedding images reuses the existing reembed maintenance operation: buildReembedSelection selects content-bearing or image rows, the admin maintenance scope accepts the type 'image', and after migration 019 has been applied a dimension change ships as a new migration because an applied migration file is immutable."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
