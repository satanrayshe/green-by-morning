# green-by-morning

An overnight crew of Omega agents for the SonarQube issues nobody dares touch: cognitive complexity (S3776) and nested ternaries (S3358). A green quality gate says the code is cleaner. It does not say the code still does the same thing. So before a function is refactored, the crew records what it does today, checks that those recordings fail when the function is broken, and only then lets a fresh Tirion session refactor it. A change is merged only when the existing tests, the SonarQube quality gate and the recordings all pass. Otherwise it is refused and the morning report says why.

## Status

Day one of the Night Shift hackathon (17 December 2026). What exists today is the scaffold: the three modules listed under "What is here". The crew itself is not built yet.

## How one issue will be handled (planned)

None of these four steps is built yet. This section describes the design.

   1. **Pin.** A Tirion session writes tests that record what the function does today.
   2. **Bite.** StrykerJS mutates the whole function and only the pins are run. If the pins do not notice the damage, the issue is refused.
   3. **Fix.** A fresh Tirion session refactors the function. It has no access to the pins.
   4. **Check.** The existing tests run, then the SonarQube quality gate, then the pins. The change is merged only if all three pass.

## What is here

| File | What it does |
| --- | --- |
| src/config.ts | Crew settings with defaults (allowed rules, nightly caps, bite limits) and strict validation of overrides. |
| src/ledger.ts | Append-only JSONL ledger of decisions; reading it back tolerates a torn last line after a crash. |
| src/runLog.ts | One-line log entries stamped in IST and UTC, appended to runs/<IST date>/night-shift.log. |
| .github/workflows/ci.yml | Defines the CI workflow for typechecking, testing, and SonarQube scanning. |
| sonar-project.properties | Configures SonarQube project keys, sources, and test report paths. |
| runs/ | Stores night shift logs and audit ledgers separated by IST date. |

## Requirements

Node.js 22.18 or later, npm.

## Setup

```bash
git clone https://github.com/satanrayshe/green-by-morning.git
cd green-by-morning
npm ci
```

The scaffold's tests need no keys or accounts.

## Environment variables

Nothing in the repository needs these today; the scaffold's tests run without them. They are listed because the planned crew and the CI scan will read them. Values live in GitHub Actions secrets, never in the repository.

| Name | Used by | Status |
| --- | --- | --- |
| SONAR_TOKEN | The SonarQube scan step in .github/workflows/ci.yml | In use once the secret is set; the step is skipped without it |
| GEMINI_API_KEY | The Omega agents and the Tirion sessions they start | Planned |
| NIGHT_TOKEN | Pushing branches and opening pull requests on the target fork | Planned |

## Checks

```bash
npm run typecheck
npm run test:coverage
```

Coverage thresholds are set in vitest.config.ts and CI fails below them. CI runs the same commands on Linux and then the SonarQube scan; the scan step is skipped while the SONAR_TOKEN secret is not set.

## Tools

Built with Tirion. The crew will run on Omega (planned, not built yet). Code quality is checked by SonarQube Cloud in CI once the SONAR_TOKEN secret is set.

## Licence

MIT, see LICENSE.
