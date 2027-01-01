# Review of the brief of change i-want-postgram-to-be-able-to-process-images, round 2

Writer: litellm/mistral/mistral-large-4
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-08T20:41:39.717Z
Document digest reviewed: fe4108ee47d69c5c0d8e676c2de5458d6650ba63bc6887e65a101143f37fe38e
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 2, P3 1, P4 0

A clear, bounded brief for image upload, CLIP embedding and image search, with most codebase claims verified. The one settled decision misstates the codebase (entities have no vector; chunk embeddings are fixed 1536-dim text vectors), and one open question contradicts that decision's rule that bytes are deleted with the entity.

## Findings that go back to the writer
Each of these is one obligation.

### 1. [P2] Chosen decision claims a per-entity vector that does not exist
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:46

Wrong: The Q5 decision states the CLIP embedding "goes into the entity's vector as usual". Entities have no vector column; entity embeddings are stored one per chunk in `chunks.embedding vector(1536)` with `content text NOT NULL` and `model_id` referencing `embedding_models` (src/db/migrations/001_initial_schema.sql:37-73). CLIP vectors are typically 512/768-dimensional and an image has no text chunk, so the "as usual" path cannot hold them.

Expected: The decision keeps only the product choice (store the original bytes in PostgreSQL in a dedicated table) and drops the "goes into the entity's vector as usual" clause, leaving where and how image embeddings are stored (for example a separate table or column sized for the image model) to the design.

Why: A settled decision in the brief misstates the codebase; a design writer treating "Chosen" as binding would try to store CLIP vectors in chunks.embedding vector(1536), which cannot work. The codebase itself treats fixed dimensionality as a constraint (src/db/migrations/015_query_embedding_cache.sql:27).

### 2. [P2] Open question contradicts the settled byte-lifetime decision
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:63

Wrong: The open question "Retention rules for stored image bytes beyond the lifetime of the image entity" contradicts the Q5 decision that "deletion of an image entity delete[s] the bytes with it": if the bytes live exactly as long as the entity, retention beyond the entity's lifetime cannot exist.

Expected: Remove this open question or reword it to a question that is actually open under the Q5 decision, for example how stored image bytes interact with the existing backup/restore path (src/services/admin-backup-service.ts).

Why: The brief must not contradict itself between a settled decision and an open question; a small model resolving the open question as written will invent retention behaviour that contradicts the chosen decision.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] "Decisions left to the writer" contains a decision already chosen, labelled Q5
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:41

Wrong: The section heading says the decisions are left to the writer, but the single item is already decided in the brief ("Chosen: yes"), and it is labelled "Q5" although no Q1-Q4 exist anywhere in the document.

Expected: Rename the heading to say the decision was made in this brief (for example "Decision made in the writer's scope") and drop or renumber the "Q5" label so it does not reference questions that do not exist.

Why: Brief structure: with this heading a reader cannot tell whether the decision is settled or open, and the dangling Q5 label suggests content copied from another document.

## Reviewer notes

The brief (`changes/i-want-postgram-to-be-able-to-process-images/proposal.md`) states a real problem (verified: no image handling anywhere in `src`), a bounded outcome, an out-of-scope list, and named open questions. It fits the repo's proposal convention (compare `changes/004-feature-core/proposal.md`), and its codebase claims mostly check out: providers are `openai | ollama | openai-compatible` (`src/services/embeddings/providers.ts:4`), search filters by owner, visibility, tags and type (`src/services/search-service.ts:79-235`), scopes are `read | write | delete | sync` (`src/auth/types.ts:3`), and the `search` MCP tool and `POST /api/search` exist.

Three problems, all around the one settled decision:

1. **The Q5 decision misstates the codebase.** It says "the CLIP embedding goes into the entity's vector as usual." Entities have no vector. Entity embeddings live one per chunk in `chunks.embedding vector(1536)` with `content text NOT NULL` and a `model_id` referencing `embedding_models`, which allows only one active model row (`idx_embedding_models_active`, `src/db/migrations/001_initial_schema.sql:37-73`). CLIP vectors are typically 512/768-dimensional and an image has no text to chunk, so "as usual" is not implementable as written. A design writer treating "Chosen" as binding will try to stuff a CLIP vector into `chunks.embedding` and fail or pad it, corrupting similarity. Migration 015's own comment (`src/db/migrations/015_query_embedding_cache.sql:27`) shows the codebase already knows fixed-dimension columns are a constraint.

2. **An open question contradicts the settled decision.** "Retention rules for stored image bytes beyond the lifetime of the image entity" presupposes bytes can outlive the entity, while the decision says deleting the image entity deletes the bytes with it. A small model resolving that open question will contradict the decision (e.g., invent a post-deletion retention grace period). Either drop it or reword it to something actually open, such as how image bytes interact with the existing backup path (`src/services/admin-backup-service.ts`).

3. **The "Decisions left to the writer" section contradicts itself structurally.** The heading says the decisions are left to the writer, but the one item is already chosen in the brief, and it is labelled "Q5" with no Q1–Q4 anywhere. Minor, but it makes it unclear whether the decision is settled or open, and the dangling label looks like copied content.

The outcome list itself is observable and consistent with the out-of-scope list; adding an `image` type to `entities` (currently `memory…document`, migration 001:39) is not excluded by "no changes to existing entity types and their behaviour".
