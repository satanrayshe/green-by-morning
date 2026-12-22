import type { Crew } from './context.js';
import {
  type AttemptRecord,
  type IssueRecord,
  lastAttempt,
  loadRecord,
  refuse,
  saveRecord,
  totalRequests,
} from './issue.js';
import { attemptPassed } from './checkStep.js';
import {
  type RepoAccess,
  commentPullRequest,
  labelPullRequest,
  mergePullRequest,
} from './github.js';

export const NEEDS_HUMAN_LABEL = 'needs-human';

export function failedChecks(attempt: AttemptRecord): string[] {
  const failures: string[] = [];
  if (attempt.tests === 'fail') {
    failures.push("the project's tests fail");
  } else if (attempt.tests === 'not run') {
    failures.push("the project's tests were not run");
  }

  if (attempt.gate !== 'OK' && attempt.gate !== 'SKIPPED') {
    if (attempt.gate === 'NOT RUN') {
      failures.push('the SonarQube quality gate was not run');
    } else {
      failures.push(`the SonarQube quality gate is ${attempt.gate}`);
    }
  }

  if (attempt.pins === 'fail') {
    failures.push('recorded behaviour changed (pins fail)');
  } else if (attempt.pins === 'not run') {
    failures.push('the pins were not run');
  }
  return failures;
}

export function evidenceComment(record: IssueRecord): string {
  const biteLine =
    record.bite === undefined
      ? '- Bite: not run'
      : `- Bite: ${record.bite.killed + record.bite.timedOut} of ${record.bite.total} deliberate changes to the function were noticed by the pins (score ${record.bite.score}%)`;

  const attempt = lastAttempt(record);
  const attemptLine =
    attempt === undefined
      ? '- Attempt: none'
      : `- Attempt ${attempt.n}: project tests ${attempt.tests}, SonarQube quality gate ${attempt.gate}, pins ${attempt.pins}`;

  const lines = [
    '**Night crew: merging.**',
    '',
    `- Function: \`${record.functionName}\` in \`${record.file}\``,
    `- Findings addressed: ${record.findings.map((f) => f.rule).join(', ')}`,
    `- Recorded behaviour: ${record.pinCases} pins, written before the change by a separate session and never shown to the fixing session`,
    biteLine,
    attemptLine,
    '',
    'This is evidence that behaviour held on the recorded cases. It is not a proof.',
  ];
  return lines.join('\n');
}

export function refusalComment(record: IssueRecord): string {
  const lines: string[] = [
    '**Night crew: refused. A person should look at this.**',
    '',
    `Reason: ${record.reason}`,
    '',
  ];
  for (const attempt of record.attempts) {
    lines.push(
      `Attempt ${attempt.n}: project tests ${attempt.tests}, SonarQube quality gate ${attempt.gate}, pins ${attempt.pins}`
    );
    for (const failure of attempt.failures) {
      lines.push('- ' + failure.replace(/[\r\n]+/g, ' '));
    }
  }
  lines.push('');
  lines.push(
    'The crew does not decide whether the old or the new behaviour is the better one. It only reports that they differ.'
  );
  return lines.join('\n');
}

async function mergePassingPullRequest(
  crew: Crew,
  record: IssueRecord,
  access: RepoAccess,
  attempt: AttemptRecord
): Promise<void> {
  if (record.pullRequest === undefined) {
    refuse(record, 'all checks passed but there is no pull request');
    return;
  }
  await commentPullRequest(crew.run, access, record.pullRequest.number, evidenceComment(record));
  const merged = await mergePullRequest(crew.run, access, record.pullRequest.number);
  if (merged) {
    record.verdict = 'merged';
    record.reason = `tests, quality gate and ${record.pinCases} pins passed on attempt ${attempt.n}`;
  } else {
    refuse(record, 'all checks passed but the merge was rejected by GitHub');
  }
}

async function settle(crew: Crew, record: IssueRecord, access: RepoAccess): Promise<void> {
  if (record.verdict === 'refused') {
    return;
  }
  const attempt = lastAttempt(record);
  if (attempt === undefined) {
    refuse(record, 'no fix was attempted');
    return;
  }
  if (!attemptPassed(crew, attempt)) {
    let reason = `attempt ${attempt.n} of ${crew.settings.maxAttempts}: ${failedChecks(attempt).join('; ')}`;
    if (attempt.tests === 'not run' && attempt.failures.length > 0) {
      reason = `attempt ${attempt.n} of ${crew.settings.maxAttempts}: ${attempt.failures.at(0)}`;
    }
    refuse(record, reason);
    return;
  }
  if (crew.settings.dryRun) {
    record.verdict = 'merged';
    record.reason = 'dry run: all checks passed; nothing was pushed or merged';
    return;
  }
  await mergePassingPullRequest(crew, record, access, attempt);
}

export async function decideStep(crew: Crew, id: string): Promise<string> {
  const record = loadRecord(crew.settings.stateDir, id);
  if (record === undefined) {
    throw new Error('no record for ' + id);
  }
  if (record.closed) {
    return 'skipped: already closed';
  }

  const access: RepoAccess = {
    repo: crew.settings.targetRepo,
    token: crew.settings.githubToken,
  };

  await settle(crew, record, access);

  if (record.verdict === 'refused' && record.pullRequest !== undefined && !crew.settings.dryRun) {
    await labelPullRequest(crew.run, access, record.pullRequest.number, NEEDS_HUMAN_LABEL);
    await commentPullRequest(crew.run, access, record.pullRequest.number, refusalComment(record));
  }

  record.closed = true;
  saveRecord(crew.settings.stateDir, record);

  const ledgerStatus = record.verdict === 'merged' ? 'passed' : 'refused';
  crew.note(id, 'decide', ledgerStatus, record.reason);
  crew.log(
    'gatekeeper',
    `${id}: ${record.verdict.toUpperCase()}: ${record.reason} (${totalRequests(record)} model requests)`
  );

  return `${record.verdict}: ${record.reason}`;
}
