# Review of the brief of change i-want-postgram-to-be-able-to-process-images, round 3

Writer: litellm/mistral/mistral-large-4
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-08T20:42:54.876Z
Document digest reviewed: ebc34706e3a65241454b423379d7cea7c5eb8be21cc56701b3f2706836782760
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: P0 0, P1 0, P2 0, P3 2, P4 0

A clear, bounded brief whose two round-2 P2 findings are fixed and whose codebase claims verify; what remains is a carried-over structural nit (a chosen decision under a 'left to the writer' heading with a dangling Q5 label) and one new minor gap: the dedicated image-only search has no named surface.

## Reported, not required
These are reported for the operator, who can send one to the writer or leave it.

### 1. [P3] "Decisions left to the writer" still contains a decision already chosen, labelled Q5 (carried over from round 2)
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:41

Wrong: The section heading says decisions are left to the writer, but its single item is already decided in the brief ("Chosen: yes") and is labelled "Q5" although no Q1–Q4 exist in the document.

Expected: Rename the heading to say the decision was made in this brief (for example "Decision made in the writer's scope") and drop or renumber the "Q5" label so it does not reference questions that do not exist.

Why: Carried over from round 2 (docs/reviews/features/i-want-postgram-to-be-able-to-process-images/brief-round-2.md, reported P3): with this heading a reader cannot tell whether the decision is settled or open, and the dangling label suggests copied content.

### 2. [P3] Dedicated image-only search has no named surface
Where: changes/i-want-postgram-to-be-able-to-process-images/proposal.md:26

Wrong: The outcome names surfaces for upload ("a new MCP tool and a new REST endpoint") and for general search ("(MCP tool and REST)"), but the "dedicated image-only search" names none, and the open questions do not list it either; a design writer must guess whether it is a new MCP tool, a REST endpoint, both, or a type filter on the existing search.

Expected: Name the surface(s) of the dedicated image-only search in the outcome bullet (for example "a new image-search MCP tool and REST endpoint, mirroring the existing search"), or move the question of its surface into the Open questions section.

Why: The brief's own convention in the same outcome list is to name the MCP/REST surface for every user-facing capability, so the feature-checks writer knows what to test; an unnamed surface is a gap a small model resolves by guessing.

## Reviewer notes

## Review: brief of "i-want-postgram-to-be-able-to-process-images", round 3 (re-check)

**What the document says.** The brief states a real, verified problem (no image handling anywhere in `src`), an observable outcome (upload via a new MCP tool and REST endpoint, CLIP embedding through a separate configurable provider, a first-class `image` entity, images in general `search` plus a dedicated image-only search, text and image queries), a bounded out-of-scope list, one settled decision (keep original bytes in a dedicated PostgreSQL table) and five open questions.

**Contract check.** Codebase claims all check out: providers are `openai | ollama | openai-compatible` (`src/config.ts:211`), the `search` MCP tool exists (`src/transport/mcp.ts:475`), `POST /api/search` exists (`src/transport/rest.ts:553`), scopes include `write` (`src/auth/types.ts:3`), entities carry owner/visibility/tags (`src/types/entities.ts`), and the backup path the open question refers to exists (`src/services/admin-backup-service.ts`).

**Earlier findings.**
- P2 "per-entity vector that does not exist": **fixed.** The "goes into the entity's vector as usual" clause is gone; storage of the CLIP embedding is left to the design.
- P2 "open question contradicts the byte-lifetime decision": **fixed.** The retention question is replaced by the backup/restore question, exactly as suggested.
- P3 "heading says left to the writer, item is chosen and labelled Q5": **still there** (line 41/43). Reported again, same expectation.

**New findings.** One new P3: the outcome names the surfaces for upload ("a new MCP tool and a new REST endpoint") and for general search ("(MCP tool and REST)"), but not for the dedicated image-only search — and that surface is not in the open questions either. A design writer must guess whether it is a new MCP tool, a REST endpoint, both, or a type filter on the existing search.

Both findings are P3, so nothing goes back to the writer; they are reported to the operator only.
