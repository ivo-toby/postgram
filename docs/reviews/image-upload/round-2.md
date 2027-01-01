# Review of task image-upload, round 2

Run: worker-2026-12-10T21-01-54-976Z-47514413
Reviewer: claude/opus
Reviewed at: 2026-12-10T21:04:55.442Z
Threshold: P2 (findings of class P0 to P2 must be fixed)
Findings: P0 0, P1 1, P2 0, P3 1, P4 1

The run fixes the round-1 P0 (the generated UUID is now inserted as the entity id) and the P2 (the happy-path test ties the put key to the inserted id). sharp is still not installed, so image-upload-check still fails on vitest, ESLint and tsc, and no test has run.

## Findings to fix
Fix each of these. Each is one obligation; do not change anything else.

### 1. [P1] sharp is still not installed, so the slice check fails
Where: the change as a whole

Wrong: package.json has no sharp dependency and node_modules/sharp does not exist. The worker's check-2.txt shows vitest failing with "Cannot find package 'sharp'", tsc reporting TS2307 for src/services/image-service.ts:5 and tests/unit/image-upload.test.ts:8, and ESLint reporting 16 no-unsafe-* errors on the sharp calls. None of the tests in tests/unit/image-upload.test.ts has run.

Expected: The operator installs sharp (a package.json/lockfile change, outside this slice's allowed paths) before the next run. The worker does not add a fallback decoder or type shim; once sharp resolves, image-upload-check passes vitest, ESLint (--max-warnings=0) and tsc.

Why: Brief stop condition: 'Stop and report if import sharp from 'sharp' does not resolve'; context fact that sharp is installed outside the slices; checks manifest image-upload-check.

## Reported, not required
These are reported for the operator. They do not need a change now.

### 1. [P3] Temporary file left behind when write or fsync fails
Where: src/services/image-storage.ts:76

Wrong: In createFsImageStorage.put, if handle.writeFile, handle.sync or fs.rename throws, the .tmp-<uuid> file stays in the entity directory (unchanged since round 1).

Expected: On any failure after fs.open, put unlinks the temporary file (ignoring errors from that unlink) and rethrows the original error.

Why: Not named by the brief; hygiene for the temp-then-rename write that brief §1 requires.

### 2. [P4] Redundant '..' segment check and missing trailing newlines
Where: src/services/image-storage.ts:48

Wrong: assertValidKey splits on both path.sep and '/', which are the same on POSIX; src/services/image-service.ts (ends at line 352), src/services/image-storage.ts and tests/unit/image-upload.test.ts have no newline at end of file.

Expected: A single split on '/' (plus path.sep only if it differs), and a trailing newline in each new file.

Why: Readability and the formatting convention of the other source files.

## Reviewer notes

The P0 and P2 from round 1 are fixed. The slice check still can't pass because `sharp` is still not installed, so none of the tests in `tests/unit/image-upload.test.ts` have ever run.

**What this run changed.** It made only the two fixes asked for in round 1:
- **Image id:** `storeImage` (`src/services/image-service.ts`) now passes the generated `randomUUID()` as the `id` column, which is `$1` of the `INSERT INTO entities`. The row id and the storage key `imageFileKey(id, contentType)` now refer to the same entity. The other parameters moved up by one and the placeholders now go to `$11`.
- **Happy-path test:** the stub pool's INSERT answer now builds its row from `params[0]`. The test reads `insertedId` from the recorded INSERT and asserts three things: `entity.id === insertedId`, the put key is `${insertedId}/original.png`, and type, content and status are at the new indices 1, 2 and 6, with metadata at 10.

No other test reads INSERT parameters by index, so the renumbering breaks nothing else. No file outside the allowed paths was changed.

**Round 1 findings:**
- **F1 (P0) id not inserted:** fixed (`image-service.ts:288-305`).
- **F2 (P2) test compares the wrong id:** fixed (`image-upload.test.ts:455-491`).
- **F3 (P1) sharp missing:** still there. `package.json` has no `sharp` entry and there is no `node_modules/sharp`. The worker's `check-2.txt` shows the same three failures:
  - Vitest: "Cannot find package 'sharp'".
  - TypeScript: TS2307 in `image-service.ts` and in the test.
  - ESLint: 16 `no-unsafe-*` errors on the sharp calls.

  Installing sharp is a dependency change outside this slice's allowed paths, so it is for the operator to do. Until then the test file has never run.
- **P3 leftover temp file in `image-storage.ts` put:** still there; `image-storage.ts` was not touched.
- **P4 redundant `..` check and missing trailing newlines:** still there. `image-service.ts` still has no newline at the end of the file.

Reading the code, I found nothing new: the reordered parameters match the column list, and the insert-failure cleanup is unchanged and correct.
