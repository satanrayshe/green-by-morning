import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import os from 'node:os';
import {
  candidateId,
  readFindingsFile,
  buildQueue,
  scout,
  TOOL_PACKAGES,
} from '../src/scout.js';
import { makeCrew } from '../src/context.js';
import type { Finding } from '../src/sonar.js';

describe('scout', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-scout-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('candidateId replaces invalid characters', () => {
    expect(candidateId('src/utils.ts', 'compareNumber')).toBe('utils-compareNumber');
    expect(candidateId('src/foo.bar.ts', 'my$func.name')).toBe('foo-bar-my-func-name');
  });

  it('readFindingsFile handles missing file, invalid json, non-array, and drops malformed entries', () => {
    expect(readFindingsFile(path.join(tmpDir, 'missing.json'))).toEqual([]);

    const brokenPath = path.join(tmpDir, 'broken.json');
    fs.writeFileSync(brokenPath, 'not json', 'utf8');
    expect(readFindingsFile(brokenPath)).toEqual([]);

    const objPath = path.join(tmpDir, 'obj.json');
    fs.writeFileSync(objPath, '{}', 'utf8');
    expect(readFindingsFile(objPath)).toEqual([]);

    const validPath = path.join(tmpDir, 'valid.json');
    const data = [
      { key: 'K1', rule: 'typescript:S3776', file: 'src/a.ts', line: 1, message: 'msg1' },
      { key: 'K2', rule: 'bad' }, // malformed
      null,
      { key: 'K3', rule: 'typescript:S3358', file: 'src/a.ts', line: 5, message: 'msg3' },
    ];
    fs.writeFileSync(validPath, JSON.stringify(data), 'utf8');
    const parsed = readFindingsFile(validPath);
    expect(parsed).toEqual([
      { key: 'K1', rule: 'typescript:S3776', file: 'src/a.ts', line: 1, message: 'msg1' },
      { key: 'K3', rule: 'typescript:S3358', file: 'src/a.ts', line: 5, message: 'msg3' },
    ]);
  });

  it('buildQueue builds candidates, attaches inner/outer findings, skips non-functions and unknown files, and sorts correctly', () => {
    // lines 1-5: small
    // lines 7-20: big
    // lines 9-12: inner
    const source = [
      'export function small(a: number) {', // 1
      '  return a + 1;',                   // 2
      '}',                                  // 3
      '',                                   // 4
      '',                                   // 5
      '',                                   // 6
      'export function big(a: number) {',   // 7
      '  const x = 1;',                   // 8
      '  function inner(b: number) {',      // 9
      '    return b + 2;',                  // 10
      '  }',                                // 11
      '  return inner(x);',               // 12
      '}',                                  // 13
    ].join('\n');

    const findings: Finding[] = [
      { key: 'F1', rule: 'typescript:S3776', file: 'src/a.ts', line: 7, message: 'big cognitive' },
      { key: 'F2', rule: 'typescript:S3358', file: 'src/a.ts', line: 12, message: 'inside big' },
      { key: 'F3', rule: 'typescript:S3358', file: 'src/a.ts', line: 10, message: 'inside inner' },
      { key: 'F4', rule: 'typescript:S3358', file: 'src/a.ts', line: 25, message: 'outside all' },
      { key: 'F5', rule: 'typescript:S3776', file: 'src/a.ts', line: 4, message: 'not function start' },
      { key: 'F6', rule: 'typescript:S3776', file: 'src/unknown.ts', line: 1, message: 'unknown file' },
    ];

    const queue = buildQueue(findings, (file) => {
      if (file === 'src/a.ts') {
        return source;
      }
      return undefined;
    });

    expect(queue.skipped).toContain('src/a.ts:25 typescript:S3358: not inside a function in the queue; left for a person');
    expect(queue.skipped).toContain('src/a.ts:4 typescript:S3776: no function body found at that line');
    expect(queue.skipped).toContain('src/unknown.ts:1 typescript:S3776: no function body found at that line');

    expect(queue.candidates.map((c) => c.functionName)).toContain('big');
    expect(queue.candidates.map((c) => c.functionName)).toContain('inner');

    const innerCand = queue.candidates.find((c) => c.functionName === 'inner');
    expect(innerCand).toBeDefined();
    expect(innerCand?.findings.map((f) => f.message)).toContain('inside inner');
    expect(innerCand?.findings.map((f) => f.message)).not.toContain('inside big');

    const bigCand = queue.candidates.find((c) => c.functionName === 'big');
    expect(bigCand).toBeDefined();
    expect(bigCand?.findings.map((f) => f.message)).toContain('inside big');
    expect(bigCand?.findings.map((f) => f.message)).not.toContain('inside inner');
  });

  it('buildQueue handles duplicate ids across files with same base name', () => {
    const source1 = 'export function foo() {\n  return 1;\n}';
    const source2 = 'export function foo() {\n  return 2;\n}';

    const findings: Finding[] = [
      { key: 'F1', rule: 'typescript:S3776', file: 'a/x.ts', line: 1, message: 'm1' },
      { key: 'F2', rule: 'typescript:S3776', file: 'b/x.ts', line: 1, message: 'm2' },
    ];

    const queue = buildQueue(findings, (file) => {
      if (file === 'a/x.ts') return source1;
      if (file === 'b/x.ts') return source2;
      return undefined;
    });

    expect(queue.candidates.length).toBe(2);
    expect(queue.candidates[0]?.id).not.toBe(queue.candidates[1]?.id);
  });

  it('scout happy path and dryRun and error paths', async () => {
    const workDir = path.join(tmpDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });

    let runCalls = 0;
    const runFn = async (cmd: string, args: readonly string[], opts?: { cwd?: string }) => {
      runCalls++;
      if (cmd === 'git' && args[0] === 'clone') {
        const targetDir = args[args.length - 1];
        if (targetDir) {
          fs.mkdirSync(path.join(targetDir, 'src'), { recursive: true });
          fs.writeFileSync(
            path.join(targetDir, 'src', 'a.ts'),
            'export function testFunc() {\n  return true;\n}\n',
            'utf8'
          );
        }
        return { code: 0, stdout: '', stderr: '', timedOut: false };
      }
      if (cmd === 'git' && args[0] === 'rev-parse') {
        return { code: 0, stdout: 'abc123\n', stderr: '', timedOut: false };
      }
      if (cmd === 'npx' && args.includes('@sonar/scan@5.1.0')) {
        if (opts?.cwd) {
          const swDir = path.join(opts.cwd, '.scannerwork');
          fs.mkdirSync(swDir, { recursive: true });
          fs.writeFileSync(path.join(swDir, 'report-task.txt'), 'ceTaskId=T1\n', 'utf8');
        }
        return { code: 0, stdout: '', stderr: '', timedOut: false };
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const fetchFn = async (url: string) => {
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
          json: async () => ({ projectStatus: { status: 'OK', conditions: [] } }),
        };
      }
      if (url.includes('/api/issues/search')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            issues: [
              {
                key: 'ISS1',
                rule: 'typescript:S3776',
                component: 'proj:src/a.ts',
                line: 1,
                message: 'cognitive',
              },
            ],
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const logLines: string[] = [];
    const crew = makeCrew(
      {
        targetRepo: 'owner/repo',
        targetBranch: 'main',
        stateDir: path.join(tmpDir, 'state'),
        workDir,
        model: 'gemini',
        apiKey: '',
        githubToken: '',
        sonar: { host: 'https://sonarcloud.io', token: 'token', organization: 'org', projectKey: 'proj' },
        dryRun: false,
        rules: ['typescript:S3776'],
        minBiteScore: 60,
        maxAttempts: 2,
        pinRequestCap: 30,
        fixRequestCap: 25,
        sessionTimeoutSec: 600,
      },
      {
        run: runFn,
        fetchFn,
        sleep: async () => {},
        log: (actor: string, msg: string) => {
          logLines.push(`[${actor}] ${msg}`);
        },
      }
    );

    const res = await scout(crew);
    expect(res.error).toBe('');
    expect(res.baseSha).toBe('abc123');
    expect(res.backlog).toBe(1);
    expect(res.candidates.length).toBe(1);
    expect(res.candidates[0]?.functionName).toBe('testFunc');
    expect(logLines.some((l) => l.includes('main branch gate status: OK'))).toBe(true);

    // dryRun test with GBM_FINDINGS_FILE
    const findingsJsonPath = path.join(tmpDir, 'findings.json');
    fs.writeFileSync(
      findingsJsonPath,
      JSON.stringify([
        {
          key: 'ISS2',
          rule: 'typescript:S3776',
          file: 'src/a.ts',
          line: 1,
          message: 'dry cognitive',
        },
      ]),
      'utf8'
    );

    const oldEnv = process.env['GBM_FINDINGS_FILE'];
    process.env['GBM_FINDINGS_FILE'] = findingsJsonPath;
    const dryCrew = makeCrew(
      {
        ...crew.settings,
        dryRun: true,
      },
      {
        run: runFn,
        fetchFn: async () => {
          throw new Error('should not fetch in dryRun with findings file');
        },
        sleep: async () => {},
        log: () => {},
      }
    );

    const dryRes = await scout(dryCrew);
    if (oldEnv !== undefined) {
      process.env['GBM_FINDINGS_FILE'] = oldEnv;
    } else {
      delete process.env['GBM_FINDINGS_FILE'];
    }

    expect(dryRes.error).toBe('');
    expect(dryRes.baseSha).toBe('abc123');
    expect(dryRes.candidates.length).toBe(1);

    // Failing clone
    const failCloneRun = async (cmd: string, args: readonly string[]) => {
      if (cmd === 'git' && args[0] === 'clone') {
        return { code: 1, stdout: '', stderr: 'clone error', timedOut: false };
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };
    const failCloneCrew = makeCrew(crew.settings, {
      run: failCloneRun,
      fetchFn,
      sleep: async () => {},
      log: () => {},
    });
    const failCloneRes = await scout(failCloneCrew);
    expect(failCloneRes.error).toContain('clone failed');
    expect(failCloneRes.candidates).toEqual([]);

    // Failing scan (scanner exit code 1)
    const failScanRun = async (cmd: string, args: readonly string[]) => {
      if (cmd === 'git' && args[0] === 'clone') {
        const targetDir = args[args.length - 1];
        if (targetDir) {
          fs.mkdirSync(path.join(targetDir, 'src'), { recursive: true });
        }
        return { code: 0, stdout: '', stderr: '', timedOut: false };
      }
      if (cmd === 'git' && args[0] === 'rev-parse') {
        return { code: 0, stdout: 'abc123\n', stderr: '', timedOut: false };
      }
      if (cmd === 'npx' && args.includes('@sonar/scan@5.1.0')) {
        return { code: 1, stdout: 'scanner failed out', stderr: '', timedOut: false };
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };
    const failScanCrew = makeCrew(crew.settings, {
      run: failScanRun,
      fetchFn,
      sleep: async () => {},
      log: () => {},
    });
    const failScanRes = await scout(failScanCrew);
    expect(failScanRes.error).toContain('scan of main failed');

    // Failing issues call (fetch answers 500)
    const errFetchFn = async (url: string) => {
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
          json: async () => ({ projectStatus: { status: 'OK', conditions: [] } }),
        };
      }
      if (url.includes('/api/issues/search')) {
        return {
          ok: false,
          status: 500,
          json: async () => ({}),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const errFetchCrew = makeCrew(
      { ...crew.settings, dryRun: false },
      {
        run: runFn,
        fetchFn: errFetchFn,
        sleep: async () => {},
        log: () => {},
      }
    );
    const errFetchRes = await scout(errFetchCrew);
    expect(errFetchRes.error).toContain('SonarQube API /api/issues/search answered 500');
  });
});
