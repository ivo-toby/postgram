# Review of the brief of change i-want-postgram-to-be-able-to-process-images, round 7

Writer: litellm/mistral/mistral-large-4
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-08T21:39:47.552Z
Document digest reviewed: c307e61c4a4e6b87cea369a6ac51bcf55394b863fc46120d15f41bf7a2fbaa4b
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: none

The brief scopes image upload, multimodal (CLIP-family) embedding, first-class image entities and image search for Postgram, with two product decisions and five genuinely open questions. All carried-over findings from rounds 2-6 are fixed, the brief's claims about the existing codebase are accurate, and no new defect was found.

## Reviewer notes

All carried-over findings and the brief's claims against the codebase are verified. Report:

## Review: brief of "i-want-postgram-to-be-able-to-process-images" (round 6 revision)

**What the document says.** The brief states the problem (Postgram stores and searches text only; verified — no `image` anywhere in `src/`), an observable outcome (validated upload via a new MCP tool and REST endpoint, normalization before embedding, a separate configurable image-embedding provider, a first-class `image` entity picked up by the existing owner/visibility/tags/type filters, mixed and dedicated image search with both text and image queries), a bounded out-of-scope list, two product decisions (original bytes on a configurable mount point behind a storage interface, with PostgreSQL holding only a reference; a provider-slot architecture whose first iteration uses Google's hosted multimodal embedding service), and five genuinely open questions.

**Carried-over findings — all fixed:**
- Round 2 P2 (per-entity vector claim): now "Where and how the CLIP embedding itself is stored is left to the design." Fixed.
- Round 2 P2 (byte-lifetime pseudo-question): now "How the stored image bytes interact with the existing backup/restore path"; `src/services/admin-backup-service.ts` exists. Fixed.
- Round 2/3 P3 ("Q5" label under "Decisions left to the writer"): heading is now "Decision made in the writer's scope", no Q labels. Fixed.
- Round 3 P3 (unnamed image-search surface): now names "a new image-search MCP tool and a new REST endpoint, mirroring the existing search" — the mirrored surfaces exist (`search` tool at `src/transport/mcp.ts:475`, `/api/search` at `src/transport/rest.ts:553`). Fixed.
- Round 5/6 P3 F1 (settled decision under Open questions): the provider-slot decision moved into the decisions section; the open question matches the prescribed wording. Fixed.
- Round 5/6 P3 F2 (outcome's dangling CLIP reference): the bullet now matches the prescribed rewording. Fixed.
- Round 5 P3 F3 (storage rationale): matches the prescribed rewording. Fixed.

**Fresh checks.** Claims about the existing system are accurate: text embedding providers are exactly `openai / ollama / openai-compatible` (`src/config.ts:211`), the `write` scope exists (`src/auth/types.ts:3`), and the existing search filters (owner, visibility, tags, type) exist in `SearchInput` (`src/services/search-service.ts:74-85`). The open questions are all genuinely open; the internal cross-references ("the open question below", "the first-iteration choice settled above") resolve. The remaining wobbles (e.g. "(CLIP)" as the family name for a model that iteration 1 sources from Google, which serves a CLIP-family multimodal embedding) are taste-level and don't create a wrong obligation.

No findings.
