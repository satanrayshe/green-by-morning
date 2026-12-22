import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Crew } from './context.js';
import type { IssueRecord, AttemptRecord } from './issue.js';
import { saveRecord, loadRecord, refuse } from './issue.js';
import { ensureFix, fixDir, patchFile, runSession } from './vault.js';
import { fixBrief, retryBrief } from './briefs.js';
import { briefTarget } from './pinStep.js';
import { keepOnly, diffOf } from './checkout.js';

export async function runFixSession(crew: Crew, record: IssueRecord, brief: string): Promise<AttemptRecord> {
  const n = record.attempts.length + 1;
  const dir = fixDir(crew, record.id);
  const outcome = await runSession(crew, record, 'fix-' + n, brief, dir, crew.settings.fixRequestCap);

  const reverted = await keepOnly(crew.run, dir, (p) => p === record.file);
  if (reverted.length > 0) {
    crew.log('fixer', `${record.id}: the session touched ${reverted.length} file(s) other than ${record.file}; reverted: ${reverted.join(', ')}`);
  }

  const patch = await diffOf(crew.run, dir, record.baseSha, [record.file]);
  const attempt: AttemptRecord = {
    n,
    requests: outcome.requests,
    tests: 'not run',
    pins: 'not run',
    gate: 'NOT RUN',
    failures: [],
  };

  if (patch.trim() === '') {
    attempt.failures = ['the session changed nothing in ' + record.file];
  } else {
    const patchPath = patchFile(crew, record.id, n);
    fs.mkdirSync(path.dirname(patchPath), { recursive: true });
    fs.writeFileSync(patchPath, patch, 'utf8');
  }

  record.attempts.push(attempt);
  saveRecord(crew.settings.stateDir, record);
  return attempt;
}

export async function fixStep(crew: Crew, id: string): Promise<string> {
  const record = crew.settings.stateDir ? loadRecord(crew.settings.stateDir, id) : undefined;
  if (!record) {
    throw new Error('no record for ' + id);
  }
  if (record.verdict !== '') {
    return 'skipped: already ' + record.verdict;
  }
  if (record.attempts.length > 0) {
    return 'skipped: attempt ' + record.attempts.length + ' already exists';
  }

  const ready = await ensureFix(crew, record);
  if (!ready.ok) {
    refuse(record, 'the fix checkout could not be prepared: ' + ready.error);
    saveRecord(crew.settings.stateDir, record);
    crew.note(id, 'fix', 'refused', record.reason);
    return record.reason;
  }

  crew.log('fixer', `${id}: a fresh session refactors ${record.functionName}; it cannot see the pins`);
  const attempt = await runFixSession(crew, record, fixBrief(briefTarget(record)));
  crew.note(id, 'fix', attempt.failures.length === 0 ? 'passed' : 'failed', `attempt ${attempt.n}, ${attempt.requests} model requests`);
  return `attempt ${attempt.n}: ` + (attempt.failures.at(0) ?? 'patch saved');
}

export async function retryFix(crew: Crew, record: IssueRecord, failures: readonly string[]): Promise<AttemptRecord> {
  const ready = await ensureFix(crew, record);
  if (!ready.ok) {
    const n = record.attempts.length + 1;
    const attempt: AttemptRecord = {
      n,
      requests: 0,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: ['the fix checkout could not be prepared: ' + ready.error],
    };
    record.attempts.push(attempt);
    saveRecord(crew.settings.stateDir, record);
    return attempt;
  }

  crew.log('fixer', `${record.id}: sending ${failures.length} problem(s) back to Tirion for one retry`);
  return runFixSession(crew, record, retryBrief(briefTarget(record), failures));
}
