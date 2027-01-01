# Review of the slices of change i-want-postgram-to-be-able-to-process-images, round 6

Writer: claude/sonnet
Reviewer: claude/claude-fable-5-2
Reviewed at: 2026-12-09T22:04:59.936Z
Document digest reviewed: 25fc9d09ebb962695b2a71437fe2eb3ab294c8fcc00e38049e982668b1623795
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 2, P3 5, P4 0

Seven slices cover the design and every round-4 and round-5 finding is fixed. Two gaps remain: the image lane ignores the existing memory_role filter in general search, and the archive path swallows file-delete failures silently although img-03 requires them to be logged.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] Image lane ignores the memory_role filter of general search
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/brief.md:102

Wrong: §2 runs the image lane when `options.imageLane` is set, the key may see images and `input.type` is undefined or 'image'. `input.memoryRole` is not part of the condition. The text lane restricts a memory_role request to `type = 'memory'` with that role (src/services/search-service.ts:236-242), so a `POST /api/search` with `memory_role: 'session_context'` would now also return image entities.

Expected: The lane condition in §2 gains `input.memoryRole === undefined`: when a memory role is requested the image lane does not run and the text results are returned as today. §3 gains one unit case: a request with `memoryRole` set and an image lane configured returns no image result and does not call the image provider.

Why: design.md IMG-06: the image lane runs only 'when the filter set allows images' and 'Filters mirror searchEntities'; proposal.md Out of scope: 'Changes to existing entity types and their behaviour'; src/services/search-service.ts:236-242 shows a memory_role request is memory-only.

### 2. [P2] Failed image-file delete is swallowed silently, requirement says logged
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/brief.md:42

Wrong: §3 instructs `await imageStorage.delete(key).catch(() => undefined)` in `archiveEntityForDelete`. Nothing is logged, and neither `softDeleteEntity` nor `bulkArchiveEntities` receives a logger, so an orphaned file leaves no trace.

Expected: The options of `softDeleteEntity` and `bulkArchiveEntities` (and the shared helper) gain `logger?: Pick<Logger, 'warn'> | undefined`; the catch calls `options.logger?.warn({ err, entityId: id, key }, 'image file delete failed')` and still resolves. §4 asserts that a rejecting `delete` calls `warn` once and the result is still success. The image-api brief §1 and §2 pass `logger: options.logger` next to `imageStorage` at the three call sites.

Why: Requirement img-03 in deltas/image-memories.json and in this brief's own JSON block: 'deletes the bytes of an archived image entity, best effort and logged'; design.md IMG-03: 'best effort and logs on failure'.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] Archive path does not say what happens when the image key is null
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/brief.md:42

Wrong: §3 derives the key with `imageFileKey(id, contentTypeFromMetadata)` and passes it to `imageStorage.delete(key)`. `imageFileKey` returns `string | null`, and `metadata.image.contentType` can be missing or not a string. The brief does not say what to do then; throwing would report a failed delete after the row was already archived.

Expected: §3 states: when `metadata.image.contentType` is not a string or `imageFileKey` returns null, skip the file delete and return normally; the archive still succeeds. §4 adds that case.

Why: §1 of the same brief declares `imageFileKey(...): string | null`; §3's own rule 'a failed unlink never fails the delete'.

### 2. [P3] searchImages auth checks are listed after decoding and the provider call
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/brief.md:72

Wrong: The rules list puts `requireScope(auth, 'read')` then `checkTypeAccess(auth, 'image')` fourth, after input validation, query-image decoding and the `embedQuery`/`embedImage` call. A model following the list order calls the external provider for a key that is then refused.

Expected: The rule is moved to the top of the list and reads: the first two statements of `searchImages` are `requireScope(auth, 'read')` and `checkTypeAccess(auth, 'image')`, before any validation, decoding or provider call.

Why: image-search context.json fact: 'checkTypeAccess(auth, 'image') must run before the image lane'; requirement img-10; src/services/search-service.ts:1192 checks the scope first.

### 3. [P3] No rule for turning the e.* row into an Entity
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/brief.md:76

Wrong: The SQL selects `e.*` and `ImageSearchHit.entity` is an `Entity`, but the brief does not say how the row is mapped. `mapEntity` is private in both src/services/entity-service.ts:102 and src/services/search-service.ts:125, the import-direction fact forbids a value import from search-service.ts, and context.json has no excerpt of src/types/entities.ts.

Expected: §1 states that image-search-service.ts defines its own private row type and `mapEntity` (same fields as search-service.ts:125-140, dates via `toISOString()`), and context.json gains resources for src/types/entities.ts lines 1-40 and src/services/search-service.ts lines 111-140.

Why: image-search context.json IMPORT DIRECTION fact; src/services/search-service.ts:125 and src/services/entity-service.ts:102 are not exported.

### 4. [P3] Dockerfile excerpt ends before the USER node line the brief anchors on
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-docs/context.json:22

Wrong: The Dockerfile resource covers lines 1-25, but `USER node` is line 26 and the file has 29 lines. The brief says to insert 'before `USER node`', which the excerpt does not show.

Expected: The resource covers Dockerfile lines 1-29.

Why: Dockerfile:26 `USER node`; image-docs brief §2 'In the runtime stage, before `USER node`'.

### 5. [P3] Two backup behaviours are claimed for the slice check but have no test case
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-backup/brief.md:61

Wrong: The acceptance table attributes to `image-backup-check` that `image_embeddings` is 'in the staging TRUNCATE list', and §1 defines the failure 'image storage directory is not configured'. The test spec in §2 has no case for either.

Expected: §2 gains two `stageAdminBackupRestore` cases: the captured `psql` `--command` argument contains `public.image_embeddings`; and a restore whose `imagesDir` is not null without `imageStorageDir` rejects with `VALIDATION` 'image storage directory is not configured' before any command runs.

Why: The brief's own 'Exact check' column; requirement img-08: 'image_embeddings joins ADMIN_BACKUP_DATA_TABLES and the staging TRUNCATE list'.

## Reviewer notes

# Review: slices of "i-want-postgram-to-be-able-to-process-images" (round 6)

Judged by reading only; nothing was run.

## What the document says

Seven slices: `image-schema` → `image-upload` → `image-enrich` → `image-search` / `image-backup` → `image-api` (wiring) → `image-docs`. Each has a bounded file set, one slice test and a check that runs Vitest, ESLint and a project-wide `tsc`. The plan covers the design's interface table. The paths and symbols I checked exist, and the four protected feature tests line up with the option names, routes and response shapes the briefs define.

## Earlier findings

All eleven round-4 findings and all nine round-5 findings are fixed.

- **Delete wiring (round 5, P1):** image-api §1 and §2 now pass `imageStorage` at `DELETE /api/entities/:id`, bulk archive and the MCP `delete` tool. The context excerpts (`rest.ts` 436-493, `mcp.ts` 590-601) match the code, and the slice test has the upload → delete → file-gone case.
- **`imageStorageDir` typing (round 5, P2):** it is optional in image-backup, with the "not configured" failure stated; image-api passes it through unchanged.
- **`chunk_content` (round 5, P2):** it is the literal `''` in REST, and MCP maps hits explicitly before compaction.
- **Round-5 P3s:** img-11 is owned and tested by image-upload; the acceptance rows, the `createApp` sentence, the `updateEntity` ordering, the import-direction fact and the `imageFileKey` step are all corrected.
- **Round 4:** the fixes confirmed in round 5 are still in place.

## Main problems now

1. **A `memory_role` search would start returning images (P2).** image-search §2 runs the image lane whenever `type` is unset or `'image'` and the key may see images. The text lane restricts a `memory_role` request to memories of that role (`src/services/search-service.ts:236-242`). As written, `POST /api/search` with `memory_role: 'session_context'` gains image hits, which changes an existing filter.

2. **The file-delete failure is swallowed silently, but the requirement says it is logged (P2).** image-upload §3 instructs `await imageStorage.delete(key).catch(() => undefined)`. Requirement img-03 and design IMG-03 both say "best effort and logged". No logger reaches `archiveEntityForDelete`, so an orphaned file leaves no trace.

The rest are P3: places where a small model has to guess. They cover the nullable key in the archive path, the order of the auth checks in `searchImages`, how an `e.*` row becomes an `Entity`, a Dockerfile excerpt that stops one line short, and two backup acceptance claims with no test case.
