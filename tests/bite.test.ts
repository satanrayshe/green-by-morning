import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  strykerConfig,
  scoreReport,
  runBite,
  BITE_CONFIG_FILE,
  BITE_REPORT_FILE,
  type BiteRequest,
} from '../src/bite.js';
import type { Run, RunResult } from '../src/exec.js';

describe('bite', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('strykerConfig returns full expected object for sample request', () => {
    const req: BiteRequest = {
      cwd: '/tmp',
      file: 'src/foo.ts',
      startLine: 10,
      endLine: 20,
      pinGlob: 'tests/foo.test.ts',
      timeoutMs: 5000,
    };
    const cfg = strykerConfig(req);
    expect(cfg).toEqual({
      testRunner: 'vitest',
      plugins: ['@stryker-mutator/vitest-runner'],
      mutate: ['src/foo.ts:10-20'],
      testFiles: ['tests/foo.test.ts'],
      vitest: { related: false },
      concurrency: 1,
      coverageAnalysis: 'perTest',
      reporters: ['json', 'clear-text'],
      jsonReporter: { fileName: BITE_REPORT_FILE },
      timeoutMS: 10000,
      tempDirName: '.stryker-tmp',
      ignoreStatic: false,
      disableTypeChecks: true,
      tsconfigFile: 'no-tsconfig-for-stryker.json',
    });
  });

  it('scoreReport counts the six statuses across two files and gives the right score', () => {
    const report = {
      files: {
        'src/a.ts': {
          mutants: [
            { status: 'Killed' },
            { status: 'Killed' },
            { status: 'Survived' },
            { status: 'CompileError' },
          ],
        },
        'src/b.ts': {
          mutants: [
            { status: 'Killed' },
            { status: 'Timeout' },
            { status: 'NoCoverage' },
            { status: 'Ignored' },
          ],
        },
      },
    };
    // killed = 3 (2 in a, 1 in b), survived = 1, timeout = 1, nocoverage = 1
    // total = 3 + 1 + 1 + 1 = 6
    // score = (3 + 1) / 6 * 100 = 4 / 6 * 100 = 66.666... -> 66.67
    const res = scoreReport(JSON.stringify(report));
    expect(res).toEqual({
      total: 6,
      killed: 3,
      survived: 1,
      timedOut: 1,
      noCoverage: 1,
      score: 66.67,
    });
  });

  it('a report with no mutants gives score 0 and total 0', () => {
    const report = {
      files: {
        'src/a.ts': {
          mutants: [],
        },
      },
    };
    const res = scoreReport(JSON.stringify(report));
    expect(res).toEqual({
      total: 0,
      killed: 0,
      survived: 0,
      timedOut: 0,
      noCoverage: 0,
      score: 0,
    });
  });

  it('not json, empty object, and invalid files structure give all zeros', () => {
    expect(scoreReport('not json')).toEqual({
      total: 0,
      killed: 0,
      survived: 0,
      timedOut: 0,
      noCoverage: 0,
      score: 0,
    });
    expect(scoreReport('{}')).toEqual({
      total: 0,
      killed: 0,
      survived: 0,
      timedOut: 0,
      noCoverage: 0,
      score: 0,
    });
    expect(scoreReport('{"files":5}')).toEqual({
      total: 0,
      killed: 0,
      survived: 0,
      timedOut: 0,
      noCoverage: 0,
      score: 0,
    });
  });

  it('mutant entry that is not an object or has no status is ignored', () => {
    const report = {
      files: {
        'src/a.ts': {
          mutants: [
            null,
            5,
            { notStatus: 'Killed' },
            { status: 'Killed' },
          ],
        },
      },
    };
    const res = scoreReport(JSON.stringify(report));
    expect(res).toEqual({
      total: 1,
      killed: 1,
      survived: 0,
      timedOut: 0,
      noCoverage: 0,
      score: 100,
    });
  });

  it('runBite with fake run writes report, checks args and score', async () => {
    let capturedCommand = '';
    let capturedArgs: readonly string[] = [];
    let capturedOptions: any;

    const fakeRun: Run = async (cmd, args, opts): Promise<RunResult> => {
      capturedCommand = cmd;
      capturedArgs = args;
      capturedOptions = opts;

      const reportDir = path.join(tmpDir, 'reports', 'bite');
      fs.mkdirSync(reportDir, { recursive: true });
      fs.writeFileSync(
        path.join(reportDir, 'mutation.json'),
        JSON.stringify({
          files: {
            'src/foo.ts': {
              mutants: [{ status: 'Killed' }],
            },
          },
        }),
        'utf-8'
      );

      return { code: 0, stdout: 'ok', stderr: '', timedOut: false };
    };

    const req: BiteRequest = {
      cwd: tmpDir,
      file: 'src/foo.ts',
      startLine: 1,
      endLine: 5,
      pinGlob: 'tests/foo.test.ts',
      timeoutMs: 2000,
    };

    const outcome = await runBite(fakeRun, req);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.killed).toBe(1);
      expect(outcome.result.score).toBe(100);
    }

    expect(capturedCommand).toBe('npx');
    expect(capturedArgs).toEqual(['stryker', 'run', BITE_CONFIG_FILE]);
    expect(capturedOptions.cwd).toBe(tmpDir);
    expect(capturedOptions.timeoutMs).toBe(2000);

    const cfgContent = fs.readFileSync(path.join(tmpDir, BITE_CONFIG_FILE), 'utf-8');
    const parsedCfg = JSON.parse(cfgContent);
    expect(parsedCfg.mutate).toEqual(['src/foo.ts:1-5']);
  });

  it('an old report file present before the run is removed and timedOut gives error', async () => {
    const reportDir = path.join(tmpDir, 'reports', 'bite');
    fs.mkdirSync(reportDir, { recursive: true });
    const oldReportPath = path.join(reportDir, 'mutation.json');
    fs.writeFileSync(oldReportPath, 'old report', 'utf-8');

    // First test: fake run writes nothing -> ok false, error starts with "no mutation report"
    const fakeRunNoWrite: Run = async () => {
      return { code: 0, stdout: 'some stdout output', stderr: 'some stderr output', timedOut: false };
    };

    const req: BiteRequest = {
      cwd: tmpDir,
      file: 'src/foo.ts',
      startLine: 1,
      endLine: 5,
      pinGlob: 'tests/foo.test.ts',
      timeoutMs: 2000,
    };

    const outcome1 = await runBite(fakeRunNoWrite, req);
    expect(outcome1.ok).toBe(false);
    if (!outcome1.ok) {
      expect(outcome1.error.startsWith('no mutation report')).toBe(true);
    }

    // Second test: fake run returning timedOut true gives error "bite timed out"
    const fakeRunTimeout: Run = async () => {
      return { code: 124, stdout: '', stderr: '', timedOut: true };
    };

    const outcome2 = await runBite(fakeRunTimeout, req);
    expect(outcome2).toEqual({ ok: false, error: 'bite timed out' });

    // Third test: readFileSync error branch in runBite
    const fakeRunWriteDirAsReport: Run = async () => {
      const reportDir = path.join(tmpDir, 'reports', 'bite');
      fs.mkdirSync(reportDir, { recursive: true });
      // Create a directory at reportPath so reading it throws EISDIR / error
      const reportPath = path.join(reportDir, 'mutation.json');
      if (fs.existsSync(reportPath)) {
        try { fs.rmdirSync(reportPath); } catch {}
      }
      try { fs.mkdirSync(reportPath); } catch {}
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const outcome3 = await runBite(fakeRunWriteDirAsReport, req);
    expect(outcome3.ok).toBe(false);
    if (!outcome3.ok) {
      expect(outcome3.error.startsWith('no mutation report')).toBe(true);
    }
  });
});
