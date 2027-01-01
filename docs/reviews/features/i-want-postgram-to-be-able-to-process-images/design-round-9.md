# Review of the design of change i-want-postgram-to-be-able-to-process-images, round 9

Writer: litellm/mistral/deepseek-v4.1-flash-1017
Reviewer: litellm/mistral/glm-5.3
Reviewed at: 2026-12-09T19:39:24.921Z
Document digest reviewed: 8ae169e4de80689169535205a6ed164e3460389ce656ee710b04e7af02592cc4
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 1, P3 6, P4 0

The design satisfies the proposal and both round-7 P2s are fixed, but five round-7 P3s remain unfixed (nonexistent docker/Dockerfile path, extraction/config enum entries, missing storage-write step, image-lane threshold rule, duplicate re-upload behavior), and the MCP image_search tool has no way to supply the query image's content type that searchImages requires.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] MCP image_search cannot supply the query image's content type
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:112

Wrong: IMG-07 specifies the MCP `image_search` tool with `query?` or `image?` base64 only — no content-type parameter — and the REST `POST /api/images/search` makes `image_content_type?` optional with no fallback rule, while `searchImages` (IMG-06, line 107) takes `image? (bytes+contentType)` and the Google adapter posts an `inlineData` mimeType for the query image.

Expected: The design either adds an `image_content_type` parameter to the MCP `image_search` tool (and makes it required or defines the REST fallback), or states that the server sniffs the query image's type from magic bytes in `searchImages` for both transports, including the error behavior for an undecodable or unsupported query image.

Why: Design rule: interfaces must be decided; a small model implementing the MCP tool as written cannot call the service layer it is specified against.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] docker/Dockerfile path does not exist (round 7, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:96

Wrong: The HEIC note says "`docker/Dockerfile` installs `libheif` only if the base image lacks it", but `docker/` contains only entrypoint/secret scripts; the Dockerfile is at the repo root, and IMG-09 modifies the root `Dockerfile`.

Expected: The note references the root `Dockerfile`, consistent with IMG-09.

Why: Round-7 finding 4 (report docs/reviews/features/i-want-postgram-to-be-able-to-process-images/design-round-7.md), unfixed; the repo shows Dockerfile at the project root and no docker/Dockerfile.

### 2. [P3] extraction-service.ts and config.ts still in the add-image enum lists (round 7, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:71

Wrong: The research facts (line 22) and the interfaces table row (line 71) still add `image` to the type enums of `extraction-service.ts` and `config.ts`. extraction-service.ts's only entity-type list is TARGET_TYPES — the target_type enum advertised to the extraction LLM, which image entities never reach — and config.ts's only type lists are EXTRACTION_AUTO_CREATE_TYPES and EXTRACTION_AUTO_CREATE_MIN_CONFIDENCE_BY_TYPE, which IMG-01 itself excludes.

Expected: Drop `extraction-service.ts` and the config.ts extraction lists from the add-image lists (lines 22 and 71), or specify that target_type 'image' is parsed by the extraction schema and what matching/edge behavior it gets.

Why: Round-7 finding 3, unfixed; src/services/extraction-service.ts:32 TARGET_TYPES, src/config.ts:75/107; the design's own non-goal that image entities never get extraction.

### 3. [P3] IMG-02 step list omits the storage write step (round 7, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:95

Wrong: Steps 1–6 of `storeImage` are validation, metadata construction and insert; step 6 says "On DB failure, unlink the just-written file" but no step writes the file, so the storage call, its key and its position in the order are unspecified.

Expected: The step list gains an explicit step between validation and insert: `ImageStorage.put` of the original bytes under `<entityId>/original.<ext>`, matching the storeImage interfaces row 'validate → write file → insert entity'.

Why: Round-7 finding 5, unfixed; the design's own interfaces row (line 74) states the write step exists.

### 4. [P3] Threshold rule for the image lane in general search is unstated (round 7, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:108

Wrong: The general-search merge paragraph says the image lane runs in parallel and how hits are scored, but not whether the image lane applies the cosine threshold (and with which default) before merging into general results.

Expected: IMG-06 states that the image lane in general search applies the same cosine threshold (sub-threshold images are excluded from the merge) or that it is exempt.

Why: Round-7 finding 6, unfixed; a slice implementing the merge must guess, and C7's behavior must be defined.

### 5. [P3] Duplicate re-upload behavior is unstated although the brief names it (round 7, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:86

Wrong: The proposal's outcome says the sha256 exists "so re-uploading the same image can be detected and backup/restore can skip unchanged files", but the design never states what a re-upload does, and backup copies the tree verbatim with no skip-unchanged behavior or deferral note.

Expected: IMG-02 or IMG-08 states the behavior explicitly, e.g. 're-uploading the same image creates a second image entity; duplicate detection and skip-unchanged backup are deferred out of this change', so the upload and backup slices do not guess.

Why: Round-7 finding 7, unfixed; proposal.md outcome bullet on the sha256 content hash.

### 6. [P3] searchImages SQL template omits the threshold predicate
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:107

Wrong: The `searchImages` SQL is `WHERE dimensions = $2 AND <filters> ORDER BY distance LIMIT $3`, where `<filters>` is described as allowedTypes/visibility/owner/archived rules only; no clause applies the cosine `threshold` input, although C8 requires image search to honor it.

Expected: The SQL template includes the threshold predicate, e.g. `AND 1 - (embedding <=> $1::vector) >= $threshold`, so the criterion has a specified implementation.

Why: C8 (feature-checks criteria) says image search honors threshold; the design's own SQL leaves no place for it.

## Reviewer notes

## Report

The design covers the proposal end to end: migration 019 (new `image` type value, `image_embeddings` table with a pinned `vector(3072)` column, sha256 index), `FsImageStorage` behind an interface, `storeImage` with synchronous validation and server-owned `metadata.image`, an image branch in the enrichment worker, `searchImages` plus an RRF-scaled image lane in general search, REST/MCP surface, backup/restore with old-archive compatibility, and full config/packaging. I verified the code facts it relies on: `archiveEntityForDelete` exists and both delete paths route through it (entity-service.ts:152), migration numbering (highest 018, two 018 files), worker claim predicates (`content IS NOT NULL`, retry budget 3/5min), queue-service counts and the content-predicate-free failure subquery, `buildReembedSelection` with its `DELETE FROM chunks` no-op claim, RRF_K=60 and the recency power formula, `EXTRACTION_AUTO_CREATE_TYPES` in config.ts, `createAdminBackupArchive`/`prepareAdminBackupRestore`/`stageAdminBackupRestore` names, and the `validatePgRestoreDataList` shape.

Round-7 status: both P2s are fixed (IMG-05a now names the post-ship migration and the reembed recovery path with the correct predicate change; width/height are produced in IMG-02 steps 4–6). Of the five P3s, only the nonexistent `query` MCP tool row is fixed — `docker/Dockerfile`, the `extraction-service.ts`/`config.ts` enum entries, the missing storage-write step in IMG-02, the unstated image-lane threshold in general search, and the unstated duplicate-re-upload behavior are all still there, unchanged.

New this round: the MCP `image_search` tool is specified without any content-type parameter (and REST makes `image_content_type?` optional with no fallback rule), while `searchImages` requires `image? (bytes+contentType)` and the Google adapter posts an `inlineData` mimeType — the MCP path cannot call the service as specified. Also the `searchImages` SQL template omits the threshold predicate that C8 requires it to honor.
