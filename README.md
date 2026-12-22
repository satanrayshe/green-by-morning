# green-by-morning

An overnight crew of Omega agents for the SonarQube issues nobody dares touch: cognitive complexity (S3776) and nested ternaries (S3358). A green quality gate says the code is cleaner. It does not say the code still does the same thing. So before a function is refactored, the crew records what it does today, checks that those recordings fail when the function is broken, and only then lets a fresh Tirion session refactor it. A change is merged only when the existing tests, the SonarQube quality gate and the recordings all pass. Otherwise it is refused and the morning report says why.

## Status (23 December 2026)
- The crew is built and runs on GitHub Actions.
- Verified so far in DRY RUNS only: real clone of the target, real Tirion sessions, real StrykerJS, real tests and pins; nothing pushed, no pull request, no SonarQube scan.
- The real night (pull requests, SonarQube quality gate, merge or refusal) has not run yet. This README is updated when it has. Until then there are no merged pull requests and no shadow-table numbers.

## How one function is handled
Target: satanrayshe/lossless-json, a fork of josdejong/lossless-json. Nothing is ever sent to the upstream project. Rules in scope: typescript:S3776 and typescript:S3358.
1. Scout: scans the target's main branch with SonarQube, reads the open findings, groups them by function, takes the smallest function first.
2. Pin: a Tirion session writes tests that record what the function returns today (up to 50 cases). They must pass on the unchanged code.
3. Bite: StrykerJS changes the function on purpose and runs only the pins. Below a bite score of 60% the pins are strengthened once; if still below, the function is refused.
4. Fix: a fresh Tirion session refactors the function in a separate checkout that never contains the pins.
5. Check: the project's own tests, the pins, and the SonarQube quality gate on a pull request in the fork (default "Sonar way" gate, never changed). One retry, with the failure text sent back to a new session.
6. Decide: merge with an evidence comment, or refuse, comment why, and label the pull request needs-human.
7. Report: ledger line per step, a continuous log, a morning report in markdown.
Each function is one Omega workflow (@future-agi/omega-core 1.4.2). Steps 2 to 6 are separate steps with a checkpoint saved before each.

## Evidence
| What | Where to look |
| --- | --- |
| The whole crew on two real functions (dry run), three chained jobs | runs/night-51148911131/night-shift.log and https://github.com/satanrayshe/green-by-morning/actions/runs/51148911131 |
| A job cut off in the middle of the fix step, picked up by a fresh machine from the checkpoint; pin and bite were not repeated | runs/night-51151682691/night-shift.log (lines 01:11 to 01:12 IST) and https://github.com/satanrayshe/green-by-morning/actions/runs/51151682691 |
| What was recorded for a function | runs/night-51151682691/issues/utils-compareNumber/record.json |
| The pins a session wrote | runs/night-51151682691/issues/utils-compareNumber/pin.test.ts |
| The change a session made | runs/night-51151682691/issues/utils-compareNumber/fix-1.patch |
| The exact briefs sent to Tirion | runs/night-51151682691/issues/utils-compareNumber/sessions/pin.prompt.md and fix-1.prompt.md |
| Morning report of a dry run | runs/night-51151682691/morning-report.md |
| Ledger | runs/night-51151682691/ledger.jsonl |

In that dry run, 39 pins passed on the unchanged code and noticed 36 of 49 deliberate changes (bite score 73.47%).

## Shadow table
Every attempt is judged twice from the same results, with no extra model calls: as a crew that trusts the tests and the quality gate alone would judge it, and as this crew judges it, with the pins on top. The table appears in each morning report. It has no real numbers yet because the real night has not run. Passing pins are evidence that behaviour held on the recorded cases, nothing more.

## Pull the plug yourself
No key needed.
```bash
git clone https://github.com/satanrayshe/green-by-morning.git
cd green-by-morning
npm ci
npm run plug
```
It runs the crew's own checkpoint-and-resume code (src/crew.ts) over five placeholder steps of four seconds each (pin, bite, fix, check, decide). Kill it at any moment (Ctrl+C, or kill -9 from another terminal). Run `npm run plug` again: it says "found a checkpoint: resuming". When it ends, `.plug-demo/steps-done.txt` lists each step exactly once. Delete the folder `.plug-demo` to start again.
Honest detail: steps that finished are never run again; the step that was running when the plug was pulled starts again from its beginning.
Tested from a clean clone on Linux, killed with SIGKILL twice.
In a real night the same thing happens between machines: the workflow is three chained jobs; the first two are cut off by a time limit on purpose and the next job continues from the state branch.

## Running a night
- Workflow: .github/workflows/night-shift.yml (three jobs that call .github/workflows/shift-job.yml). Inputs: minutes, job_minutes, slot_minutes, max_issues, dry_run, model.
- Secrets: GEMINI_API_KEY (Tirion sessions), SONAR_TOKEN (scan and gate), NIGHT_TOKEN (fine-grained token for the target repository: contents and pull requests).
- Without a personal token: copy samples/run-inside-the-target.yml into the target repository; it uses that repository's built-in token.
- dry_run=true pushes nothing, opens no pull request and runs no scan; findings then come from samples/findings.lossless-json.json.
- State is committed to the branch shift-state before every step. An empty file named STOP in the night's state folder stops new work.
- The crew paces itself: one function per slot, and a "patrol" log line every few minutes while it waits.

## What is here
| File | What it does |
| --- | --- |
| src/night.ts | the night loop: take a function, work it, wait for the slot, hand over, report |
| src/crew.ts | one Omega workflow per function, checkpoint before each step, resume |
| src/scout.ts | scan, read findings, build the queue |
| src/pinStep.ts, src/vault.ts | write pins, keep them out of the fix checkout, run them |
| src/bite.ts | StrykerJS configuration and bite score |
| src/fixStep.ts, src/briefs.ts | the fresh fixing session and the briefs it gets |
| src/checkStep.ts, src/gate.ts, src/sonar.ts | tests, pins, SonarQube scan and quality gate through the API |
| src/decideStep.ts, src/github.ts | merge or refuse, comment, label |
| src/report.ts, src/issue.ts, src/shift.ts, src/state.ts | records, shadow table, morning report, state branch |
| src/tirion.ts, src/exec.ts, src/checkout.ts, src/target.ts, src/context.ts | running Tirion headless, processes, checkouts, finding a function's lines, settings |
| src/plug.ts | the pull-the-plug demo |
| tests/ | one test file per module |

## Checks
npm run typecheck and npm run test:coverage (thresholds in vitest.config.ts). CI runs both on Linux, then a SonarQube scan when SONAR_TOKEN is set.

## Limits
- One target repository, two rules, TypeScript functions only.
- Pins record return values for chosen inputs; behaviour outside the recorded cases is not checked.
- Free-tier model quota caps a night at roughly eight functions.
- A function that cannot be pinned well enough is refused, not fixed.
- Real pull requests and the SonarQube gate on them have not been exercised yet (see Status).

## Tools
Tirion (0.5.0.983) wrote all the code in this repository and runs the pin and fix sessions at night. Omega (@future-agi/omega-core 1.4.2) runs each function as a checkpointed workflow. SonarQube Cloud finds the issues and judges every pull request. Tirion's sessions used Google Gemini free-tier models (mostly gemini-3.5-flash-lite; some sessions on gemini-3.1-flash-lite, gemini-4-hydrogen and gemini-helium).

## Licence
MIT, see LICENSE.
