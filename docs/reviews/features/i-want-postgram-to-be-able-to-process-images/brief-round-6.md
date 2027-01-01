# Review of the brief of change i-want-postgram-to-be-able-to-process-images, round 6

Writer: litellm/mistral/mistral-large-4
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-08T21:34:17.382Z
Document digest reviewed: f66f265ee03bd868d8c969177a92ac6d3212c03bb1ff0d9b848eac0421d4b5e8
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 0, P3 2, P4 0

A clear, grounded brief for image upload, CLIP embedding and image search with no remaining P0-P2 problems; two of the three round-5 P3 findings are still unfixed: a settled provider-slot decision sits under Open questions and the outcome references a CLIP model 'chosen in the open questions' that no open question chooses.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] A decision made in the brief sits under Open questions, marked 'Settled' (carried over from round 5)
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:67

Wrong: The first item of the Open questions section asks 'Which CLIP model/variant is used and where it runs' and then answers itself with 'Settled: the image-embedding provider is a configurable slot with several connectable backends ... selected by configuration' (lines 67-72), which is a decision made in the brief, not an open question.

Expected: Move the settled provider-slot architecture into 'Decision made in the writer's scope' (lines 48-63) as its own item, and keep under Open questions only what is actually open, for example 'Which CLIP model/variant and backend ship as the default for each image-embedding provider'.

Why: The document's own structure, fixed in round 3 after the round-2 P3 (docs/reviews/features/i-want-postgram-to-be-able-to-process-images/brief-round-2.md): decisions made in the brief live under 'Decision made in the writer's scope' and open questions stay open. With a 'Settled' answer inside Open questions, a design writer cannot tell whether picking a model is theirs to do.

### 2. [P3] Outcome references a CLIP model 'chosen in the open questions' that no open question chooses (carried over from round 5)
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:16

Wrong: The normalization outcome bullet says the input size default is 'settled by research into the CLIP model chosen in the open questions', but the open questions choose no model: the first item is settled as a configurable slot 'selected by configuration' (lines 67-72), so the referenced choice does not exist.

Expected: Reword the bullet to point at a real resolution, for example 'whose default is settled by research into the default CLIP model the design picks for the image-embedding provider', so the reference resolves once the model choice is assigned an owner (see F1).

Why: A cross-reference to a choice that does not exist in the named section; this document's own review history treats dangling references as defects (round 2 P3, the Q5 label). A feature-check writer sent to the open questions to find the chosen model finds none.

## Reviewer notes

I've read the proposal in full, the round-5 report, and verified every codebase claim the brief makes. Here is my assessment.

## What the document says

A brief for end-to-end image support in Postgram: upload via a new MCP tool and REST endpoint, size and MIME validation, normalization to a common embedding input, CLIP embedding through a separate configurable image-embedding provider, a first-class `image` entity, images mixed into general `search` plus a dedicated image-search MCP tool and REST endpoint, and both text and image queries. One settled decision (original bytes as files on a configurable mount point behind a storage interface, PostgreSQL keeps a reference; embedding storage left to the design) and five open questions.

## Fit with the contract

The brief is grounded: `openai / ollama / openai-compatible` are the real text providers (`src/services/embeddings/providers.ts:5`), `search` exists as MCP tool (`src/transport/mcp.ts:474`) and REST endpoint (`src/transport/rest.ts:553`), entities carry `type`/`owner`/`visibility`/`tags` with a `type` search filter (`src/types/entities.ts`, `mcp.ts:528`), scopes `read|write|delete|sync` exist (`src/auth/types.ts:3`), and `src/services/admin-backup-service.ts` is real, so the backup open question is grounded. Problem, outcome, scope and open questions are all in place.

## Earlier findings

- Round 2 (both P2s and the P3): all fixed — the "entity's vector as usual" clause is gone and embedding storage is left to the design (lines 50-56); the retention question is now the backup/restore question (lines 78-79); the heading is "Decision made in the writer's scope" with no Q5 label (line 48).
- Round 3: both fixed — the image-only search names both surfaces (lines 32-34).
- Round 4: no findings.
- Round 5: one of three fixed — the storage rationale now reads "a mount point adds no new storage service or dependency today (the bytes live outside PostgreSQL, whose backup interaction is the open question below)" (lines 60-61), exactly the expected rewording. The other two are still in the document unchanged: the "Settled:" provider-slot decision still sits under Open questions (lines 67-72), and the outcome bullet still references "the CLIP model chosen in the open questions" (line 16), which no open question chooses. I report both again below with the same expectations and classes; both are P3, report-only.

Nothing new rises above P3: the mount-point decision misstates nothing about the codebase, contradicts no outcome, and its backup open question fits it. No P0-P2 problems remain in the brief.
