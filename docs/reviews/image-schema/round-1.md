# Review of task image-schema, round 1

Run: worker-2026-12-10T19-09-50-828Z-f4c10680
Reviewer: claude/opus
Reviewed at: 2026-12-10T19:13:52.832Z
Threshold: P2 (findings of class P0 to P2 must be fixed)
Findings: P0 0, P1 0, P2 0, P3 0, P4 1

The change adds migration 019 exactly as the brief specifies, adds 'image' to EntityType, adds ten IMAGE_* config keys with the specified defaults and blank-value handling, and adds a slice test that covers every bullet in the brief. The only finding is an optional nit: no test checks that an invalid IMAGE_* value is rejected.

## Reported, not required
These are reported for the operator. They do not need a change now.

### 1. [P4] No test that an invalid IMAGE_* value is rejected
Where: tests/integration/image-schema.test.ts:162

Wrong: The 'image configuration' tests only check defaults, overrides and blank values. No test checks that loadConfig refuses IMAGE_MAX_BYTES='0' or IMAGE_EMBEDDING_PROVIDER='openai'. Because the provider enum has only one value, the provider override test sets 'google', which is also the default.

Expected: Optional: add one test where loadConfig({ DATABASE_URL, IMAGE_MAX_BYTES: '0' }) and loadConfig({ DATABASE_URL, IMAGE_EMBEDDING_PROVIDER: 'openai' }) each throw.

Why: Not required by the brief. The context lists 'invalid assertions' as part of the style of tests/unit/config.test.ts, so this would follow that convention.

## Reviewer notes

## Review of the `image-schema` run

I didn't find anything that needs another worker run. There is one optional test nit (F1, P4). I judged this by reading the files only; I couldn't run anything.

**Migration (`src/db/migrations/019_image_entities.sql`)**
- It matches the SQL in the brief exactly, comments included.
- The constraint it drops and re-adds, `entities_type_check`, is only defined inline at `001_initial_schema.sql:39`. No later migration renames or changes it.
- There was no earlier `019_*` file. The two existing `018_*` files both sort before `019`, so `runMigrations` applies it last.
- As the brief requires, there is no HNSW index on `image_embeddings.embedding`.

**Type (`src/types/entities.ts`)**
- The only change is adding `| 'image'` to `EntityType`.
- Nothing in `src` uses `Record<EntityType, …>`, so making the type wider can't break exhaustive maps.
- The extraction type lists in `config.ts` (`EXTRACTION_AUTO_CREATE_TYPES` and the `BY_TYPE` allow-list) are unchanged, as img-01 requires. The other transport and auth type enums named in img-01 are not in this slice's brief, so I didn't count them against it.

**Config (`src/config.ts`)**
- All ten `IMAGE_*` keys are there with the types and defaults from the brief's table.
- Every key goes through `emptyToUndefined` or `optionalString`, so a blank value behaves like an unset one.
- `IMAGE_EMBEDDING_API_KEY` is optional and has no `superRefine` rule, so `loadConfig` still works with only `DATABASE_URL`.
- The default of `IMAGE_EMBEDDING_DIMENSIONS` (3072) equals the `vector(3072)` pin in the migration, and a comment next to the key says so.
- No existing test compares the whole config object, so the new keys can't break other tests.

**Test (`tests/integration/image-schema.test.ts`)**
- It covers every bullet in the brief:
  - inserting `image` succeeds and `video` is rejected;
  - `format_type` of `image_embeddings.embedding` is `vector(3072)`;
  - deleting the entity removes its `image_embeddings` row;
  - an insert without `dimensions` is rejected;
  - the index exists;
  - a second `runMigrations` leaves exactly one `019` row;
  - every default, one override per key, and a blank value for every key.
- The bare `INSERT INTO entities (type, metadata)` works because every other required (NOT NULL) column in `entities` has a default.
- It uses `resetTestDatabase` in `beforeEach` and `close` in `afterAll`, and every relative import ends in `.js`.
- One limit: the worker's checks passed on the second try, but the sandbox may not reach Docker. If it didn't, the database tests were skipped, not passed, so the host run is the one that settles them.

**Scope:** only the four allowed files changed, and no protected file was touched.

**Nit:** the tests never check that a bad value is refused, such as `IMAGE_MAX_BYTES='0'` or `IMAGE_EMBEDDING_PROVIDER='openai'`. The brief doesn't ask for this, so it's P4. Also, the provider "override" uses `'google'`, which is the default, because that enum has only one value.
