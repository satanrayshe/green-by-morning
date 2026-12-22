import * as path from 'node:path';
import type { Crew } from './context.js';
import type { IssueRecord } from './issue.js';
import { saveRecord, issueDir, loadRecord, refuse } from './issue.js';
import { ensureVault, vaultDir, pinFile, savePin, runPins, runSession } from './vault.js';
import { pinBrief, strengthenBrief, type BriefTarget } from './briefs.js';
import { keepOnly } from './checkout.js';
import { runBite, BITE_REPORT_FILE, type BiteResult } from './bite.js';
import { PIN_GLOB } from './vault.js';
import * as fs from 'node:fs';

export function briefTarget(record: IssueRecord): BriefTarget {
  return {
    file: record.file,
    functionName: record.functionName,
    declaration: record.declaration,
    startLine: record.startLine,
    endLine: record.endLine,
    findings: record.findings,
    pinFile: pinFile(record.id),
  };
}

interface StepStartResult {
  record: IssueRecord;
  vault: { ok: boolean; error: string };
  vDir: string;
}

async function sharedStepStart(crew: Crew, id: string, stepName: string): Promise<StepStartResult | string> {
  const record = crew.settings.stateDir ? loadRecord(crew.settings.stateDir, id) : undefined;
  if (!record) {
    throw new Error('no record for ' + id);
  }
  if (record.verdict !== '') {
    return 'skipped: already ' + record.verdict;
  }
  const vault = await ensureVault(crew, record);
  if (!vault.ok) {
    refuse(record, 'the vault checkout could not be prepared: ' + vault.error);
    saveRecord(crew.settings.stateDir, record);
    crew.note(id, stepName, 'refused', record.reason);
    return record.reason;
  }
  return { record, vault, vDir: vaultDir(crew, id) };
}

export async function writePins(
  crew: Crew,
  record: IssueRecord,
  kind: 'pin' | 'strengthen',
  brief: string
): Promise<string> {
  const vDir = vaultDir(crew, record.id);
  const outcome = await runSession(crew, record, kind, brief, vDir, crew.settings.pinRequestCap);
  record.pinRequests += outcome.requests;

  const reverted = await keepOnly(crew.run, vDir, (p) => p.startsWith('pins/'));
  if (reverted.length > 0) {
    crew.log('pinner', `${record.id}: the session touched ${reverted.length} file(s) outside pins/; reverted: ${reverted.join(', ')}`);
  }

  const targetPin = path.join(vDir, pinFile(record.id));
  if (!fs.existsSync(targetPin)) {
    return 'the session wrote no pin file';
  }

  const pins = await runPins(crew, record);
  if (!pins.ok) {
    return `the pins do not pass on the unchanged code (${pins.passed} passed, ${pins.failed} failed)`;
  }

  record.pinCases = pins.passed;
  savePin(crew, record);
  return '';
}

export async function pinStep(crew: Crew, id: string): Promise<string> {
  const start = await sharedStepStart(crew, id, 'pin');
  if (typeof start === 'string') {
    return start;
  }
  const { record } = start;
  crew.log('pinner', `${id}: recording what ${record.functionName} does today (${record.file} lines ${record.startLine}-${record.endLine})`);

  const reason = await writePins(crew, record, 'pin', pinBrief(briefTarget(record)));
  if (reason) {
    refuse(record, reason);
    saveRecord(crew.settings.stateDir, record);
    crew.note(id, 'pin', 'refused', reason);
    crew.log('pinner', `${id}: refused: ${reason}`);
    return reason;
  }

  saveRecord(crew.settings.stateDir, record);
  crew.note(id, 'pin', 'passed', `${record.pinCases} pins`);
  const msg = `${record.pinCases} pins pass on the unchanged code`;
  crew.log('pinner', `${id}: ${msg}`);
  return `${record.pinCases} pins`;
}

interface BiteHelperResult {
  ok: boolean;
  result?: BiteResult;
  error?: string;
}

async function runOneBite(crew: Crew, record: IssueRecord, vDir: string): Promise<BiteHelperResult> {
  const biteRes = await runBite(crew.run, {
    cwd: vDir,
    file: record.file,
    startLine: record.startLine,
    endLine: record.endLine,
    pinGlob: PIN_GLOB,
    timeoutMs: 360000,
  });
  if (!biteRes.ok) {
    return { ok: false, error: 'the bite could not run: ' + biteRes.error };
  }
  const reportSrc = path.join(vDir, BITE_REPORT_FILE);
  if (fs.existsSync(reportSrc)) {
    const issueDirectory = issueDir(crew.settings.stateDir, record.id);
    fs.mkdirSync(issueDirectory, { recursive: true });
    fs.copyFileSync(reportSrc, path.join(issueDirectory, 'bite.json'));
  }
  record.bite = biteRes.result;
  if (biteRes.result.total === 0) {
    return { ok: false, error: 'the bite could not change anything in this function, so the pins show nothing' };
  }
  return { ok: true, result: biteRes.result };
}

function handleBiteRefusal(crew: Crew, record: IssueRecord, id: string, reason: string): string {
  refuse(record, reason);
  saveRecord(crew.settings.stateDir, record);
  crew.note(id, 'bite', 'refused', reason);
  crew.log('biter', `${id}: refused: ${reason}`);
  return reason;
}

async function tryStrengthen(
  crew: Crew,
  record: IssueRecord,
  id: string,
  vDir: string,
  res: BiteResult
): Promise<BiteHelperResult> {
  if (res.score < crew.settings.minBiteScore && !record.strengthened) {
    crew.log('biter', `${id}: bite score ${res.score}% is under ${crew.settings.minBiteScore}%; one strengthening pass`);
    record.strengthened = true;
    saveRecord(crew.settings.stateDir, record);
    const reason = await writePins(crew, record, 'strengthen', strengthenBrief(briefTarget(record), res));
    if (reason) {
      return { ok: false, error: reason };
    }
    return runOneBite(crew, record, vDir);
  }
  return { ok: true, result: res };
}

export async function biteStep(crew: Crew, id: string): Promise<string> {
  const start = await sharedStepStart(crew, id, 'bite');
  if (typeof start === 'string') {
    return start;
  }
  const { record, vDir } = start;

  let bite = await runOneBite(crew, record, vDir);
  if (!bite.ok) {
    return handleBiteRefusal(crew, record, id, bite.error ?? 'unknown error');
  }

  let finalRes = await tryStrengthen(crew, record, id, vDir, bite.result!);
  if (!finalRes.ok) {
    return handleBiteRefusal(crew, record, id, finalRes.error ?? 'unknown error');
  }

  const finalBite = finalRes.result!;
  if (finalBite.score < crew.settings.minBiteScore) {
    const reason = `the pins are too weak to trust: bite score ${finalBite.score}% is under ${crew.settings.minBiteScore}%`;
    return handleBiteRefusal(crew, record, id, reason);
  }

  saveRecord(crew.settings.stateDir, record);
  const killedPlusTimedOut = finalBite.killed + finalBite.timedOut;
  crew.note(id, 'bite', 'passed', `${killedPlusTimedOut} of ${finalBite.total} changes noticed, score ${finalBite.score}%`);
  const msg = `${id}: the pins noticed ${killedPlusTimedOut} of ${finalBite.total} deliberate changes (bite score ${finalBite.score}%)`;
  crew.log('biter', msg);
  return `${killedPlusTimedOut} of ${finalBite.total} changes noticed, score ${finalBite.score}%`;
}
