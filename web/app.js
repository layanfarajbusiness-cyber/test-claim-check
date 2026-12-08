import example from './example.js';
import { parseEvidence, validTimestamp, verify } from './verify.js';

const form = document.querySelector('#review-form');
const summary = document.querySelector('#summary');
const editor = document.querySelector('#editor');
const lineNumbers = document.querySelector('#line-numbers');
const time = document.querySelector('#time');
const files = document.querySelector('#files');
const fileSelection = document.querySelector('#file-selection');
const error = document.querySelector('#form-error');
const resultCount = document.querySelector('#result-count');
const empty = document.querySelector('#empty');
const emptyTitle = document.querySelector('#empty-title');
const emptyNote = document.querySelector('#empty-note');
const reportTitle = document.querySelector('#report-title');
const filters = document.querySelector('#filters');
const filterAll = document.querySelector('#filter-all');
const filterReview = document.querySelector('#filter-review');
const results = document.querySelector('#results');
const chooseFiles = document.querySelector('#choose-files');
const sample = document.querySelector('#sample');

const labels = {
  confirmed: 'Confirmed',
  contradicted: 'Contradicted',
  scope_mismatch: 'Scope mismatch',
  unconfirmed: 'Unconfirmed',
};

const editorStyle = getComputedStyle(editor);
const lineHeight = parseFloat(editorStyle.getPropertyValue('--line-height'));
const editorPadding = parseFloat(editorStyle.getPropertyValue('--editor-pad'));

let sampleEvidence;
let reviewId = 0;
let lineCount = 1;
let findingsByLine = new Set();
let selectedLine;

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function renderGutter() {
  const scrolled = summary.scrollTop;
  const first = Math.floor(scrolled / lineHeight) + 1;
  const last = Math.min(
    lineCount,
    first + Math.ceil(summary.clientHeight / lineHeight),
  );
  const visible = document.createDocumentFragment();

  for (let line = first; line <= last; line += 1) {
    const number = element('span', line, 'line-number');
    number.classList.toggle('has-finding', findingsByLine.has(line));
    number.classList.toggle('selected', line === selectedLine);
    visible.append(number);
  }

  lineNumbers.replaceChildren(visible);
  lineNumbers.style.transform = `translateY(${(first - 1) * lineHeight - scrolled}px)`;
  editor.classList.toggle('marked', selectedLine !== undefined);
  if (selectedLine !== undefined) {
    const top = editorPadding + (selectedLine - 1) * lineHeight - scrolled;
    editor.style.setProperty('--mark-top', `${top}px`);
  }
}

function updateSource() {
  lineCount = summary.value.split('\n').length;
  renderGutter();
}

function clearError() {
  error.hidden = true;
  error.textContent = '';
}

function showError(message) {
  error.textContent = message;
  error.hidden = false;
}

function showEmpty(title, note) {
  emptyTitle.textContent = title;
  emptyNote.textContent = note;
  empty.hidden = false;
}

function applyFilter(onlyReview) {
  filterAll.setAttribute('aria-pressed', String(!onlyReview));
  filterReview.setAttribute('aria-pressed', String(onlyReview));

  let shown = 0;
  for (const card of results.children) {
    card.hidden = onlyReview && card.classList.contains('confirmed');
    if (!card.hidden) shown += 1;
  }
  results.hidden = shown === 0;
  if (shown === 0) {
    showEmpty(
      'Nothing needs review',
      'Every supported test-pass claim is backed by a matching record.',
    );
  } else {
    empty.hidden = true;
  }
}

filterAll.addEventListener('click', () => applyFilter(false));
filterReview.addEventListener('click', () => applyFilter(true));

function invalidate() {
  reviewId += 1;
  clearError();
  const wasReviewed = !filters.hidden || resultCount.textContent === '0 claims';
  if (wasReviewed) resultCount.textContent = 'Inputs changed';
  filters.hidden = true;
  findingsByLine.clear();
  selectedLine = undefined;
  results.replaceChildren();
  results.hidden = true;
  if (wasReviewed || resultCount.textContent === 'Inputs changed') {
    showEmpty(
      'Run review again',
      'The previous results were cleared when the inputs changed.',
    );
  } else {
    showEmpty(
      'No findings yet',
      'Add a handoff and its test records, then run a review.',
    );
  }
  renderGutter();
}

function revealLine(line) {
  const y = editorPadding + (line - 1) * lineHeight;
  if (
    y < summary.scrollTop ||
    y + lineHeight > summary.scrollTop + summary.clientHeight
  ) {
    summary.scrollTop = Math.max(0, y - lineHeight);
  }
  renderGutter();
}

function goToLine(line) {
  const lines = summary.value.split('\n');
  const start = lines
    .slice(0, line - 1)
    .reduce((offset, text) => offset + text.length + 1, 0);
  selectedLine = line;
  summary.focus();
  summary.setSelectionRange(start, start + lines[line - 1].length);
  summary.scrollLeft = 0;
  revealLine(line);
}

function evidenceFor(claim) {
  const details = element('dl', '', 'run-details');
  const sameScope = claim.evidence?.scope === claim.scope;
  const fields = [
    [
      sameScope ? 'Test scope' : 'Claimed scope',
      claim.scope === 'all' ? 'Full suite' : claim.scope,
    ],
  ];
  if (claim.evidence) {
    if (!sameScope) {
      fields.push([
        'Recorded scope',
        claim.evidence.scope === 'all' ? 'Full suite' : claim.evidence.scope,
      ]);
    }
    fields.push(
      ['Exit code', claim.evidence.exitCode],
      [
        'Run finished',
        claim.evidence.finishedAt
          .replace('T', ' ')
          .replace(/(?:\.000)?Z$/, ' UTC'),
      ],
    );
  }
  for (const [label, value] of fields) {
    const field = element('div', '');
    field.append(element('dt', label), element('dd', value));
    details.append(field);
  }
  return details;
}

function display(claims, handoff) {
  const lines = handoff.split('\n');
  const confirmed = claims.filter(
    (claim) => claim.status === 'confirmed',
  ).length;
  results.replaceChildren();
  if (claims.length === 0) {
    resultCount.textContent = '0 claims';
    showEmpty(
      'No test-pass claims found',
      'Try a direct statement such as “All tests passed.”',
    );
    return;
  }

  resultCount.textContent = `${confirmed} confirmed`;
  findingsByLine = new Set(claims.map((claim) => claim.line));
  const findings = document.createDocumentFragment();
  for (const claim of claims) {
    const card = element('li', '', `finding ${claim.status}`);
    const heading = element('div', '', 'finding-heading');
    heading.append(
      element('h3', lines[claim.line - 1].trim()),
      element('span', labels[claim.status], `status ${claim.status}`),
    );

    const footer = element('div', '', 'finding-footer');
    const button = element('button', `Go to line ${claim.line}`, 'button');
    button.type = 'button';
    button.addEventListener('click', () => goToLine(claim.line));
    footer.append(button);

    card.append(
      heading,
      element('p', claim.reason, 'reason'),
      evidenceFor(claim),
      footer,
    );
    findings.append(card);
  }
  results.append(findings);

  filterAll.textContent = `All findings (${claims.length})`;
  filterReview.textContent = `Needs review (${claims.length - confirmed})`;
  filters.hidden = false;
  applyFilter(false);
  selectedLine = (
    claims.find((claim) => claim.status !== 'confirmed') ?? claims[0]
  ).line;
  revealLine(selectedLine);
}

form.addEventListener('input', (event) => {
  if (event.target === summary) lineCount = summary.value.split('\n').length;
  invalidate();
});

summary.addEventListener('scroll', renderGutter);
new ResizeObserver(renderGutter).observe(summary);
updateSource();

chooseFiles.addEventListener('click', () => files.click());

files.addEventListener('change', () => {
  sampleEvidence = undefined;
  fileSelection.textContent =
    files.files.length === 0
      ? 'No records selected'
      : files.files.length === 1
        ? files.files[0].name
        : `${files.files.length} records`;
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  invalidate();
  const id = reviewId;
  const handoff = summary.value;
  const claimedAt = time.value.trim();
  const selected = [...files.files];
  try {
    if (!validTimestamp(claimedAt)) {
      throw new Error(
        'Enter the handoff time in UTC, for example 2026-01-01T12:01:00Z.',
      );
    }
    if (selected.length > 50 || selected.some((file) => file.size > 64_000)) {
      throw new Error('Choose at most 50 evidence files, each under 64 KB.');
    }
    const records = sampleEvidence
      ? [sampleEvidence]
      : await Promise.all(
          selected.map(async (file) =>
            parseEvidence(await file.text(), file.name),
          ),
        );
    if (records.length === 0)
      throw new Error('Choose at least one test run record.');
    if (id === reviewId) {
      display(verify(handoff, claimedAt, records), handoff);
      if (window.matchMedia('(max-width: 860px)').matches) {
        reportTitle.focus({ preventScroll: true });
        reportTitle.scrollIntoView({ block: 'start' });
      }
    }
  } catch (issue) {
    if (id === reviewId) showError(issue.message);
  }
});

function loadExample() {
  invalidate();
  sampleEvidence = parseEvidence(example.evidence);
  summary.value = example.handoff;
  summary.scrollTop = 0;
  summary.scrollLeft = 0;
  updateSource();
  time.value = '2026-01-01T12:01:00Z';
  files.value = '';
  fileSelection.textContent = 'auth-run.json (example)';
  display(verify(summary.value, time.value, [sampleEvidence]), summary.value);
}

sample.addEventListener('click', loadExample);
if (new URLSearchParams(window.location.search).get('example') === '1') {
  loadExample();
}
