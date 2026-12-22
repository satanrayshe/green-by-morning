import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Crew } from './context.js';
import type { IssueRecord, AttemptRecord } from './issue.js';
import { loadRecord, saveRecord, lastAttempt } from './issue.js';
import { vaultDir, fixDir, patchFile, ensureVault, ensureFix, runPins } from './vault.js';
import { restoreFiles, applyPatch } from './checkout.js';
import { pushBranch, openPullRequest } from './github.js';
import { scanAndGate } from './gate.js';
import { LCOV_PATH, COVERAGE_ARGS } from './scout.js';
import { retryFix } from './fixStep.js';
import { tail } from './exec.js';

export function branchName(id: string): string {
  return 'night/' + id;
}

export async function checkTests(crew: Crew, record: IssueRecord, attempt: AttemptRecord): Promise<void> {
  const dir = fixDir(crew, record.id);
  const result = await crew.run('npx', COVERAGE_ARGS, { cwd: dir, timeoutMs: 600000 });
  if (result.code === 0) {
    attempt.tests = 'pass';
  } else {
    attempt.tests = 'fail';
    attempt.failures.push(
      "The project's own tests fail after the change:\n" + tail(result.stdout + '\n' + result.stderr, 15)
    );
  }
}

export async function checkPins(crew: Crew, record: IssueRecord, attempt: AttemptRecord): Promise<void> {
  const vaultRes = await ensureVault(crew, record);
  const vDir = vaultDir(crew, record.id);
  const fDir = fixDir(crew, record.id);

  if (!vaultRes.ok) {
    attempt.pins = 'fail';
    attempt.failures.push('behaviour check could not run: ' + vaultRes.error);
    return;
  }

  await restoreFiles(crew.run, vDir, [record.file]);
  const pFile = patchFile(crew, record.id, attempt.n);
  const applied = await applyPatch(crew.run, vDir, pFile);
  if (!applied) {
    attempt.pins = 'fail';
    attempt.failures.push('behaviour check could not run: the patch does not apply to the original file');
    await restoreFiles(crew.run, vDir, [record.file]);
    return;
  }

  const pinsResult = await runPins(crew, record);
  await restoreFiles(crew.run, vDir, [record.file]);

  if (pinsResult.ok) {
    attempt.pins = 'pass';
  } else {
    attempt.pins = 'fail';
    for (const text of pinsResult.failures) {
      attempt.failures.push(
        `Behaviour changed for recorded case ${text} (in such a message the value after "to deeply equal" or "to equal" is the ORIGINAL result, which is the required one)`
      );
    }
  }
}

export async function checkGate(crew: Crew, record: IssueRecord, attempt: AttemptRecord): Promise<void> {
  if (crew.settings.dryRun) {
    attempt.gate = 'SKIPPED';
    return;
  }

  const access = { repo: crew.settings.targetRepo, token: crew.settings.githubToken };
  const branch = branchName(record.id);
  const commitMsg = `refactor: reduce complexity of ${record.functionName} in ${record.file}, attempt ${attempt.n}`;

  const pushRes = await pushBranch(crew.run, access, fixDir(crew, record.id), branch, commitMsg, [record.file]);
  if (!pushRes.ok) {
    attempt.gate = 'PUSH_FAILED';
    attempt.failures.push('the branch could not be pushed: ' + pushRes.error);
    return;
  }

  const pr = await openPullRequest(crew.run, access, {
    branch,
    base: crew.settings.targetBranch,
    title: `refactor: reduce complexity of ${record.functionName} (night crew)`,
    body: `Opened by the night crew for ${record.findings.length} SonarQube finding(s) in \`${record.functionName}\`. The crew comments here with its evidence before it merges or refuses.`,
  });

  if (!pr) {
    attempt.gate = 'PR_FAILED';
    attempt.failures.push('the pull request could not be opened');
    return;
  }

  record.pullRequest = pr;

  const outcome = await scanAndGate(crew.run, crew.fetchFn, crew.sleep, {
    dir: fixDir(crew, record.id),
    sonar: crew.settings.sonar,
    sources: 'src',
    lcov: LCOV_PATH,
    pullRequest: { key: String(pr.number), branch, base: crew.settings.targetBranch, repository: crew.settings.targetRepo },
    extraArgs: SCAN_EXTRA_ARGS,
  });

  attempt.gate = outcome.status;
  if (outcome.status !== 'OK') {
    const failedText = outcome.failed.join('; ') || outcome.error || 'no detail';
    attempt.failures.push(`SonarQube quality gate ${outcome.status}: ${failedText}`);
    const limit = Math.min(outcome.findings.length, 5);
    for (let i = 0; i < limit; i++) {
      const f = outcome.findings[i];
      if (f !== undefined) {
        attempt.failures.push(`SonarQube finding ${f.rule} at ${f.file}:${f.line}: ${f.message}`);
      }
    }
  }
}

export function attemptPassed(crew: Crew, attempt: AttemptRecord): boolean {
  return attempt.tests === 'pass' && attempt.pins === 'pass' && (attempt.gate === 'OK' || (crew.settings.dryRun && attempt.gate === 'SKIPPED'));
}

async function judgeAttempt(crew: Crew, record: IssueRecord, attempt: AttemptRecord): Promise<void> {
  const ready = await ensureFix(crew, record);
  if (!ready.ok) {
    attempt.failures.push(ready.error);
    return;
  }
  await checkTests(crew, record, attempt);
  await checkPins(crew, record, attempt);
  await checkGate(crew, record, attempt);
}

export async function checkStep(crew: Crew, id: string): Promise<string> {
  const record = loadRecord(crew.settings.stateDir, id);
  if (!record) {
    throw new Error('no record for ' + id);
  }
  if (record.verdict !== '') {
    return 'skipped: already ' + record.verdict;
  }

  while (true) {
    const attempt = lastAttempt(record);
    if (!attempt) {
      return 'skipped: nothing to check';
    }

    if (attempt.tests === 'not run' && attempt.failures.length === 0) {
      await judgeAttempt(crew, record, attempt);
      saveRecord(crew.settings.stateDir, record);
      crew.log('gatekeeper', `${id}: attempt ${attempt.n}: tests ${attempt.tests}, quality gate ${attempt.gate}, pins ${attempt.pins}`);
      crew.note(
        id,
        'check',
        attemptPassed(crew, attempt) ? 'passed' : 'failed',
        `attempt ${attempt.n}: tests ${attempt.tests}, gate ${attempt.gate}, pins ${attempt.pins}`
      );
    }

    if (attemptPassed(crew, attempt)) {
      return `attempt ${attempt.n} passed all three checks`;
    }

    if (record.attempts.length >= crew.settings.maxAttempts) {
      return `attempt ${attempt.n} failed; no retries left`;
    }

    const nextAttempt = await retryFix(crew, record, attempt.failures);
    if (!nextAttempt) {
      return `attempt ${attempt.n} failed; no retries left`;
    }
  }
}
