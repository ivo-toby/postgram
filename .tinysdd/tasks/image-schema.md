# Slice brief: image-schema

Status: draft

## Outcome and boundaries

Add the storage schema, the `image` entity type and the new configuration values. No runtime behaviour yet: no upload, no embedding, no route. The slice is done when the schema is applied by the normal migration runner and the configuration loads.

1. New file `src/db/migrations/019_image_entities.sql` with exactly this shape (keep the comments):

```sql
-- 019_image_entities.sql
-- Image memories: 'image' becomes an entity type and image vectors get their
-- own table, because chunks.embedding is fixed at vector(1536).

ALTER TABLE entities DROP CONSTRAINT entities_type_check;
ALTER TABLE entities ADD CONSTRAINT entities_type_check
  CHECK (type IN ('memory','person','project','task','interaction','document','image'));

CREATE TABLE image_embeddings (
  entity_id uuid PRIMARY KEY REFERENCES entities(id) ON DELETE CASCADE,
  embedding vector(3072) NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  dimensions integer NOT NULL,
  embedded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_entities_image_sha256
  ON entities ((metadata #>> '{image,sha256}'))
  WHERE type = 'image';
```

   `vector(3072)` is the pinned dimension. It must equal the default of `IMAGE_EMBEDDING_DIMENSIONS` below; change neither value without changing the other. Do not add an HNSW index on `image_embeddings.embedding`.

2. `src/types/entities.ts`: append `| 'image'` to `EntityType`. Nothing else in that file changes.

3. `src/config.ts`: add these keys to `configSchema`, reusing the file's `emptyToUndefined` / `optionalString` helpers so a blank value behaves like unset:

| Key | Type and default |
| --- | --- |
| `IMAGE_STORAGE_DIR` | nonempty string, default `./data/images` |
| `IMAGE_MAX_BYTES` | coerced positive integer, default `4194304` |
| `IMAGE_INPUT_SIZE` | coerced positive integer, default `1024` |
| `IMAGE_RESTORE_MAX_BYTES` | coerced positive integer, default `2147483648` |
| `IMAGE_EMBEDDING_PROVIDER` | enum `['google']`, default `google` |
| `IMAGE_EMBEDDING_MODEL` | nonempty string, default `gemini-embedding-2` |
| `IMAGE_EMBEDDING_DIMENSIONS` | coerced positive integer, default `3072` |
| `IMAGE_EMBEDDING_BASE_URL` | nonempty string, default `https://generativelanguage.googleapis.com/v1beta` |
| `IMAGE_EMBEDDING_API_KEY` | optional string (like `OPENAI_API_KEY`) |
| `IMAGE_EMBEDDING_TIMEOUT_MS` | coerced positive integer, default `30000` |

   Do not add a `superRefine` requirement for `IMAGE_EMBEDDING_API_KEY`; that key is enforced at startup by a later slice, exactly as `OPENAI_API_KEY` is. `loadConfig` called with only `DATABASE_URL` must still succeed.

4. Write the slice test `tests/integration/image-schema.test.ts`. It imports `createTestDatabase` and `resetTestDatabase` from `../helpers/postgres.js` and `runMigrations` from `../../src/db/migrate.js`, and asserts, against the real migrated database:
   - an `INSERT INTO entities (type, metadata) VALUES ('image', '{}')` succeeds and an unknown type such as `'video'` is rejected;
   - `format_type(atttypid, atttypmod)` for `image_embeddings.embedding` is `vector(3072)`;
   - inserting an `image_embeddings` row for that entity succeeds and `DELETE FROM entities WHERE id = ...` removes it (cascade);
   - an insert omitting `dimensions` is rejected;
   - an index named `idx_entities_image_sha256` exists on `entities`;
   - running `runMigrations(pool)` a second time resolves without error and `schema_migrations` holds exactly one `019_image_entities.sql` row;
   - `loadConfig({ DATABASE_URL })` returns every `IMAGE_*` default from the table above, and one non-default value per key is honoured (including a blank string falling back to the default).

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `src/db/migrate.ts`, `src/db/migrations/001_initial_schema.sql`, `src/auth/key-service.ts`, `tests/helpers/postgres.ts`, `tests/unit/config.test.ts`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- Postgres learns a new "image" kind of memory, and gets a separate place to keep the picture-side vectors so the existing text vectors stay untouched.
- Every new image setting (where files are kept, how large an upload may be, which model embeds pictures) becomes a documented configuration value with a sensible default.

Done when:
- A fresh database accepts image records and rejects unknown kinds, and re-running the setup changes nothing.
- The new settings load with their defaults, and the same setup still starts with the old settings only.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `src/db/migrate.ts`, `src/types/entities.ts`, `src/config.ts`, `src/auth/key-service.ts`.

Facts already settled by this change, not open here: the accepted formats (JPEG, PNG, HEIC), the 4 MB upload cap, the storage layout, and the Google-hosted model `gemini-embedding-2` at 3072 dimensions. The model id and dimension are unverified against Google's documentation; they live in configuration and are revisited in the slice that talks to the API, so this slice only pins today's default.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| Run all migrations on an empty database | 019 applies once; `entities` accepts `type='image'`; an unknown type is still rejected | img-01 | image-schema-check |
| `image_embeddings` column types and keys | `embedding` is `vector(3072)`, `dimensions` is NOT NULL, `entity_id` is the primary key cascading from `entities` | img-01 | image-schema-check |
| Second `runMigrations` call | no error, no duplicate `schema_migrations` row | img-01 | image-schema-check |
| `loadConfig` with only `DATABASE_URL`; then with one override per key; then with a blank value | documented defaults; overrides honoured as integers/strings; blank falls back to the default | img-05 | image-schema-check |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop if the migrations directory already contains a `019_*` file, or if `entities_type_check` does not exist under that name.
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
      "id": "image-schema-tests",
      "requirementIds": [
        "img-01",
        "img-05"
      ],
      "question": "Does the test prove against a real database that migration 019 widens the entities type CHECK to 'image' while still rejecting an unknown type, creates image_embeddings with vector(3072), a NOT NULL dimensions column and cascade from entities, creates the partial sha256 index, and applies idempotently; and does it pin every IMAGE_* config default and one override each?",
      "interfaces": [
        "src/db/migrate.ts",
        "src/types/entities.ts",
        "src/config.ts",
        "src/auth/key-service.ts"
      ],
      "testPaths": [
        "tests/integration/image-schema.test.ts"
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
    "id": "img-01",
    "text": "Migration 019_image_entities.sql restates the entities type CHECK to include 'image', creates image_embeddings (entity_id uuid PRIMARY KEY REFERENCES entities(id) ON DELETE CASCADE, embedding vector(3072) NOT NULL, provider text NOT NULL, model text NOT NULL, dimensions integer NOT NULL, embedded_at timestamptz NOT NULL DEFAULT now()) and a partial index on (entities.metadata #>> '{image,sha256}') for image rows; EntityType gains 'image' and every auth- or transport-facing entity-type enum accepts it, while the extraction-scoped type lists (TARGET_TYPES, EXTRACTION_AUTO_CREATE_TYPES, EXTRACTION_AUTO_CREATE_MIN_CONFIDENCE_BY_TYPE) stay unchanged."
  },
  {
    "spec": "specs/image-memories.md",
    "baseSha256": null,
    "operation": "add",
    "id": "img-05",
    "text": "A configurable image-embedding provider slot with one 'google' backend implements embedImage(bytes, contentType) and embedQuery(text) against models/{model}:embedContent, normalizes every image exactly once inside the adapter (EXIF rotate, resize to IMAGE_INPUT_SIZE with fit inside and no enlargement, sRGB, jpeg quality 85) and asserts that the returned vector length equals IMAGE_EMBEDDING_DIMENSIONS; config.ts gains IMAGE_STORAGE_DIR (./data/images), IMAGE_MAX_BYTES (4194304), IMAGE_INPUT_SIZE (1024), IMAGE_RESTORE_MAX_BYTES (2147483648), IMAGE_EMBEDDING_PROVIDER (google), IMAGE_EMBEDDING_MODEL (gemini-embedding-2), IMAGE_EMBEDDING_DIMENSIONS (3072), IMAGE_EMBEDDING_BASE_URL (https://generativelanguage.googleapis.com/v1beta), IMAGE_EMBEDDING_API_KEY and IMAGE_EMBEDDING_TIMEOUT_MS (30000)."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
