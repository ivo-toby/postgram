# Slice brief: image-backup

Status: draft

## Outcome and boundaries

Make the existing backup archive carry the uploaded image files, and make restore put them back. Option bags in `src/transport/admin-backups.ts` and `src/index.ts` are a later slice: here the service functions take the values as inputs.

### 1. `src/services/admin-backup-service.ts` (changed)

- `CreateAdminBackupInput` gains `imageStorageDir?: string | undefined`. In `createAdminBackupArchive`, before the tar step: when `imageStorageDir` is set and the directory exists, copy it recursively to `join(payloadDir, 'images')` verbatim (no filtering, no skip-unchanged optimisation); count the copied files and their total bytes. Add to `manifest.contents` exactly `{ path: 'images', type: 'image_files', fileCount, totalBytes }` only when the tree was copied, and add `'images'` to the tar argument list after `'database.dump'`. When the directory is absent, the archive keeps today's contents exactly.
- `ADMIN_BACKUP_DATA_TABLES` gains `'image_embeddings'` (keep the list alphabetical). Add `const ADMIN_BACKUP_REQUIRED_DATA_TABLES` holding the twenty tables it has today, in the same order.
- `validatePgRestoreDataList` keeps rejecting any TOC entry outside `ADMIN_BACKUP_DATA_TABLE_SET`, and its completeness check now compares against `ADMIN_BACKUP_REQUIRED_DATA_TABLES`. It returns `{ entries, restoreList, optionalTablesMissing }` where `optionalTablesMissing` lists the approved tables present in `ADMIN_BACKUP_DATA_TABLES` but absent from the TOC (`['image_embeddings']` for a pre-change archive, `[]` otherwise). The restore list it writes keeps only the entries the archive actually has, so `pg_restore --use-list` never asks for a missing table.
- `PrepareAdminBackupRestoreInput` gains `imageRestoreMaxBytes?: number | undefined`. The existing tar extraction (the three payload files) and `readAndValidateManifest` stay as they are. Image handling runs after them and before `pg_restore --list`, and only when the raw `manifest.json` has the contents entry `path: 'images'`, `type: 'image_files'` (`hasArchivePath`; have `readAndValidateManifest` return that boolean separately, not inside `manifest`). Without the entry, run no further tar command: `imagesDir: null`, `imagesFileCount: 0`, `imagesTotalBytes: 0`. This keeps today's command order for old archives.
- With the entry, list the whole archive with sizes: `{ command: tar, args: ['-tvzf', archivePath] }`, read `stdout`. Parse every non-empty line with `/^(\S)\S{9}\s+\S+\/\S+\s+(\d+)\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?\s+(.+)$/u`: the groups are the type character, the size in bytes and the member path. This is the BusyBox format used by the Alpine image (<https://raw.githubusercontent.com/mirror/busybox/master/archival/libarchive/header_verbose_list.c>); GNU tar prints the same columns without seconds (not checked against its manual).
- Check every listed member, not only the image ones. Throw `AppError(VALIDATION, 'backup archive contains an unsafe image path')` when a line does not match, the type character is neither `-` nor `d` (links are refused), the path starts with `/`, the path contains a `..` segment, or the path is neither exactly `manifest.json`, `configuration.json` or `database.dump` nor starts with `images/`.
- `imagesFileCount` and `imagesTotalBytes` are the number and summed size of the type `-` members under `images/`. When `imageRestoreMaxBytes` is set and `imagesTotalBytes` is above it, throw `AppError(VALIDATION, 'backup images exceed the restore limit: <n> bytes > <limit>', { totalBytes, limit })`. The listing is the only size source, so both rejections happen **before** any image member is extracted.
- Only then, if any member starts with `images/`, extract the tree with `['-xzf', archivePath, '-C', payloadDir, 'images']` and set `imagesDir` to `join(payloadDir, 'images')`; otherwise `imagesDir` is `null`.
- `ValidatedAdminBackupRestore` gains `imagesDir: string | null`, `imagesFileCount: number`, `imagesTotalBytes: number` and `optionalTablesMissing: string[]`; `validation` gains `optionalTablesMissing`. Keep the existing fields.
- `StageAdminBackupRestoreInput` gains `imageStorageDir?: string | undefined` (optional, so the existing caller still type-checks). In `stageAdminBackupRestore`, when `restore.imagesDir` is not null and no `imageStorageDir` was given, fail with `AppError(VALIDATION, 'image storage directory is not configured')` before running any command. Place this check before the function's `try` block, so neither `createdb` nor the `dropdb` in the `catch` runs; the `finally` is then not reached and the route has already consumed the restore token, so call `await input.restore.cleanup()` before throwing; when `imagesDir` is null, the directory is not needed and `imagesRestored` is 0. After the second verifier call, when `restore.imagesDir` is not null: walk it, create the destination directories under `imageStorageDir`, and copy each file; if a destination file already exists, fail with `AppError(VALIDATION, 'image storage already contains <relative path>')` instead of overwriting. The result gains `imagesRestored: number`, the number of files copied (0 when `imagesDir` is `null`). The image copy is not tied to the staging-database switch: it lands in the configured directory.
- Keep every existing error message and command order for archives without an image tree.

### 2. `tests/unit/image-backup.test.ts` (new)

No database, no real external command: build an `AdminBackupCommandRunner` fake like `tests/contract/admin-backups-api.test.ts` does. Cover:

- `createAdminBackupArchive` with a temporary `imageStorageDir` holding two files: the tar args contain `images`, the captured `manifest.json` (read from the `-C` directory while the fake runs) contains the images entry with the right `fileCount` and `totalBytes`, and the copied tree is byte-identical; with a missing `imageStorageDir` the manifest has no images entry and the tar args are unchanged.
- `prepareAdminBackupRestore` with a fake tar whose extracted manifest has the images entry, whose `-tvzf` output has lines such as `-rw-r--r-- node/node        12 2026-01-01 00:00:00 images/<id>/original.jpg`, and which writes the tree on the `images` extraction: `imagesDir` is set, `imagesFileCount` and `imagesTotalBytes` equal the listed count and sizes, and `optionalTablesMissing` is `['image_embeddings']` for a TOC without that table and `[]` for a TOC with it.
- A manifest without the images entry: no `-tvzf` call, `imagesDir` is `null`, both counts are 0.
- Listed image sizes above `imageRestoreMaxBytes`: `VALIDATION` mentioning the cap and the observed size, and no tar call naming `images` was executed.
- A member `images/../escape` or `/etc/passwd`, and a symlink member: `VALIDATION`, no tar call naming `images`.
- `stageAdminBackupRestore` with `imageStorageDir`: files copied, and a pre-existing destination file making it fail rather than overwrite.
- `stageAdminBackupRestore`: the `--command` argument of the captured `psql` call contains `public.image_embeddings`.
- `stageAdminBackupRestore` on a restore whose `imagesDir` is not null, without `imageStorageDir`: rejects with `VALIDATION` `'image storage directory is not configured'`, and the runner captured no command from this call.

You may create or modify other ordinary project files when the implementation needs them; the listed paths are expected outputs, not a hard limit. Do not delete files, and do not edit `tests/contract/admin-backups-api.test.ts`, `src/transport/admin-backups.ts`, `src/db/migrate.ts`, the four protected feature tests, anything else under `changes/` or `.tinysdd/`.

## For the operator

What gets built:
- A backup now contains the uploaded picture files next to the database dump, and a restore puts them back into whatever picture storage the target instance is configured with.
- Old backups, taken before pictures existed, keep working: they validate and simply report that picture data was never in them.
- A backup whose picture part is unreasonably large is refused up front with the size and the limit, instead of half-restoring.

Done when:
- A backup of a machine with pictures round-trips those files byte for byte.
- An old backup still restores.
- The existing backup tests pass untouched.

## Sources and interfaces

The compiled context holds the exact excerpts for this slice. Interfaces: `src/services/admin-backup-service.ts`, `src/transport/admin-backups.ts`.

Settled by this change and not open here: the image tree is copied verbatim with no deduplication, the restore cap is configuration (`IMAGE_RESTORE_MAX_BYTES`, default 2 GiB), restore never overwrites an existing file, and `image_embeddings` rows travel inside `database.dump`. Duplicate detection and skip-unchanged copying are explicitly out of scope.

## Acceptance and checks

| Situation | Expected result and preserved state | Requirement | Exact check |
| --- | --- | --- | --- |
| Archive with an image tree present | `payload/images` copied byte-identical, manifest contents entry with `fileCount`/`totalBytes`, tar operand `images` | img-08 | image-backup-check |
| Archive without an image tree | contents and tar operands unchanged; no listing call; prepare reports `imagesDir: null` and zero counts, stage reports `imagesRestored: 0` | img-08 | image-backup-check |
| TOC without `image_embeddings` (pre-change archive) | validates, `optionalTablesMissing: ['image_embeddings']`, restore list only names present tables | img-08 | image-backup-check |
| TOC with `image_embeddings` | validates with an empty `optionalTablesMissing`; the table is in the allowlist and in the staging TRUNCATE list | img-08 | image-backup-check |
| Image tree above the cap, or an unsafe member path | `VALIDATION` before any image extraction; the size refusal carries the observed size and limit in details | img-08 | image-backup-check |
| Stage into a directory that already holds a file | fails with `VALIDATION` naming the relative path; nothing overwritten | img-08 | image-backup-check |

## Stop conditions

- Stop and report if a cited excerpt contradicts this brief.
- Stop if any change would alter the command order or the error messages that `tests/contract/admin-backups-api.test.ts` asserts for archives without an image tree.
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
      "id": "image-backup-tests",
      "requirementIds": [
        "img-08"
      ],
      "question": "Does the test prove that an archive carries the image tree with its manifest entry and tar operand, that restore round-trips those bytes into the storage dir, that a tree over IMAGE_RESTORE_MAX_BYTES and any unsafe member path are refused before extraction, and that an archive whose TOC lacks image_embeddings still validates as an old archive while a new one is restored?",
      "interfaces": [
        "src/services/admin-backup-service.ts",
        "src/transport/admin-backups.ts"
      ],
      "testPaths": [
        "tests/unit/image-backup.test.ts"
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
    "id": "img-08",
    "text": "A backup archive copies the image storage tree to payload/images, adds the manifest contents entry {path:'images',type:'image_files',fileCount,totalBytes} and the tar argument 'images'; restore extracts images only when the archive contains it, validates every member path (no absolute path, no '..'), refuses a tree larger than IMAGE_RESTORE_MAX_BYTES with VALIDATION before extracting anything, and copies it into IMAGE_STORAGE_DIR failing on an existing file instead of overwriting; image_embeddings joins ADMIN_BACKUP_DATA_TABLES and the staging TRUNCATE list while the required-table completeness check keeps the pre-change tables, so an archive created before migration 019 still validates and reports image_embeddings as an optional missing table."
  }
]
```

Approval: pending normal task approval.

Evidence: none yet.
