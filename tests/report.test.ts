import { describe, it, expect } from 'vitest';
import { newRecord } from '../src/issue.js';
import {
  shadowRows,
  shadowTotals,
  istStamp,
  morningReport,
  type ShiftSummary,
} from '../src/report.js';

describe('report module', () => {
  it('istStamp example and date-rollover', () => {
    expect(istStamp('2026-12-23T01:15:00.000Z')).toBe('2026-12-23 06:45 IST');
    expect(istStamp('2026-12-22T19:00:00.000Z')).toBe('2026-12-23 00:30 IST');
  });

  it('shadowRows and shadowTotals with 3 records', () => {
    const r1 = newRecord(
      {
        id: 'func-merged',
        file: 'src/a.ts',
        functionName: 'mergedFunc',
        declaration: 'export function mergedFunc() {}',
        startLine: 1,
        endLine: 5,
        findings: [{ rule: 'S3776', line: 2, message: 'complex' }],
      },
      'sha1'
    );
    r1.verdict = 'merged';
    r1.attempts.push({
      n: 1,
      requests: 2,
      tests: 'pass',
      pins: 'pass',
      gate: 'OK',
      failures: [],
    });

    const r2 = newRecord(
      {
        id: 'func-refused',
        file: 'src/b.ts',
        functionName: 'refusedFunc',
        declaration: 'export function refusedFunc() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'sha1'
    );
    r2.verdict = 'refused';
    r2.reason = 'tests failed';
    r2.pullRequest = { number: 42, url: 'https://github.com/test/pr/42' };
    r2.attempts.push(
      {
        n: 1,
        requests: 1,
        tests: 'pass',
        pins: 'fail',
        gate: 'OK',
        failures: ['line1\nline2'],
      },
      {
        n: 2,
        requests: 1,
        tests: 'pass',
        pins: 'fail',
        gate: 'OK',
        failures: ['another\nfailure'],
      }
    );

    const r3 = newRecord(
      {
        id: 'func-bite-refused',
        file: 'src/c.ts',
        functionName: 'biteRefused',
        declaration: 'export function biteRefused() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'sha1'
    );
    r3.verdict = 'refused';
    r3.reason = 'bite failed';

    const rows = shadowRows([r1, r2, r3]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      id: 'func-merged',
      attempt: 1,
      tests: 'pass',
      gate: 'OK',
      pins: 'pass',
      testsAndGateOnly: true,
      withPins: true,
    });
    expect(rows[1]).toEqual({
      id: 'func-refused',
      attempt: 1,
      tests: 'pass',
      gate: 'OK',
      pins: 'fail',
      testsAndGateOnly: true,
      withPins: false,
    });
    expect(rows[2]).toEqual({
      id: 'func-refused',
      attempt: 2,
      tests: 'pass',
      gate: 'OK',
      pins: 'fail',
      testsAndGateOnly: true,
      withPins: false,
    });

    const totals = shadowTotals(rows);
    expect(totals).toEqual({
      attempts: 3,
      testsAndGateOnly: 3,
      withPins: 1,
      caught: 2,
    });
  });

  it('morningReport full formatting and sections', () => {
    const summary: ShiftSummary = {
      startedAt: '2026-12-23T01:00:00.000Z',
      endsAt: '2026-12-23T05:00:00.000Z',
      finishedAt: '2026-12-23T04:00:00.000Z',
      runUrl: 'https://github.com/run/1',
      targetRepo: 'owner/repo',
      backlogStart: 10,
      backlogEnd: 3,
      skipped: ['skipped item'],
      handOvers: 1,
      dryRun: false,
    };

    const r1 = newRecord(
      {
        id: 'func-merged',
        file: 'src/a.ts',
        functionName: 'mergedFunc',
        declaration: 'export function mergedFunc() {}',
        startLine: 1,
        endLine: 5,
        findings: [{ rule: 'S3776', line: 2, message: 'complex' }],
      },
      'sha1'
    );
    r1.verdict = 'merged';
    r1.pinCases = 5;
    r1.bite = { total: 10, killed: 9, survived: 1, timedOut: 0, noCoverage: 0, score: 91.3 };
    r1.pullRequest = { number: 1, url: 'https://github.com/test/pr/1' };
    r1.attempts.push({
      n: 1,
      requests: 2,
      tests: 'pass',
      pins: 'pass',
      gate: 'OK',
      failures: [],
    });

    const r2 = newRecord(
      {
        id: 'func-refused',
        file: 'src/b.ts',
        functionName: 'refusedFunc',
        declaration: 'export function refusedFunc() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'sha1'
    );
    r2.verdict = 'refused';
    r2.reason = 'crew error: boom';
    r2.pullRequest = { number: 2, url: 'https://github.com/test/pr/2' };
    r2.attempts.push({
      n: 1,
      requests: 1,
      tests: 'pass',
      pins: 'fail',
      gate: 'OK',
      failures: ['line break\nhere', 'the session changed nothing', 'the branch could not be pushed', 'the pull request could not be opened', 'behaviour check could not run'],
    });

    const report = morningReport(summary, [r1, r2]);

    expect(report.startsWith('# Morning report\n')).toBe(true);
    expect(report.endsWith('\n')).toBe(true);
    expect(report.endsWith('\n\n')).toBe(false);

    const expectedHeadings = [
      '# Morning report',
      '## In one minute',
      '## Needs you',
      '## Merged',
      '## Shadow table',
      '## What went wrong',
      '## Limits',
    ];
    for (const h of expectedHeadings) {
      expect(report).toContain(h);
    }

    expect(report).toContain('Functions handled: 2');
    expect(report).toContain('Merged: 1');
    expect(report).toContain('Refused and waiting for a person: 1');
    expect(report).toContain('SonarQube findings in scope: 10 at the start, 3 at the end');

    expect(report).toContain('### refusedFunc (src/b.ts)');
    expect(report).toContain('Refused: crew error: boom');
    expect(report).toContain('https://github.com/test/pr/2');
    expect(report).toContain('- line break here');

    expect(report).toContain('| mergedFunc | src/a.ts | S3776 | 5 | 91.3% | 1 | https://github.com/test/pr/1 |');
    expect(report).toContain('Of 2 attempt(s), tests and the quality gate alone would have merged 2; the pins stopped 1 of those.');

    expect(report).toContain('- crew error: boom');
    expect(report).toContain('- the session changed nothing');
    expect(report).toContain('- the branch could not be pushed');
    expect(report).toContain('- the pull request could not be opened');
    expect(report).toContain('- behaviour check could not run');
    expect(report).toContain('- Skipped: skipped item');
  });

  it('nothing was refused or merged or went wrong, and runUrl is ""', () => {
    const summary: ShiftSummary = {
      startedAt: '2026-12-23T01:00:00.000Z',
      endsAt: '2026-12-23T05:00:00.000Z',
      finishedAt: '2026-12-23T04:00:00.000Z',
      runUrl: '',
      targetRepo: 'owner/repo',
      backlogStart: 5,
      backlogEnd: 5,
      skipped: [],
      handOvers: 0,
      dryRun: false,
    };

    const report = morningReport(summary, []);

    expect(report).not.toContain('Run:');
    expect(report).toContain('Nothing was refused.');
    expect(report).toContain('Nothing was merged.');
    expect(report).toContain('Nothing to report.');
    expect(report).toContain('The pins caught nothing this night. That is the measured result.');
  });

  it('open verdict record is counted in still open and handled', () => {
    const summary: ShiftSummary = {
      startedAt: '2026-12-23T01:00:00.000Z',
      endsAt: '2026-12-23T05:00:00.000Z',
      finishedAt: '2026-12-23T04:00:00.000Z',
      runUrl: 'https://run',
      targetRepo: 'repo',
      backlogStart: 1,
      backlogEnd: 1,
      skipped: [],
      handOvers: 0,
      dryRun: false,
    };
    const rOpen = newRecord(
      {
        id: 'open-rec',
        file: 'src/e.ts',
        functionName: 'openFunc',
        declaration: 'export function openFunc() {}',
        startLine: 1,
        endLine: 2,
        findings: [],
      },
      'sha1'
    );
    rOpen.verdict = '';
    const report = morningReport(summary, [rOpen]);
    expect(report).toContain('Still open: 1');
  });

  it('dry run report has DRY RUN paragraph', () => {
    const summary: ShiftSummary = {
      startedAt: '2026-12-23T01:00:00.000Z',
      endsAt: '2026-12-23T05:00:00.000Z',
      finishedAt: '2026-12-23T04:00:00.000Z',
      runUrl: '',
      targetRepo: 'repo',
      backlogStart: 1,
      backlogEnd: 1,
      skipped: [],
      handOvers: 0,
      dryRun: true,
    };
    const report = morningReport(summary, []);
    expect(report).toContain('**DRY RUN.** Nothing was pushed, nothing was scanned by SonarQube and nothing was merged.');
  });

  it('non-dry run report lacks DRY RUN paragraph', () => {
    const summary: ShiftSummary = {
      startedAt: '2026-12-23T01:00:00.000Z',
      endsAt: '2026-12-23T05:00:00.000Z',
      finishedAt: '2026-12-23T04:00:00.000Z',
      runUrl: '',
      targetRepo: 'repo',
      backlogStart: 1,
      backlogEnd: 1,
      skipped: [],
      handOvers: 0,
      dryRun: false,
    };
    const report = morningReport(summary, []);
    expect(report).not.toContain('DRY RUN');
  });
});
