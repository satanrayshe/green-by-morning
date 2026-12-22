import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  newRecord,
  issueDir,
  recordFile,
  saveRecord,
  loadRecord,
  listRecords,
  lastAttempt,
  totalRequests,
  shadowVerdict,
  refuse,
  type Candidate,
  type IssueRecord,
  type AttemptRecord,
} from '../src/issue.js';

describe('issue module', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-issue-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('newRecord defaults and findings array is a copy', () => {
    const findings = [{ rule: 'rule-1', line: 10, message: 'msg' }];
    const candidate: Candidate = {
      id: 'issue-1',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'export function foo() {}',
      startLine: 1,
      endLine: 5,
      findings,
    };
    const rec = newRecord(candidate, 'abc1234');
    expect(rec.id).toBe('issue-1');
    expect(rec.baseSha).toBe('abc1234');
    expect(rec.pinCases).toBe(0);
    expect(rec.pinRequests).toBe(0);
    expect(rec.strengthened).toBe(false);
    expect(rec.attempts).toEqual([]);
    expect(rec.verdict).toBe('');
    expect(rec.reason).toBe('');
    expect(rec.closed).toBe(false);
    expect(rec.findings).not.toBe(findings);
    expect(rec.findings).toEqual(findings);
  });

  it('issueDir and recordFile built with path.join', () => {
    const stateDir = '/state';
    const id = 'issue-42';
    expect(issueDir(stateDir, id)).toBe(path.join('/state', 'issues', 'issue-42'));
    expect(recordFile(stateDir, id)).toBe(path.join('/state', 'issues', 'issue-42', 'record.json'));
  });

  it('save then load round-trips a record with a bite result, two attempts and a pull request', () => {
    const rec: IssueRecord = {
      id: 'issue-99',
      file: 'src/bar.ts',
      functionName: 'bar',
      declaration: 'export function bar() {}',
      startLine: 1,
      endLine: 3,
      findings: [],
      baseSha: 'sha1',
      pinCases: 2,
      pinRequests: 5,
      strengthened: true,
      bite: { total: 10, killed: 8, survived: 2, timedOut: 0, noCoverage: 0, score: 80 },
      attempts: [
        { n: 1, requests: 3, tests: 'fail', pins: 'not run', gate: 'ERROR', failures: ['err1'] },
        { n: 2, requests: 2, tests: 'pass', pins: 'pass', gate: 'OK', failures: [] },
      ],
      pullRequest: { number: 123, url: 'https://github.com/test/pr/123' },
      verdict: 'merged',
      reason: 'all good',
      closed: true,
    };
    saveRecord(tmpDir, rec);
    const loaded = loadRecord(tmpDir, 'issue-99');
    expect(loaded).toEqual(rec);
  });

  it('save leaves no .tmp file behind', () => {
    const rec: IssueRecord = {
      id: 'issue-tmp',
      file: 'src/a.ts',
      functionName: 'a',
      declaration: 'export function a() {}',
      startLine: 1,
      endLine: 2,
      findings: [],
      baseSha: 'sha',
      pinCases: 0,
      pinRequests: 0,
      strengthened: false,
      attempts: [],
      verdict: '',
      reason: '',
      closed: false,
    };
    saveRecord(tmpDir, rec);
    const dir = issueDir(tmpDir, 'issue-tmp');
    const files = fs.readdirSync(dir);
    expect(files).toEqual(['record.json']);
  });

  it('load of a missing record is undefined', () => {
    expect(loadRecord(tmpDir, 'nonexistent')).toBeUndefined();
  });

  it('load of a file containing "5", "null", "{}" or broken JSON is undefined', () => {
    const ids = ['num', 'nullval', 'emptyobj', 'broken', 'ioerr'];
    for (const id of ids) {
      const dir = issueDir(tmpDir, id);
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(path.join(issueDir(tmpDir, 'num'), 'record.json'), '5', 'utf8');
    fs.writeFileSync(path.join(issueDir(tmpDir, 'nullval'), 'record.json'), 'null', 'utf8');
    fs.writeFileSync(path.join(issueDir(tmpDir, 'emptyobj'), 'record.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(issueDir(tmpDir, 'broken'), 'record.json'), '{invalid json', 'utf8');

    expect(loadRecord(tmpDir, 'num')).toBeUndefined();
    expect(loadRecord(tmpDir, 'nullval')).toBeUndefined();
    expect(loadRecord(tmpDir, 'emptyobj')).toBeUndefined();
    expect(loadRecord(tmpDir, 'broken')).toBeUndefined();
    // Test readFileSync throwing error for coverage branch catch (ioerr or directory path)
    expect(loadRecord(tmpDir, issueDir(tmpDir, 'ioerr'))).toBeUndefined();
  });

  it('listRecords sorts by id and skips a broken folder or unreadable directory', () => {
    const rec1: IssueRecord = {
      id: 'issue-b',
      file: 'src/b.ts',
      functionName: 'b',
      declaration: 'export function b() {}',
      startLine: 1,
      endLine: 2,
      findings: [],
      baseSha: 'sha',
      pinCases: 0,
      pinRequests: 0,
      strengthened: false,
      attempts: [],
      verdict: '',
      reason: '',
      closed: false,
    };
    const rec2: IssueRecord = {
      id: 'issue-a',
      file: 'src/a.ts',
      functionName: 'a',
      declaration: 'export function a() {}',
      startLine: 1,
      endLine: 2,
      findings: [],
      baseSha: 'sha',
      pinCases: 0,
      pinRequests: 0,
      strengthened: false,
      attempts: [],
      verdict: '',
      reason: '',
      closed: false,
    };
    saveRecord(tmpDir, rec1);
    saveRecord(tmpDir, rec2);

    // Add a broken folder
    const brokenDir = issueDir(tmpDir, 'issue-broken');
    fs.mkdirSync(brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, 'record.json'), 'not json', 'utf8');

    const listed = listRecords(tmpDir);
    expect(listed.map((r) => r.id)).toEqual(['issue-a', 'issue-b']);

    // listRecords when issuesDir does not exist
    expect(listRecords(path.join(tmpDir, 'missing'))).toEqual([]);

    // listRecords catch branch by passing non-existent or unreadable path if readdirSync throws
    // We can test by passing a file path instead of directory path as stateDir to listRecords
    const filePath = path.join(tmpDir, 'somefile');
    fs.writeFileSync(filePath, 'test', 'utf8');
    expect(listRecords(filePath)).toEqual([]);
  });

  it('lastAttempt of none and of two', () => {
    const rec: IssueRecord = {
      id: 'issue-1',
      file: 'src/a.ts',
      functionName: 'a',
      declaration: 'export function a() {}',
      startLine: 1,
      endLine: 2,
      findings: [],
      baseSha: 'sha',
      pinCases: 0,
      pinRequests: 0,
      strengthened: false,
      attempts: [],
      verdict: '',
      reason: '',
      closed: false,
    };
    expect(lastAttempt(rec)).toBeUndefined();

    const att1: AttemptRecord = { n: 1, requests: 1, tests: 'pass', pins: 'pass', gate: 'OK', failures: [] };
    const att2: AttemptRecord = { n: 2, requests: 3, tests: 'pass', pins: 'pass', gate: 'OK', failures: [] };
    rec.attempts.push(att1, att2);
    expect(lastAttempt(rec)).toBe(att2);
  });

  it('totalRequests adds pin and attempt requests', () => {
    const rec: IssueRecord = {
      id: 'issue-1',
      file: 'src/a.ts',
      functionName: 'a',
      declaration: 'export function a() {}',
      startLine: 1,
      endLine: 2,
      findings: [],
      baseSha: 'sha',
      pinCases: 1,
      pinRequests: 4,
      strengthened: false,
      attempts: [
        { n: 1, requests: 2, tests: 'pass', pins: 'pass', gate: 'OK', failures: [] },
        { n: 2, requests: 5, tests: 'pass', pins: 'pass', gate: 'OK', failures: [] },
      ],
      verdict: '',
      reason: '',
      closed: false,
    };
    expect(totalRequests(rec)).toBe(4 + 2 + 5);
  });

  it('shadowVerdict various combinations', () => {
    const attPassPassOK: AttemptRecord = { n: 1, requests: 1, tests: 'pass', pins: 'pass', gate: 'OK', failures: [] };
    expect(shadowVerdict(attPassPassOK)).toEqual({ testsAndGateOnly: true, withPins: true });

    const attPassFailOK: AttemptRecord = { n: 1, requests: 1, tests: 'pass', pins: 'fail', gate: 'OK', failures: [] };
    expect(shadowVerdict(attPassFailOK)).toEqual({ testsAndGateOnly: true, withPins: false });

    const attFailPassOK: AttemptRecord = { n: 1, requests: 1, tests: 'fail', pins: 'pass', gate: 'OK', failures: [] };
    expect(shadowVerdict(attFailPassOK)).toEqual({ testsAndGateOnly: false, withPins: false });

    const attPassPassError: AttemptRecord = { n: 1, requests: 1, tests: 'pass', pins: 'pass', gate: 'ERROR', failures: [] };
    expect(shadowVerdict(attPassPassError)).toEqual({ testsAndGateOnly: false, withPins: false });

    const attPassNotRunOK: AttemptRecord = { n: 1, requests: 1, tests: 'pass', pins: 'not run', gate: 'OK', failures: [] };
    expect(shadowVerdict(attPassNotRunOK)).toEqual({ testsAndGateOnly: true, withPins: false });
  });

  it('refuse sets verdict and reason once and does not overwrite an existing verdict merged', () => {
    const rec: IssueRecord = {
      id: 'issue-1',
      file: 'src/a.ts',
      functionName: 'a',
      declaration: 'export function a() {}',
      startLine: 1,
      endLine: 2,
      findings: [],
      baseSha: 'sha',
      pinCases: 0,
      pinRequests: 0,
      strengthened: false,
      attempts: [],
      verdict: '',
      reason: '',
      closed: false,
    };

    refuse(rec, 'too complex');
    expect(rec.verdict).toBe('refused');
    expect(rec.reason).toBe('too complex');

    refuse(rec, 'different reason');
    expect(rec.reason).toBe('too complex'); // did not overwrite

    const recMerged: IssueRecord = {
      ...rec,
      verdict: 'merged',
      reason: 'success',
    };
    refuse(recMerged, 'refuse this');
    expect(recMerged.verdict).toBe('merged');
    expect(recMerged.reason).toBe('success');
  });
});
