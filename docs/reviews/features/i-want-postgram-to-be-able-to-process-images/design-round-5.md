# Review of the design of change i-want-postgram-to-be-able-to-process-images, round 5

Writer: litellm/ollama-cloud/inkling-2-small
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-09T17:14:18.903Z
Document digest reviewed: 5bcc586e80ae62ca480b4fa75ef47ea89268f548a41c654810d76a5c3dc8a3c9
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 1, P2 4, P3 5, P4 0

The design covers the proposal end to end with mostly accurate repository facts, but backup restore of pre-change archives breaks once image_embeddings joins the required table list, and several load-bearing behaviours (normalization at embed time, queue counts, bulk-archive byte handling, bytes-route key resolution) are left undecided.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P1] Old archives cannot remain valid once image_embeddings is a required backup table
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:105

Wrong: IMG-08 claims "old archives without images/ remain valid", and lines 21/59 require ADMIN_BACKUP_DATA_TABLES to gain image_embeddings. But validatePgRestoreDataList in src/services/admin-backup-service.ts throws 'Backup database dump is missing required Postgram table data' unless every allowlisted table has a TABLE DATA entry; a dump made before migration 019 has no image_embeddings entry, so every pre-change archive fails restore validation.

Expected: IMG-08 specifies how restore accepts dumps lacking image_embeddings (e.g. make it an optional entry in the completeness check while keeping it in the allowlist and TRUNCATE list), or it drops the 'old archives remain valid' claim and explicitly documents that pre-change archives are rejected.

Why: src/services/admin-backup-service.ts, validatePgRestoreDataList: 'approvedEntries.size !== ADMIN_BACKUP_DATA_TABLES.length' throws; the design's own statement 'restore validates a pg_restore table allowlist' (design.md line 21) is incomplete against this check.

### 2. [P2] Normalization is specified at upload only; embed-time normalization is undecided
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:90

Wrong: IMG-02 step 4 computes a normalized JPEG q85 buffer 'used as the embedding payload' at upload, but the stored bytes are the original upload, and IMG-04 says the worker reads the stored bytes and calls embedImage(bytes, contentType). Whether the worker or the provider re-runs the sharp pipeline before embedding (and before embedding an image-to-image query image) is never stated, so the upload-time payload is discarded work and an implementation may embed the raw original bytes.

Expected: The design states that the same normalization pipeline (IMG-02 step 4) runs inside the image-embedding provider or the worker for stored images and for query images at embed time (or that the normalized payload is persisted, which contradicts the current text), so every accepted format produces the same embedding input.

Why: proposal.md, Outcome, first bullet: 'Every uploaded image is normalized to a common format before it is embedded ... so every accepted input format produces the same embedding input.'

### 3. [P2] Queue status counts stay filtered on content IS NOT NULL and hide image entities
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:95

Wrong: IMG-04 extends only hasPendingEnrichment and the worker claim query. getQueueStatus in src/services/queue-service.ts counts embedding pending/failed/retry_eligible with 'WHERE content IS NOT NULL', so pending and failed image entities are excluded from the queue tool's counts while a failed image still appears in its include_failures list (that query has no content filter), giving internally inconsistent status.

Expected: The design names queue-service.ts and extends its counts predicate to (content IS NOT NULL OR type = 'image'), mirroring the worker change, or explicitly documents that queue counts exclude images and why.

Why: src/services/queue-service.ts:82; the design makes image entities first-class with the same async flow as text (proposal.md, Outcome, 'Upload is asynchronous like text storage'), and the MCP search description in src/transport/mcp.ts tells agents to use the queue tool to check enrichment status.

### 4. [P2] softDeleteEntity is not the only archive/delete path; bulk archive bypasses byte deletion
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:23

Wrong: The design states 'softDeleteEntity is the single delete path for REST and MCP today' and hangs image-byte deletion off softDeleteEntity only. REST also exposes POST /api/entities/bulk/archive -> bulkArchiveEntities, which archives via the same shared archiveEntityForDelete helper, so bulk-archiving an image produces the same status='archived' row while its file stays on disk, with no design decision for this path.

Expected: The design corrects the fact and either hangs byte deletion off the shared archiveEntityForDelete helper (so both soft delete and bulk archive delete image bytes) or explicitly states that bulk archive keeps image bytes and how that is intended to behave.

Why: src/services/entity-service.ts: bulkArchiveEntities and softDeleteEntity both call archiveEntityForDelete; src/transport/rest.ts registers POST /api/entities/bulk/archive; proposal.md decision: 'deleting an image entity deletes its file through the same interface'.

### 5. [P2] Bytes route file resolution and ownership of metadata.image are undecided
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:103

Wrong: The design never says how GET /api/images/:id/bytes finds the file (derive the key from the entity id, or read metadata.image.storageKey), nor whether metadata.image is server-owned. updateEntity shallow-merges client metadata ({ ...existing.metadata, ...input.metadata }) and POST /api/images accepts a metadata? field, so a write-scoped client can overwrite metadata.image.storageKey and make the bytes route serve another image's file while passing the current entity's type/visibility checks.

Expected: The design states that the bytes route resolves the key deterministically from the entity id and stored extension (or otherwise validates the stored key), and that client-supplied metadata cannot overwrite or seed the metadata.image block on upload or update.

Why: proposal.md, Outcome: 'a dedicated REST endpoint returns the original bytes of one image entity with the same visibility checks'; src/services/entity-service.ts updateEntity metadata merge; the design itself fixes the key format as <entityId>/original.<ext> (design.md line 55).

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] Interfaces table names a nonexistent query MCP tool
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:79

Wrong: The MCP surface row says "'search'/'query' gains include_bytes", but there is no query MCP tool; the codebase registers only search (src/transport/mcp.ts:475).

Expected: The row names only the existing search tool, matching IMG-06 ('MCP search/image_search') and criterion C2.

Why: src/transport/mcp.ts registers 'search' but no 'query'; a name that does not exist invites a slice to look for or create the wrong tool.

### 2. [P3] docker/Dockerfile path does not exist
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:93

Wrong: IMG-02's HEIC note says "docker/Dockerfile installs libheif...", but the Dockerfile is at the repository root; docker/ contains only entrypoint/secrets scripts. IMG-09 (line 106) correctly says 'Dockerfile'.

Expected: The HEIC note references the root Dockerfile, consistent with IMG-09.

Why: Repository layout: ./Dockerfile and ./docker/postgram-*.sh; the two sections of the design disagree on the path.

### 3. [P3] Adding image to extraction-service.ts widens the LLM target_type enum with no behaviour
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:22

Wrong: The research facts (line 22) and IMG-01 (line 84) add 'image' to the type enums in extraction-service.ts, whose only type list is TARGET_TYPES — the enum advertised to the LLM for target_type and used by parseTargetType. The design gives no rationale or behaviour for the LLM proposing an image extraction target, and image entities cannot match or auto-create as targets.

Expected: Drop extraction-service.ts from the 'add image' list (auto-create is already excluded via EXTRACTION_AUTO_CREATE_TYPES), or specify that target_type 'image' is parsed and what matching/edge behaviour it gets.

Why: src/services/extraction-service.ts:32 TARGET_TYPES feeds the LLM JSON schema enum; design's own non-goal says image entities skip extraction and never get extraction behaviour.

### 4. [P3] Threshold rule for the image lane inside general search is unstated
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:99

Wrong: The general-search merge specifies RRF scoring, recency, merge order and limit truncation, but never says whether the request threshold (default SEARCH_DEFAULT_THRESHOLD) applies to image-lane similarities before ranking, while searchImages (line 98) does honor a threshold.

Expected: IMG-06 states that the image lane in general search applies the same cosine threshold (sub-threshold images are excluded from the merge) or that it is exempt, so criterion C7's 'threshold and filter behavior' has a defined answer.

Why: Text hybrid applies $15 threshold before scoring (src/services/search-service.ts, scored/eligible CTEs); an unfiltered image lane would flood general search with low-similarity images.

### 5. [P3] No recovery path exists for stale image embeddings after a model switch
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:97

Wrong: IMG-05 says stale-dimension rows are 'invisible until re-embedded' and 'there is no automatic re-embed in this change', but the manual reembed job also skips images: src/services/embeddings/admin.ts re-queues with 'WHERE content IS NOT NULL'. After an operator switches IMAGE_EMBEDDING_MODEL there is no in-system way to re-embed images at all.

Expected: IMG-05 names the recovery path for stale image rows (delete and re-upload, or extend the reembed job to image entities), so the documented warning has an actionable fix.

Why: src/services/embeddings/admin.ts:443; the design's own failure mode (model switch) is described with a warning but no operator action.

## Reviewer notes

## Review report

The design covers the proposal thoroughly: upload validation (size, MIME, magic bytes), a first-class `image` entity type, a separate `image_embeddings` table outside the 1536-dim `chunks` column, an async worker branch that skips chunking/extraction, a storage interface over a mounted dir, general-search merge plus dedicated image search, `include_bytes` opt-in, a bytes endpoint with visibility checks, backup inclusion, and full config/packaging. The feature checks (C1–C9) test behavior, not implementation, and the JSON matches the repo's existing check convention. Most repository facts check out against the code (migration numbering, the inline `entities_type_check`, `RRF_K = 60`, the claim/retry predicates, `checkTypeAccess`, the fail-fast posture).

The main defect is in backup/restore: `validatePgRestoreDataList` in `src/services/admin-backup-service.ts` requires *every* table in `ADMIN_BACKUP_DATA_TABLES` to appear in the dump TOC. Adding `image_embeddings` to that list — which the design requires — makes every pre-change archive fail restore validation, directly contradicting the design's claim that "old archives still validate". Nothing in the design addresses this.

Beyond that: the normalization pipeline is specified only at upload time, but the worker embeds the stored *original* bytes — where normalization runs at embed time (and for image-to-image queries) is undecided, and the proposal makes "same embedding input for every format" an outcome. The queue status tool (`queue-service.ts`) filters on `content IS NOT NULL`, so pending/failed images become invisible in queue counts while failed images still appear in the failures list — the design extends the worker predicate but not this one. The "softDeleteEntity is the single delete path" fact is wrong: REST `POST /api/entities/bulk/archive` also archives via the shared `archiveEntityForDelete`, so bulk-archiving an image leaves its file orphaned. And the design never decides how the bytes endpoint resolves the storage key, while `updateEntity`'s shallow metadata merge (and the upload route's own `metadata?` field) lets a client overwrite `metadata.image.storageKey`.

Minor: a nonexistent `query` MCP tool, a nonexistent `docker/Dockerfile` path, an unexplained widening of the extraction LLM's `target_type` enum, no threshold rule for the image lane inside the general-search merge, and no recovery path for stale image embeddings (the existing reembed job also filters `content IS NOT NULL`).
