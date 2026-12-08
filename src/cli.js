#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { open, readFile } from 'node:fs/promises';
import { parseEvidence, validScope, validTimestamp, verify } from './verify.js';
const usage = `Test Claim Check checks test-pass claims against local command records.

  test-claim-check record <output.json> --scope <all|path> -- <command> [args...]
  test-claim-check verify <summary.md> --at <UTC timestamp> <run.json> [more.json...]`;
async function record(args) {
  const [output, scopeFlag, scope, separator, command, ...commandArgs] = args;
  if (
    !output ||
    scopeFlag !== '--scope' ||
    !scope ||
    !validScope(scope) ||
    separator !== '--' ||
    !command
  ) {
    throw new Error('Expected an output path, scope, and test command.');
  }
  const file = await open(output, 'wx', 0o600);
  try {
    const result = spawnSync(command, commandArgs, {
      stdio: 'inherit',
      shell: false,
    });
    if (result.error || result.status === null) {
      throw new Error(
        'The command did not return an exit code. The empty evidence file is unusable.',
      );
    }
    const run = {
      version: 1,
      finishedAt: new Date().toISOString(),
      scope,
      exitCode: result.status,
    };
    await file.writeFile(`${JSON.stringify(run, null, 2)}\n`);
    return result.status;
  } finally {
    await file.close();
  }
}
async function check(args) {
  const [summary, flag, claimedAt, ...paths] = args;
  if (
    !summary ||
    flag !== '--at' ||
    !validTimestamp(claimedAt) ||
    paths.length === 0
  ) {
    throw new Error(
      'Expected a summary path, a UTC timestamp with --at, and at least one evidence file.',
    );
  }
  const text = await readFile(summary, 'utf8');
  if (text.length > 20_000)
    throw new Error('Pass a handoff summary of at most 20,000 characters.');
  const runs = await Promise.all(
    paths.map(async (path, i) =>
      parseEvidence(await readFile(path, 'utf8'), `Evidence file ${i + 1}`),
    ),
  );
  const claims = verify(text, claimedAt, runs);
  console.log(
    JSON.stringify(
      {
        claims,
      },
      null,
      2,
    ),
  );
  return claims.length > 0 &&
    claims.every((claim) => claim.status === 'confirmed')
    ? 0
    : 1;
}
const [command, ...args] = process.argv.slice(2);
try {
  switch (command) {
    case undefined:
    case '--help':
    case '-h':
      console.log(usage);
      break;
    case 'record':
      process.exitCode = await record(args);
      break;
    case 'verify':
      process.exitCode = await check(args);
      break;
    default:
      throw new Error('Unknown command. Run test-claim-check --help.');
  }
} catch (error) {
  console.error(
    `test-claim-check: ${error instanceof Error ? error.message : 'Unexpected error.'}`,
  );
  process.exitCode = 2;
}
