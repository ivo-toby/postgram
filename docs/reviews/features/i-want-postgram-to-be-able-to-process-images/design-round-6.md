# Review of the design of change i-want-postgram-to-be-able-to-process-images, round 6

Writer: litellm/ollama-cloud/inkling-2-small
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-09T17:20:54.152Z
Document digest reviewed: 85156d0469f4bce6a5494d19b4e55480b1d56e33bfee89b269dede365fc144ad
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 1, P2 3, P3 5, P4 0

The round-5 findings are all fixed, but the design leaves the update path for image entities unspecified (an update silently cancels embedding), over-scopes the metadata strip to existing entity types, has no check for the normalization outcome, and adds a reembed scope for images that silently no-ops.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P1] updateEntity on image entities is unspecified; the existing path silently cancels embedding
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:58

Wrong: The design specifies updateEntity only for the metadata.image strip and never says what an update to an image entity does with content or enrichment_status. In src/services/entity-service.ts, updateEntity sets enrichment_status to null whenever the entity's content is null (hasContent(nextContent) ? ... : null), so any PATCH /api/entities/:id or MCP update on an image entity — e.g. a tag or visibility change while it is pending — clears 'pending', the worker never embeds it, and it disappears from the queue counts with no error. A client can also set content on an image entity, producing a content-carrying image row the worker ignores.

Expected: The design specifies updateEntity's handling of content and enrichment_status for image entities so an update cannot silently cancel embedding (e.g. content changes on image entities are rejected with VALIDATION, and enrichment_status is preserved on tag/visibility/owner/metadata updates), and adds a test covering an update to a pending image entity to the test responsibilities and criteria.

Why: proposal.md Outcome: 'stores the bytes plus a pending image entity, and the enrichment worker embeds it and marks it completed' and 'first-class image entity'; design.md:58 already routes image entities through updateEntity without deciding these fields.

### 2. [P2] metadata.image strip applies to every entity type and silently drops existing client data
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:58

Wrong: Line 58 has storeEntity and updateEntity strip the image key from client metadata unconditionally. storeEntity never receives type='image' (general store with type image is rejected per IMG-07), so the strip only bites on existing text entity types: a client that today stores a metadata.image key on a memory or document silently loses that field on insert/update, and nothing consumes the stripped value.

Expected: The strip is scoped to where the server owns the block — storeImage always constructs it, updateEntity strips only when the entity's type is 'image' — or the design explicitly documents reserving metadata.image across all entity types and the resulting data loss for existing clients.

Why: proposal.md Out of scope: 'Changes to existing entity types and their behaviour'; src/services/entity-service.ts storeEntity/updateEntity are the shared text paths the design says stay unchanged apart from the image branch.

### 3. [P2] The normalization outcome has no check anywhere in the design
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:98

Wrong: The proposal's first outcome — every accepted input format produces the same embedding input — is implemented inside the image provider (normalizeImageForEmbedding, line 98), and the strong feature tests run 'with a fake image embedder' that bypasses it; the slice-test list (validation, FsImageStorage, merge-ranking, migration, config defaulting) and criteria C1–C9 name no normalization test. A broken or partial normalizeImageForEmbedding (e.g. missing EXIF rotate) passes every check.

Expected: The design names a check for the normalization outcome: a unit test on normalizeImageForEmbedding asserting the same logical image in JPEG/PNG (and HEIC where decodable) yields identical output, added to the slice-test list — or normalization is moved to the worker/search seam before the provider call so a fake-provider feature test can assert identical inputs.

Why: proposal.md Outcome bullet 1; the design's own 'Test responsibilities' section and the rule that feature checks test the outcome of the brief.

### 4. [P2] No working reembed path for stale image embeddings; the admin-maintenance enum addition is a dead control
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:99

Wrong: IMG-05 says stale-dimension rows are 'invisible until re-embedded' and there is 'no automatic re-embed in this change', but names no recovery path. The design (lines 22 and 71) adds image to admin-maintenance.ts's type enums, making scope {kind:'type', type:'image'} a valid reembed request — yet every reembed selection filters content IS NOT NULL (src/services/admin-maintenance-service.ts buildReembedSelection; src/services/embeddings/admin.ts runMigrate), so a type=image reembed silently marks 0 rows. After a model switch there is no in-system way to re-embed images at all.

Expected: The design decides the surface: either extend the reembed selection(s) to (content IS NOT NULL OR type = 'image') and document the reembed job (with old-row deletion) as the recovery path for stale image embeddings, or keep image out of the admin-maintenance.ts scope enum and name the recovery path explicitly (delete and re-upload).

Why: Round-5 finding 5, unfixed and worsened by the enum addition; src/services/admin-maintenance-service.ts:290 and src/services/embeddings/admin.ts:443 both filter content IS NOT NULL; the design's own warning must have an actionable fix.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] Duplicate re-upload behavior is unstated although the brief names it
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:92

Wrong: The proposal stores sha256 'so re-uploading the same image can be detected and backup/restore can skip unchanged files', but the design never says what happens when the same bytes are uploaded twice (a second entity? a rejection?), nothing consumes the sha256 index, and backup copies the full images/ tree every time.

Expected: IMG-02 or IMG-08 states the behavior explicitly, e.g. 're-uploading the same image creates a second image entity; duplicate detection and skip-unchanged backup are deferred out of this change', so a slice does not guess.

Why: proposal.md Outcome (sha256 bullet) names the behavior; no design decision covers it.

### 2. [P3] Interfaces row names a nonexistent query MCP tool
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:80

Wrong: The MCP surface row says "'search'/'query' gains include_bytes", but there is no query MCP tool; src/transport/mcp.ts registers only search (plus the new tools named elsewhere).

Expected: The row names only the existing search tool, matching IMG-07 ('search gains include_bytes') and criterion C2.

Why: Round-5 finding 1, still unfixed; src/transport/mcp.ts registerTool list has no 'query'.

### 3. [P3] docker/Dockerfile path does not exist
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:94

Wrong: IMG-02's HEIC note says 'docker/Dockerfile installs libheif', but the Dockerfile is at the repository root; docker/ contains only shell scripts. IMG-09 correctly says 'Dockerfile'.

Expected: The HEIC note references the root Dockerfile, consistent with IMG-09.

Why: Round-5 finding 2, still unfixed; repository layout: ./Dockerfile and ./docker/postgram-*.sh.

### 4. [P3] extraction-service.ts and config.ts still in the add-image enum list
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:22

Wrong: Line 22 and the interfaces table (line 71) add image to the type enums of extraction-service.ts and config.ts. extraction-service.ts's only entity-type list is TARGET_TYPES, the target_type enum advertised to the extraction LLM, and image targets can never match or auto-create; config.ts's only entity-type lists are EXTRACTION_AUTO_CREATE_TYPES — which IMG-01 itself says must NOT gain image — and EXTRACTION_AUTO_CREATE_MIN_CONFIDENCE_BY_TYPE.

Expected: Drop extraction-service.ts and the extraction-related config.ts lists from the add-image lists (auto-create exclusion is already handled by the default), or specify target_type 'image' behavior, keeping IMG-01 consistent with lines 22/71.

Why: Round-5 finding 3, still unfixed; src/services/extraction-service.ts TARGET_TYPES; src/config.ts EXTRACTION_AUTO_CREATE_TYPES; the design's own non-goal that image entities never get extraction behavior.

### 5. [P3] Threshold rule for the image lane in general search is unstated
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:101

Wrong: The general-search merge specifies the RRF score, recency factor, merge order and limit truncation, but never says whether the request threshold (default SEARCH_DEFAULT_THRESHOLD) is applied to image-lane similarities before ranking; searchImages honors a threshold, the merge text never says the lane runs with one.

Expected: IMG-06 states that the image lane applies the same cosine threshold (sub-threshold images are excluded from the merge) or that it is exempt, so criterion C7's threshold behavior has a defined answer.

Why: Round-5 finding 4, still unfixed; the text hybrid applies its threshold before scoring (src/services/search-service.ts), so an unfiltered image lane changes general search behavior.

## Reviewer notes

I've now read the full design, the proposal, feature-checks.json, the round-5 review, and the relevant code (`entity-service.ts`, `admin-maintenance-service.ts`, `embeddings/admin.ts`, `queue-service.ts`, `admin-backup-service.ts`, `config.ts`, `extraction-service.ts`, `mcp.ts`, `rest.ts`, `index.ts`). Here is my round-2 report.

## Report

The design covers the proposal end to end: a first-class `image` entity type, migration `019_image_entities.sql` with a separate `image_embeddings` table, sharp-based upload validation (size/MIME/magic bytes), async worker embedding via a configurable Google-backed image provider with embed-time normalization, mixed-lane general search plus a dedicated image search, `include_bytes`, a bytes endpoint with visibility checks, and full backup/packaging coverage. The feature checks test behavior through real entrypoints and match the repo's check convention. Most repository facts check out (migration numbering, `entities_type_check` drop/add, fail-fast posture of `OPENAI_API_KEY`, `sharp` genuinely absent from `package.json`).

**Round-5 status:** all five writer-round findings are fixed — the backup split constants (`ADMIN_BACKUP_REQUIRED_DATA_TABLES`) are implementable against `validatePgRestoreDataList`; normalization now runs once at embed time for stored and query images; queue counts are extended to `(content IS NOT NULL OR type = 'image')`; byte deletion hangs off the shared `archiveEntityForDelete` so both delete paths are covered and tested; the bytes route derives its key deterministically and `metadata.image` is stripped before the merge. Of the P3s, four are still there verbatim (the nonexistent `query` MCP tool, `docker/Dockerfile`, `extraction-service.ts`/`config.ts` in the add-image lists, the unstated threshold rule for the image lane in general search). The fifth — no recovery path after a model switch — is still there and got worse: the design now adds `image` to `admin-maintenance.ts`'s scope enums, making `type: 'image'` a valid reembed request that silently marks 0 rows, because every reembed selection filters `content IS NOT NULL`. I raised that one to P2.

**The main new problem** is the update path: the design specifies `updateEntity` only for the metadata strip. As the code stands, any update to an image entity (a tag change while it's pending) sets `enrichment_status` to null, the worker never embeds it, and it silently disappears from the queue counts — a reachable path through `PATCH /api/entities/:id` and the MCP update tool that breaks the proposal's async-embedding outcome. Second, the unconditional metadata strip in `storeEntity`/`updateEntity` silently drops `metadata.image` keys from existing text entity types, which the proposal puts out of scope. Third, the proposal's first outcome (identical embedding input for every format) has no check anywhere: normalization lives inside the provider, so the fake-embedder feature tests bypass it and no unit test is listed. A smaller gap: duplicate re-upload behavior is never stated although the proposal names sha256 detection as its purpose.
