# Slice brief: image-api

Status: draft

## Outcome and boundaries

Expose the image feature over the app: three REST routes, two MCP tools, `include_bytes` on search, the type enums, and the `createApp` wiring. The feature tests enter through `createApp`, so every dependency must be injected, not constructed inside a route.

Not in this slice: `startServer` and `src/transport/admin-backups.ts`. The next slice, `image-wiring`, builds the real storage and provider at startup. Until then a started server answers `image support is not configured`; that is expected here.

### 1. `src/transport/rest.ts` (changed)

- `entityTypeSchema` gains `'image'`.
- `searchEntitiesSchema` gains `include_bytes: z.boolean().optional()`.
- New `imageUploadSchema`: `{ image: z.string().min(1), content_type: z.string().min(1), filename: z.string().optional(), tags: z.array(z.string()).optional(), visibility: visibilitySchema.optional(), owner: ownerSchema.optional(), source: z.string().optional(), metadata: z.record(z.unknown()).optional() }`.
- New `imageSearchSchema`: `{ query: z.string().min(1).optional(), image: z.string().min(1).optional(), image_content_type: z.string().min(1).optional(), tags: z.array(z.string()).optional(), visibility: visibilitySchema.optional(), owner: ownerSchema.optional(), limit: z.number().int().positive().max(50).optional(), threshold: z.number().min(0).max(1).optional(), include_archived: z.boolean().optional(), include_bytes: z.boolean().optional() }`.
- `registerRestRoutes` options gain `image?: { storage: ImageStorage; provider: ImageEmbeddingProvider; maxBytes: number } | undefined`. No route reads `process.env`.
- `POST /api/images`: parse the body, call `storeImage(pool, auth, { image, contentType: content_type, filename, tags, visibility, owner, source, metadata }, { imageStorage: image.storage, maxBytes: image.maxBytes })`, then return 200 `{ entity: toStoredEntity(entity) }`.
- When the `image` option is absent, all three image routes (`POST /api/images`, `POST /api/images/search`, `GET /api/images/:id/bytes`) throw `AppError(VALIDATION, 'image support is not configured')`. `POST /api/search` then runs without `imageLane`, and the delete and bulk-archive paths run without storage.
- `POST /api/images/search`: call `searchImages` with the body mapped to the service input plus `imageLane` options `{ provider, imageStorage, maxBytes, defaultThreshold: options.searchDefaultThreshold, logger: options.logger }`, then return `{ results: [...] }` with `entity: toSearchStoredEntity(entry.entity, false)`, `chunk_content: ''` (an `ImageSearchHit` has no `chunkContent`), `similarity`, `score` and `image`.
- `GET /api/images/:id/bytes`: `recallEntity(pool, auth, id, ...)` (it already applies read scope, type access, visibility and owner rules); read `contentType` from `entity.metadata.image.contentType` with a `typeof` narrowing; `const key = imageFileKey(entity.id, contentType)`; 404 (`AppError(NOT_FOUND, 'Image bytes not found')`) when the content type is unmapped or `image.storage.get(key)` reports NOT_FOUND. Return `c.body(new Uint8Array(bytes), 200, headers)` with the stored `Content-Type`, `Content-Length`, `Cache-Control: private, max-age=3600` and `Content-Disposition: inline; filename="<originalName or id>"` where the filename is stripped of `"` and control characters.
- `POST /api/search`: pass `includeBytes: body.include_bytes === true` and the same `imageLane` options into `searchEntities`, and add `...(entry.image ? { image: entry.image } : {})` to each result.
- `DELETE /api/entities/:id` and `POST /api/entities/bulk/archive` pass the storage on, so stored files are removed: `softDeleteEntity(pool, auth, id, image ? { imageStorage: image.storage, logger: options.logger } : {})` and `bulkArchiveEntities(pool, auth, input, image ? { imageStorage: image.storage, logger: options.logger } : {})`.

### 2. `src/transport/mcp.ts` (changed)

- MCP `entityTypeSchema` gains `'image'`.
- `createSessionServer` and `registerMcpRoutes` options gain the same `image?: { storage; provider; maxBytes }`.
- When the `image` option is absent, both image tools (`store_image`, `image_search`) are still registered and fail with `AppError(VALIDATION, 'image support is not configured')` (for example by handing `errAsync(...)` from `neverthrow` to `toolFromService`). The `search` tool then runs without the image lane, and the `delete` tool without storage.
- New tool `store_image` (same envelope as `store`): `image`, `content_type` (`z.enum(['image/jpeg', 'image/png', 'image/heic'])`), `filename`, `tags`, `visibility`, `owner`, `source`, `metadata`, `full_response`. It calls `storeImage` and compacts with `compactStoredEntityResponse` unless `full_response`.
- New tool `image_search` (same envelope as `search`): `query?`, `image?`, `image_content_type?`, `tags`, `visibility`, `owner`, `limit`, `threshold`, `include_archived`, `include_bytes` (default false), `full_response`, `toon`. It calls `searchImages`, maps each hit to `{ entity: toStoredEntity(hit.entity), chunk_content: '', similarity: hit.similarity, score: hit.score, image: hit.image }` and returns `{ results }` of those. That mapped payload is the full response; unless `full_response`, pass the same payload to `compactSearchResponse`, honouring `toon`. Never pass an `ImageSearchHit` to it directly.
- The `search` tool gains `include_bytes` and passes `includeBytes` plus the image lane into `searchEntities`; its result mapping gains `...(entry.image ? { image: entry.image } : {})`.
- The `delete` tool passes the storage on: `softDeleteEntity(pool, auth, args.id, options.image ? { imageStorage: options.image.storage, logger: options.logger } : {})`.

### 3. `src/util/search-output.ts` (changed)

`compactSearchResponse` keeps the image block: add `...(entry.image ? { image: entry.image } : {})` to each compact result, and add the matching optional `image` field to its result type so the object still type-checks.

### 4. `src/transport/admin.ts` (changed)

The admin `entityTypeSchema` gains `'image'`, so an API key may be created with `allowedTypes: ['image', ...]`.

### 5. `src/index.ts` (changed, `createApp` only)

- `AppOptions` gains `imageStorage?: ImageStorage | undefined`, `imageEmbeddingProvider?: ImageEmbeddingProvider | undefined`, `imageMaxBytes?: number | undefined`.
- `createApp` builds `const image = options.imageStorage && options.imageEmbeddingProvider ? { storage: options.imageStorage, provider: options.imageEmbeddingProvider, maxBytes: options.imageMaxBytes ?? 4_194_304 } : undefined;` and passes it to `registerRestRoutes` and `registerMcpRoutes` only. Nothing image-related is added to the `registerAdminRoutes` option object.
- Do not change `startServer`.

### 6. `tests/contract/image-transport.test.ts` (new)

Uses `createTestDatabase`/`resetTestDatabase`, `createKey`, `createApp` with a stub `ImageEmbeddingProvider` whose `dimensions` is `3072` and which returns a 3072-element constant vector (so it can match the pinned `image_embeddings` column), and `createFsImageStorage` over a `mkdtemp` directory. Seed the image lane by inserting an `image_embeddings` row for the uploaded entity with the same constant vector (`'[' + Array(3072).fill('0.01').join(',') + ']'`), because a shorter vector cannot be stored in a `vector(3072)` column. Cover, through `app.request`:

- `POST /api/images` with `{}` and with `content_type: 'image/gif'` → 400 `VALIDATION`; a real 2×2 PNG upload → 200, `entity.type === 'image'`, `metadata.image.sha256` present, no stored content;
- `POST /api/images/search` with neither `query` nor `image` → 400; with a PNG `image` and no `image_content_type` → 200 and a `results` array;
- `GET /api/images/:id/bytes` for that upload → 200, `Content-Type: image/png`, `Cache-Control: private, max-age=3600`, body equal to the uploaded bytes; `GET` for a memory entity's id → 404; `GET` with an unknown UUID → 404;
- the same `POST /api/images` with a read-only key → 403;
- `POST /api/entities` with `{ type: 'image', content: 'x' }` → 400 `VALIDATION` (the rejection itself lives in `storeEntity`, from the image-upload slice);
- `POST /api/search` returns results without `image.bytes` by default and with it when `include_bytes: true`;
- `compactSearchResponse` on a payload containing `image` keeps the block (direct import, no HTTP);
- upload, check that `<storage dir>/<id>/original.png` exists, `DELETE /api/entities/:id` → 200 and the file is gone;
- with a key created with `allowedTypes: ['memory']` (scopes `read`): `POST /api/images/search` and `GET /api/images/:id/bytes` → 403, and `POST /api/search` returns no result of type `image`;
- after `UPDATE entities SET metadata = jsonb_set(metadata, '{image,contentType}', '"image/gif"') WHERE id = $1` on an uploaded row, `GET` of its bytes → 404.

MCP tool behaviour is asserted by the protected feature tests; do not duplicate it here.

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `src/auth/key-service.ts`, `src/util/errors.ts`, `tests/contract/rest-api.test.ts`, `tests/contract/mcp-tools.test.ts`, `tests/unit/search-output.test.ts`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- Pictures get their own upload address, their own search address and an address that serves the original file back.
- Agents get a store-a-picture tool and a find-a-picture tool, and normal search can attach the original picture when asked.
- Everything else stays as it is: same keys, same scopes, same visibility rules.
- A running server only gets these switched on in the next step.

Done when:
- A picture survives upload, listing and download unchanged, and a bad request is refused with a clear message.
- A key that may not see pictures gets a refusal, not an empty result.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `src/transport/rest.ts`, `src/transport/mcp.ts`, `src/util/search-output.ts`, `src/transport/admin.ts`, `src/index.ts`.

Settled by this change and not open here: upload reuses the `write` scope and search/download the `read` scope; the upload route answers 200 with the entity; the bytes route derives its path from the row and never from the request; MCP compact output keeps the image block.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| Upload with a missing or unsupported `content_type`, or with `image` absent | 400 `VALIDATION`, nothing written | img-07 | image-api-check |
| Valid PNG upload, then `GET /api/images/:id/bytes` | 200 with `image/png`, the exact bytes, `Cache-Control: private, max-age=3600`, inline disposition | img-07 | image-api-check |
| Bytes request for a non-image entity, an unknown id, or a row with an unmapped content type | 404, no filesystem access outside the image root | img-07 | image-api-check |
| `POST /api/search` without and with `include_bytes` | no `image.bytes` by default; base64 bytes present when true; MCP compact output keeps `image` | img-07 | image-api-check |
| Upload with a read-only key; search or bytes with a key whose `allowedTypes` excludes image | 403 `FORBIDDEN`; no image result leaks into a general search for such a key | img-10 | image-api-check |
| `createApp` given a storage and provider, then upload and `DELETE /api/entities/:id` | routes use the injected instances; the stored file is removed | img-12 | image-api-check |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop if the bytes route would need to trust any value from the request, or if the wiring would require editing a service of an earlier slice (report the needed signature instead of changing it).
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
      "id": "image-transport-tests",
      "requirementIds": [
        "img-07",
        "img-10",
        "img-12"
      ],
      "question": "Does the test prove through the real app entrypoint that a malformed image request is rejected with a validation status, that the bytes route round-trips the stored file with its content type and security headers and answers 404 otherwise, that include_bytes is off by default and on when requested, that compact search output keeps the image block, and that a key or route without the right access is refused?",
      "interfaces": [
        "src/transport/rest.ts",
        "src/transport/mcp.ts",
        "src/util/search-output.ts",
        "src/transport/admin.ts",
        "src/index.ts"
      ],
      "testPaths": [
        "tests/contract/image-transport.test.ts"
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
    "id": "img-07",
    "text": "REST gains POST /api/images, POST /api/images/search and GET /api/images/:id/bytes, MCP gains store_image and image_search, and search gains include_bytes in both transports; the bytes route derives the file key from the entity id and the server-owned content type only (404 when the type is unmapped or the file is missing) and sends the stored Content-Type, Content-Length, Cache-Control private, max-age=3600 and an inline Content-Disposition, and MCP compact search output keeps the per-result image block."
  },
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-10",
    "text": "Image upload requires the write scope and image search and byte download require the read scope, every image read or write runs checkTypeAccess(auth, 'image'), and a key whose allowedTypes excludes image is refused with FORBIDDEN, including image hits in general search results; no new API-key scope is added."
  },
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-12",
    "text": "createApp builds one image storage instance and one image-embedding provider per process and passes them to the enrichment worker, the REST routes, the MCP server and the admin backup routes; startServer creates the storage root, fails fast when the provider is misconfigured, and refuses to start when IMAGE_EMBEDDING_DIMENSIONS differs from the dimension pinned in migration 019."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
