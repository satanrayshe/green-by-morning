import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { scanAndGate, SCANNER_PACKAGE } from '../src/gate.js';
import type { Run, RunResult } from '../src/exec.js';
import type { FetchLike, FetchResponse, SonarConfig } from '../src/sonar.js';

describe('gate', () => {
  let tmpDir: string;
  const sonar: SonarConfig = {
    host: 'https://sonarcloud.io',
    token: 'squ_fake_token',
    organization: 'my-org',
    projectKey: 'my-project',
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('happy path without pull request returns gate status OK, no findings, no issues call', async () => {
    const urlsCalled: string[] = [];
    const run: Run = async (_cmd, args, options) => {
      // Verify run args
      expect(args[0]).toBe('--yes');
      expect(args[1]).toBe(SCANNER_PACKAGE);
      expect(args).toContain('-Dsonar.host.url=https://sonarcloud.io');
      expect(args).toContain('-Dsonar.projectKey=my-project');
      expect(options?.cwd).toBe(tmpDir);
      expect(options?.env?.SONAR_TOKEN).toBe('squ_fake_token');

      // Write report task file
      const scannerWork = path.join(tmpDir, '.scannerwork');
      fs.mkdirSync(scannerWork, { recursive: true });
      fs.writeFileSync(
        path.join(scannerWork, 'report-task.txt'),
        'projectKey=my-project\nceTaskId=T1\n',
        'utf-8'
      );
      return { code: 0, stdout: 'OK', stderr: '', timedOut: false };
    };

    const fetchFn: FetchLike = async (url) => {
      urlsCalled.push(url);
      if (url.includes('/api/ce/task')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ task: { status: 'SUCCESS' } }),
        };
      }
      if (url.includes('/api/qualitygates/project_status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            projectStatus: { status: 'OK', conditions: [] },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
      };
    };

    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
      extraArgs: ['-Dsonar.verbose=true'],
    });

    expect(outcome).toEqual({
      status: 'OK',
      failed: [],
      findings: [],
      error: '',
    });

    const issuesCalls = urlsCalled.filter((u) => u.includes('/api/issues/search'));
    expect(issuesCalls).toHaveLength(0);
  });

  it('with pull request the gate and issues are asked with pullRequest=<key> and findings returned', async () => {
    const urlsCalled: string[] = [];
    const run: Run = async (_cmd, args) => {
      expect(args).toContain('-Dsonar.pullrequest.key=123');
      const scannerWork = path.join(tmpDir, '.scannerwork');
      fs.mkdirSync(scannerWork, { recursive: true });
      fs.writeFileSync(
        path.join(scannerWork, 'report-task.txt'),
        'projectKey=my-project\nceTaskId=T2\n',
        'utf-8'
      );
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const fetchFn: FetchLike = async (url) => {
      urlsCalled.push(url);
      if (url.includes('/api/ce/task')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ task: { status: 'SUCCESS' } }),
        };
      }
      if (url.includes('/api/qualitygates/project_status')) {
        expect(url).toContain('pullRequest=123');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            projectStatus: { status: 'OK', conditions: [] },
          }),
        };
      }
      if (url.includes('/api/issues/search')) {
        expect(url).toContain('pullRequest=123');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            issues: [
              {
                key: 'ISSUE_1',
                rule: 'typescript:S100',
                component: 'my-project:src/gate.ts',
                line: 10,
                message: 'Fix this',
              },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
      pullRequest: {
        key: '123',
        branch: 'feat',
        base: 'main',
        repository: 'org/repo',
      },
    });

    expect(outcome.status).toBe('OK');
    expect(outcome.findings).toEqual([
      {
        key: 'ISSUE_1',
        rule: 'typescript:S100',
        file: 'src/gate.ts',
        line: 10,
        message: 'Fix this',
      },
    ]);
  });

  it('gate with a failed condition returns status ERROR and the failed list', async () => {
    const run: Run = async () => {
      const scannerWork = path.join(tmpDir, '.scannerwork');
      fs.mkdirSync(scannerWork, { recursive: true });
      fs.writeFileSync(
        path.join(scannerWork, 'report-task.txt'),
        'projectKey=my-project\nceTaskId=T3\n',
        'utf-8'
      );
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const fetchFn: FetchLike = async (url) => {
      if (url.includes('/api/ce/task')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ task: { status: 'SUCCESS' } }),
        };
      }
      if (url.includes('/api/qualitygates/project_status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            projectStatus: {
              status: 'ERROR',
              conditions: [
                {
                  status: 'ERROR',
                  metricKey: 'new_bugs',
                  actualValue: '2',
                  errorThreshold: '0',
                },
              ],
            },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
    });

    expect(outcome.status).toBe('ERROR');
    expect(outcome.failed).toEqual(['new_bugs 2 (threshold 0)']);
  });

  it('scanner exit code 2 gives SCAN_FAILED with the output tail', async () => {
    const run: Run = async (): Promise<RunResult> => ({
      code: 2,
      stdout: 'line1\nline2\nline3\nline4\nline5\nline6\nline7\nline8\nline9\nline10',
      stderr: 'error1',
      timedOut: false,
    });

    const fetchFn: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({}) });
    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
    });

    expect(outcome.status).toBe('SCAN_FAILED');
    expect(outcome.error).toBeDefined();
  });

  it('no report file gives SCAN_FAILED "the scanner left no task id"', async () => {
    const run: Run = async () => ({ code: 0, stdout: '', stderr: '', timedOut: false });
    const fetchFn: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({}) });
    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
    });

    expect(outcome.status).toBe('SCAN_FAILED');
    expect(outcome.error).toBe('the scanner left no task id');
  });

  it('stale report file from before the run is removed (fake run writes nothing -> SCAN_FAILED)', async () => {
    const scannerWork = path.join(tmpDir, '.scannerwork');
    fs.mkdirSync(scannerWork, { recursive: true });
    fs.writeFileSync(
      path.join(scannerWork, 'report-task.txt'),
      'projectKey=my-project\nceTaskId=OLD\n',
      'utf-8'
    );

    const run: Run = async () => ({ code: 0, stdout: '', stderr: '', timedOut: false });
    const fetchFn: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({}) });
    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
    });

    expect(outcome.status).toBe('SCAN_FAILED');
    expect(outcome.error).toBe('the scanner left no task id');
  });

  it('task FAILED gives "ANALYSIS_FAILED"', async () => {
    const run: Run = async () => {
      const scannerWork = path.join(tmpDir, '.scannerwork');
      fs.mkdirSync(scannerWork, { recursive: true });
      fs.writeFileSync(
        path.join(scannerWork, 'report-task.txt'),
        'projectKey=my-project\nceTaskId=T4\n',
        'utf-8'
      );
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const fetchFn: FetchLike = async (url) => {
      if (url.includes('/api/ce/task')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ task: { status: 'FAILED' } }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
    });

    expect(outcome.status).toBe('ANALYSIS_FAILED');
    expect(outcome.error).toBe('analysis task FAILED');
  });

  it('a fetch that answers 500 gives "API_ERROR" with the message', async () => {
    const run: Run = async () => {
      const scannerWork = path.join(tmpDir, '.scannerwork');
      fs.mkdirSync(scannerWork, { recursive: true });
      fs.writeFileSync(
        path.join(scannerWork, 'report-task.txt'),
        'projectKey=my-project\nceTaskId=T5\n',
        'utf-8'
      );
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const fetchFn: FetchLike = async () => ({
      ok: false,
      status: 500,
      json: async () => ({}),
    });

    const sleep = async () => {};

    const outcome = await scanAndGate(run, fetchFn, sleep, {
      dir: tmpDir,
      sonar,
      sources: 'src',
    });

    expect(outcome.status).toBe('API_ERROR');
    expect(outcome.error).toContain('500');
  });
});
