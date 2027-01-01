# Review of the slices of change i-want-postgram-to-be-able-to-process-images, round 7

Writer: claude/sonnet
Reviewer: claude/claude-fable-5-2
Reviewed at: 2026-12-09T22:15:08.732Z
Document digest reviewed: 1c05fb9d66eed532e99d6ef246314a0ac479030dc8c43bc592893f871d692e49
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 1, P3 5, P4 1

Seven slices cover the design and all findings of rounds 4-6 are fixed. One new P2: image-api places the image API-key check 'after loadConfig' in startServer, which pre-empts the OPENAI_API_KEY error that the existing tests/integration/startup-bootstrap.test.ts asserts, and the slice check would not catch it.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] startServer placement of the image provider breaks startup-bootstrap.test.ts
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:47

Wrong: §6 says 'startServer: after loadConfig, await mkdir(...), build imageStorage, assertImageEmbeddingDimensions, then createImageEmbeddingProvider({... apiKey: requireImageApiKey(config.IMAGE_EMBEDDING_API_KEY) ...})', and context.json points at src/index.ts 372-400 ('startServer head ... where the storage root and provider are built'). tests/integration/startup-bootstrap.test.ts calls startServer() with only DATABASE_URL, EMBEDDING_PROVIDER=openai and LOG_LEVEL set and expects the rejection 'OPENAI_API_KEY is required for EMBEDDING_PROVIDER=openai', which is thrown by buildEmbeddingProviderConfig at src/index.ts:399. Placed right after loadConfig, requireImageApiKey throws 'IMAGE_EMBEDDING_API_KEY is required ...' first and mkdir creates ./data/images in the test's working directory. The slice check runs only tests/contract/image-transport.test.ts, so the regression is not caught.

Expected: §6 states the position exactly: the mkdir, createFsImageStorage, assertImageEmbeddingDimensions, requireImageApiKey and createImageEmbeddingProvider calls come after the text-embedding setup (after buildEmbeddingProviderConfig(runtimeConfig) and the ensureEmbeddingIdentityAgreement block, i.e. after src/index.ts:453) and before createEnrichmentWorker, so a missing OPENAI_API_KEY is still reported first. The brief names tests/integration/startup-bootstrap.test.ts as a test that must stay green; slice.json 'protect' and the do-not-edit sentence gain that path; the context.json resource for startServer covers the lines up to the worker creation (372-460) with a purpose that says where the image block goes.

Why: Design non-goal 'changes to the text pipeline beyond the minimal branch' and the brief's own claim that existing behaviour is preserved; tests/integration/startup-bootstrap.test.ts lines 70-79 pin the existing first startup error.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] admin-backups excerpts stop before the code §5 changes
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/context.json:121

Wrong: The resource for src/transport/admin-backups.ts covers lines 340-360 (the prepareAdminBackupRestore call). The validate response is at lines 363-387 and the stage handler with the stageAdminBackupRestore call, to which §5 passes the storage directory, is at lines 390-447. Neither is in the compiled context.

Expected: The resource covers src/transport/admin-backups.ts lines 336-447 (restore-validate handler including its response, and the restore-stage handler), with a purpose naming the stageAdminBackupRestore call that gains imageStorageDir.

Why: Brief §5 requires passing the directory into stageAdminBackupRestore and reporting imagesRestored; the brief says 'the compiled context holds the exact excerpts for this slice'.

### 2. [P3] Widening PendingEntityRow.content also breaks contentHash(entity.content)
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-enrich/brief.md:46

Wrong: §2 says only that chunkText keeps receiving a string via `entity.content ?? ''`. src/services/enrichment-worker.ts:289 also calls `contentHash(entity.content)` and contentHash (line 35) takes `string`, so widening content to `string | null` is a tsc error there that the brief does not mention.

Expected: §2 states: after the image branch returns, bind `const content = entity.content ?? ''` once and use it for both `chunkText(content)` and `contentHash(content)` in the text path; no other text-path change.

Why: The slice check runs project-wide tsc; the brief promises text enrichment is unchanged and should name every edit the type change forces.

### 3. [P3] searchEntities does not say which input the image lane receives
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/brief.md:103

Wrong: §2 lists when the image lane runs and that `includeBytes` is passed, but never states the searchImages call or how SearchInput maps to ImageSearchInput (query, tags, visibility, owner, includeArchived, limit, threshold).

Expected: §2 gives the call: `searchImages(pool, auth, { query, tags: input.tags, visibility: input.visibility, owner: input.owner, includeArchived: input.includeArchived, limit, threshold: input.threshold, includeBytes: input.includeBytes === true }, { ...options.imageLane, defaultThreshold: options.defaultThreshold ?? options.imageLane.defaultThreshold })`, with the result unwrapped and a failure logged and dropped.

Why: Design IMG-06: the image lane applies the same filters and the same threshold as the text lane; a small model must not guess the mapping.

### 4. [P3] Image lane ignores the request's recency weight in general search
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/brief.md:93

Wrong: imageLaneScore always uses the constant IMAGE_RECENCY_WEIGHT = 0.1. General search takes `input.recencyWeight` (REST `recency_weight`, src/transport/rest.ts:125 and 568) and applies it to text hits, so a request with `recency_weight: 0` still boosts image hits by recency.

Expected: Either imageLaneScore takes an optional `recencyWeight` (default IMAGE_RECENCY_WEIGHT) and searchEntities passes its effective `recencyWeight` to the lane (via ImageSearchInput or the options), with one unit case; or the brief states explicitly that the image lane uses the fixed 0.1 weight regardless of the request and why.

Why: Design IMG-06: image hits use 'the same recency half-life factor (1 + recencyWeight * 0.5^(ageDays/30)) used by text'.

### 5. [P3] image-api is large for one small-model slice
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:7

Wrong: One slice carries three REST routes, two MCP tools, include_bytes in two transports, three delete call sites, compact output, the admin enum, the backup route wiring, createApp and startServer wiring (storage root, provider, dimension assert, stale-row warning, worker options) and an eleven-case contract test across six implementation files, two of which (rest.ts, mcp.ts) are among the largest in the project.

Expected: Either the operator accepts the size knowingly, or the slice is split in two within the existing budget: `image-api` (rest.ts, mcp.ts, search-output.ts, admin.ts and the createApp part of index.ts, with the current contract test) and a following `image-wiring` slice (admin-backups.ts and the startServer part of index.ts, with a small unit test for requireImageApiKey / assertImageEmbeddingDimensions), with change.json `wiringSlice` and image-docs `dependsOn` updated accordingly.

Why: Review rule for slices: each slice is small enough for a 20 to 30 billion parameter model, with a bounded set of files and one clear acceptance criterion.

### 6. [P4] protect list omits src/types/entities.ts that the brief forbids editing
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/slice.json:15

Wrong: The brief's do-not-edit sentence names `src/types/entities.ts`, but slice.json `protect` lists only key-service.ts, errors.ts, common.ts and two test files.

Expected: `protect` gains "src/types/entities.ts" so the brief and slice.json agree.

Why: Consistency between the brief's protected paths and slice.json, as in the other slices.

## Reviewer notes

# Review: slices of "I want Postgram to be able to process images" (round 7 of 7)

## What the document says

Seven slices: `image-schema` → `image-upload` → `image-enrich` / `image-backup` → `image-search` → `image-api` (wiring) → `image-docs`. Each has one slice test, a bounded file list and a check that runs Vitest, ESLint and project-wide `tsc`. The plan covers design items IMG-01 to IMG-11 and adds nothing outside the design.

## Earlier findings

All findings of rounds 4, 5 and 6 are fixed in the current text. I checked each against the briefs and the code:

- **Round 6:** the `memoryRole` lane condition and its unit case are in; the `logger` option reaches the archive helper and all three call sites; the null-key archive case is specified and tested; the auth checks open `searchImages`; the private `mapEntity` rule and its context resources exist; the Dockerfile excerpt covers lines 1-29; the two extra backup test cases are present.
- **Round 5:** storage is passed into the delete and bulk-archive callers; `imageStorageDir` is optional with defined behaviour; `chunk_content: ''` is literal; img-11 is owned and tested by `image-upload`.
- **Round 4:** `storeEntity` rejects `type: 'image'`; the stale-dimension warning is in `startServer`; `sniffImageContentType` and `resolveImageContentType` compose; the restore size comes from the `-tvzf` listing only.

## Fit with the protected feature tests

By reading (nothing was run), the briefs line up with the four feature tests:

- The `createApp` option names, the 200 on upload and the `enrichment_status` and `metadata.image` fields match.
- The `-tvzf` line format the backup fake prints matches the brief's regex, and `imagesRestored`, `optionalTablesMissing` and the "restore limit" message match.
- The `createEnrichmentWorker` option names match.
- The default embedding service is deterministic under Vitest, so the text lane works in those tests.

## Main problem

One new P2, in `image-api` §6. The brief places the image-provider construction, with `requireImageApiKey`, "after `loadConfig`", and the context resource points at `src/index.ts` 372-400 as the place. The existing test `tests/integration/startup-bootstrap.test.ts` starts the server without `OPENAI_API_KEY` and without `IMAGE_EMBEDDING_API_KEY`. It expects the rejection `OPENAI_API_KEY is required for EMBEDDING_PROVIDER=openai`. A literal implementation throws the image-key error first and also creates `./data/images` in the test's working directory. The slice check runs only the slice's own test, so the regression would pass the slice unnoticed.

The rest are P3/P4: context excerpts that stop short of the code to edit, a `tsc` consequence the worker brief does not name, two unspecified details of the general-search image lane, and the size of `image-api`.
