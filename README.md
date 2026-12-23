# green-by-morning

An overnight crew of Omega agents for the SonarQube issues nobody dares touch: cognitive complexity (S3776) and nested ternaries (S3358). A green quality gate says the code is cleaner. It does not say the code still does the same thing. So before a function is refactored, the crew records what it does today, checks that those recordings fail when the function is broken, and only then lets a fresh Tirion session refactor it. A change is merged only when the existing tests, the SonarQube quality gate and the recordings all pass. Otherwise it is refused and the morning report says why.

![Pull request 1 in the target repository: SonarQube Cloud's quality gate verdict and the night crew's evidence comment](docs/night-pr1.png)

## Quickstart
No key needed, about two minutes.
```bash
git clone https://github.com/satanrayshe/green-by-morning.git
cd green-by-morning
npm ci
npm run plug
```
Press Ctrl+C part-way, then run `npm run plug` again. It prints "found a checkpoint: resuming" and finished steps are not run again. Details are under "Pull the plug yourself".

## Status (23 December 2026)
- The crew is built and has run one real night on GitHub Actions against satanrayshe/lossless-json: https://github.com/satanrayshe/lossless-json/actions/runs/51339700272
- First log line 18:38 IST, last log line 22:56 IST on 23 December 2026: 4 h 18 min unattended. Three chained jobs, hand-overs to a fresh machine at 20:07 and 21:36.
- 6 functions taken up, 6 merged, 0 refused, in six pull requests: https://github.com/satanrayshe/lossless-json/pulls?q=is%3Apr+is%3Amerged
- SonarQube findings in scope (S3776, S3358) on the target's main branch: 8 at the start, 0 at the end. The backlog ran out at 21:27; after that the crew only kept watch.
- 107 model requests on gemini-3.5-flash-lite (free tier).
- Shadow table: tests and the quality gate alone would have merged 6 of 6 attempts; with the pins on top, 6 of 6. The pins stopped nothing this night.
- A check done by hand after the night found that one merged change (pull request #4) did alter behaviour in a case the pins had not recorded. The crew's own report did not catch it. See "What went wrong".

| Function | Pull request | Pins | Bite score | Model requests | Result |
| --- | --- | --- | --- | --- | --- |
| compareNumber | [#1](https://github.com/satanrayshe/lossless-json/pull/1) | 51 | 41 of 49 (83.67%) | 14 | merged |
| stringifyArray | [#2](https://github.com/satanrayshe/lossless-json/pull/2) | 52 | 45 of 51 (88.24%) | 17 | merged |
| parseString | [#3](https://github.com/satanrayshe/lossless-json/pull/3) | 27 | 58 of 62 (93.55%) | 25 | merged |
| stringifyObject | [#4](https://github.com/satanrayshe/lossless-json/pull/4) | 18 | 41 of 44 (93.18%) | 17 | merged; behaviour changed in an unrecorded case |
| parseObject | [#5](https://github.com/satanrayshe/lossless-json/pull/5) | 58 | 56 of 56 (100%) | 20 | merged |
| stringifyValue | [#6](https://github.com/satanrayshe/lossless-json/pull/6) | 50 | 66 of 66 (100%) | 14 | merged |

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

## Rubric to evidence
| Criterion | What to look at | Where |
| --- | --- | --- |
| SonarQube | The scout scans main and reads findings through the API; every pull request is scanned and its gate read; the default "Sonar way" gate, never changed | src/scout.ts, src/gate.ts, src/sonar.ts; SonarQube Cloud's comment on each pull request; https://sonarcloud.io/project/overview?id=satanrayshe_lossless-json ; this repository in CI: https://sonarcloud.io/project/overview?id=satanrayshe_green-by-morning |
| Omega | One checkpointed workflow per function; resume on a fresh machine | src/crew.ts; runs/night-51339700272/night-shift.log (lines "picked up on a fresh machine"); runs/night-51151682691/night-shift.log lines 01:11 to 01:12 IST (dry-run rehearsal: cut in the middle of the fix step, pin and bite not repeated); `npm run plug` |
| Both tools together | SonarQube finds and judges the work, Omega carries it across machines, Tirion does it | runs/night-51339700272/night-shift.log, runs/night-51339700272/ledger.jsonl |
| Trust | Pins written before the change by a separate session, bite score, refusal path, shadow table, and the miss reported below | runs/night-51339700272/morning-report.md; runs/night-51339700272/issues/<function>/ (record.json, pin.test.ts, fix-1.patch, sessions/ with the exact briefs sent to Tirion); "What went wrong" below |
| An earlier start that found nothing | runs/night-51337616802/night-shift.log |

## Shadow table
Every attempt is judged twice from the same results, with no extra model calls: as a crew that trusts the project's tests and the quality gate alone would judge it, and as this crew judges it, with the pins on top. This night: 6 attempts, 6 would merge either way, the pins stopped 0. That is the measured result of one night on one small library. Passing pins are evidence that behaviour held on the recorded cases, nothing more; pull request #4 shows what that limit means.

## What went wrong
- The night was 4 h 18 min, not the six hours it was planned for. SonarQube Cloud was connected only on the last evening.
- The first start that evening was cancelled after 9 minutes (https://github.com/satanrayshe/lossless-json/actions/runs/51337616802). The scan worked but found 0 findings, because the free plan's default rule profile, "Sonar way core", does not contain S3776 or S3358. The organisation was switched to the built-in "Sonar way comprehensive" profile and the night was started again. The quality gate was never changed.
- The backlog ran out at 21:27. For the last hour and a half the crew had nothing to fix and only logged its patrol lines.
- Pull request #4 (stringifyObject) changed behaviour and was merged. Before the night, `stringify({ a: undefined }, null, 2)` returned "{\n\n}"; after it, "{}". The same happens for any object whose properties are all dropped when an indent is given. The new output matches JSON.stringify, but it is a change, and the 18 pins for that function did not record such a case. It was found after the night by comparing the library before and after on generated documents; nothing else differed. Next fix: every pin brief asks for an object whose properties are all dropped, with and without indent. The crew did not catch this. Its own morning report says "Nothing to report" under "What went wrong". The change was found by a check done by hand after the night, and a note was added to the pull request: https://github.com/satanrayshe/lossless-json/pull/4#issuecomment-8002152783
- Both hand-overs of the real night fell while the crew was waiting between functions. Resume in the middle of a step is shown by the dry-run rehearsal 51151682691 and by `npm run plug`, not by the night.
- After a hand-over the crew takes the next function at once and does not wait for the rest of its slot.
- The pull requests show "Checks 0" on GitHub because the project's tests and the SonarQube scan run inside the night job, not as separate checks.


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
- One night, one target repository, two rules, TypeScript functions only, one model family. Treat the numbers as one sample.
- Pins record return values for chosen inputs; behaviour outside the recorded cases is not checked.
- A function that cannot be pinned well enough is refused, not fixed. No function was refused this night, so the refusal path has run only in tests.
- The night ran inside the target repository with its built-in token (samples/run-inside-the-target.yml). Its evidence was copied unchanged from that repository's shift-state branch into runs/.
- The night ran commit 728f64b of this repository. Later commits reduce this repository's own SonarQube findings and update this README.

## Tools
Tirion (0.5.0.983) wrote all the code in this repository and runs the pin and fix sessions at night. Omega (@future-agi/omega-core 1.4.2) runs each function as a checkpointed workflow. SonarQube Cloud finds the issues and judges every pull request. Tirion's sessions used Google Gemini free-tier models (mostly gemini-3.5-flash-lite; some sessions on gemini-3.1-flash-lite, gemini-4-hydrogen and gemini-helium).

## Licence
MIT, see LICENSE.
