# Review of task image-upload, round 1

Run: worker-2026-12-10T20-42-30-306Z-d65ab61d
Reviewer: claude/opus
Reviewed at: 2026-12-10T21:00:05.222Z
Threshold: P2 (findings of class P0 to P2 must be fixed)
Findings: P0 1, P1 1, P2 1, P3 1, P4 1

Adds image storage, a validated storeImage and the entity-service image rules, mostly as briefed; but storeImage writes the file under a random UUID that is never inserted as the entity id, so file and row never match, and sharp is not installed so the check cannot pass.

## Findings to fix
Fix each of these. Each is one obligation; do not change anything else.

### 1. [P0] Generated id is not used as the entity id in the INSERT
Where: src/services/image-service.ts:289

Wrong: storeImage generates `id = randomUUID()` and puts the file at `${id}/original.<ext>`, but the `INSERT INTO entities (type, content, ..., metadata)` has no `id` column, so Postgres assigns a different id. The returned entity's id never matches the storage key, so the archive delete in archiveEntityForDelete and any later read target a file that does not exist, and the real file is orphaned.

Expected: The INSERT includes the `id` column with the generated UUID as its first parameter (`INSERT INTO entities (id, type, content, ...) VALUES ($1, $2, ...)`), so `entity.id === id` and the stored file is at `imageFileKey(entity.id, contentType)`.

Why: Brief §2: 'generate the entity id with crypto.randomUUID(); const key = imageFileKey(id, contentType)'; img-03: key '<entityId>/original.<ext>'; brief §3: archive derives the key with imageFileKey(id, contentType) from the entity id.

### 2. [P2] Happy-path test compares the put key with the stub row id, not the inserted id
Where: tests/unit/image-upload.test.ts:455

Wrong: The storeImage happy-path test expects `storage.puts[0]?.key` to be `${row.id}/original.png`, where row.id is the fixed ENTITY_ID returned by the stub. The key comes from randomUUID(), so the assertion cannot hold, and the test never checks that the key and the inserted entity id are the same.

Expected: The test reads the id parameter of the recorded `INSERT INTO entities` call (after F1, params[0]) and asserts `storage.puts[0]?.key === `${insertedId}/original.png``. The stub's INSERT answer returns a row whose id is that inserted id (e.g. `makeEntityRow({ id: params[0] as string })`), and the test asserts `entity.id` equals it.

Why: Brief §4: 'storeImage happy path: put is called with <id>/original.png before the INSERT INTO entities'; acceptance row 'file written under <id>/original.<ext> before the row'.

### 3. [P1] sharp is not installed, so the slice check fails; the stop condition was not honoured
Where: the change as a whole

Wrong: `sharp` is not in package.json or node_modules. All four image-upload-check runs fail: vitest cannot load 'sharp', tsc reports TS2307 for image-service.ts and the test, and ESLint reports no-unsafe-* errors on the sharp calls. The worker kept implementing instead of stopping and reporting.

Expected: The operator installs sharp (a package.json/lockfile change, outside this slice's allowed paths) before the next run. The worker does not add a fallback decoder or type shim; once sharp resolves, image-upload-check passes vitest, ESLint (--max-warnings=0) and tsc.

Why: Brief stop condition: 'Stop and report if import sharp from 'sharp' does not resolve'; context fact on sharp being installed outside the slices; checks manifest image-upload-check.

## Reported, not required
These are reported for the operator. They do not need a change now.

### 1. [P3] Temporary file left behind when write or fsync fails
Where: src/services/image-storage.ts:76

Wrong: In createFsImageStorage.put, if handle.writeFile, handle.sync or fs.rename throws, the `.tmp-<uuid>` file stays in the entity directory.

Expected: On any failure after fs.open, put unlinks the temporary file (ignoring errors from that unlink) and rethrows the original error.

Why: Not named by the brief; it is hygiene for the temp-then-rename write it requires.

### 2. [P4] Redundant `..` segment check and missing trailing newlines
Where: src/services/image-storage.ts:48

Wrong: assertValidKey splits on both path.sep and '/', which are the same on POSIX. image-service.ts, image-storage.ts and the test file have no newline at end of file.

Expected: A single split on '/' (plus path.sep only if it differs), and a trailing newline in each new file.

Why: Readability and formatting convention of the other source files.

## Reviewer notes

Done reading the brief, context, check logs and the changed files; I'm writing up the findings now.

## Review: image-upload, round 1

**What the change does.** It adds `src/services/image-storage.ts`: the `ImageStorage` interface, the key and extension helpers, and a filesystem backend that writes to a temp file, fsyncs it and renames it, creates directories with mode 0700, and guards against `..` in keys. It adds `src/services/image-service.ts`, which decodes the base64 upload, sniffs and resolves the content type, runs a sharp inspect and full decode, then stores the image with `storeImage`. In `entity-service.ts`, `storeEntity` now rejects images, the archive helper deletes image bytes on a best-effort basis (from both soft delete and bulk archive), and `updateEntity` gets the three image rules. It also adds a unit test file with stub pools.

**Fit with the codebase.** It follows the repo's own patterns: the `ResultAsync.fromPromise` service shape, a copied `toAppError`, `.js` imports, `pool.query<Row>`, and the `exactOptionalPropertyTypes`-safe option types. The `entity-service.ts` changes match the brief closely. The content guard comes after the version check and before `pool.connect()`, `enrichment_status` is written back unchanged for images, `metadata.image` is stripped, and the delete options are optional, so existing callers are unaffected.

**Main problems.**

1. **The stored file and the database row get different ids (P0).** `storeImage` generates `id = randomUUID()` and writes the file under `${id}/original.<ext>`. But the `INSERT INTO entities` never includes an `id` column, so Postgres assigns a different id. Every stored image is therefore saved under a key the entity can never find:
   - fetching it will return `NOT_FOUND`;
   - the archive helper will delete `${entity.id}/original.<ext>`, which doesn't exist, and the real file is orphaned forever.
2. **The happy-path test would fail even after the fix (P2).** It expects the `put` key to be `${row.id}/original.png`, where `row.id` is a fixed id from the stub. The key comes from `randomUUID()`, so this can never match. The test should compare the key with the `id` sent in the INSERT, which would also have caught problem 1.
3. **sharp is not installed, so the check cannot pass.** It isn't in `package.json` or `node_modules`. In all four worker runs, the check failed on `Cannot find package 'sharp'` (vitest), TS2307 (tsc), and the follow-on `no-unsafe-*` ESLint errors. The brief says to stop and report in this case, but the worker kept going. The fix is a dependency install outside the allowed paths, so it is the operator's job. Because sharp is missing, no test in this file has actually run.

Smaller points:
- `put` leaves a `.tmp-*` file behind if the write or fsync fails.
- `assertValidKey` checks `..` segments twice: `path.sep` and `'/'` are the same on Linux.
- Neither new source file ends with a newline.
