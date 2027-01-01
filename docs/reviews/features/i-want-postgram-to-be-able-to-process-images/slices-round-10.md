# Review of the slices of change i-want-postgram-to-be-able-to-process-images, round 10

Writer: claude/sonnet
Reviewer: claude/claude-fable-5-2
Reviewed at: 2026-12-10T07:50:27.919Z
Document digest reviewed: b506010fbc509acbf5e592ae401914baeec84ff5a8d26dbee55b8cdf6100cd93
Threshold: P2 (findings of class P0 to P2 go back to the writer)
Findings: none

The eight slices cover the design; every finding of rounds 4 to 9 is fixed or settled (the round 7/9 protect-path nit cannot be met per the round 8 plan-checker refusal and the brief now agrees with slice.json), and the changes since round 9 introduced no new defect.

## Reviewer notes

# Round 10 confirming check: slices of "i-want-postgram-to-be-able-to-process-images"

Every finding of rounds 4 to 9 is fixed or settled, and the six files changed since round 9 brought in no new defect. Judged by reading only; nothing was run.

## Round 9 findings

- **[P2] image-enrich, `PendingExtractionRow`: fixed.** Brief §2 (line 43) now declares it as `Omit<PendingEntityRow, 'content'> & { content: string; ... }` and forbids changes inside `processNextExtractionEntity`. This holds against `src/services/enrichment-worker.ts`: the extraction query at lines 379-385 filters `content IS NOT NULL`, and the uses at lines 445, 482 and 503 keep a `string`. The "no other text-path change" sentence (line 47) names this as the one exception.
- **[P3] image-enrich context excerpt: fixed.** A resource for lines 19-37 was added, with a purpose naming `PendingEntityRow`, `PendingExtractionRow` and `contentHash`; this matches the file.
- **[P3] image-search test-style excerpt: fixed.** The resource now covers `tests/unit/search-scoring.test.ts` lines 1-162 and names `makePool` (line 89, with `connect` at 145) and `makeEmbeddingService` (line 150).
- **[P3] image-backup placement of the "not configured" check: fixed.** §1 (line 20) puts the check before the `try` block and calls `await input.restore.cleanup()` before throwing. This is consistent with `stageAdminBackupRestore` in `src/services/admin-backup-service.ts:722-787`, where `dropdb` sits in the `catch` and `cleanup` in the `finally`.
- **[P3] image-api behaviour without the `image` option: fixed.** §1 (line 19) and §2 (line 29) each state one rule for all three routes and both tools, and for search and delete.
- **[P3] image-enrich insert values: fixed.** `$3`, `$4` and `$5` are named, and the length check sits before the delete and insert (line 46).
- **[P4] image-upload `protect` omits `src/types/entities.ts`: settled, not re-reported.** The plan checker refused that path in round 8, so the request cannot be met. The brief's do-not-edit sentence (line 71) no longer names the file, so brief and `slice.json` agree.

## Rounds 4 to 7

All are still fixed in the current text. The ones the latest edits could have touched were re-checked:

- the `storeEntity` rejection of type `image` and its test (image-upload §3 and §4, image-api §6);
- the stale-dimension warning (image-wiring §1 step 5);
- the sniff helpers (image-upload §2, referenced by name in image-search §1);
- the `tar -tvzf` listing as the only size source, and the member-safety rule (image-backup §1);
- `imageStorage` and `logger` passed at the three delete call sites (image-api §1 and §2);
- the `memoryRole` lane condition and the lane call (image-search §2);
- the startup position of the image block and the protected `startup-bootstrap.test.ts` (image-wiring);
- the split into `image-api` and `image-wiring`, with `change.json` `wiringSlice` and the image-docs `dependsOn` updated.

## Changes since round 9

The six changed files are consistent with each other and with the code. The `updateEntity` parameter positions quoted in image-upload §4 (`$5` for `enrichment_status`, `$8` for metadata) match `src/services/entity-service.ts:353-383`. No new contradiction, missing path or open decision was found.
