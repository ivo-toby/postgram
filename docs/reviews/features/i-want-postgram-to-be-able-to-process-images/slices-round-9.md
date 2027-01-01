# Review of the slices of change i-want-postgram-to-be-able-to-process-images, round 9

Writer: claude/sonnet
Reviewer: claude/claude-fable-5-2
Reviewed at: 2026-12-10T02:27:09.302Z
Document digest reviewed: 474e55fd87f5c0d010faa79a5838bb1231f119106ba55a454a7635dc83a8980c
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 1, P3 5, P4 1

Eight slices cover the design and nearly all earlier findings are fixed. The main problem: image-enrich widens PendingEntityRow.content, which also widens PendingExtractionRow and breaks tsc in the extraction path the brief forbids touching and the context does not show.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] Widening PendingEntityRow.content breaks the extraction path through PendingExtractionRow
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-enrich/brief.md:42

Wrong: §2 widens `PendingEntityRow.content` to `string | null` and says 'Make no other text-path change'. src/services/enrichment-worker.ts:27 defines `PendingExtractionRow = PendingEntityRow & {...}`, so `processNextExtractionEntity` then passes `string | null` to `contentHash(content: string)` at lines 482 and 503 and to `extractAndLinkRelationships` at line 445. The slice's project-wide tsc fails in code the brief does not mention.

Expected: §2 gains one rule that keeps the extraction row non-null, for example: change the declaration to `type PendingExtractionRow = Omit<PendingEntityRow, 'content'> & { content: string; visibility: string; owner: string | null; extraction_model_override: string | null; extraction_provider_override: string | null }` (its query already filters `content IS NOT NULL`), with no change inside `processNextExtractionEntity`. The 'no other text-path change' sentence names this as the one allowed exception.

Why: The slice check runs `tsc --noEmit -p tsconfig.json` for the whole project (image-enrich/context.json facts); a slice must be doable as described. Same defect class as round 7's contentHash finding, which was fixed only for processNextEnrichmentEntity.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] Excerpt said to show PendingEntityRow does not contain it
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-enrich/context.json:19

Wrong: The resource src/services/enrichment-worker.ts lines 43-98 has the purpose 'PendingEntityRow (content must widen to string | null) and EnrichmentWorkerOptions', but `PendingEntityRow`, `PendingExtractionRow` and `contentHash` are at lines 19-37. Lines 43-98 hold only the option types.

Expected: A resource for src/services/enrichment-worker.ts lines 19-37 is added (or the existing one starts at 19), with a purpose naming PendingEntityRow, PendingExtractionRow and contentHash.

Why: The brief's §2 changes these declarations; the compiled context must hold the exact excerpt the slice edits (brief 'Sources and interfaces').

### 2. [P3] Test-style excerpt stops before the stub pool the required cases need
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/context.json:87

Wrong: The resource tests/unit/search-scoring.test.ts lines 1-45 ends before `makePool` and `makeEmbeddingService` (lines 88-162). Brief §3 requires `searchEntities` cases on a stub pool and stub embedding service (the `memoryRole` case and the `type: 'image'` case). `runHybridSearch` uses `pool.connect`, `SET LOCAL`, a chunk-count query and the hybrid query, none of which the worker can see.

Expected: The resource covers tests/unit/search-scoring.test.ts lines 1-162, or a second resource covers 88-162, with a purpose naming `makePool` and `makeEmbeddingService` as the stubs to copy.

Why: A small model cannot build a stub pool for `searchEntities` without the SQL markers that test already matches on; brief §3 line 142 requires those cases.

### 3. [P3] Placement of the 'not configured' check relative to the try/catch is not stated
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-backup/brief.md:20

Wrong: §1 says `stageAdminBackupRestore` fails with 'image storage directory is not configured' 'before running any command', and §2 asserts 'the runner captured no command from this call'. The function body is one `try` whose `catch` runs `dropdb` through the command runner and whose `finally` calls `restore.cleanup()` (admin-backup-service.ts:722-787). A check placed inside the `try` records a `dropdb` command.

Expected: §1 states that the check is thrown before the `try` block, so neither `createdb` nor the `dropdb` in the catch runs, and says whether `restore.cleanup()` is called in that case (for example: not called, the restore token is already consumed by the route, so call `await input.restore.cleanup()` before throwing).

Why: The brief's own test bullet (line 34) fails for the most direct implementation; one clear acceptance criterion needs one stated placement.

### 4. [P3] Behaviour without the image option is stated for one route only
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:19

Wrong: §1 states `AppError(VALIDATION, 'image support is not configured')` only for `POST /api/images`. `POST /api/images/search`, `GET /api/images/:id/bytes` and the MCP tools `store_image` and `image_search` also read `image.storage` / `image.provider`, which are undefined when `createApp` got no image options. The boundary paragraph (line 9) implies the same answer but no rule says it.

Expected: §1 and §2 each state one rule: when the `image` option is absent, all three REST image routes and both MCP image tools fail with `AppError(VALIDATION, 'image support is not configured')`; `POST /api/search`, the MCP `search` tool and the delete paths run without the image lane or storage.

Why: A slice must not leave an open decision; the outcome paragraph of the same brief promises this answer for a started server before image-wiring.

### 5. [P3] Values of provider, model and dimensions in the image_embeddings insert are not named
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-enrich/brief.md:45

Wrong: §2 gives the insert as `VALUES ($1, $2::vector, $3, $4, $5)` without saying what `$3`, `$4` and `$5` are, and mentions 'a dimension mismatch' without saying which two numbers are compared.

Expected: §2 states: `$3 = options.imageEmbeddingProvider.name`, `$4 = options.imageEmbeddingProvider.model`, `$5 = options.imageEmbeddingProvider.dimensions`; before the insert, a vector whose length differs from `options.imageEmbeddingProvider.dimensions` throws and takes the failure path.

Why: tests/integration/image-enrichment.feature.test.ts:189-191 expects exactly `{ dimensions: 3072, provider: 'google', model: 'test-image-model' }`, i.e. the provider instance's fields; design IMG-04.

### 6. [P4] protect list still omits src/types/entities.ts (round 7, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/slice.json:15

Wrong: The brief (line 71) forbids editing `src/types/entities.ts`, but `protect` in slice.json lists only key-service.ts, errors.ts, common.ts and the two test files.

Expected: `protect` gains "src/types/entities.ts" so the brief and slice.json agree.

Why: Round 7 finding, unchanged; the brief's do-not-edit sentence and slice.json `protect` must name the same paths.

## Reviewer notes

# Review: slices of "I want Postgram to be able to process images" (round 9)

## What the plan says

Eight slices: `image-schema` → `image-upload` → `image-enrich` → `image-search` → `image-backup` → `image-api` → `image-wiring` → `image-docs`. Together they cover the design's IMG-01 to IMG-11 and the integration obligations. The round-7 split of `image-api` into transport plus `image-wiring` is in place, and `change.json` and `image-docs.dependsOn` follow it. I judged by reading only; nothing was run.

## Earlier findings

- **Rounds 4, 5 and 6:** all fixed. The `storeEntity` rejection, the stale-dimension warning, the sniff helper, the `-tvzf` size source, the delete callers and logger, the `memoryRole` guard and the Dockerfile range are all present as asked.
- **Round 7:** fixed, with two exceptions.
  - The `contentHash` fix was applied only to the enrichment path; the same widening still breaks the extraction path (F1).
  - The P4 on `image-upload/slice.json` `protect` is still there (F7).

## Main problem

**F1 (P2): `image-enrich` cannot pass its own check as written.**
- §2 widens `PendingEntityRow.content` to `string | null`.
- `src/services/enrichment-worker.ts:27` defines `PendingExtractionRow = PendingEntityRow & {...}`, so the extraction row widens too.
- `processNextExtractionEntity` then passes a nullable value to `contentHash(content: string)` at lines 482 and 503, and to `extractAndLinkRelationships` at line 445.
- The brief says "Make no other text-path change", and the context excerpts contain neither the type definitions (lines 19-33) nor the extraction function (369-510).
- A small model following the brief gets project-wide `tsc` errors in code it was told not to touch and cannot see.

## Smaller problems

- **F2:** the `image-enrich` context excerpt said to show `PendingEntityRow` (43-98) does not contain it.
- **F3:** `image-search` requires two `searchEntities` cases on a stub pool, but the excerpt of `tests/unit/search-scoring.test.ts` stops at line 45, before `makePool` and `makeEmbeddingService` (88-162).
- **F4:** `image-backup` says the "not configured" check runs "before running any command", but does not say it must sit outside the existing `try`, whose `catch` runs `dropdb`.
- **F5:** `image-api` states the "image support is not configured" behaviour only for `POST /api/images`, not for the other two routes or the two MCP tools.
- **F6:** the worker's `image_embeddings` insert does not say where `provider`, `model` and `dimensions` come from; the feature test pins them to the provider instance.

## Note for the operator (not a finding)

`sharp` is not in `package.json` today. Every brief treats it as installed outside the slices, and the four feature tests import it. It must be installed before `image-upload` runs.
