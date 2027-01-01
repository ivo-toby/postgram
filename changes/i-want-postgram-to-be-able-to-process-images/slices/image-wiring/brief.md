# Slice brief: image-wiring

Status: draft

## Outcome and boundaries

Switch the image feature on in the running process: `startServer` builds the real storage and provider and hands them to the worker and the app, and the admin backup routes pass the image directory and restore cap to the backup service. Routes, tools, `createApp` options and services already exist from earlier slices; do not change them.

### 1. `src/index.ts` (changed, `startServer` and one new export)

- **Position.** The image block goes after the text-embedding setup and before the worker: directly after the `if (mismatch) { ... }` block that follows `ensureEmbeddingIdentityAgreement`, so after `buildEmbeddingProviderConfig(runtimeConfig)` too, and before `createEnrichmentWorker`. Do not put any of it next to `loadConfig`: a missing `OPENAI_API_KEY` must still be the first startup error, and no image directory may be created before it. `tests/integration/startup-bootstrap.test.ts` pins this and must stay green.
- **The block, in this order:**
  1. `await mkdir(config.IMAGE_STORAGE_DIR, { recursive: true, mode: 0o700 })`;
  2. `const imageStorage = createFsImageStorage(config.IMAGE_STORAGE_DIR)`;
  3. `assertImageEmbeddingDimensions(config.IMAGE_EMBEDDING_DIMENSIONS)`;
  4. `const imageEmbeddingProvider = createImageEmbeddingProvider({ provider: config.IMAGE_EMBEDDING_PROVIDER, model: config.IMAGE_EMBEDDING_MODEL, dimensions: config.IMAGE_EMBEDDING_DIMENSIONS, baseUrl: config.IMAGE_EMBEDDING_BASE_URL, apiKey: requireImageApiKey(config.IMAGE_EMBEDDING_API_KEY), inputSize: config.IMAGE_INPUT_SIZE, timeoutMs: config.IMAGE_EMBEDDING_TIMEOUT_MS })`;
  5. count stale rows with `pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM image_embeddings WHERE dimensions <> $1', [config.IMAGE_EMBEDDING_DIMENSIONS])`. When the count is not zero, `logger.warn({ count: Number(count), dimensions: config.IMAGE_EMBEDDING_DIMENSIONS }, 'stale image embeddings are invisible to image search until a reembed runs')`. This warning never stops startup.
- `export function requireImageApiKey(apiKey: string | undefined): string` returns the key, and for a missing or empty one throws `AppError(VALIDATION, 'IMAGE_EMBEDDING_API_KEY is required for IMAGE_EMBEDDING_PROVIDER=google')`.
- Pass `imageStorage` and `imageEmbeddingProvider` into `createEnrichmentWorker`, and `imageStorage`, `imageEmbeddingProvider`, `imageMaxBytes: config.IMAGE_MAX_BYTES` into the `createApp` call inside `startServer`. The admin routes get the directory through the `runtimeConfig` that call already passes.

### 2. `src/transport/admin-backups.ts` (changed)

`AdminBackupRouteOptions` gains `imageStorageDir?: string | undefined`. Resolve the storage directory as `options.imageStorageDir ?? options.runtimeConfig?.IMAGE_STORAGE_DIR` and the restore cap as `options.runtimeConfig?.IMAGE_RESTORE_MAX_BYTES ?? 2147483648`. Pass the directory into `createAdminBackupArchive`, the cap into `prepareAdminBackupRestore` (as `imageRestoreMaxBytes`), and the directory into `stageAdminBackupRestore` (as `imageStorageDir`). The directory may be `undefined`: pass it through unchanged (the service inputs accept that), with no fallback or non-null assertion. The validate response already returns `restore.validation`, which now carries `optionalTablesMissing`, and the stage response returns the whole staged result, which now carries `imagesRestored`: keep both as they are.

### 3. `tests/unit/image-wiring.test.ts` (new)

No database and no server start. Import `requireImageApiKey` from `../../src/index.js` and `assertImageEmbeddingDimensions` from `../../src/services/embeddings/image-providers.js`. Cover: `requireImageApiKey(undefined)` and `requireImageApiKey('')` throw an error naming `IMAGE_EMBEDDING_API_KEY`; `requireImageApiKey('k')` returns `'k'`; `assertImageEmbeddingDimensions(1024)` throws and `assertImageEmbeddingDimensions(3072)` does not.

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `src/auth/key-service.ts`, `src/util/errors.ts`, `tests/integration/startup-bootstrap.test.ts`, `tests/contract/admin-backups-api.test.ts`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- A started server now has pictures switched on: it keeps the files, processes them in the background and includes them in backups and restores.
- One thing to plan for: the new picture model needs its own API key at startup, so an existing installation must add that key when it upgrades, as it already needs the text-model key.
- At startup the server warns when some pictures were processed with an older model size and are hidden from search until reprocessed.

Done when:
- A missing picture-model key or a wrong model size stops startup with a clear message.
- A missing text-model key is still reported first, as today.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `src/index.ts`, `src/transport/admin-backups.ts`.

Settled by this change and not open here: the startup dimension check fails when `IMAGE_EMBEDDING_DIMENSIONS` differs from the pin in migration 019, and the API key is required at startup.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| A missing or empty image API key; a dimension other than 3072 | `requireImageApiKey` and `assertImageEmbeddingDimensions` throw (that `startServer` calls both is checked by the reviewer reading `src/index.ts`) | img-12 | image-wiring-check |
| `startServer` without `OPENAI_API_KEY` | still rejects with the OpenAI key message; no bootstrap token is stored | img-12 | image-wiring-check |
| Type check of the worker, app and backup route wiring | project-wide `tsc` passes | img-12 | image-wiring-check |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop if the wiring would require editing a service of an earlier slice (report the needed signature instead of changing it).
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
      "id": "image-wiring-tests",
      "requirementIds": [
        "img-12"
      ],
      "question": "Does the test prove that a missing or empty image API key is refused with a message naming IMAGE_EMBEDDING_API_KEY, that a present key is returned, and that only the pinned embedding dimension is accepted?",
      "interfaces": [
        "src/index.ts",
        "src/transport/admin-backups.ts"
      ],
      "testPaths": [
        "tests/unit/image-wiring.test.ts"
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
    "id": "img-12",
    "text": "createApp builds one image storage instance and one image-embedding provider per process and passes them to the enrichment worker, the REST routes, the MCP server and the admin backup routes; startServer creates the storage root, fails fast when the provider is misconfigured, and refuses to start when IMAGE_EMBEDDING_DIMENSIONS differs from the dimension pinned in migration 019."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
