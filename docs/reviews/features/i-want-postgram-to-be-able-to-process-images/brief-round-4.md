# Review of the brief of change i-want-postgram-to-be-able-to-process-images, round 4

Writer: litellm/mistral/mistral-large-4
Reviewer: litellm/ollama-cloud/glm-5.3
Reviewed at: 2026-12-08T20:44:29.633Z
Document digest reviewed: 386a3dc8da6d994d7c52462d6a389a90f99f809dea05b7798fbb87b9a26e8758
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: none

A clear, bounded brief for image upload, CLIP embedding and image search; all earlier findings (both round-2 P2s and both round-3 P3s) are fixed, and every codebase claim verifies against the source.

## Reviewer notes

I read the brief in full, both earlier review reports, and verified the document's codebase claims against the actual source.

**What the document says.** The brief states a problem (Postgram stores and searches only text; images cannot be uploaded or found by meaning), an observable outcome (upload via a new MCP tool and REST endpoint, CLIP embedding through a separate configurable provider, a first-class `image` entity, images in general search plus a dedicated image-only search with named surfaces, text and image queries), a bounded out-of-scope list, one settled product decision (keep original bytes in a dedicated PostgreSQL table; CLIP-embedding storage left to the design), and five open questions.

**Earlier findings, all fixed:**
- Round 2 P2 (per-entity vector): fixed — the "goes into the entity's vector as usual" clause is gone; the decision now explicitly leaves embedding storage to the design (line 47-48).
- Round 2 P2 (retention question contradicting byte-lifetime): fixed — replaced by "How the stored image bytes interact with the existing backup/restore path" (line 65-66), and `src/services/admin-backup-service.ts` exists.
- Round 2/3 P3 (heading "Decisions left to the writer" + dangling Q5): fixed — heading is now "Decision made in the writer's scope" (line 42), no Q5 label remains.
- Round 3 P3 (image-only search has no named surface): fixed — now "exposed as a new image-search MCP tool and a new REST endpoint, mirroring the existing search" (lines 27-29).

**Fresh check.** Problem verified (`grep image src` finds nothing). Codebase claims verify: embedding providers `openai | ollama | openai-compatible` (src/config.ts:211), `search` MCP tool (src/transport/mcp.ts:475), `POST /api/search` (src/transport/rest.ts:553), owner/visibility/tags/type search filters (src/services/search-service.ts:81-84), scopes `read | write | delete | sync` (src/auth/types.ts:3), entity types in migration 001:39. The settled decision is now purely a product choice with no codebase misstatement, no open question contradicts it, and every user-facing capability names its MCP/REST surface. I found nothing to report, nits included.
