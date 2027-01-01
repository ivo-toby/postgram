# Review of the design of change i-want-postgram-to-be-able-to-process-images, round 12

Writer: litellm/mistral/deepseek-v4.1-flash-1017
Reviewer: litellm/mistral/glm-5.3
Reviewed at: 2026-12-09T20:20:48.471Z
Document digest reviewed: 8ff8dde4b01c5f558746b37d7e1585a5f8597f23f2d94309d316a9cba79f13eb
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 1, P3 3, P4 0

The design satisfies the proposal and all earlier findings are fixed, but it contradicts itself on where normalizeImageForEmbedding is invoked (provider adapter vs searchImages), and leaves three minor gaps: the HEIC check vehicle, the 2 GiB restore cap's failure behaviour, and an unacknowledged deviation from the proposal's stored-key decision.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] Normalization is assigned to two call sites
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:110

Wrong: IMG-05 (line 102) says normalizeImageForEmbedding is "called by the provider adapter on every image it embeds" and is "defined exactly once", but IMG-06 (line 110) says searchImages "then normalizes with the shared normalizeImageForEmbedding helper before calling embedImage(bytes, contentType)". A slice implementing both sections normalizes a query image twice; implementing either one alone contradicts the other, and a fake-provider feature test sees different inputs depending on the reading.

Expected: One call site is chosen and both sections agree. If the provider adapter is the seam (per IMG-05), IMG-06's sentence is rewritten to say searchImages only resolves the contentType and passes the original bytes to embedImage, with the adapter normalizing and sharp decode failures inside embedImage mapped to VALIDATION by searchImages. If the callers are the seam, IMG-05's "called by the provider adapter on every image it embeds" is corrected to name the worker and searchImages as the callers.

Why: Design must decide interfaces and failure behaviour without internal contradiction; "defined exactly once" (IMG-05) is contradicted by IMG-06.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] HEIC verification vehicle is an unresolved either/or
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:98

Wrong: IMG-02 says the repo adds "an tests/integration/image-heic.feature.test.ts-style assertion OR a tiny scripts/ smoke check", leaving the artifact to the implementer, and neither a new test file nor a script is part of the image-feature check in feature-checks.json.

Expected: The design names the concrete artifact (e.g. a HEIC decode assertion inside tests/contract/image-api.feature.test.ts, or a named script under scripts/) and states whether it runs inside the image-feature check or is run manually at implementation time.

Why: A design should not hand an either/or artifact choice to a slice; the feature-check list in feature-checks.json must stay consistent with the chosen artifact.

### 2. [P3] 2 GiB restore cap failure behaviour and consequence unstated
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:118

Wrong: IMG-08 says prepareAdminBackupRestore "enforces a total extracted-size cap of 2 GiB to bound decompression" without saying what happens when an archive exceeds it (error vs truncation), and the operational consequence — a backup whose images/ tree exceeds 2 GiB cannot be restored — is documented nowhere (README obligations list, no config knob).

Expected: IMG-08 states that exceeding the cap fails the restore with a VALIDATION-style error naming the cap, and the limit is either made configurable or documented in the README backup section alongside the restore behaviour.

Why: Failure behaviour must be decided in the design; a small model could otherwise implement silent partial extraction, and the undocumented limit blocks restoring legitimate backups created by this same feature.

### 3. [P3] Unacknowledged deviation from the proposal's stored-key decision
Where: changes/i-want-postgram-to-be-able-to-process-images/design.md:59

Wrong: The proposal's decision says PostgreSQL keeps "a reference next to the new image entity: the storage key/path plus content type, size and sha256 content hash", but the design states "No storage key is persisted" with deterministic key derivation, without noting that this overrides a decision made in the brief.

Expected: The data model (or IMG-03) explicitly notes that this refines the proposal's chosen decision — the key/path column is replaced by deterministic derivation from entity id and stored contentType, for tamper-resistance — so the operator approves the deviation consciously, or the design aligns with the proposal.

Why: The approved proposal is the design's contract; a deliberate contradiction of its Decision section must be surfaced, not silent.

## Reviewer notes

## Review

The design covers the full proposal outcome: upload with pre-store validation (magic bytes, size, sharp decode), async embedding through a separate image provider slot with a single normalization helper, first-class `image` entities, a separate `image_embeddings` table, dual-lane search with a defined RRF score and threshold rule, byte serving with deterministic keys, backup/restore with an optional-table split for old archives, and full config/packaging obligations. I verified the repository facts against the tree: migration numbering (two `018_*` files, so `019` is correct), the inline `entities_type_check` constraint, `archiveEntityForDelete` used by both delete paths, `buildReembedSelection`'s `content IS NOT NULL` predicate, `getQueueStatus`'s `WHERE content IS NOT NULL` and the content-less failure-list subquery, `RRF_K = 60` and the 30-day recency half-life, `validatePgRestoreDataList`'s required-table check, and `pgm-admin embeddings migrate`. All earlier findings from rounds 5 through 11 are fixed: the query-image content type is resolved by parameter plus magic-byte sniffing for both transports, the threshold predicate is in the SQL and the merge rule is stated, duplicates and skip-unchanged are explicitly deferred, the storage write step exists, extraction-scoped lists are excluded, and the Dockerfile reference is the root one.

The one defect I would block on: the design assigns `normalizeImageForEmbedding` to two different call sites. IMG-05 (line 102) says it "is called by the provider adapter on every image it embeds" and is "defined exactly once"; IMG-06 (line 110) says `searchImages` "then normalizes with the shared `normalizeImageForEmbedding` helper before calling `embedImage(bytes, contentType)`". A slice following both normalizes query images twice, and a fake-provider feature test gets different inputs depending on which section the implementer trusts. One seam must be picked.

The three smaller items: the HEIC verification vehicle is an unresolved either/or that no feature check runs; the 2 GiB restore cap's failure behaviour (and its operational consequence for large image sets) is unstated; and the design silently drops the proposal's decision that PostgreSQL keeps "the storage key/path", replacing it with deterministic key derivation — a reasonable refinement, but it should be flagged as a deviation so the operator approves it knowingly.
