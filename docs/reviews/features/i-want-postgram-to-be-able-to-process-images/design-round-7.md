# Review of the design of change i-want-postgram-to-be-able-to-process-images, round 7

Writer: litellm/ollama-cloud/inkling-2-small
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-09T18:12:17.742Z
Document digest reviewed: f5f8f92ec243775c5dc7a48cd00dc6924ba96772a8c28a7435ef8be84a36590c
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 2, P3 6, P4 0

The design implements the brief end to end and fixes all P1/P2 findings from earlier rounds, but the post-ship image-embedding dimension-change recovery path is not executable as written, and the image metadata block requires width/height that no specified step produces; five P3s from earlier rounds remain unfixed.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] Post-ship dimension-change recovery path cannot be executed
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:102

Wrong: IMG-05a says changing IMAGE_EMBEDDING_MODEL/IMAGE_EMBEDDING_DIMENSIONS 'also requires updating migration 019's pin before deploy'. On any deployed database migration 019 is already applied, and src/db/migrate.ts records applied filenames and skips them, so the edited pin never runs; the design itself states (line 55) 'Migrations are immutable once shipped'. The startup identity check (line 101) also compares IMAGE_EMBEDDING_DIMENSIONS against the literal 3072, so even a deployment that re-pins the column via a new migration still fails fast.

Expected: IMG-05a (and the README recovery note in IMG-09) state that a post-ship dimension change requires a new migration that re-pins image_embeddings.embedding (e.g. ALTER TABLE ... ALTER COLUMN embedding TYPE vector(N)), with IMAGE_EMBEDDING_DIMENSIONS and the startup-check constant updated in the same change; editing migration 019's pin is described as a pre-merge action only.

Why: The design's own immutability rule (design.md line 55) and src/db/migrate.ts (appliedVersions.has(filename) skip); round 6 required a working recovery path for stale image embeddings.

### 2. [P2] metadata.image width/height have no producing step
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:94

Wrong: The server-owned metadata block is specified as { contentType, sizeBytes, sha256, width, height, originalName? } (line 57) and the search response carries width/height (line 105), but no storeImage step produces them: step 4 is a 'decode check only' whose 'decoded output is discarded', and steps 1-6 never extract dimensions.

Expected: An IMG-02 step extracts width/height during validation (e.g. from sharp(buffer).metadata() alongside the decode check) and writes them into metadata.image, so the documented metadata block and response shape are produced by the specified steps.

Why: The data-model contract for metadata.image (design.md line 57) and the response shape (line 105); a slice implementing only the enumerated steps cannot populate the required fields.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] Interfaces row names a nonexistent query MCP tool
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:82

Wrong: The row says 'search/query gains include_bytes'; no query MCP tool exists in src/transport/mcp.ts (registered tools: store, store_session_context, groom_session_context, recall, search, update, delete, task_*, link, unlink, expand, queue, sync_*).

Expected: The row names only the existing search tool, matching IMG-07 ('search gains include_bytes') and criterion C2.

Why: Reported as P3 in rounds 5 and 6; still unchanged.

### 2. [P3] docker/Dockerfile path does not exist
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:96

Wrong: IMG-02's HEIC note says 'docker/Dockerfile installs libheif only if the base image lacks it'; docker/ contains only shell scripts and the Dockerfile is at the repo root.

Expected: The HEIC note references the root Dockerfile, consistent with IMG-09 which modifies the root Dockerfile.

Why: Reported as P3 in rounds 5 and 6; the path does not exist in the repository.

### 3. [P3] extraction-service.ts and config.ts still in the add-image enum list
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:22

Wrong: Line 22 claims adding image to the type enums in config.ts and extraction-service.ts extends allowedTypes 'automatically', and the interfaces row (line 71) repeats them under 'add image everywhere a type is enumerated'. extraction-service.ts's TARGET_TYPES is the LLM relationship target_type enum (src/services/extraction-service.ts:32) and config.ts's type lists are extraction auto-create validators (src/config.ts:75,107) — neither is a key allowedTypes enum, and adding image there changes LLM extraction behavior with no specified semantics.

Expected: Drop extraction-service.ts and the config.ts extraction lists from the add-image lists (IMG-01 already excludes EXTRACTION_AUTO_CREATE_TYPES), or specify that target_type 'image' is parsed by the extraction schema and what matching/edge behavior it gets.

Why: Reported as P3 in rounds 5 and 6; src/services/extraction-service.ts and src/config.ts show these lists are extraction-scoped, not auth-scoped.

### 4. [P3] Upload step list omits the storage write step
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:95

Wrong: IMG-02's numbered steps contain no storage write: steps 1-5 are validation and step 6 inserts and 'unlink[s] the just-written file' — a file no step in the list wrote.

Expected: The step list gains the write step between validation and insert (ImageStorage.put of the original bytes), matching the storeImage interfaces row 'validate → write file → insert entity' (line 73).

Why: The interfaces row (design.md line 73) defines the order; the step list as written is not implementable without inventing the write.

### 5. [P3] Threshold rule for the image lane in general search is unstated
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:104

Wrong: The general-search merge paragraph never states whether the image lane applies a cosine threshold before merging (searchImages has a threshold defaulting to SEARCH_DEFAULT_THRESHOLD, but the merge lane's threshold is unspecified), so criterion C7's threshold behavior has no defined answer.

Expected: IMG-06 states that the image lane in general search applies the same cosine threshold (sub-threshold images are excluded from the merge) or that it is exempt.

Why: Reported as P3 in rounds 5 and 6; C7 and the image-search feature test reference threshold and filter behavior.

### 6. [P3] Duplicate re-upload behavior is unstated although the brief names it
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:89

Wrong: The proposal (proposal.md line 37) says the sha256 exists 'so re-uploading the same image can be detected'; the design stores sha256 and even adds an index on it, but IMG-02 never states what storeImage does on a duplicate (create a second entity, return the existing one, or reject).

Expected: IMG-02 or IMG-08 states the behavior explicitly, e.g. 're-uploading the same image creates a second image entity; duplicate detection is deferred out of this change', so the upload slice does not guess.

Why: Reported as P3 in round 6; the brief names duplicate detection as the purpose of the hash, and the migration's sha256 index otherwise has no stated use.

## Reviewer notes

## Review report

**What the document does.** The design covers the brief end to end: migration `019` (new `image` type value, `image_embeddings` table, sha256 index), a `FsImageStorage` behind an interface, `storeImage` with synchronous validation, an image branch in the enrichment worker, a dedicated `searchImages` plus an RRF-scaled image lane in general search, REST/MCP surface (`store_image`, `image_search`, `include_bytes`, bytes route), backup/restore with old-archive compatibility, and full config/packaging. The repository facts now check out against the code: I verified `archiveEntityForDelete` is shared by `softDeleteEntity` and `bulkArchiveEntities`, the `content IS NOT NULL` predicates in `queue-service.ts`, `enrichment-worker.ts` and `buildReembedSelection`, `validatePgRestoreDataList`'s allowlist semantics, the `018_*` migration numbering, the inline `entities_type_check`, and the type enums in `rest/mcp/admin/admin-maintenance`.

**Earlier rounds.** Every P1/P2 finding from rounds 5 and 6 is fixed: old archives stay restorable (required-vs-optional table split), normalization is defined once at embed time with a unit test, queue counts include images, byte deletion hangs off the shared helper, the bytes route derives its key deterministically, `updateEntity` semantics are pinned by IMG-11 with C10, `metadata.image` stripping is scoped to image entities, and IMG-05a adds a reembed recovery path.

**Main problems.** Two new P2s. First, the documented recovery for a post-ship model/dimension switch says to "update migration 019's pin" — a no-op on any deployed database (`migrate.ts` skips applied filenames, and the design itself says migrations are immutable once shipped), and the startup check compares against the literal `3072`, so even a correctly re-pinned deployment fails fast; the recovery is not executable as written. Second, `metadata.image` promises `width`/`height` (in the data model and the search response) but no `storeImage` step produces them — step 4 explicitly discards the decoded output. The five P3s flagged in rounds 5/6 are still unfixed (phantom `query` MCP tool, nonexistent `docker/Dockerfile` path, `extraction-service.ts`/`config.ts` still in the add-image lists, unstated duplicate re-upload behavior, unstated image-lane threshold in general search), plus one new P3: the upload step list omits the file write that step 6's "unlink the just-written file" presupposes.
