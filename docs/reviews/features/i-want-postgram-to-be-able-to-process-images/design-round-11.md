# Review of the design of change i-want-postgram-to-be-able-to-process-images, round 11

Writer: litellm/mistral/deepseek-v4.1-flash-1017
Reviewer: litellm/mistral/glm-5.3
Reviewed at: 2026-12-09T20:16:25.321Z
Document digest reviewed: 8ae169e4de80689169535205a6ed164e3460389ce656ee710b04e7af02592cc4
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 1, P3 6, P4 0

The design is close to done and all P1/P2 findings from rounds 5-7 are fixed and verified against the tree, but the round-9 P2 (query-image content type for MCP image_search) and six carried P3s remain unfixed.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] MCP image_search query image has no content type (round 9, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:112

Wrong: IMG-07's MCP `image_search` takes `image` base64 but no `image_content_type` parameter; REST makes `image_content_type` optional with no defined fallback; and the design never states that `searchImages` sniffs the query image's type from magic bytes, nor the error behavior for an undecodable or unsupported query image. The provider interface `embedImage(bytes, contentType)` (line 75) has no defined input for this case.

Expected: The design either adds `image_content_type` to the MCP `image_search` tool (required, or with the REST fallback defined), or states that `searchImages` sniffs the query image's type from magic bytes for both transports, including the error behavior for an undecodable or unsupported query image.

Why: Round-9 review finding (P2) for this exact document; the fix it asked for is absent from lines 107, 111 and 112.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] docker/Dockerfile path does not exist (rounds 5-9, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:96

Wrong: The HEIC note says `docker/Dockerfile` installs `libheif` only if the base image lacks it, but `docker/` contains only `postgram-ensure-secrets.sh` and `postgram-entrypoint.sh`; the Dockerfile is at the repo root.

Expected: The note references the root `Dockerfile`, consistent with IMG-09 (line 115), which already modifies the root Dockerfile.

Why: The named path does not exist in the tree; a slice following the text would look for the wrong file.

### 2. [P3] extraction-service.ts and config.ts still in the add-image lists, and IMG-01 contradicts itself (rounds 5-9, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:88

Wrong: Lines 22, 71 and 88 still list `extraction-service.ts` and `config.ts` type enums as gaining `image`. IMG-01 simultaneously says "all `z.enum([...'document'])` lists gain `'image'`" and "`EXTRACTION_AUTO_CREATE_TYPES` deliberately does not gain `image`" — but `EXTRACTION_AUTO_CREATE_TYPES` is exactly such a z.enum list (src/config.ts:84-95), so the sentence contradicts itself. Adding `image` to `TARGET_TYPES` (src/services/extraction-service.ts:30-39) makes `parseTargetType` accept `target_type: 'image'` from LLM extraction output, and the design specifies no matching or edge behavior for it.

Expected: Drop `extraction-service.ts` and the config.ts extraction lists (`EXTRACTION_AUTO_CREATE_TYPES`, `EXTRACTION_AUTO_CREATE_MIN_CONFIDENCE_BY_TYPE`) from the add-image lists on lines 22, 71 and 88 (images never reach extraction per IMG-04, and auto-create exclusion is already the default), or specify that `target_type 'image'` is parsed and what edge behavior it gets; the "all z.enum lists" sentence must not contradict the EXTRACTION_AUTO_CREATE_TYPES exception.

Why: Round-9 review finding, still unaddressed; the self-contradiction at line 88 lets a small model resolve the rule either way.

### 3. [P3] IMG-02 step list omits the storage write step (rounds 7, 9, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:95

Wrong: The numbered `storeImage` steps run decode, content-type check, sniff, sharp validation, metadata construction, then insert — no step writes the bytes to storage, yet step 6 says "On DB failure, unlink the just-written file", referencing a file no step wrote.

Expected: The step list gains an explicit step between validation and insert: `ImageStorage.put` of the original bytes under `<entityId>/original.<ext>`, matching the storeImage interfaces row "validate → write file → insert entity" (line 75).

Why: Round-9 review finding, still unaddressed; the step list is the contract the upload slice implements.

### 4. [P3] Threshold rule for the image lane in general search is unstated (rounds 5-9, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:108

Wrong: The general-search merge paragraph (IMG-06) specifies lane conditions, score formula, merge order and failure behavior, but never states whether the image lane applies the cosine threshold (default `SEARCH_DEFAULT_THRESHOLD`) or is exempt, so sub-threshold images may or may not enter the merge.

Expected: IMG-06 states that the image lane in general search applies the same cosine threshold (sub-threshold images are excluded from the merge) or that it is exempt, so criterion C7's threshold behavior has a defined answer.

Why: Round-9 review finding, still unaddressed; text search applies the threshold in SQL (src/services/search-service.ts:820), so the image lane's rule must not be left implicit.

### 5. [P3] Duplicate re-upload and skip-unchanged backup behavior unstated (rounds 6, 7, 9, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:89

Wrong: The proposal's outcome states the sha256 exists "so re-uploading the same image can be detected and backup/restore can skip unchanged files", but the design never says what re-uploading the same image does (the sha256 index at line 58 invites duplicate detection), and IMG-08 copies the whole tree verbatim with no skip-unchanged behavior and no statement deferring it.

Expected: IMG-02 or IMG-08 states the behavior explicitly, e.g. "re-uploading the same image creates a second image entity; duplicate detection and skip-unchanged backup are deferred out of this change", so the upload and backup slices do not guess.

Why: Proposal outcome names both capabilities; the design must either cover or explicitly defer them.

### 6. [P3] searchImages SQL template omits the threshold predicate (round 9, still there)
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:107

Wrong: The IMG-06 SQL template is `... WHERE dimensions = $2 AND <filters> ORDER BY distance LIMIT $3`; the threshold parameter appears in the input but never as a named predicate, so a slice can implement search that returns sub-threshold results.

Expected: The SQL template includes the threshold predicate explicitly, e.g. `AND 1 - (embedding <=> $1::vector) >= $threshold`, so criterion C8's "honors threshold" has a specified implementation.

Why: Round-9 review finding, still unaddressed.

## Reviewer notes

## Review: design of `i-want-postgram-to-be-able-to-process-images` (round 1 of 3)

**What the document does.** The design covers the full proposal scope: migration 019 (`image` type + `image_embeddings` table), file storage, validated upload (`storeImage`), async embedding via a configurable Google multimodal provider, image search and general-search merge, bytes serving, backup/restore with old-archive compatibility, and config/packaging. I verified the repository facts it leans on (`archiveEntityForDelete` shared by both delete paths, `queue-service.ts` counts predicate, `buildReembedSelection`'s `content IS NOT NULL` base, `validatePgRestoreDataList`'s completeness check, `entities_type_check`, migration numbering, `SEARCH_DEFAULT_THRESHOLD`, root `Dockerfile`) — they check out. Feature checks map cleanly to C1–C10 and follow the repo's `feature-checks.json` convention.

**Earlier rounds.** The serious findings from rounds 5–7 are fixed in this version: required-vs-optional backup tables, embed-time normalization with a unit test, queue counts, shared archive helper for byte deletion, deterministic bytes-route key, `updateEntity` image guard (IMG-11), scoped `metadata.image` strip, reembed recovery path, dimension-change migration, and width/height extraction.

**Still open.** The round-9 P2 is unfixed: MCP `image_search` takes a base64 `image` but no content type, REST makes `image_content_type` optional with no defined fallback, and the design never says the server sniffs magic bytes for the query image — the provider interface `embedImage(bytes, contentType)` has no defined input for this case. Six P3s from earlier rounds are also still present: the `docker/Dockerfile` path, the extraction/config enum lists (now also self-contradicting inside IMG-01), the missing storage-write step in the IMG-02 list, the unstated threshold rule for the general-search image lane, the unstated duplicate re-upload behavior the proposal names, and the threshold-less SQL template in IMG-06.
