import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verify } from '../src/verify.js';
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const before = '2026-01-01T12:00:00.000Z';
const at = '2026-01-01T12:01:00.000Z';
const later = '2026-01-01T12:00:30.000Z';
const run = (scope, exitCode, finishedAt = before) => ({
  version: 1,
  scope,
  exitCode,
  finishedAt,
});
function workspace(context) {
  const cwd = mkdtempSync(join(tmpdir(), 'test-claim-check-'));
  context.after(() =>
    rmSync(cwd, {
      force: true,
      recursive: true,
    }),
  );
  return {
    path: (file) => join(cwd, file),
    write: (file, value) => writeFileSync(join(cwd, file), value),
    execute: (...args) =>
      spawnSync(process.execPath, [cli, ...args], {
        cwd,
        encoding: 'utf8',
      }),
  };
}
test('the recorder captures a failed command and the verifier reports a contradiction', (context) => {
  const work = workspace(context);
  const recorded = work.execute(
    'record',
    'run.json',
    '--scope',
    'all',
    '--',
    process.execPath,
    '-e',
    'process.exit(7)',
  );
  assert.equal(recorded.status, 7, recorded.stderr);
  const runText = readFileSync(work.path('run.json'), 'utf8');
  const evidence = JSON.parse(runText);
  assert.deepEqual(Object.keys(evidence), [
    'version',
    'finishedAt',
    'scope',
    'exitCode',
  ]);
  assert.equal(evidence.exitCode, 7);
  assert.equal(
    work.execute('record', 'run.json', '--scope', 'all', '--', process.execPath)
      .status,
    2,
  );
  assert.equal(readFileSync(work.path('run.json'), 'utf8'), runText);
  work.write('summary.md', '## Handoff\n\nAll tests passed.\n');
  const claimTime = new Date(Date.parse(evidence.finishedAt) + 1).toISOString();
  const result = work.execute(
    'verify',
    'summary.md',
    '--at',
    claimTime,
    'run.json',
  );
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).claims[0], {
    line: 3,
    scope: 'all',
    evidence,
    status: 'contradicted',
    reason: 'A test run in scope exited nonzero.',
  });
});
test('verify uses the latest eligible full run and excludes evidence at claim time', (context) => {
  const work = workspace(context);
  work.write('summary.md', 'All tests passed.');
  work.write('first.json', JSON.stringify(run('all', 1)));
  work.write('second.json', JSON.stringify(run('all', 0, later)));
  work.write('simultaneous.json', JSON.stringify(run('all', 1, at)));
  const result = work.execute(
    'verify',
    'summary.md',
    '--at',
    at,
    'first.json',
    'second.json',
    'simultaneous.json',
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).claims[0].status, 'confirmed');
  const simultaneous = work.execute(
    'verify',
    'summary.md',
    '--at',
    at,
    'simultaneous.json',
  );
  assert.equal(simultaneous.status, 1);
  assert.equal(JSON.parse(simultaneous.stdout).claims[0].status, 'unconfirmed');
});
test('scoped evidence cannot confirm a wider claim', () => {
  const evidence = [run('tests/auth', 0)];
  assert.equal(
    verify('All tests passed.', at, evidence)[0].status,
    'scope_mismatch',
  );
  assert.equal(
    verify('Tests passed in `tests/auth/login.test.ts`.', at, evidence)[0]
      .status,
    'confirmed',
  );
  assert.equal(
    verify('Tests passed in `tests`.', at, evidence)[0].status,
    'scope_mismatch',
  );
  assert.equal(
    verify('Tests passed in `tests/api`.', at, evidence)[0].status,
    'unconfirmed',
  );
  assert.equal(
    verify('Tests passed in `tests/auth`.', at, [run('all', 1)])[0].status,
    'unconfirmed',
  );
});
test('a later subset run or a conflicting timestamp cannot silently confirm a full suite', () => {
  const text = 'All tests passed.';
  assert.equal(
    verify(text, at, [run('all', 0), run('tests/auth', 0, later)])[0].status,
    'scope_mismatch',
  );
  assert.equal(
    verify(text, at, [run('all', 0), run('tests/auth', 1, later)])[0].status,
    'contradicted',
  );
  assert.equal(
    verify(text, at, [run('all', 0), run('all', 1)])[0].status,
    'unconfirmed',
  );
});
test('examples, questions, and conditional statements are skipped', () => {
  const text = [
    '> All tests passed.',
    '```md',
    'All tests passed.',
    '```',
    'If all tests passed, deploy.',
    'All tests passed?',
    'Example: `All tests passed.`',
    'All tests passed. Build succeeded.',
  ].join('\n');
  const claims = verify(text, at, [run('all', 0)]);
  assert.equal(claims.length, 1);
  assert.equal(claims[0].line, 8);
  assert.deepEqual(
    verify('An open example:\n```md\nAll tests passed.', at, [run('all', 0)]),
    [],
  );
  assert.equal(
    verify('89 tests passed.', at, [run('all', 0)])[0].status,
    'unconfirmed',
  );
  assert.equal(
    verify('All tests passed in `tests/foo bar`.', at, [run('all', 0)])[0]
      .status,
    'unconfirmed',
  );
});
test('invalid inputs and a summary without claims cannot pass', (context) => {
  const work = workspace(context);
  work.write('summary.md', 'Updated the authentication flow.');
  work.write(
    'invalid.json',
    JSON.stringify(run('all', 0, '2026-02-31T12:00:00Z')),
  );
  work.write('valid.json', JSON.stringify(run('all', 0)));
  const invalid = work.execute(
    'verify',
    'summary.md',
    '--at',
    at,
    'invalid.json',
  );
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /incomplete or invalid/);
  const noClaims = work.execute(
    'verify',
    'summary.md',
    '--at',
    at,
    'valid.json',
  );
  assert.equal(noClaims.status, 1);
  assert.deepEqual(JSON.parse(noClaims.stdout), {
    claims: [],
  });
});

test('negative or hypothetical statements are never reported as passing claims', () => {
  const text = [
    'No tests passed.',
    'Zero tests passed.',
    'None of the tests passed.',
    'Assuming all tests passed, merge it.',
    'All tests passed.',
  ].join('\n');
  assert.deepEqual(
    verify(text, at, [run('all', 0)]).map((claim) => claim.line),
    [5],
  );
});

test('one recorded path cannot confirm a combined or unsupported scope', () => {
  const text = [
    'Tests passed in `tests/auth` and `tests/billing`.',
    'Tests passed in tests/auth+tests/billing.',
    'Unit tests passed.',
    'Tests passed in `tests/auth`.',
  ].join('\n');
  assert.deepEqual(
    verify(text, at, [run('tests/auth', 0)]).map((claim) => claim.status),
    ['unconfirmed', 'unconfirmed', 'unconfirmed', 'confirmed'],
  );
});

test('a longer closing fence restores prose and keeps claim line numbers', () => {
  const text = [
    '~~~text',
    'All tests passed.',
    '~~~~',
    '',
    'All tests passed.',
  ].join('\n');
  assert.deepEqual(
    verify(text, at, [run('all', 0)]).map((claim) => claim.line),
    [5],
  );
  assert.deepEqual(
    verify(text.replaceAll('\n', '\r\n'), at, [run('all', 0)]).map(
      (claim) => claim.line,
    ),
    [5],
  );
});
