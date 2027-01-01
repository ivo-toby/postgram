import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config.js';
import {
  createAdminBackupArchive,
  prepareAdminBackupRestore,
  stageAdminBackupRestore,
  type AdminBackupCommandRunner,
  type AdminBackupCommandRunnerInput
} from '../../src/services/admin-backup-service.js';

const PRE_CHANGE_TABLES = [
  'admin_auth_attempts',
  'admin_bootstrap_tokens',
  'admin_job_events',
  'admin_jobs',
  'admin_mfa_factors',
  'admin_onboarding_state',
  'admin_runtime_secrets',
  'admin_runtime_settings',
  'admin_sessions',
  'admin_users',
  'api_keys',
  'audit_log',
  'chunks',
  'document_sources',
  'edges',
  'embedding_models',
  'entities',
  'oauth_authorization_codes',
  'oauth_clients',
  'oauth_tokens'
] as const;

type RunnerState = {
  commands: AdminBackupCommandRunnerInput[];
  members: string[];
  images: Map<string, Buffer>;
  tables: readonly string[];
  manifest: Record<string, unknown> | null;
  payloadImages: Map<string, Buffer>;
};

function tableOfContents(tables: readonly string[]): string {
  return tables
    .map(
      (table, index) =>
        `${3356 + index}; 0 ${16385 + index} TABLE DATA public ${table} postgram`
    )
    .join('\n');
}

async function readTree(root: string, prefix = ''): Promise<Array<[string, Buffer]>> {
  let entries;
  try {
    entries = await readdir(join(root, prefix), { withFileTypes: true });
  } catch {
    return [];
  }

  const files: Array<[string, Buffer]> = [];
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : join(prefix, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await readTree(root, relative)));
    } else if (entry.isFile()) {
      files.push([relative, await readFile(join(root, relative))]);
    }
  }
  return files;
}

function makeRunner(state: RunnerState): AdminBackupCommandRunner {
  return async (input) => {
    state.commands.push(input);

    if (input.command === 'pg_dump') {
      const outputPath = input.args[input.args.indexOf('--file') + 1];
      if (!outputPath) {
        throw new Error('pg_dump output path missing');
      }
      await writeFile(outputPath, 'fake custom dump');
      return;
    }

    if (input.command === 'tar') {
      if (input.args.includes('-czf')) {
        const payloadDir = input.args[input.args.indexOf('-C') + 1];
        const archivePath = input.args[input.args.indexOf('-czf') + 1];
        if (!payloadDir || !archivePath) {
          throw new Error('tar path missing');
        }
        state.manifest = JSON.parse(
          await readFile(join(payloadDir, 'manifest.json'), 'utf8')
        ) as Record<string, unknown>;
        state.payloadImages = new Map();
        for (const [relative, bytes] of await readTree(join(payloadDir, 'images'))) {
          state.payloadImages.set(relative, bytes);
        }
        await writeFile(archivePath, 'fake archive');
        return;
      }

      if (input.args.includes('-tvzf')) {
        return {
          stdout: state.members
            .map(
              (member) =>
                `-rw-r--r-- node/node ${state.images.get(member)?.length ?? 0} 2026-01-01 00:00:00 ${member}`
            )
            .join('\n')
        };
      }

      if (input.args.includes('-xzf')) {
        const payloadDir = input.args[input.args.indexOf('-C') + 1];
        if (!payloadDir) {
          throw new Error('tar extraction directory missing');
        }
        await mkdir(join(payloadDir, 'images'), { recursive: true });
        await writeFile(
          join(payloadDir, 'manifest.json'),
          JSON.stringify({
            formatVersion: 2,
            id: '00000000-0000-4000-8000-000000000001',
            generatedAt: '2026-01-01T00:00:00.000Z',
            product: 'postgram',
            contents: [
              { path: 'database.dump', type: 'postgres_custom_data_dump' },
              {
                path: 'configuration.json',
                type: 'redacted_runtime_configuration'
              },
              ...(state.members.length > 0
                ? [{ path: 'images', type: 'image_files' }]
                : [])
            ]
          })
        );
        await writeFile(join(payloadDir, 'configuration.json'), '{}');
        await writeFile(join(payloadDir, 'database.dump'), 'fake dump');
        if (input.args.includes('images')) {
          for (const [relative, bytes] of state.images) {
            const target = join(payloadDir, relative);
            await mkdir(dirname(target), { recursive: true });
            await writeFile(target, bytes);
          }
        }
        return;
      }
    }

    if (input.command === 'pg_restore' && input.args.includes('--list')) {
      return { stdout: `${tableOfContents(state.tables)}\n` };
    }

    return;
  };
}

function newState(overrides: Partial<RunnerState> = {}): RunnerState {
  return {
    commands: [],
    members: [],
    images: new Map(),
    tables: PRE_CHANGE_TABLES,
    manifest: null,
    payloadImages: new Map(),
    ...overrides
  };
}

async function makeImageDir(
  files: Record<string, string>
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'postgram-image-backup-src-'));
  for (const [relative, content] of Object.entries(files)) {
    const target = join(dir, relative);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return dir;
}

describe('image backup', () => {
  it('copies the image tree into the archive and reports it in the manifest', async () => {
    const imageDir = await makeImageDir({
      'entity-a/original.jpg': 'first image',
      'entity-b/original.jpg': 'second image bytes'
    });
    const state = newState();
    const archive = await createAdminBackupArchive({
      databaseUrl: 'postgresql://postgres:secret@postgres:5432/postgram',
      runtimeConfig: loadConfig({
        DATABASE_URL: 'postgresql://postgres:secret@postgres:5432/postgram'
      }),
      commandRunner: makeRunner(state),
      imageStorageDir: imageDir
    });

    try {
      const contents = state.manifest?.contents;
      expect(Array.isArray(contents)).toBe(true);
      const imageEntry = (contents as Array<Record<string, unknown>>).find(
        (entry) => entry.path === 'images'
      );
      expect(imageEntry).toMatchObject({
        type: 'image_files',
        fileCount: 2,
        totalBytes: 'first image'.length + 'second image bytes'.length
      });

      const tarCommand = state.commands.find(
        (command) => command.command === 'tar'
      );
      expect(tarCommand?.args).toContain('images');
      expect(state.payloadImages.get(join('entity-a', 'original.jpg'))).toEqual(
        Buffer.from('first image')
      );
    } finally {
      await archive.cleanup();
    }
  });

  it('keeps an archive without images unchanged', async () => {
    const state = newState();
    const archive = await createAdminBackupArchive({
      databaseUrl: 'postgresql://postgres:secret@postgres:5432/postgram',
      commandRunner: makeRunner(state)
    });

    try {
      const contents = state.manifest?.contents as
        | Array<Record<string, unknown>>
        | undefined;
      expect(contents?.some((entry) => entry.path === 'images')).toBe(false);
      const tarCommand = state.commands.find(
        (command) => command.command === 'tar'
      );
      expect(tarCommand?.args).not.toContain('images');
    } finally {
      await archive.cleanup();
    }
  });

  it('validates a pre-change archive and reports image_embeddings as optional', async () => {
    const state = newState({ members: ['images/entity-a/original.jpg'] });
    const prepared = await prepareAdminBackupRestore({
      filename: 'postgram-backup.tar.gz',
      data: Buffer.from('fake archive'),
      databaseUrl: 'postgresql://postgres:secret@postgres:5432/postgram',
      commandRunner: makeRunner(state)
    });

    try {
      expect(prepared.validation.optionalTablesMissing).toEqual([
        'image_embeddings'
      ]);
    } finally {
      await prepared.cleanup();
    }
  });

  it('restores image bytes into the configured storage directory', async () => {
    const state = newState({
      members: ['images/entity-a/original.jpg'],
      images: new Map([
        ['images/entity-a/original.jpg', Buffer.from('restored image bytes')]
      ]),
      tables: [...PRE_CHANGE_TABLES, 'image_embeddings']
    });
    const prepared = await prepareAdminBackupRestore({
      filename: 'postgram-backup.tar.gz',
      data: Buffer.from('fake archive'),
      databaseUrl: 'postgresql://postgres:secret@postgres:5432/postgram',
      commandRunner: makeRunner(state)
    });
    const destination = await mkdtemp(join(tmpdir(), 'postgram-image-restore-'));

    try {
      expect(prepared.validation.optionalTablesMissing).toEqual([]);

      const staged = await stageAdminBackupRestore({
        restore: prepared,
        databaseUrl: 'postgresql://postgres:secret@postgres:5432/postgram',
        imageStorageDir: destination,
        commandRunner: makeRunner(state),
        verifier: () =>
          Promise.resolve({ migrations: 'passed', health: 'connected' })
      });

      expect(staged.imagesRestored).toBe(1);
      const restored = await readFile(
        join(destination, 'entity-a', 'original.jpg')
      );
      expect(restored.equals(Buffer.from('restored image bytes'))).toBe(true);
    } finally {
      await prepared.cleanup();
    }
  });

  it('refuses an image tree above the restore limit before staging anything', async () => {
    const state = newState({
      members: ['images/entity-a/original.jpg'],
      images: new Map([
        ['images/entity-a/original.jpg', Buffer.alloc(4096, 1)]
      ])
    });

    await expect(
      prepareAdminBackupRestore({
        filename: 'postgram-backup.tar.gz',
        data: Buffer.from('fake archive'),
        databaseUrl: 'postgresql://postgres:secret@postgres:5432/postgram',
        commandRunner: makeRunner(state),
        imageRestoreMaxBytes: 1024
      })
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      message: expect.stringContaining('restore limit')
    });
  });

  it('refuses an archive member path that escapes the payload', async () => {
    const state = newState({ members: ['images/../escape.jpg'] });

    await expect(
      prepareAdminBackupRestore({
        filename: 'postgram-backup.tar.gz',
        data: Buffer.from('fake archive'),
        databaseUrl: 'postgresql://postgres:secret@postgres:5432/postgram',
        commandRunner: makeRunner(state)
      })
    ).rejects.toMatchObject({ code: 'VALIDATION' });

    const extraction = state.commands.filter(
      (command) => command.command === 'tar' && command.args.includes('images')
    );
    expect(extraction).toHaveLength(0);
  });
});
