import fs from 'node:fs';
import path from 'node:path';
import { type BiteResult } from './bite.js';

export type CheckMark = 'pass' | 'fail' | 'not run';
export interface IssueFinding {
  rule: string;
  line: number;
  message: string;
}
export interface Candidate {
  id: string;
  file: string;
  functionName: string;
  declaration: string;
  startLine: number;
  endLine: number;
  findings: IssueFinding[];
}
export interface AttemptRecord {
  n: number;
  requests: number;
  tests: CheckMark;
  pins: CheckMark;
  gate: string;
  failures: string[];
}
export interface IssueRecord extends Candidate {
  baseSha: string;
  pinCases: number;
  pinRequests: number;
  strengthened: boolean;
  bite?: BiteResult;
  attempts: AttemptRecord[];
  pullRequest?: { number: number; url: string };
  verdict: '' | 'merged' | 'refused';
  reason: string;
  closed: boolean;
}
export interface ShadowVerdict {
  testsAndGateOnly: boolean;
  withPins: boolean;
}

export function newRecord(candidate: Candidate, baseSha: string): IssueRecord {
  return {
    ...candidate,
    findings: candidate.findings.map((f) => ({ ...f })),
    baseSha,
    pinCases: 0,
    pinRequests: 0,
    strengthened: false,
    attempts: [],
    verdict: '',
    reason: '',
    closed: false,
  };
}

export function issueDir(stateDir: string, id: string): string {
  return path.join(stateDir, 'issues', id);
}

export function recordFile(stateDir: string, id: string): string {
  return path.join(issueDir(stateDir, id), 'record.json');
}

export function saveRecord(stateDir: string, record: IssueRecord): void {
  const dir = issueDir(stateDir, record.id);
  fs.mkdirSync(dir, { recursive: true });
  const file = recordFile(stateDir, record.id);
  const tmpFile = file + '.tmp';
  const content = JSON.stringify(record, null, 2) + '\n';
  fs.writeFileSync(tmpFile, content, 'utf8');
  fs.renameSync(tmpFile, file);
}

export function loadRecord(stateDir: string, id: string): IssueRecord | undefined {
  const file = recordFile(stateDir, id);
  if (!fs.existsSync(file)) {
    return undefined;
  }
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const parsedRecord = parsed as Record<string, unknown>;
  if (typeof parsedRecord.id !== 'string') {
    return undefined;
  }
  return parsed as IssueRecord;
}

export function listRecords(stateDir: string): IssueRecord[] {
  const issuesDir = path.join(stateDir, 'issues');
  if (!fs.existsSync(issuesDir)) {
    return [];
  }
  let entries: string[];
  try {
    entries = fs.readdirSync(issuesDir);
  } catch {
    return [];
  }
  const records: IssueRecord[] = [];
  for (const entry of entries) {
    const id = entry;
    const rec = loadRecord(stateDir, id);
    if (rec !== undefined) {
      records.push(rec);
    }
  }
  records.sort((a, b) => a.id.localeCompare(b.id));
  return records;
}

export function lastAttempt(record: IssueRecord): AttemptRecord | undefined {
  return record.attempts.at(-1);
}

export function totalRequests(record: IssueRecord): number {
  const attemptSum = record.attempts.reduce((sum, a) => sum + a.requests, 0);
  return record.pinRequests + attemptSum;
}

export function shadowVerdict(attempt: AttemptRecord): ShadowVerdict {
  const testsAndGateOnly = attempt.tests === 'pass' && attempt.gate === 'OK';
  const withPins = testsAndGateOnly && attempt.pins === 'pass';
  return { testsAndGateOnly, withPins };
}

export function refuse(record: IssueRecord, reason: string): IssueRecord {
  if (record.verdict === '') {
    record.verdict = 'refused';
    record.reason = reason;
  }
  return record;
}
