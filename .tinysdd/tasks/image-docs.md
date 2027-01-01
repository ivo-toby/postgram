# Slice brief: image-docs

Status: draft

## Outcome and boundaries

Ship the new configuration and document the feature. Packaging and prose only: no source file, no test other than the one slice test.

### 1. `docker-compose.yml` (changed)

In the `mcp-server` service's `environment` block, after the extraction values and before `volumes`, add a commented group:

```yaml
      # Image memories
      IMAGE_STORAGE_DIR: /var/lib/postgram/images
      IMAGE_MAX_BYTES: ${IMAGE_MAX_BYTES:-4194304}
      IMAGE_INPUT_SIZE: ${IMAGE_INPUT_SIZE:-1024}
      IMAGE_RESTORE_MAX_BYTES: ${IMAGE_RESTORE_MAX_BYTES:-2147483648}
      IMAGE_EMBEDDING_PROVIDER: ${IMAGE_EMBEDDING_PROVIDER:-google}
      IMAGE_EMBEDDING_MODEL: ${IMAGE_EMBEDDING_MODEL:-gemini-embedding-2}
      IMAGE_EMBEDDING_DIMENSIONS: ${IMAGE_EMBEDDING_DIMENSIONS:-3072}
      IMAGE_EMBEDDING_BASE_URL: ${IMAGE_EMBEDDING_BASE_URL:-https://generativelanguage.googleapis.com/v1beta}
      IMAGE_EMBEDDING_API_KEY: ${IMAGE_EMBEDDING_API_KEY:-}
      IMAGE_EMBEDDING_TIMEOUT_MS: ${IMAGE_EMBEDDING_TIMEOUT_MS:-30000}
```

Add `- postgram_images:/var/lib/postgram/images` to the same service's `volumes` (next to the existing secrets mount) and `postgram_images:` to the top-level `volumes` block next to `pgdata` and `postgram_secrets`.

### 2. `Dockerfile` (changed)

In the runtime stage, before `USER node`, create the directory and pin the default:

```dockerfile
RUN mkdir -p /var/lib/postgram/images \
 && chown -R node:node /var/lib/postgram/images
ENV IMAGE_STORAGE_DIR=/var/lib/postgram/images
```

Change nothing else. Do not add apk packages here: whether HEIC decodes on this image is a separate, unverified question, and JPEG/PNG must work regardless.

### 3. `.env.example` (changed)

Add a commented `# Image memories` block after the Embeddings block that lists every key from `src/config.ts` with its default, states that `IMAGE_EMBEDDING_API_KEY` is required at startup while `IMAGE_EMBEDDING_PROVIDER=google` (so an existing installation must add it when upgrading), states that `IMAGE_STORAGE_DIR` inside Docker is `/var/lib/postgram/images` and that its content is part of the database backup story, and states that `IMAGE_EMBEDDING_MODEL` and `IMAGE_EMBEDDING_DIMENSIONS` are provisional and that changing the dimension needs a new migration.

### 4. `README.md` (changed)

- A new `### Images` environment table after the `### Embeddings` table, with one row per `IMAGE_*` key: variable, required, default, description. Say in the row or the paragraph below that the model and dimension are provisional.
- `## REST API Overview`: add the three routes in a new `### Images` subsection — `POST /api/images` (base64 body, write scope), `POST /api/images/search` (text or image query, read scope, `include_bytes` default false), `GET /api/images/:id/bytes` (original bytes, read scope).
- `## MCP Overview`: add `store_image` and `image_search` to the `Exposed tools` list and one sentence that `search` accepts `include_bytes`.
- `### Backup`: one paragraph that the image directory is part of a backup, that a restore writes it into the configured `IMAGE_STORAGE_DIR` and fails rather than overwriting existing files, and that a backup whose image tree exceeds `IMAGE_RESTORE_MAX_BYTES` (default 2 GiB) is refused until the operator raises the cap.
- A short paragraph near the maintenance documentation: re-embedding images after a model or dimension change uses the existing `reembed` maintenance job with a `type: image` scope; a dimension change additionally needs a new migration.
- An API-key note: existing keys created with an explicit `allowedTypes` list do not see images until `image` is added to that key.

Keep the tone and formatting of the surrounding README. Do not name personal hosts or paths.

### 5. `tests/unit/image-packaging.test.ts` (new)

Assert consistency, not prose quality:

- read `src/config.ts`, extract every `IMAGE_*` key name it declares, and require each one to appear in `.env.example`, in the README environment section and in the `mcp-server` `environment` block of `docker-compose.yml`;
- require `docker-compose.yml` to declare a `postgram_images` volume, mount it at `/var/lib/postgram/images` on `mcp-server`, and set `IMAGE_STORAGE_DIR` there;
- require `Dockerfile` to create `/var/lib/postgram/images` and set `IMAGE_STORAGE_DIR` to it;
- require `README.md` to mention `/api/images`, `/api/images/search`, `/api/images/:id/bytes`, `store_image`, `image_search` and `IMAGE_RESTORE_MAX_BYTES`.

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `tests/unit/distributable-content.test.ts`, `tests/unit/docker-first-run.test.ts`, `bin/pgm-admin`, any file under `src/`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- A compose deployment keeps uploaded pictures on their own persistent volume, so they survive a container rebuild.
- Every new picture setting is documented with its default and shown in the example configuration.
- The docs explain the three new picture addresses, the two new agent tools, that pictures are included in backups, and what happens when a backup's pictures exceed the restore cap.
- The docs also warn that an existing install must add the picture model's API key when it upgrades, and that a key created with an explicit type list must be told about pictures before it sees them.

Done when:
- A `docker compose config` render shows the new volume and every new value.
- Every image setting in the code appears in both the example file and the docs.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `docker-compose.yml`, `Dockerfile`, `.env.example`, `README.md`.

Settled by this change and not open here: the key names and defaults (they come from `src/config.ts`), the volume name `postgram_images`, the container path `/var/lib/postgram/images`, and `sharp` being the only new runtime library. `sharp` itself is installed outside the slices because a dependency change is not eligible for the worker runtime; document it, do not edit `package.json`.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| `docker-compose.yml` | every `IMAGE_*` key present in the `mcp-server` environment, `postgram_images` declared and mounted at `/var/lib/postgram/images` | img-09 | image-docs-check |
| `Dockerfile` | `/var/lib/postgram/images` created and owned by `node`, `IMAGE_STORAGE_DIR` set to it, no new apk package | img-09 | image-docs-check |
| `.env.example` and the README table | every key that `src/config.ts` declares is listed with its default; the provisional model note and the upgrade note are present | img-09 | image-docs-check |
| README REST and MCP sections | the three endpoints and the two tools are named, `include_bytes` is documented, the backup and re-embed paragraphs exist | img-09 | image-docs-check |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop if documenting a value would require changing `src/config.ts` (report the mismatch instead).
- Stop if the work would need a change to a protected file, a file of another slice, or a deletion.
- Report every file you created or changed.

## Slice test review contract

The JSON block must exactly match slice.json.testReview.

```json
{
  "schemaVersion": 1,
  "workflow": "slice-tests",
  "criteria": [
    {
      "id": "image-packaging-tests",
      "requirementIds": [
        "img-09"
      ],
      "question": "Does the test prove that every IMAGE_* key that src/config.ts declares appears in .env.example, in the README environment table and in the compose service environment, that the compose file declares and mounts a persistent image volume at the Dockerfile's image directory, and that the README names the three new endpoints and the two new tools plus the restore cap?",
      "interfaces": [
        "docker-compose.yml",
        "Dockerfile",
        ".env.example",
        "README.md"
      ],
      "testPaths": [
        "tests/unit/image-packaging.test.ts"
      ]
    }
  ]
}
```

## Approved slice requirements

The JSON array must exactly match the requirement records referenced by slice.json.testReview.

```json
[
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-09",
    "text": "docker-compose.yml declares a postgram_images volume mounted at /var/lib/postgram/images and passes every new IMAGE_* value through, the Dockerfile creates that directory owned by node and sets IMAGE_STORAGE_DIR, .env.example and the README environment tables list every new value with its default, the README REST and MCP sections list the new endpoints and tools plus the image re-embed and backup notes, and sharp is the only new runtime dependency."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
