# Review of the design of change i-want-postgram-to-be-able-to-process-images, round 13

Writer: litellm/mistral/deepseek-v4.1-flash-1017
Reviewer: litellm/mistral/glm-5.3
Reviewed at: 2026-12-09T20:23:09.073Z
Document digest reviewed: 0e600e0263bcc9e13f2c6e5c907b456c9a610c0261196a7c86c93435d4ddd0ce
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 0, P3 1, P4 0

The design satisfies the proposal and fixes every finding from rounds 5-12; all repository claims I checked are accurate. One small gap remains: the IMAGE_INPUT_SIZE default is neither research-settled nor listed as verification debt, contrary to the proposal's outcome.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] IMAGE_INPUT_SIZE default is not settled by research and not in the verification debt
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:101

Wrong: IMG-05 introduces IMAGE_INPUT_SIZE with default 1024 and no stated basis, and open decision 1's verification list (model id, dimensions, API shape, max image bytes/pixels, taskType) does not include the normalization input size.

Expected: Open decision 1 gains the normalization input size: the IMAGE_INPUT_SIZE default is confirmed or adjusted against the confirmed model's documented image-input handling before the adapter slice, mirroring how IMAGE_EMBEDDING_MODEL and IMAGE_EMBEDDING_DIMENSIONS are handled.

Why: The proposal's outcome states the image is "resized to a configurable input size whose default is settled by research into the ... model the design picks for the image-embedding provider" (changes/i-want-postgram-to-be-able-to-process-images/proposal.md, Outcome bullet 1).

## Reviewer notes

## Review report

The design covers the full proposal outcome: upload via new REST/MCP surfaces with pre-storage validation, async embedding through a separate configurable provider, image entities as a first-class type, a separate `image_embeddings` table, general+dedicated search with text and image queries, a bytes route, backup/restore integration, and full config packaging. Feature-checks.json matches the ten criteria and the four named test files, consistent with the repo's existing feature-check conventions.

I checked every earlier-round finding against the current text. All of them are fixed, and the fixes are internally consistent: normalization now lives only inside the provider adapter (IMG-05 and IMG-06 agree, with a unit test for format-invariance); the HEIC verification vehicle is a named test inside `image-api.feature.test.ts`; the restore cap is a configurable `IMAGE_RESTORE_MAX_BYTES` with a defined VALIDATION failure; the stored-key deviation from the proposal is now explicitly flagged for operator approval; duplicate re-upload and skip-unchanged backup are stated as deferred; the extraction-scoped type lists are explicitly excluded; IMG-02 has the storage-write step; the threshold predicate is in the SQL and in the general-search merge rule; the restore completeness check is split required/optional; queue counts, reembed selection, and both delete paths hang off the right shared code (`archiveEntityForDelete`, `buildReembedSelection` — all verified to exist and behave as the design describes); `updateEntity` image semantics are specified (the current `hasContent(...) ? ... : null` rule at entity-service.ts:373 would indeed null a pending image's status, so the guard is real and tested by C10).

Repository claims check out: migration numbering (019 is next), the inline type CHECK constraint name, `RRF_K = 60` / 30-day recency factor / 0.35 default threshold, `ADMIN_BACKUP_DATA_TABLES` and `validatePgRestoreDataList`, queue-service predicates, and the pgvector HNSW 2000-dimension limit vs. a legal `vector(3072)` column.

One small gap remains: the proposal's outcome says the configurable input size has "a default settled by research into the ... model the design picks". The design picks 1024 silently — it is neither justified against `gemini-embedding-2` nor listed in the open-decision verification items (open decision 1 covers the model id, dimensions, API shape, payload limits and taskType, but not the normalization input size). Since the whole Gemini surface is already flagged unverified, the fix is one clause: add `IMAGE_INPUT_SIZE`'s default to the open-decision-1 verification list.
