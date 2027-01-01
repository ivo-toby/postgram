# Review of the brief of change i-want-postgram-to-be-able-to-process-images, round 5

Writer: litellm/mistral/mistral-large-4
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-08T21:32:00.856Z
Document digest reviewed: c53f6399491086c2c94b6d5205eab15e6df4f2524e19892af8328858251b7eb1
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 0, P3 3, P4 0

A clear, bounded brief for image upload, CLIP embedding and image search whose earlier findings are all fixed and whose revised file-storage decision is coherent; what remains is minor: the CLIP-model open question is marked 'Settled' and cross-referenced as already chosen, and the new storage rationale overstates what the change introduces.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] A decision made in the brief sits under Open questions, marked 'Settled'
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:67

Wrong: The first item of the Open questions section asks 'Which CLIP model/variant is used and where it runs' and then answers itself with 'Settled: the image-embedding provider is a configurable slot with several connectable backends ... selected by configuration' (lines 66-71), which is a decision made in the brief, not an open question.

Expected: Move the settled provider-slot architecture into 'Decision made in the writer's scope' (lines 48-62) as its own item, and keep under Open questions only what is actually open, for example 'Which CLIP model/variant and backend ship as the default for each image-embedding provider'.

Why: The document's own structure, fixed in round 3 after the round-2 P3 (docs/reviews/features/i-want-postgram-to-be-able-to-process-images/brief-round-2.md): decisions made in the brief live under 'Decision made in the writer's scope' and open questions stay open. With a 'Settled' answer inside Open questions, a design writer cannot tell whether picking a model is theirs to do.

### 2. [P3] Outcome references a CLIP model 'chosen in the open questions' that no open question chooses
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:16

Wrong: The normalization outcome bullet says the input size default is 'settled by research into the CLIP model chosen in the open questions', but the open questions choose no model: the first item is settled as a configurable slot 'selected by configuration' (lines 66-71), so the referenced choice does not exist.

Expected: Reword the bullet to point at a real resolution, for example 'whose default is settled by research into the default CLIP model the design picks for the image-embedding provider', so the reference resolves once the model choice is assigned an owner (see F1).

Why: A cross-reference to a choice that does not exist in the named section; this document's own review history treats dangling references as defects (round 2 P3, the Q5 label). A feature-check writer sent to the open questions to find the chosen model finds none.

### 3. [P3] Storage rationale claims the mount point 'introduces no new storage system today'
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:60

Wrong: The Why of the settled decision says 'a mount point introduces no new storage system today', but Postgram's only durable store today is PostgreSQL; after this decision durable data lives in two places, which is exactly why the backup/restore open question exists (lines 77-78). The claim is only true in the narrower sense of 'no new storage service or dependency'.

Expected: Reword the clause to what is true, for example 'a mount point adds no new storage service or dependency today; the bytes live outside PostgreSQL, whose backup interaction is the open question below'.

Why: A settled decision's rationale is what the operator approves it on; it must not state something the document itself contradicts in its own open questions.

## Reviewer notes

I read the proposal in full, the round 2–4 review reports, and verified the document's claims against the source (`src/services/embeddings/providers.ts:5`, `src/transport/mcp.ts:475`, `src/transport/rest.ts:553`, `src/auth/types.ts:3`, `src/types/entities.ts`, `src/services/admin-backup-service.ts`).

**What the document says.** A brief for end-to-end image support: upload via a new MCP tool and REST endpoint, validation (size, declared MIME), normalization to a common embedding input, CLIP embedding through a separate configurable provider, a first-class `image` entity, images in general search plus a dedicated image-search MCP tool and REST endpoint, text and image queries. One settled decision (original bytes on a configurable mount point behind a storage interface, PostgreSQL keeps a reference; embedding storage left to the design) and five open questions.

**Note on the round-4 report.** The clean round-4 review (digest `386a3dc…`) reviewed a different text: it describes the settled decision as "bytes in a dedicated PostgreSQL table". The current document changed that decision to files on a mount point. I therefore judged the new decision fresh: it misstates nothing about the codebase, contradicts no outcome, and the backup/restore open question fits it even better than before. No P0–P2 problem there.

**Earlier findings.** All fixed: the "entity's vector as usual" claim is gone and embedding storage is left to the design (lines 51–57); the retention question is replaced by the backup/restore question (lines 77–78); the heading is "Decision made in the writer's scope" with no Q5 label (line 48); the image-only search names both surfaces (lines 33–35).

**What remains** is three minor problems, all around who chooses the CLIP model, plus one loose rationale claim. The first open question answers itself with "Settled:" — a decision made in the brief sitting under Open questions, the mirror image of the round-2/3 heading problem. The outcome bullet ties the default input size to "the CLIP model chosen in the open questions", but no model is chosen there; the open question settles only that the model is configuration. And the Why claims a mount point "introduces no new storage system today", which the backup/restore open question itself contradicts (bytes now live outside the only durable store Postgram has today). All are P3: report-only, nothing goes back to the writer.
