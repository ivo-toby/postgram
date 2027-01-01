// Slice check for change i-want-postgram-to-be-able-to-process-images.
// Runs Vitest on the slice tests, ESLint on every listed source file and a
// project-wide tsc in one command.
//
// Docker-backed slice tests are skipped with a visible notice when Docker is
// unreachable (worker sandbox); the controller runs the check on the host with
// SLICE_CHECK_REQUIRE_DOCKER=1, which turns such a skip into a failure.
//
// tsc errors inside the protected feature tests are ignored: they import
// functions and options that are only complete once every slice has landed.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import process from 'node:process';
import { setTimeout } from 'node:timers';

const FEATURE_TESTS = [
  'tests/contract/image-api.feature.test.ts',
  'tests/contract/image-search.feature.test.ts',
  'tests/integration/image-enrichment.feature.test.ts',
  'tests/integration/image-backup.feature.test.ts'
];
const DOCKER_SOCKET = '/var/run/docker.sock';

const files = process.argv.slice(2);
const tests = files.filter((file) => file.endsWith('.test.ts'));
const lintable = files.filter((file) => /\.(?:ts|mjs|js)$/u.test(file));

function log(line) {
  process.stdout.write(`${line}\n`);
}

function run(label, args) {
  log(`\n== ${label}: node ${args.join(' ')}`);
  return spawnSync(process.execPath, args, { stdio: 'inherit' });
}

function needsDocker(file) {
  try {
    return readFileSync(file, 'utf8').includes('createTestDatabase');
  } catch {
    return false;
  }
}

function dockerReachable() {
  return new Promise((resolve) => {
    const socket = connect(DOCKER_SOCKET);
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    setTimeout(() => done(false), 2000).unref();
  });
}

const dockerTests = tests.filter(needsDocker);
const docker = dockerTests.length === 0 ? true : await dockerReachable();
const requireDocker = process.env.SLICE_CHECK_REQUIRE_DOCKER === '1';
let runnable = tests;
let skipped = false;

if (!docker) {
  runnable = tests.filter((file) => !needsDocker(file));
  skipped = true;
  log(`\n!! SKIPPED Docker-backed tests (Docker unreachable at ${DOCKER_SOCKET}): ${dockerTests.join(' ')}`);
  log('!! The controller runs them on the host. Do not treat this skip as a pass of those tests.');
}

const testStatus = runnable.length > 0
  ? run('vitest', ['node_modules/vitest/vitest.mjs', 'run', '--configLoader', 'runner', ...runnable]).status ?? 1
  : 0;
const lintStatus = lintable.length > 0
  ? run('eslint', ['node_modules/eslint/bin/eslint.js', '--max-warnings=0', ...lintable]).status ?? 1
  : 0;

log('\n== tsc: node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json');
const tsc = spawnSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.json'],
  { encoding: 'utf8' }
);
const tscErrors = `${tsc.stdout ?? ''}${tsc.stderr ?? ''}`
  .split('\n')
  .filter((line) => /error TS\d+/u.test(line))
  .filter((line) => !FEATURE_TESTS.some((test) => line.startsWith(test)));
for (const line of tscErrors) {
  log(line);
}
const tscStatus = tscErrors.length === 0 && tsc.error === undefined ? 0 : 1;
log(
  tscStatus === 0
    ? 'tsc: no errors outside the protected feature tests'
    : `tsc: ${tscErrors.length} error(s)`
);

const skipStatus = skipped && requireDocker ? 1 : 0;
process.exit(
  testStatus === 0 && lintStatus === 0 && tscStatus === 0 && skipStatus === 0
    ? 0
    : 1
);
