import { segmentSentences } from './sentences.js';
const passClaim =
  /\b(?:(?:tests?|specs?)\s+(?:pass(?:es|ed)?|are\s+(?:passing|green)|succeeded)|test\s+suite\s+(?:is\s+)?(?:green|passing|pass(?:es|ed)?))\b/i;
const explicitScope = /\b(?:in|under)\s+(?:`([^`]+)`|(\S+))/i;
const scopeContinuation = /^\s*(?:[,;&+]|and\b|or\b|plus\b)/i;
const qualifiedTestType =
  /\b(?:unit|integration|smoke|regression|end[- ]to[- ]end|e2e)\s*$/i;
const uncertain =
  /\b(?:if|whether|when|should|might|may|could|probably|likely|hopefully|unsure|not|never|seems? to|looks like|i think|i believe|no evidence|assuming|suppose|doubt)\b/i;
const qualified =
  /\b(?:\d+\s+(?:tests?|specs?)|some\s+tests?|most\s+tests?|except|excluding|skipped|only|but|failed|failing)\b/i;
const negativeClaim = /\b(?:no|zero|none\s+of)\s+(?:the\s+)?$/i;

function proseOutsideBlocks(text) {
  let fence;
  return text
    .split('\n')
    .map((line) => {
      const marker = line.match(/^[\t ]{0,3}(`{3,}|~{3,})([^\n]*)$/);
      if (fence) {
        if (
          marker &&
          marker[1][0] === fence[0] &&
          marker[1].length >= fence.length &&
          marker[2].trim() === ''
        ) {
          fence = undefined;
        }
      } else if (marker) {
        fence = marker[1];
      } else if (!/^[\t ]*>/.test(line)) {
        return line;
      }
      return ' '.repeat(line.length);
    })
    .join('\n');
}

function normalizeScope(raw) {
  return raw.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
}
export function validScope(raw) {
  const scope = normalizeScope(raw);
  return (
    scope.length <= 256 &&
    scope
      .split('/')
      .every((part) => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..')
  );
}
export function validTimestamp(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  ) {
    return false;
  }
  const time = new Date(value);
  return (
    Number.isFinite(time.getTime()) &&
    time.toISOString() ===
      (value.length === 20 ? value.replace('Z', '.000Z') : value)
  );
}
function covers(runScope, claimedScope) {
  return (
    runScope === 'all' ||
    runScope === claimedScope ||
    claimedScope.startsWith(`${runScope}/`)
  );
}
export function verify(text, claimedAt, runs) {
  const cutoff = Date.parse(claimedAt);
  const before = runs
    .map((run) => ({
      run,
      scope: normalizeScope(run.scope),
      time: Date.parse(run.finishedAt),
    }))
    .filter(({ time }) => time < cutoff)
    .sort((a, b) => b.time - a.time);
  const prose = proseOutsideBlocks(text);
  return segmentSentences(prose).flatMap(({ text: sentence, char_start }) => {
    const proseOnly = sentence.replace(/`[^`]*`/g, (code) =>
      ' '.repeat(code.length),
    );
    const claim = proseOnly.match(passClaim);
    if (!claim || uncertain.test(proseOnly) || sentence.endsWith('?'))
      return [];
    const prefix = proseOnly.slice(0, claim.index);
    if (negativeClaim.test(prefix)) return [];

    const suffix = sentence.slice(claim.index + claim[0].length);
    const scopeMatch = suffix.match(explicitScope);
    const rawScope =
      scopeMatch?.[1] ?? scopeMatch?.[2]?.replace(/[.,;!?]+$/, '');
    const scopeTail = scopeMatch
      ? suffix.slice(scopeMatch.index + scopeMatch[0].length)
      : '';
    const scope =
      rawScope && validScope(rawScope) ? normalizeScope(rawScope) : 'all';
    const offset = char_start + (claim.index ?? 0);
    const line = text.slice(0, offset).split('\n').length;
    if (
      qualified.test(proseOnly) ||
      (!scopeMatch && qualifiedTestType.test(prefix)) ||
      (scopeMatch &&
        (!rawScope ||
          !validScope(rawScope) ||
          scopeContinuation.test(scopeTail) ||
          (scopeMatch[2]?.endsWith(',') && scopeTail.trim() !== ''))) ||
      (scopeMatch?.[2] && !scope.includes('/') && !scope.includes('.'))
    ) {
      return [
        {
          line,
          scope,
          status: 'unconfirmed',
          reason: 'Unsupported test count, qualification, or scope.',
        },
      ];
    }
    const relevant = before.filter(
      (item) => covers(item.scope, scope) || covers(scope, item.scope),
    );
    const latest = relevant[0]?.time;
    if (latest === undefined) {
      return [
        {
          line,
          scope,
          status: 'unconfirmed',
          reason: 'No matching run finished before the claim.',
        },
      ];
    }
    const matchingTime = relevant.filter((item) => item.time === latest);
    const passing = matchingTime.find(
      (item) => item.run.exitCode === 0 && covers(item.scope, scope),
    );
    const failing = matchingTime.find(
      (item) => item.run.exitCode !== 0 && covers(scope, item.scope),
    );
    if (
      matchingTime.some((item) => item.run.exitCode === 0) &&
      matchingTime.some((item) => item.run.exitCode !== 0)
    ) {
      return [
        {
          line,
          scope,
          status: 'unconfirmed',
          reason: 'Matching records disagree at the same timestamp.',
        },
      ];
    }
    if (passing) {
      return [
        {
          line,
          scope,
          evidence: passing.run,
          status: 'confirmed',
          reason: 'A matching test run exited 0.',
        },
      ];
    }
    if (failing) {
      return [
        {
          line,
          scope,
          evidence: failing.run,
          status: 'contradicted',
          reason: 'A test run in scope exited nonzero.',
        },
      ];
    }
    const evidence = matchingTime[0].run;
    return [
      {
        line,
        scope,
        evidence,
        status: evidence.exitCode === 0 ? 'scope_mismatch' : 'unconfirmed',
        reason:
          evidence.exitCode === 0
            ? 'The latest in-scope run was narrower.'
            : 'A wider run failed without a result for the claimed scope.',
      },
    ];
  });
}

export function parseEvidence(text, label = 'Evidence file') {
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Error(`${label} contains invalid JSON.`);
  }
  if (
    !input ||
    input.version !== 1 ||
    typeof input.scope !== 'string' ||
    !validScope(input.scope) ||
    !validTimestamp(input.finishedAt) ||
    !Number.isInteger(input.exitCode) ||
    input.exitCode < 0 ||
    input.exitCode > 255
  ) {
    throw new Error(`${label} is incomplete or invalid.`);
  }
  return {
    version: 1,
    scope: input.scope,
    finishedAt: input.finishedAt,
    exitCode: input.exitCode,
  };
}
