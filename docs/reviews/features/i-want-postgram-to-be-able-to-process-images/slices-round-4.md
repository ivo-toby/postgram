# Review of the slices of change i-want-postgram-to-be-able-to-process-images, round 4

Writer: litellm/mistral/deepseek-v4.1-flash-1017
Reviewer: litellm/mistral/glm-5.3
Reviewed at: 2026-12-09T21:47:07.665Z
Document digest reviewed: 5bde9381f3ed8bcbccb55e31ee141863b105400a47d604f913209aa99c988d95
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 1, P2 4, P3 5, P4 1

The slices cover the design broadly and cite the codebase accurately, but two design requirements have no covering slice (rejection of store with type 'image', and the stale-dimension startup warning), the image-sniffing contract between image-upload and image-search does not compose, and the image-backup restore-limit and path-safety rules contradict their own tests.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P1] Design rule 'store with type image is rejected' is in no slice
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/brief.md:39

Wrong: Design IMG-07 requires that a general `store` with `type: 'image'` is rejected at the service layer with `VALIDATION` pointing at `store_image`, but no slice brief implements it. The image-api slice adds 'image' to the shared entityTypeSchema used by the REST `store` route and the MCP `store` tool, so after image-api a client can create an image entity through the ordinary store path: with content it gets enrichment_status 'pending' and the worker's image branch fails repeatedly on a storage key derived from a missing metadata.image block; without content it is a permanent, unsearchable orphan row.

Expected: The image-upload brief (which owns src/services/entity-service.ts) gains a rule: `storeEntity` (the shared path behind POST /api/entities and MCP store) rejects `input.type === 'image'` with `AppError(VALIDATION)` naming `store_image` as the tool/route to use, with a unit-test case pinning the rejection; the image-api brief's test adds one request asserting POST /api/entities with type 'image' answers 400.

Why: design.md IMG-07 (transports, MCP bullet): 'General `store` with `type: 'image'` is rejected at the service layer with `VALIDATION` pointing at `store_image`.'

### 2. [P2] Stale-dimension startup warning from IMG-05 is in no slice
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-api/brief.md:45

Wrong: Design IMG-05 specifies that 'a row-count warning is logged when stored `dimensions` differ from the configured value', and IMG-05a twice refers to 'the startup warning' that reports the count. No slice brief implements it: image-api's startServer step only calls `assertImageEmbeddingDimensions` (the config-vs-pin check); no brief queries `image_embeddings` for rows whose dimensions differ from the configured value.

Expected: The image-api brief §6 (startServer) gains the check: after the provider is built and migrations are applied, query the count of `image_embeddings` rows whose `dimensions` differ from `config.IMAGE_EMBEDDING_DIMENSIONS` and `logger.warn` the count (and the configured value) when it is non-zero, so the operator sees stale rows are invisible to image search until a reembed runs.

Why: design.md IMG-05 identity check ('A row-count warning is logged when stored dimensions differ...') and IMG-05a ('the startup warning reports the count').

### 3. [P2] Query-image sniffing contract between image-upload and image-search does not compose
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/brief.md:70

Wrong: image-search requires that, when no `imageContentType` is supplied, the type 'comes from the sniffer' and an unrecognizable buffer is rejected with `VALIDATION 'unsupported or unrecognized image type'`, and its context forbids re-implementing sniffing; but the image-upload slice exports only `resolveImageContentType(declaredType: string, bytes)` — which demands a declared type and produces the different messages 'unsupported image content type' and 'image bytes do not match the declared content type' — and no sniff-only helper. image-search may not edit image-service.ts (a file of another slice), so as written it cannot implement the sniffed path at all.

Expected: The image-upload brief §2 additionally exports a sniff-only helper, e.g. `sniffImageContentType(bytes: Buffer): ImageContentType | null`, and/or defines `resolveImageContentType(declaredType: string | undefined, bytes)` where an absent declared type means sniff-only, with the exact message 'unsupported or unrecognized image type' for an unrecognizable buffer; the image-search brief §1 references that helper by name instead of the placeholder `<sniffed>...`.

Why: design.md IMG-06 ('searchImages ... sniffs magic bytes with the same sniffer as storeImage ... rejected with VALIDATION (unsupported or unrecognized image type)') and requirement img-06; image-search context.json ('Do not re-implement sniffing ... from image-service.ts').

### 4. [P2] Restore-size check cannot both stat the extracted tree and run before extraction
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-backup/brief.md:14

Wrong: The brief lists members with `tar -tzf` (which never reports sizes), then says to 'sum the member sizes from the listing when the runner reports them, otherwise stat the extracted tree', while also requiring the over-limit `VALIDATION` throw '**before** extracting anything'. The stat fallback requires the tree to already be extracted, so the literal instruction is self-contradictory, and it contradicts the slice's own test ('An images/ tree above imageRestoreMaxBytes ... no extraction command was executed').

Expected: The brief specifies one size source that works before extraction, e.g. list with `tar -tvzf` and parse the size column from the verbose listing (with the parsed total used for the cap check), and removes the 'otherwise stat the extracted tree' fallback; the test expectation 'no extraction command was executed' then holds.

Why: design.md IMG-08 ('refuses the archive ... before anything is extracted — never a silent partial extraction') and requirement img-08 ('refuses a tree larger than IMAGE_RESTORE_MAX_BYTES with VALIDATION before extracting anything').

### 5. [P2] Path-safety check scope contradicts the /etc/passwd test case
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-backup/brief.md:26

Wrong: The brief first filters members to those starting with `images/`, then rejects paths that are absolute, contain `..`, or 'do not start with images/'; a member like `/etc/passwd` is filtered out before the safety check and is never rejected, yet the slice test expects 'A member images/../escape or /etc/passwd: VALIDATION, no extraction'. Conversely, applying the checks (including 'does not start with images/') to all members would reject manifest.json, configuration.json and database.dump and invalidate every archive, including the protected admin-backups tests' fixtures.

Expected: The brief states the rule unambiguously, e.g.: every archive member is checked; a member is rejected when it is absolute, contains a `..` segment, or is neither one of the three known payload files (manifest.json, configuration.json, database.dump) nor under `images/`; the test case for a hostile non-image member is kept as `/etc/passwd` and passes under that rule.

Why: The slice's own test contract in brief §2 and the context fact 'MEMBER SAFETY: an archive member path is rejected when it is absolute, starts with '/', contains a .. segment, or (for the images tree) does not start with images/'.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] Test expects imagesRestored on prepare, brief defines it only on stage
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-backup/brief.md:24

Wrong: The test bullet says `prepareAdminBackupRestore` ... '`imagesRestored` reflects the tree size', and §1 says an archive without an image tree should 'report imagesRestored: 0' during prepare, but the brief only adds `imagesRestored: number` to the stage result (`StageAdminBackupRestoreInput` paragraph, line 16); no field of the prepare/validation response is specified to carry it, and 'reflects the tree size' is ambiguous (count or bytes).

Expected: §1 states exactly what the prepare/validation result reports about images (e.g. `imagesDir: string | null` plus a validation field such as `imagesFileCount`/`imagesTotalBytes`), and the test bullet asserts those named fields instead of an unspecified `imagesRestored` on prepare.

Why: slice.json testReview criterion (testPaths tests/unit/image-backup.test.ts) must be provable by the brief's own specification; image-backup brief §2 test bullet vs §1 field list.

### 2. [P3] runMigrations is implied to come from tests/helpers/postgres.ts
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-schema/brief.md:55

Wrong: The test spec says 'It imports `createTestDatabase`, `resetTestDatabase` and `runMigrations`', grouping runMigrations with the two helpers exported by tests/helpers/postgres.ts, but that file does not export runMigrations; it is exported by src/db/migrate.ts (tests/helpers/postgres.ts itself imports it from there).

Expected: The sentence names the module: `createTestDatabase` and `resetTestDatabase` from `tests/helpers/postgres.js` and `runMigrations` from `src/db/migrate.js`.

Why: The convention that a cited name must exist where the brief implies it; tests/helpers/postgres.ts (lines 1-10, 33-67) and src/db/migrate.ts (line 15) show the actual exports.

### 3. [P3] Acceptance tables attribute DB-level behaviour to DB-less unit checks
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-upload/brief.md:84

Wrong: The image-upload acceptance table attributes the storeImage happy path, the insert-failure cleanup and both archive paths to `image-upload-check`, but §4's unit test is explicitly 'with no database' and lists none of those cases. The same pattern appears in image-enrich (worker-claim success/failure and reembed rows attributed to image-enrich-check while §6 lists only provider tests) and image-search (the sub-threshold-exclusion row attributed to image-search-check though §3 cannot test the SQL filter without a database).

Expected: Each acceptance row that the slice's own check cannot exercise is either re-attributed to the `image-feature` check (which runs the protected feature tests covering them) or the slice's test spec is extended with stub-pool cases that actually cover it; the image-upload brief should pick one for the storeImage happy-path/insert-failure and archive rows, and image-enrich/image-search likewise.

Why: A slice's acceptance table must be checkable by the named check; the brief's own §4/§6 test lists and slice.json testReview define what the check runs.

### 4. [P3] normalizeImageForEmbedding has no failure contract that image-search depends on
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-enrich/brief.md:36

Wrong: image-enrich specifies normalizeImageForEmbedding's pipeline but not what it throws on undecodable bytes, while image-search (and design IMG-06, requirement img-06) require a query-image decode failure to surface as `VALIDATION` with message `image_undecodable`; a raw sharp error propagating out of `embedImage` would not satisfy that.

Expected: image-enrich §1 states that normalizeImageForEmbedding throws `AppError(VALIDATION, 'image_undecodable')` on any decode failure (mirroring inspectImage in image-upload), so searchImages can pass that AppError through unchanged.

Why: design.md IMG-06 ('When the adapter's sharp decode throws, searchImages maps it to VALIDATION with message image_undecodable') and requirement img-06.

### 5. [P3] dependsOn omits the direct dependency image-upload
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-search/slice.json:40

Wrong: image-search's `dependsOn` lists only image-schema and image-enrich, but image-search-service.ts directly imports `decodeImageUpload`/`resolveImageContentType` from src/services/image-service.ts and `imageFileKey`/`ImageStorage` from src/services/image-storage.ts, all created by the image-upload slice; the ordering only holds transitively through image-enrich.

Expected: `dependsOn` gains "image-upload" so the direct compile-time dependency is explicit.

Why: Slice dependencies must name the slices whose interfaces a slice consumes; image-search brief §1 and context.json name the image-service/image-storage helpers it reuses.

### 6. [P4] Garbled sentence about the claim-select columns
Where: changes/i-want-postgram-to-be-able-to-process-images/slices/image-enrich/brief.md:44

Wrong: 'Add `visibility` and `owner` is NOT needed; only add `type` and `content` to the returned columns if the select does not already have them' is ungrammatical and self-contradictory (the select already returns type and content; visibility/owner are indeed not needed by the image branch).

Expected: The sentence is rewritten as a single instruction, e.g. 'No new columns are needed: the claim select already returns id, type, content and metadata; only widen PendingEntityRow.content to string | null.'

Why: A brief must be executable without guessing; src/services/enrichment-worker.ts lines 178-200 show the current select.

## Reviewer notes

## Review: slices of `i-want-postgram-to-be-able-to-process-images` (round 4)

The seven slices (schema → upload → enrich → search → backup → api → docs) cover the design's IMG-01…IMG-12 requirements end to end, the DAG is workable, and the cited repository facts check out against the tree: `entities_type_check` is the inline CHECK in `001_initial_schema.sql`, the highest migration is `018` (twice), `ADMIN_BACKUP_DATA_TABLES` has exactly today's twenty tables, the worker/queue/reembed `content IS NOT NULL` predicates exist as quoted, `tests/helpers/postgres.ts` and `slice-check.mjs` are real, and the four protected feature tests exist. The docker-compose/Dockerfile/README anchors in image-docs are accurate.

The main defects:

1. **A design rule with no slice (P1).** Design IMG-07 says general `store` with `type: 'image'` is rejected at the service layer with `VALIDATION` pointing at `store_image`. No brief implements it, while image-api adds `'image'` to the shared `entityTypeSchema` — so `POST /api/entities` / MCP `store` can create image entities with no file and no `metadata.image`; a content-bearing one goes `pending` and the worker's image branch burns its retry budget on a null storage key.
2. **A second design rule with no slice (P2).** The IMG-05/IMG-05a startup warning that counts `image_embeddings` rows whose stored `dimensions` differ from the configured value appears in no brief; image-api's `startServer` only does the pin check.
3. **Inter-slice sniffing gap (P2).** image-search must resolve a query image's type by sniffing, must reuse image-service helpers, and must not edit other slices' files — but image-upload exports no sniff-only helper, and `resolveImageContentType(declaredType: string, …)` requires a declared type and produces different messages than the required `'unsupported or unrecognized image type'`.
4. **image-backup internal contradictions (P2 ×2).** The restore-size check is specified as "before extracting anything", but its only size source in the fallback is "stat the extracted tree", while `tar -tzf` never reports sizes — and the slice's own test demands "no extraction command was executed". Separately, the path-safety check as written (filter to `images/` members first) never sees a member like `/etc/passwd`, which the test expects rejected; applied to all members instead, it would reject `manifest.json` and break every archive.
5. Smaller: `runMigrations` is exported by `src/db/migrate.ts`, not `tests/helpers/postgres.ts` as the image-schema test spec implies; image-search's `dependsOn` omits its direct dependency image-upload; several acceptance tables attribute DB-level behaviour to DB-less unit checks; `normalizeImageForEmbedding` has no failure contract that image-search relies on; `imagesRestored` is expected on `prepareAdminBackupRestore` but only defined on the stage result; one garbled sentence in image-enrich.
