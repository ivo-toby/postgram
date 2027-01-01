# Review of the slices of change i-want-postgram-to-be-able-to-process-images, round 5

Writer: claude/sonnet
Reviewer: claude/claude-fable-5-2
Reviewed at: 2026-12-09T21:58:25.065Z
Document digest reviewed: 768aff2ab7781fda2de2c9411cca93dfe766916df30d8cd88380ef610e453df3
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 1, P2 2, P3 6, P4 0

Seven slices cover the design and all round-4 findings are fixed, but no slice passes the image storage into the REST/MCP delete callers, image-backup breaks the project-wide tsc it must pass, and the image-search route maps a field that does not exist on the hit type.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P1] No slice passes imageStorage into the delete and bulk-archive callers
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:19

Wrong: image-upload adds an optional `options.imageStorage` to `softDeleteEntity` and `bulkArchiveEntities`, but the image-api brief (which owns src/transport/rest.ts and src/transport/mcp.ts) never tells the worker to pass it at `DELETE /api/entities/:id` (rest.ts:486), `POST /api/entities/bulk/archive` (rest.ts:439) or the MCP delete tool (mcp.ts:600). Its context.json has no excerpt of those handlers either. Stored files are therefore never removed through the running app.

Expected: image-api brief §1 and §2 each gain a rule: the REST DELETE handler and the bulk-archive handler call `softDeleteEntity(pool, auth, id, image ? { imageStorage: image.storage } : {})` / `bulkArchiveEntities(pool, auth, input, image ? { imageStorage: image.storage } : {})`, and the MCP delete tool does the same. context.json gains resources for rest.ts around lines 430-490 and mcp.ts around line 600. The slice test gains one case: upload, DELETE, file gone.

Why: design.md Integration obligations: 'the REST DELETE, REST bulk-archive and MCP delete paths pass it'; feature criterion C2 'both delete paths remove the stored file'; tests/contract/image-api.feature.test.ts lines 270-300 assert it through createApp.

### 2. [P2] Required imageStorageDir breaks the project-wide tsc in image-backup
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-backup/brief.md:20

Wrong: `StageAdminBackupRestoreInput` gains `imageStorageDir: string` (required). The existing call in src/transport/admin-backups.ts:415 does not pass it, so `tsc --noEmit -p tsconfig.json` fails outside the feature tests. The image-backup slice may not edit that file (its own brief forbids it) and image-api, which wires it, depends on image-backup and runs later. In image-api the value is `options.imageStorageDir ?? options.runtimeConfig?.IMAGE_STORAGE_DIR`, which is `string | undefined` and also not assignable to a required `string`.

Expected: The brief declares `imageStorageDir?: string | undefined` and states the behaviour when it is undefined, for example: when `restore.imagesDir` is not null and no `imageStorageDir` was given, fail with `AppError(VALIDATION, 'image storage directory is not configured')`; when `imagesDir` is null, `imagesRestored` is 0. The image-api brief §5 passes the possibly-undefined value through unchanged.

Why: slice-check.mjs runs a project-wide tsc and ignores errors only inside the four feature tests; image-backup checks.json covers 'typecheck'; image-backup brief line 34 forbids editing src/transport/admin-backups.ts.

### 3. [P2] Image-search response maps entry.chunkContent, which ImageSearchHit does not have
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:17

Wrong: `POST /api/images/search` is told to return `chunk_content: entry.chunkContent`, but `searchImages` returns `ImageSearchHit` = `{ entity, similarity, score, image }` (image-search brief §1) with no `chunkContent`. The same gap exists in §2: MCP `image_search` is told to compact with `compactSearchResponse`, which takes search results carrying `chunkContent`, not `ImageSearchHit`.

Expected: §1 says `chunk_content: ''` literally for the REST image-search route. §2 says how hits become the shape `compactSearchResponse` expects, for example by mapping them through `mergeImageLane([], hits, limit)` from image-search-service before compaction and before the full-response mapping.

Why: image-search brief §1 type `ImageSearchHit`; design.md 'Search response shape' (`chunk_content: ""`); tests/contract/image-search.feature.test.ts line 179 expects `chunk_content` to be `''`.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] img-11 is implemented by image-upload but owned and tested by no slice
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/slice.json:44

Wrong: image-upload brief §3 implements the three `updateEntity` image rules (img-11), but `testReview.requirementIds` and the 'Approved slice requirements' block list only img-02 and img-03, and the unit test spec in §4 has no `updateEntity` case. No other slice lists img-11. A wrong implementation first shows in the image-api slice, which is told to stop rather than edit an earlier service.

Expected: image-upload slice.json and the brief's two JSON blocks add img-11 (text from deltas/image-memories.json). §4 adds stub-pool cases for `updateEntity` on an image row: content rejected with VALIDATION, `enrichment_status` parameter unchanged for a pending row, client `metadata.image` stripped. The acceptance table gains the matching row.

Why: deltas/image-memories.json defines img-11; change.json lists it under integration 'image-upload-api'; design.md IMG-11 assigns the guard to image-upload.

### 2. [P3] Acceptance rows attributed to image-api-check that the slice test does not exercise
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:90

Wrong: The acceptance table attributes to `image-api-check`: search or bytes with a key whose `allowedTypes` excludes image (403), a row with an unmapped content type (404), and `startServer` refusing a mismatched dimension and a missing API key. The test spec in §7 covers none of these.

Expected: Either §7 gains those cases (an `allowedTypes: ['memory']` key against `/api/images/search` and `/api/images/:id/bytes`; a row whose `metadata.image.contentType` is rewritten in SQL to an unmapped value), or the rows are re-attributed to `image-feature`. The `startServer` row is either re-attributed to reviewer inspection or backed by a unit assertion on `assertImageEmbeddingDimensions` plus the API-key helper.

Why: Round 4 P3 on acceptance attribution, still open for image-api; the brief's own column 'Exact check'.

### 3. [P3] createApp wiring sentence is contradictory about the admin routes
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:44

Wrong: §6 says `createApp` passes the `image` bag to `registerAdminRoutes` 'through the admin option bag' and then 'also passes imageStorage and imageEmbeddingProvider into nothing else'. §4 gives `registerAdminRoutes` no `image` option, and §5 has the backup routes read a directory string from `imageStorageDir` or `runtimeConfig`, not a storage object. `createApp` has no option that carries the directory.

Expected: The sentence states one rule: `createApp` passes `image` to `registerRestRoutes` and `registerMcpRoutes` only; the admin backup routes get the directory from `options.runtimeConfig?.IMAGE_STORAGE_DIR` (already passed as `runtimeConfig`), and nothing image-related is added to the `registerAdminRoutes` option object. The 'into nothing else' clause is removed.

Why: image-api brief §4 and §5; src/index.ts lines 282-303 show the admin option object the worker must edit.

### 4. [P3] 'before any query' is impossible for the updateEntity content rule
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/brief.md:46

Wrong: The rule says a non-undefined `input.content` on an image entity throws 'before any query', but the entity's type is only known after `fetchEntityRow(pool, input.id)` (src/services/entity-service.ts:317).

Expected: The sentence reads: thrown after the existing row is fetched and the access and version checks, and before `pool.connect()` / the UPDATE.

Why: src/services/entity-service.ts lines 314-346: `existing.type` comes from the first query.

### 5. [P3] Import-direction fact forbids the import mergeImageLane needs
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/context.json:8

Wrong: The fact says search-service.ts may import image-search-service.ts, 'never the reverse', while `mergeImageLane(textResults: SearchResult[], …)` in the brief needs the `SearchResult` type, which lives in search-service.ts.

Expected: The fact adds: a type-only `import type { SearchResult } from './search-service.js'` is allowed in image-search-service.ts (erased under verbatimModuleSyntax); only value imports in that direction are forbidden.

Why: image-search brief §1 signature of `mergeImageLane`; a small model following the fact literally cannot type the function.

### 6. [P3] storeImage awaits the synchronous, nullable imageFileKey
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/brief.md:38

Wrong: The step reads `imageStorage.put(await imageFileKey(id, contentType), bytes)`, but §1 declares `imageFileKey` as synchronous and returning `string | null`. The `await` trips `@typescript-eslint/await-thenable` under recommendedTypeChecked, and `null` is not assignable to `put(key: string, …)`.

Expected: The step reads: `const key = imageFileKey(id, contentType)`; if `key` is null throw `AppError(VALIDATION, 'unsupported image content type')`; then `await imageStorage.put(key, bytes)`.

Why: image-upload brief §1 signature; image-upload context.json fact on ESLint recommendedTypeChecked with --max-warnings=0.

## Reviewer notes

# Review: slices of "i-want-postgram-to-be-able-to-process-images" (round 5)

Judged by reading only; nothing was run.

## What the document says

Seven slices: `image-schema` → `image-upload` → `image-enrich` → `image-search` / `image-backup` → `image-api` (wiring) → `image-docs`. Each has a bounded file set, one slice test and a check that runs Vitest, ESLint and a project-wide `tsc`. The plan covers the design's interface table, and every path and symbol I checked in the codebase exists.

## Round 4 findings

All eleven are fixed:

- **P1 store rejection:** `storeEntity` now rejects `type: 'image'` in image-upload §3, with a unit case and a REST case.
- **P2 stale-dimension warning:** present in image-api §6.
- **P2 sniffing contract:** `sniffImageContentType` and `resolveImageContentType(undefined, …)` are defined in image-upload and referenced by name in image-search.
- **P2 restore size source:** the `tar -tvzf` listing is the only size source; the stat fallback is gone.
- **P2 path-safety scope:** every member is checked, and the `/etc/passwd` case passes under the rule.
- **P3/P4 items:** prepare fields are named, `runMigrations` has its module, the `normalizeImageForEmbedding` failure contract is stated, `dependsOn` includes `image-upload`, and the garbled sentence is rewritten.
- **P3 acceptance attribution:** fixed in image-upload, image-enrich and image-search; a residue remains in image-api (F5).

## Main problems now

1. **Delete wiring is in no slice (P1).** image-upload makes `imageStorage` an optional argument of `softDeleteEntity` and `bulkArchiveEntities`. No slice makes the callers pass it: `src/transport/rest.ts:486`, `src/transport/rest.ts:439` and `src/transport/mcp.ts:600`. The design's integration obligations require it, and two protected feature tests in `tests/contract/image-api.feature.test.ts` ("removes the stored file when…") fail without it.

2. **image-backup cannot pass its own check (P2).** It makes `StageAdminBackupRestoreInput.imageStorageDir` a required `string`. The existing call at `src/transport/admin-backups.ts:415` then fails the project-wide `tsc`. The slice is forbidden to edit that file, and image-api, which may edit it, comes later. Even in image-api the resolved directory can be `undefined`.

3. **Image-search response field does not exist (P2).** image-api maps `chunk_content: entry.chunkContent`, but `ImageSearchHit` has no `chunkContent`. `tests/contract/image-search.feature.test.ts:179` expects `''`. The MCP `image_search` tool has the same shape mismatch with `compactSearchResponse`.

The rest are P3: traceability of img-11, acceptance rows the slice test does not exercise, and three sentences a small model can misread.
