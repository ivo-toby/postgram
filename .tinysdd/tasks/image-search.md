# Slice brief: image-search

Status: draft

## Outcome and boundaries

Add the image search service and make general search see images. No routes and no MCP tools in this slice: the service layer is callable, but nothing is reachable over HTTP yet.

### 1. `src/services/image-search-service.ts` (new)

```ts
export const IMAGE_RRF_K = 60;
export const IMAGE_RECENCY_WEIGHT = 0.1;

export type ImageSearchInput = {
  query?: string | undefined;
  image?: string | undefined;
  imageContentType?: string | undefined;
  tags?: string[] | undefined;
  visibility?: Visibility | undefined;
  owner?: string | undefined;
  includeArchived?: boolean | undefined;
  limit?: number | undefined;
  threshold?: number | undefined;
  includeBytes?: boolean | undefined;
  recencyWeight?: number | undefined;
};

export type ImageSearchImage = {
  contentType: string;
  sizeBytes: number;
  sha256: string;
  width: number;
  height: number;
  bytes?: string;
};

export type ImageSearchHit = {
  entity: Entity;
  similarity: number;
  score: number;
  image: ImageSearchImage;
};

export type ImageSearchOptions = {
  provider: ImageEmbeddingProvider;
  imageStorage: ImageStorage;
  maxBytes: number;
  defaultThreshold?: number | undefined;
  logger?: Pick<Logger, 'warn'> | undefined;
  now?: (() => Date) | undefined;
};

export function imageLaneScore(input: {
  rank: number;
  createdAt: Date;
  now: Date;
  recencyWeight?: number | undefined;
}): number;
export function mergeImageLane(
  textResults: SearchResult[],
  imageHits: ImageSearchHit[],
  limit: number
): SearchResult[];
export function searchImages(
  pool: Pool,
  auth: AuthContext,
  input: ImageSearchInput,
  options: ImageSearchOptions
): ServiceResult<{ results: ImageSearchHit[] }>;
```

Rules:

- The first two statements of `searchImages` (inside its async block) are `requireScope(auth, 'read')` and `checkTypeAccess(auth, 'image')`, before any validation, decoding or provider call.
- `image-search-service.ts` defines its own private row type and private `mapEntity` to turn an `e.*` row into an `Entity`: the same fields as `mapEntity` in `search-service.ts` (lines 125-141), with `createdAt` and `updatedAt` made with `toISOString()`. Neither existing `mapEntity` is exported; do not import one.
- Exactly one of `input.query` (non-empty after trim) or `input.image` must be present, otherwise `AppError(VALIDATION, 'exactly one of query or image is required')`.
- Query image handling: decode with `decodeImageUpload(input.image, options.maxBytes)`, then call `resolveImageContentType(input.imageContentType, bytes)` from `image-service.ts`, passing `undefined` through when no type was supplied. That helper sniffs, and throws `VALIDATION` `'unsupported or unrecognized image type'` for an unrecognisable buffer without a supplied type, and `VALIDATION` `'image bytes do not match the declared content type'` for a contradiction. Do not re-implement sniffing. A decode failure arrives from `embedImage` as `AppError(VALIDATION, 'image_undecodable')`; let it pass through unchanged. Query images are never persisted.
- The query vector: `options.provider.embedQuery(text)` for a text query, `options.provider.embedImage(bytes, contentType)` for an image query. No normalization in this module; the adapter does it.
- SQL, in this order of placeholders: `$1` the vector as `vectorToSql(vector)`, `$2` the configured dimension (`options.provider.dimensions`), `$3` the effective threshold (`input.threshold ?? options.defaultThreshold ?? 0.35`), `$4` the limit (`input.limit ?? 10`), then the filter placeholders.

```sql
SELECT ie.entity_id, e.*, 1 - (ie.embedding <=> $1::vector) AS similarity
FROM image_embeddings ie
JOIN entities e ON e.id = ie.entity_id
WHERE ie.dimensions = $2
  AND 1 - (ie.embedding <=> $1::vector) >= $3
  AND e.type = 'image'
  AND ($5::boolean = true OR e.status IS DISTINCT FROM 'archived')
  AND ($6::text[] IS NULL OR e.tags @> $6)
  AND ($7::text IS NULL OR e.visibility = $7)
  AND e.visibility = ANY($8)
  AND <ownerSqlCondition('e.owner', '$9')>
ORDER BY ie.embedding <=> $1::vector
LIMIT $4
```

  Add a comment that image entities are never session-scoped memories, which is why `scopedMemoryVisibilitySql` is not applied here.
- Each hit gets `score = imageLaneScore({ rank, createdAt, now, recencyWeight: input.recencyWeight })` with `rank` starting at 1 in SQL order, `now = options.now?.() ?? new Date()`, and `imageLaneScore` = `(1 / (IMAGE_RRF_K + rank)) * (1 + (recencyWeight ?? IMAGE_RECENCY_WEIGHT) * Math.pow(0.5, ageDays / 30))` (a weight of `0` stays `0`) where `ageDays` is `Math.max(0, (now - createdAt) / 86400000)`. `IMAGE_RRF_K` must stay equal to `RRF_K` in `search-service.ts` (60) and the half-life must stay 30 days.
- `image` on a hit: `contentType`, `sizeBytes`, `sha256`, `width` and `height` read from the entity's `metadata.image` block (narrow with `typeof`; a malformed block is `VALIDATION` `'image metadata is missing'`). `bytes` is added only when `input.includeBytes === true`, read from `options.imageStorage.get(imageFileKey(entity.id, contentType))` and base64 encoded. A missing file with `includeBytes` is `NOT_FOUND`.
- `mergeImageLane` maps each hit to a `SearchResult` with `chunkContent: ''`, keeps the hit's `score` and `similarity`, and attaches the `image` block on the result as an extra property typed `image?: ImageSearchImage`. Concatenate text results and mapped hits, sort by `score` descending then `entityId` ascending, and slice to `limit`. Never mutate the inputs.

### 2. `src/services/search-service.ts` (changed)

- `SearchResult` gains `image?: ImageSearchImage | undefined` (import the type from `image-search-service.js`).
- `SearchInput` gains `includeBytes?: boolean | undefined`.
- `SearchOptions` gains `imageLane?: ImageSearchOptions | undefined` (everything the image service needs except the query).
- In `searchEntities`, after the text lane produced `results`:
  - run the image lane only when `options.imageLane` is set, `(auth.allowedTypes === null || auth.allowedTypes.includes('image'))`, (`input.type === undefined || input.type === 'image'`) and `input.memoryRole === undefined`. When a memory role is requested the image lane does not run and the text results are returned as today;
  - when `input.type === 'image'` and `input.memoryRole === undefined`, skip the text lane entirely and return the image lane results only (mapped through `mergeImageLane([] , hits, limit)`);
  - otherwise await both lanes (the text lane keeps its current behaviour and score formula), merge with `mergeImageLane(results.results, imageHits, limit)` and use the merged array for the edge-summary and graph-expansion steps;
  - a failing image lane logs `options.logger?.warn` and is dropped: it must never fail the text query;
  - call the lane exactly like this, with the `query`, `limit` and `recencyWeight` that `searchEntities` already computed:

    ```ts
    searchImages(
      pool,
      auth,
      {
        query,
        tags: input.tags,
        visibility: input.visibility,
        owner: input.owner,
        includeArchived: input.includeArchived,
        limit,
        threshold: input.threshold,
        includeBytes: input.includeBytes === true,
        recencyWeight
      },
      {
        ...options.imageLane,
        defaultThreshold:
          options.defaultThreshold ?? options.imageLane.defaultThreshold
      }
    )
    ```

    Await it and unwrap the result: on success the hits are `value.results`; on failure log the warning and use no hits.

### 3. `tests/unit/image-search.test.ts` (new)

No database. Cover `imageLaneScore` (rank 1 and rank 2 at a fixed date give exactly `1/61` and `1/62` times the recency factor; a 30-day-old and a fresh entity differ by the half-life factor; with `recencyWeight: 0` rank 1 scores exactly `1/61` whatever the age), `mergeImageLane` (image hit and text hit interleaved by score, ties broken by entity id ascending, truncation to the limit, `chunkContent` empty on image results), the image lane being the only source when `type: 'image'` is requested, and the query-image type resolution: supplied type accepted, supplied `image/heif` normalised, no supplied type sniffed from real PNG/JPEG bytes, unrecognisable buffer rejected, contradiction rejected. Use fabricated `SearchResult` and `ImageSearchHit` values and real tiny buffers built with sharp when a sniffable image is needed. Add one case: `searchEntities` with `memoryRole: 'session_context'` and an `imageLane` configured (stub pool and stub embedding service) returns no image result and calls neither `embedQuery` nor `embedImage` of the image provider.

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `src/services/owner-filter.ts`, `src/auth/key-service.ts`, `src/services/embedding-service.ts`, `tests/unit/search-scoring.test.ts`, `tests/integration/search-service.test.ts`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- Searching by text can now also return pictures, and there is a picture-only search that accepts either a phrase or another picture.
- Picture hits are ranked on the same scale as text hits, filtered by the same similarity floor, and obey the same visibility and ownership rules.
- The original file is attached to a result only when the caller asks for it.

Done when:
- The picture-only search returns nothing below the threshold and nothing the key may not see.
- A query picture without a declared type is recognised from its bytes, and an unrecognisable one is refused.
- Mixed results come back in one stable order.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `src/services/search-service.ts`, `src/services/owner-filter.ts`, `src/services/embedding-service.ts`, `src/auth/key-service.ts`.

Settled by this change and not open here: the image lane uses the same cosine threshold as the text lane, images carry an empty `chunkContent`, `includeBytes` defaults to false, and the search response shape is `{ entity, chunk_content: '', similarity, score, image }`.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| Text query plus an image lane with a closer image | merged list ordered by score descending, ties by entity id ascending, truncated to the limit, text score formula unchanged | img-06 | image-search-check |
| `type: 'image'` request | only image results, no text lane work, `chunkContent` empty | img-06 | image-search-check |
| Another image below the threshold (filtered in SQL, so it needs a real database) | absent from the dedicated search results | img-06 | image-feature |
| A key whose `allowedTypes` excludes image | the dedicated search is `FORBIDDEN` rather than an empty list; general search has no image hits | img-06 | image-feature |
| Image query with a supplied type, with `image/heif`, without a type (PNG/JPEG bytes), with garbage bytes, with a contradicting type | supplied type used and normalised; sniffed type used; garbage and contradiction rejected with `VALIDATION` | img-06 | image-search-check |
| `includeBytes` false and true | no `bytes` field by default; base64 bytes attached when true | img-06 | image-feature |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop if merging the image lane would require changing the text score formula, the text SQL or the existing text tests.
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
      "id": "image-search-tests",
      "requirementIds": [
        "img-06"
      ],
      "question": "Does the test pin the image lane score formula (1/(60+rank) times the 30-day recency factor), the deterministic merge order (score descending, then entity id ascending, truncated to the limit), the isolation of the image lane when the request asks for type image, the exclusion of sub-threshold and disallowed-type hits, and the query-image type resolution by supplied type, by sniffing, and by contradiction?",
      "interfaces": [
        "src/services/search-service.ts",
        "src/services/owner-filter.ts",
        "src/services/embedding-service.ts",
        "src/auth/key-service.ts"
      ],
      "testPaths": [
        "tests/unit/image-search.test.ts"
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
    "id": "img-06",
    "text": "searchImages requires read scope and exactly one of a text query or a query image, resolves the query image content type from a supplied image_content_type or by magic-byte sniffing (VALIDATION for an unrecognized buffer or a supplied/sniffed contradiction, image_undecodable for a decode failure), searches image_embeddings rows whose dimensions equal the configured value with the same visibility, owner, type, tag and archived filters and the same cosine threshold as text search, and returns entity metadata with similarity and score, adding a base64 bytes field only when includeBytes is true; general search merges image hits when the filter allows images, scoring them 1/(60+rank) times the same 30-day recency factor and ordering merged results by score descending then entity id ascending."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
