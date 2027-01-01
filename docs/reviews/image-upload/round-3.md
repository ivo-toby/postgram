# Review of task image-upload, round 3

Run: worker-2026-12-10T21-06-57-329Z-bcbde89f
Reviewer: claude/opus
Reviewed at: 2026-12-10T21:07:52.417Z
Threshold: P2 (findings of class P0 to P2 must be fixed)
Findings: P0 0, P1 1, P2 0, P3 1, P4 1

The run changed no files; the candidate is identical to round 2. sharp is still not installed, so image-upload-check has never passed and the unit tests have never run; only the operator can fix this.

## Findings to fix
Fix each of these. Each is one obligation; do not change anything else.

### 1. [P1] sharp is still not installed, so the slice check fails
Where: the change as a whole

Wrong: package.json has no sharp dependency and node_modules/sharp/package.json does not exist. This run recorded no checks (checks.jsonl is empty), so image-upload-check has never passed and tests/unit/image-upload.test.ts has never executed. Because node_modules is a read-only mount for the worker, a further worker round cannot fix this.

Expected: The operator installs sharp (a package.json/lockfile change, outside this slice's allowed paths) before the slice is run again. The worker does not add a fallback decoder or type shim. Once sharp resolves, image-upload-check passes vitest, ESLint (--max-warnings=0) and tsc.

Why: Brief stop condition: 'Stop and report if import sharp from 'sharp' does not resolve'; brief: sharp 'is installed outside the slices'; checks manifest image-upload-check.

## Reported, not required
These are reported for the operator. They do not need a change now.

### 1. [P3] Temporary file left behind when write, fsync or rename fails
Where: src/services/image-storage.ts:76

Wrong: In createFsImageStorage.put, if handle.writeFile, handle.sync or fs.rename throws, the .tmp-<uuid> file stays in the entity directory.

Expected: On any failure after fs.open, put unlinks the temporary file (ignoring errors from that unlink) and rethrows the original error.

Why: Not named by the brief; hygiene for the temp-then-rename write required by brief section 1.

### 2. [P4] Redundant '..' segment check and missing trailing newlines
Where: src/services/image-storage.ts:47

Wrong: assertValidKey splits the key on both path.sep and '/', which are the same on POSIX. image-storage.ts, image-service.ts and tests/unit/image-upload.test.ts end without a trailing newline.

Expected: A single split on '/' (plus path.sep only if it differs), and a trailing newline in each new file.

Why: Readability and the formatting convention of the other source files.

## Reviewer notes

This run made no changes. The worker read two files, wrote nothing and ran no checks. The candidate is the same code I reviewed in round 2.

**Earlier findings against the code now:**
- **Round 1 P0 (generated id not inserted) and P2 (happy-path test compared the wrong id):** both fixed in round 2 and still fixed, since nothing changed.
- **P1, sharp not installed:** still there.
  - `package.json` has no `sharp` entry, and `node_modules/sharp/package.json` does not exist.
  - `checks.jsonl` for this run is empty, and `workerObservedChecks.runs` is `[]`. So `image-upload-check` has still never passed, and `tests/unit/image-upload.test.ts` has never run.
  - The worker was right to stop. The brief's stop condition says "Stop and report if `import sharp from 'sharp'` does not resolve". The only fix is a dependency change outside the allowed paths. The worker also has `node_modules` only as a read-only mount, so it cannot install sharp. The operator has to fix this; another worker round cannot.
- **P3, temporary file left behind:** still there. In `src/services/image-storage.ts:76-85`, `createFsImageStorage.put` does not unlink the `.tmp-<uuid>` file when `writeFile`, `sync` or `rename` fails.
- **P4, redundant `..` check and missing trailing newlines:** still there. `assertValidKey` (`image-storage.ts:46-56`) splits on both `path.sep` and `'/'`, and the new files still end without a trailing newline.

I found no new defects, because there is no new code. The slice should not be accepted until sharp is installed and `image-upload-check` passes vitest, ESLint (`--max-warnings=0`) and tsc. Until then, none of the slice's tested behaviour has been verified.
