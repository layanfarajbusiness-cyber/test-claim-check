<img src="web/assets/mark.svg" alt="" width="52" height="52">

# Test Claim Check

**Check test-pass claims in coding handoffs against the scope, finish time, and exit code of recorded test runs.**

A pull request says “All tests passed.” The attached record shows a successful run of `tests/auth`. That supports the auth result. The full-suite claim still needs evidence. Test Claim Check flags the difference and points to the exact line in the handoff.

Use it when reviewing a pull request, checking a coding agent’s summary, or passing work to another developer. It runs locally on Node.js 24+ with no npm dependencies.

## What it catches

| Problem | What the reviewer sees |
| --- | --- |
| A subset passed and the handoff claims a full-suite pass | **Scope mismatch**, with the claimed and recorded scopes side by side. |
| A run within the claimed scope exited nonzero | **Contradicted**, with the run’s exit code and finish time. |
| The matching run finished at or after the handoff time | **Unconfirmed**. Only earlier runs are eligible. |
| Two relevant records at the same time disagree | **Unconfirmed**, so the reviewer can resolve the conflict. |
| An eligible passing run covers the claim | **Confirmed**, with the supporting record attached to the finding. |

## Try the example

From a checkout, run:

```sh
npm run review
```

Open [the local landing page](http://127.0.0.1:4315/) and choose **Try the example**. The handoff has three claims and one auth run. The auth claim is confirmed, the full-suite claim is too broad, and the billing claim has no matching run.

![Reviewer showing the handoff, each finding, and its available evidence](docs/images/desktop-review.png)

## Review a real handoff

1. **Record the test run.** From your project, wrap the test command you would normally run. The scope is `all` for the whole suite, or a repository-relative path such as `tests/auth` for a subset.

   ```sh
   node /path/to/test-claim-check/src/cli.js record test-claim-check-run-1.json \
     --scope all -- npm test
   ```

   Use a new filename for each run. The recorder saves the exit code even when the test command returns nonzero. It forwards that exit code and leaves existing files alone.

2. **Write the handoff.** Start with the [handoff template](template/handoff.md). Use one claim per line. A complete run can be described as “All tests passed.” For a subset, write “Tests passed in `tests/auth`.” Keep the time you wrote the handoff in UTC.

3. **Compare the evidence.** Paste the handoff into the reviewer, enter its time, and choose one or more JSON records for the same project and revision. Findings show the evidence directly. Use **Needs review** to focus on gaps and **Go to line** to select the original statement.

The recorder produces a small, versioned JSON file. Here is the bundled [example record](examples/auth-run.json).

```json
{
  "version": 1,
  "finishedAt": "2026-01-01T12:00:00.000Z",
  "scope": "tests/auth",
  "exitCode": 0
}
```

### Review from the terminal

The CLI uses the same verifier as the browser and prints a JSON report. Reproduce the bundled example with:

```sh
node src/cli.js verify examples/handoff.md \
  --at 2026-01-01T12:01:00Z examples/auth-run.json
```

Pass additional record paths after the first to include multiple runs. The handoff timestamp accepts UTC with seconds or milliseconds and a trailing `Z`.

| Exit code | Meaning |
| --- | --- |
| `0` | At least one supported claim was found, and every detected claim was confirmed. |
| `1` | No supported claim was found, or at least one finding needs review. The bundled example exits `1`. |
| `2` | The request could not be checked because of invalid input or an I/O error. |

## How it evaluates a claim

1. It scans Markdown prose for common English test-pass statements and retains the original line numbers. Quoted Markdown blocks, fenced code, inline code used as an example, and common negative or hypothetical statements are skipped.
2. It extracts the claimed scope. An unqualified pass is checked against the full suite. Explicit paths can narrow a claim to a folder or file. Exact counts and combined scopes can be flagged as unsupported.
3. It considers recordings that finished strictly before the handoff. For each claim it uses the most recent records with overlapping scopes. A newer subset run cannot stand in for the whole suite, and a failed wider run alone cannot tell you whether a specific narrower scope passed.
4. It reports the outcome and, when there is a specific matching record, includes that evidence. Unrecognized wording can produce an empty report, so an empty result never passes the CLI check.

## Repository structure

| Path | Responsibility |
| --- | --- |
| [`src/cli.js`](src/cli.js) | Runs an explicitly supplied test command, writes the record, and exposes terminal verification. |
| [`src/verify.js`](src/verify.js) and [`src/sentences.js`](src/sentences.js) | Validate UTC timestamps and JSON records, extract supported claims, and compare time, scope, and exit code. |
| [`web/`](web/) | Contains the landing page, browser reviewer, shared styles, and [local server](web/server.js). The server binds to loopback and serves a fixed set of assets. |
| [`examples/`](examples/) and [`template/handoff.md`](template/handoff.md) | Provide a reproducible demo and a blank handoff for your workflow. |
| [`test/`](test/) | Covers recording and CLI exits, scope matching, timing conflicts, invalid evidence, and parser edge cases. |

The browser and CLI share the same verification module. The browser reads selected files and evaluates them in the tab. There is no backend API for submitting or storing handoffs.

## What the evidence can establish

The verifier checks **the records you give it**. Records are unsigned, the scope is supplied by the person or system recording the run, and the file does not establish which commit ran. A zero exit code may include skipped tests or come from a command that masks failure. Use a runner you trust, run it directly, and choose records for the revision named in the handoff.

The recorder starts the command with your normal permissions and stores only format version, finish time, declared scope, and exit code. It does not collect source code, arguments, or test output. The browser reviewer blocks background connections and keeps the handoff and records in the tab. Examples use synthetic data. Review recorded paths before sharing a file.

## Develop and test

```sh
npm test
```

To use a different local port, set `TEST_CLAIM_CHECK_PORT` when you start the server. Geist is bundled with its [font license](web/assets/GEIST-OFL.txt).

## Costs and licensing

The checkout runs on your own machine. It contains no cloud deployment, hosted automation, billing integration, telemetry, account credentials, or paid-service keys. The command you explicitly record runs with the machine’s normal permissions and may use services configured on that machine.

The application is available under the [MIT License](LICENSE). The bundled Geist fonts remain under their [SIL Open Font License](web/assets/GEIST-OFL.txt).
