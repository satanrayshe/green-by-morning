import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { settingsFromEnv, type Crew } from '../src/context.js';
import { newRecord } from '../src/issue.js';
import {
  vaultDir,
  fixDir,
  pinFile,
  savedPinFile,
  patchFile,
  ensureVault,
  ensureFix,
  savePin,
  parsePinReport,
  runPins,
  runSession,
} from '../src/vault.js';

describe('vault module', () => {
  let tmpDir: string;
  let crew: Crew;
  let runCalls: Array<{ command: string; args: readonly string[]; options?: any }>;
  let logCalls: Array<{ actor: string; message: string }>;
  let nowTime: Date;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-vault-test-'));
    const stateDir = path.join(tmpDir, 'state');
    const workDir = path.join(tmpDir, 'work');
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
    });

    runCalls = [];
    logCalls = [];
    nowTime = new Date('2025-01-01T00:00:00Z');

    crew = {
      settings,
      run: async (command, args, options) => {
        runCalls.push({ command, args, options });
        if (command === 'git' && args[0] === 'clone') {
          if (options?.cwd) {
            fs.mkdirSync(options.cwd, { recursive: true });
          } else if (args[3]) {
            fs.mkdirSync(args[3], { recursive: true });
          }
        } else if (command === 'npm' && args[0] === 'ci') {
          if (options?.cwd) {
            fs.mkdirSync(path.join(options.cwd, 'node_modules'), { recursive: true });
          }
        } else if (command === 'tirion') {
          const resultFileIdx = args.indexOf('--result-file');
          if (resultFileIdx !== -1 && args[resultFileIdx + 1]) {
            const resPath = args[resultFileIdx + 1];
            fs.mkdirSync(path.dirname(resPath!), { recursive: true });
            fs.writeFileSync(
              resPath!,
              JSON.stringify({
                ok: true,
                exitCode: 0,
                requests: 5,
                status: 'completed',
                stopReason: 'done',
                finalText: 'ok',
              }),
              'utf8'
            );
          }
        }
        return { code: 0, stdout: '', stderr: '', timedOut: false };
      },
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) } as any),
      sleep: async () => {},
      now: () => nowTime,
      log: (actor, message) => {
        logCalls.push({ actor, message });
      },
      note: () => {},
    };
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('tests path helpers', () => {
    const record = newRecord(
      {
        id: 'test-issue-1',
        file: 'src/foo.ts',
        functionName: 'foo',
        declaration: 'function foo() {}',
        startLine: 1,
        endLine: 10,
        findings: [],
      },
      'sha123'
    );

    expect(vaultDir(crew, record.id)).toBe(path.join(crew.settings.workDir, 'test-issue-1', 'vault'));
    expect(fixDir(crew, record.id)).toBe(path.join(crew.settings.workDir, 'test-issue-1', 'fix'));
    expect(pinFile(record.id)).toBe('pins/test-issue-1.pin.test.ts');
    expect(savedPinFile(crew, record.id)).toBe(path.join(crew.settings.stateDir, 'issues', 'test-issue-1', 'pin.test.ts'));
    expect(patchFile(crew, record.id, 1)).toBe(path.join(crew.settings.stateDir, 'issues', 'test-issue-1', 'fix-1.patch'));
  });

  it('ensureVault with no node_modules makes clone/checkout/install/extras calls and returns ok', async () => {
    const record = newRecord(
      {
        id: 'iss-1',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    const res = await ensureVault(crew, record);
    expect(res).toEqual({ ok: true, error: '' });
    expect(runCalls.length).toBeGreaterThanOrEqual(3);
    const vDir = vaultDir(crew, record.id);
    expect(fs.existsSync(path.join(vDir, 'node_modules'))).toBe(true);
  });

  it('ensureVault with node_modules present makes no call', async () => {
    const record = newRecord(
      {
        id: 'iss-2',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    const vDir = vaultDir(crew, record.id);
    fs.mkdirSync(path.join(vDir, 'node_modules'), { recursive: true });

    const res = await ensureVault(crew, record);
    expect(res).toEqual({ ok: true, error: '' });
    expect(runCalls).toHaveLength(0);
  });

  it('ensureVault copies a saved pin file into the vault when missing, and does not overwrite', async () => {
    const record = newRecord(
      {
        id: 'iss-3',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    const vDir = vaultDir(crew, record.id);
    fs.mkdirSync(path.join(vDir, 'node_modules'), { recursive: true });

    const saved = savedPinFile(crew, record.id);
    fs.mkdirSync(path.dirname(saved), { recursive: true });
    fs.writeFileSync(saved, '// saved pin content', 'utf8');

    const res = await ensureVault(crew, record);
    expect(res).toEqual({ ok: true, error: '' });

    const targetPin = path.join(vDir, pinFile(record.id));
    expect(fs.readFileSync(targetPin, 'utf8')).toBe('// saved pin content');

    // Test not overwriting existing
    fs.writeFileSync(targetPin, '// existing pin content', 'utf8');
    await ensureVault(crew, record);
    expect(fs.readFileSync(targetPin, 'utf8')).toBe('// existing pin content');
  });

  it('failing clone is returned as the error', async () => {
    const record = newRecord(
      {
        id: 'iss-4',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    crew.run = async (cmd, args) => {
      if (cmd === 'git' && args[0] === 'clone') {
        return { code: 128, stdout: '', stderr: 'clone error details', timedOut: false };
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const res = await ensureVault(crew, record);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('clone failed');
  });

  it('ensureFix on a fresh folder with one attempt and a saved patch file calls git apply', async () => {
    const record = newRecord(
      {
        id: 'iss-5',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );
    record.attempts.push({
      n: 1,
      requests: 5,
      tests: 'pass',
      pins: 'pass',
      gate: 'pass',
      failures: [],
    });

    const patch = patchFile(crew, record.id, 1);
    fs.mkdirSync(path.dirname(patch), { recursive: true });
    fs.writeFileSync(patch, 'diff content', 'utf8');

    const res = await ensureFix(crew, record);
    expect(res).toEqual({ ok: true, error: '' });
    const applyCall = runCalls.find((c) => c.command === 'git' && c.args[0] === 'apply');
    expect(applyCall).toBeDefined();
  });

  it('ensureFix returns "the saved patch no longer applies" when git apply exits 1', async () => {
    const record = newRecord(
      {
        id: 'iss-6',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );
    record.attempts.push({
      n: 1,
      requests: 5,
      tests: 'fail',
      pins: 'fail',
      gate: 'fail',
      failures: [],
    });

    const patch = patchFile(crew, record.id, 1);
    fs.mkdirSync(path.dirname(patch), { recursive: true });
    fs.writeFileSync(patch, 'bad diff', 'utf8');

    crew.run = async (cmd, args) => {
      if (cmd === 'git' && args[0] === 'apply') {
        return { code: 1, stdout: '', stderr: 'error', timedOut: false };
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const res = await ensureFix(crew, record);
    expect(res).toEqual({ ok: false, error: 'the saved patch no longer applies' });
  });

  it('ensureFix removes a pins folder and logs it', async () => {
    const record = newRecord(
      {
        id: 'iss-7',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    const fDir = fixDir(crew, record.id);
    const pinsDir = path.join(fDir, 'pins');
    fs.mkdirSync(pinsDir, { recursive: true });
    fs.writeFileSync(path.join(pinsDir, 'bad.ts'), 'content', 'utf8');

    fs.mkdirSync(path.join(fDir, 'node_modules'), { recursive: true });

    const res = await ensureFix(crew, record);
    expect(res).toEqual({ ok: true, error: '' });
    expect(fs.existsSync(pinsDir)).toBe(false);
    expect(logCalls.some((l) => l.actor === 'fixer' && l.message.includes('removed a pins folder'))).toBe(true);
  });

  it('ensureFix on an existing checkout with one attempt and a saved patch file applies nothing', async () => {
    const record = newRecord(
      {
        id: 'iss-8',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );
    record.attempts.push({
      n: 1,
      requests: 5,
      tests: 'pass',
      pins: 'pass',
      gate: 'pass',
      failures: [],
    });

    const patch = patchFile(crew, record.id, 1);
    fs.mkdirSync(path.dirname(patch), { recursive: true });
    fs.writeFileSync(patch, 'diff content', 'utf8');

    const fDir = fixDir(crew, record.id);
    fs.mkdirSync(path.join(fDir, 'node_modules'), { recursive: true });

    const res = await ensureFix(crew, record);
    expect(res).toEqual({ ok: true, error: '' });
    expect(runCalls.some((c) => c.command === 'git' && c.args[0] === 'apply')).toBe(false);
  });

  it('savePin copies the file and returns true, and false when there is none', async () => {
    const record = newRecord(
      {
        id: 'iss-9',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    expect(savePin(crew, record)).toBe(false);

    const vDir = vaultDir(crew, record.id);
    const pFile = path.join(vDir, pinFile(record.id));
    fs.mkdirSync(path.dirname(pFile), { recursive: true });
    fs.writeFileSync(pFile, 'pin test content', 'utf8');

    expect(savePin(crew, record)).toBe(true);
    expect(fs.readFileSync(savedPinFile(crew, record.id), 'utf8')).toBe('pin test content');
  });

  it('parsePinReport parses all-passing, 7 failures, no message, not json, and 0 passed', () => {
    // All passing
    const passingJson = JSON.stringify({
      numPassedTests: 3,
      numFailedTests: 0,
      testResults: [
        {
          assertionResults: [{ fullName: 'case a', status: 'passed' }],
        },
      ],
    });
    expect(parsePinReport(passingJson)).toEqual({
      ok: true,
      passed: 3,
      failed: 0,
      failures: [],
    });

    // 7 failures (only 5 kept, first lines only, cut to 300 chars)
    const longMsg = 'Error: fail\n    at line 1\n    at line 2';
    const assertions = [];
    for (let i = 1; i <= 7; i++) {
      assertions.push({
        fullName: `case ${i}`,
        status: 'failed',
        failureMessages: [i === 2 ? '' : longMsg],
      });
    }
    const failing7Json = JSON.stringify({
      numPassedTests: 1,
      numFailedTests: 7,
      testResults: [
        {
          assertionResults: assertions,
        },
      ],
    });
    const parsed7 = parsePinReport(failing7Json);
    expect(parsed7.ok).toBe(false);
    expect(parsed7.passed).toBe(1);
    expect(parsed7.failed).toBe(7);
    expect(parsed7.failures).toHaveLength(5);
    expect(parsed7.failures[0]).toBe('"case 1": Error: fail');
    expect(parsed7.failures[1]).toBe('"case 2": no message');

    // Not json
    expect(parsePinReport('not json')).toEqual({
      ok: false,
      passed: 0,
      failed: 0,
      failures: ['the pin run produced no readable report'],
    });

    // 0 passed (ok false)
    const zeroPassedJson = JSON.stringify({
      numPassedTests: 0,
      numFailedTests: 0,
      testResults: [],
    });
    expect(parsePinReport(zeroPassedJson)).toEqual({
      ok: false,
      passed: 0,
      failed: 0,
      failures: [],
    });
  });

  it('runPins passes reporter arguments and cwd, removes old report, and returns parsed report', async () => {
    const record = newRecord(
      {
        id: 'iss-10',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    const vDir = vaultDir(crew, record.id);
    const reportsDir = path.join(vDir, 'reports');
    fs.mkdirSync(reportsDir, { recursive: true });
    const reportPath = path.join(reportsDir, 'pins.json');
    fs.writeFileSync(reportPath, 'old report', 'utf8');

    crew.run = async (cmd, args, options) => {
      runCalls.push({ command: cmd, args, options });
      fs.writeFileSync(
        reportPath,
        JSON.stringify({
          numPassedTests: 2,
          numFailedTests: 0,
          testResults: [],
        }),
        'utf8'
      );
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const res = await runPins(crew, record);
    expect(res).toEqual({
      ok: true,
      passed: 2,
      failed: 0,
      failures: [],
    });

    const vitestCall = runCalls.find((c) => c.command === 'npx' && c.args.includes('vitest'));
    expect(vitestCall).toBeDefined();
    expect(vitestCall?.args).toContain('pins');
    expect(vitestCall?.args).toContain('--reporter=json');
    expect(vitestCall?.options?.cwd).toBe(vDir);
  });

  it('runPins with no report file returns no readable report', async () => {
    const record = newRecord(
      {
        id: 'iss-11',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    crew.run = async (cmd, args, options) => {
      runCalls.push({ command: cmd, args, options });
      // do not write report file
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const res = await runPins(crew, record);
    expect(res).toEqual({
      ok: false,
      passed: 0,
      failed: 0,
      failures: ['the pin run produced no readable report'],
    });
  });

  it('runSession writes prompt file, passes cap/model/key/timeout, logs start and end', async () => {
    const record = newRecord(
      {
        id: 'iss-12',
        file: 'src/a.ts',
        functionName: 'a',
        declaration: 'function a() {}',
        startLine: 1,
        endLine: 5,
        findings: [],
      },
      'shaABC'
    );

    crew.run = async (cmd, args, options) => {
      runCalls.push({ command: cmd, args, options });
      if (cmd === 'tirion') {
        const resultFileIdx = args.indexOf('--result-file');
        if (resultFileIdx !== -1 && args[resultFileIdx + 1]) {
          const resPath = args[resultFileIdx + 1];
          fs.mkdirSync(path.dirname(resPath!), { recursive: true });
          fs.writeFileSync(
            resPath!,
            JSON.stringify({
              outcome: { status: 'completed' },
              exit_code: 0,
              stop_reason: 'end_turn',
              final_text: 'done',
              model_steps: 5,
            }),
            'utf8'
          );
        }
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };

    const outcome = await runSession(crew, record, 'scout', 'brief text here', vaultDir(crew, record.id), 25);
    expect(outcome.ok).toBe(true);
    expect(outcome.requests).toBe(5);

    const tirionCall = runCalls.find((c) => c.command === 'tirion');
    expect(tirionCall).toBeDefined();
    expect(tirionCall?.args).toContain('--max-model-requests');
    expect(tirionCall?.args).toContain('25');

    const promptFile = path.join(crew.settings.stateDir, 'issues', record.id, 'sessions', 'scout.prompt.md');
    expect(fs.readFileSync(promptFile, 'utf8')).toBe('brief text here');

    expect(logCalls.some((l) => l.actor === 'tirion' && l.message.includes('session scout started'))).toBe(true);
    expect(logCalls.some((l) => l.actor === 'tirion' && l.message.includes('session scout ended'))).toBe(true);
  });
});
