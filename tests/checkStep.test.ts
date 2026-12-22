import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { settingsFromEnv } from '../src/context.js';
import { newRecord, saveRecord, loadRecord } from '../src/issue.js';
import { branchName, attemptPassed, checkStep } from '../src/checkStep.js';
import * as vault from '../src/vault.js';
import * as checkout from '../src/checkout.js';
import * as github from '../src/github.js';
import * as gate from '../src/gate.js';
import * as fixStep from '../src/fixStep.js';

vi.mock('../src/vault.js', async () => {
  const actual = await vi.importActual<typeof import('../src/vault.js')>('../src/vault.js');
  return {
    ...actual,
    ensureVault: vi.fn(),
    ensureFix: vi.fn(),
    runPins: vi.fn(),
  };
});

vi.mock('../src/checkout.js', async () => {
  const actual = await vi.importActual<typeof import('../src/checkout.js')>('../src/checkout.js');
  return {
    ...actual,
    restoreFiles: vi.fn(),
    applyPatch: vi.fn(),
  };
});

vi.mock('../src/github.js', async () => {
  const actual = await vi.importActual<typeof import('../src/github.js')>('../src/github.js');
  return {
    ...actual,
    pushBranch: vi.fn(),
    openPullRequest: vi.fn(),
  };
});

vi.mock('../src/gate.js', async () => {
  const actual = await vi.importActual<typeof import('../src/gate.js')>('../src/gate.js');
  return {
    ...actual,
    scanAndGate: vi.fn(),
  };
});

vi.mock('../src/fixStep.js', async () => {
  const actual = await vi.importActual<typeof import('../src/fixStep.js')>('../src/fixStep.js');
  return {
    ...actual,
    retryFix: vi.fn(),
  };
});

describe('checkStep', () => {
  let tmpDir: string;
  let stateDir: string;
  let workDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
    stateDir = path.join(tmpDir, 'state');
    workDir = path.join(tmpDir, 'work');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(workDir, { recursive: true });

    vi.resetAllMocks();
    vi.mocked(vault.ensureVault).mockResolvedValue({ ok: true, error: '' });
    vi.mocked(vault.ensureFix).mockResolvedValue({ ok: true, error: '' });
    vi.mocked(vault.runPins).mockResolvedValue({ ok: true, passed: 10, failed: 0, failures: [] });
    vi.mocked(checkout.restoreFiles).mockResolvedValue(true);
    vi.mocked(checkout.applyPatch).mockResolvedValue(true);
    vi.mocked(github.pushBranch).mockResolvedValue({ ok: true, error: '' });
    vi.mocked(github.openPullRequest).mockResolvedValue({ number: 4, url: 'https://github.com/o/r/pull/4' });
    vi.mocked(gate.scanAndGate).mockResolvedValue({ status: 'OK', failed: [], findings: [], error: '' });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('computes branchName', () => {
    expect(branchName('foo')).toBe('night/foo');
  });

  it('checkStep happy path returns attempt passed and updates record', async () => {
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      NIGHT_TOKEN: 't',
      SONAR_TOKEN: 's',
    });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: 'ok', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };

    const candidate = {
      id: 'issue-1',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const record = newRecord(candidate, 'sha1');
    record.attempts.push({
      n: 1,
      requests: 5,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: [],
    });
    saveRecord(stateDir, record);

    const res = await checkStep(crew, 'issue-1');
    expect(res).toBe('attempt 1 passed all three checks');
    expect(github.pushBranch).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Object),
      expect.any(String),
      'night/issue-1',
      expect.stringContaining('refactor: '),
      ['src/foo.ts']
    );
  });

  it('throws without a record', async () => {
    const settings = settingsFromEnv({ GBM_STATE_DIR: stateDir, GBM_WORK_DIR: workDir });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: '', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    await expect(checkStep(crew, 'missing')).rejects.toThrow('no record for missing');
  });

  it('skips with a verdict', async () => {
    const settings = settingsFromEnv({ GBM_STATE_DIR: stateDir, GBM_WORK_DIR: workDir });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: '', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    const record = newRecord({ id: 'i2', file: 'a', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    record.verdict = 'merged';
    saveRecord(stateDir, record);
    const res = await checkStep(crew, 'i2');
    expect(res).toBe('skipped: already merged');
  });

  it('returns skipped: nothing to check with no attempts', async () => {
    const settings = settingsFromEnv({ GBM_STATE_DIR: stateDir, GBM_WORK_DIR: workDir });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: '', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    const record = newRecord({ id: 'i3', file: 'a', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    saveRecord(stateDir, record);
    const res = await checkStep(crew, 'i3');
    expect(res).toBe('skipped: nothing to check');
  });

  it('tests failure with maxAttempts 1 gives no retries left and runs pins and gate', async () => {
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      GBM_MAX_ATTEMPTS: '1',
      NIGHT_TOKEN: 't',
      SONAR_TOKEN: 's',
    });
    const crew = {
      settings,
      run: async (_cmd: string, args: readonly string[]) => {
        if (args.includes('--coverage') || args.includes('vitest')) {
          return { code: 1, stdout: 'test failure output', stderr: '', timedOut: false };
        }
        return { code: 0, stdout: 'ok', stderr: '', timedOut: false };
      },
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    const record = newRecord({ id: 'i4', file: 'a.ts', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    record.attempts.push({
      n: 1,
      requests: 1,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: [],
    });
    saveRecord(stateDir, record);

    const res = await checkStep(crew, 'i4');
    expect(res).toBe('attempt 1 failed; no retries left');
    expect(vault.runPins).toHaveBeenCalled();
    expect(gate.scanAndGate).toHaveBeenCalled();
  });

  it('failing pins add Behaviour changed messages', async () => {
    vi.mocked(vault.runPins).mockResolvedValue({
      ok: false,
      passed: 9,
      failed: 1,
      failures: ['"foo": expected 1 to deeply equal 2'],
    });
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      GBM_MAX_ATTEMPTS: '1',
      NIGHT_TOKEN: 't',
      SONAR_TOKEN: 's',
    });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: 'ok', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    const record = newRecord({ id: 'i5', file: 'a.ts', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    record.attempts.push({
      n: 1,
      requests: 1,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: [],
    });
    saveRecord(stateDir, record);

    await checkStep(crew, 'i5');
    const updated = loadRecord(stateDir, 'i5');
    const att = updated?.attempts[0];
    expect(att?.failures.some((f) => f.includes('Behaviour changed for recorded case'))).toBe(true);
  });

  it('gate ERROR adds quality gate error text', async () => {
    vi.mocked(gate.scanAndGate).mockResolvedValue({
      status: 'ERROR',
      failed: ['security_rating'],
      findings: [{ key: 'k1', rule: 'rule1', file: 'a.ts', line: 10, message: 'bad' }],
      error: '',
    });
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      GBM_MAX_ATTEMPTS: '1',
      NIGHT_TOKEN: 't',
      SONAR_TOKEN: 's',
    });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: 'ok', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    const record = newRecord({ id: 'i6', file: 'a.ts', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    record.attempts.push({
      n: 1,
      requests: 1,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: [],
    });
    saveRecord(stateDir, record);

    await checkStep(crew, 'i6');
    const updated = loadRecord(stateDir, 'i6');
    const att = updated?.attempts[0];
    expect(att?.failures.some((f) => f.includes('SonarQube quality gate ERROR'))).toBe(true);
    expect(att?.failures.some((f) => f.includes('SonarQube finding rule1'))).toBe(true);
  });

  it('dry run sets gate SKIPPED and calls neither pushBranch nor scanAndGate and passes', async () => {
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      GBM_DRY_RUN: '1',
    });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: 'ok', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    const record = newRecord({ id: 'i7', file: 'a.ts', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    record.attempts.push({
      n: 1,
      requests: 1,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: [],
    });
    saveRecord(stateDir, record);

    const res = await checkStep(crew, 'i7');
    expect(res).toBe('attempt 1 passed all three checks');
    expect(github.pushBranch).not.toHaveBeenCalled();
    expect(gate.scanAndGate).not.toHaveBeenCalled();
  });

  it('push failure gives gate PUSH_FAILED', async () => {
    vi.mocked(github.pushBranch).mockResolvedValue({ ok: false, error: 'network down' });
    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      GBM_MAX_ATTEMPTS: '1',
      NIGHT_TOKEN: 't',
      SONAR_TOKEN: 's',
    });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: 'ok', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };
    const record = newRecord({ id: 'i8', file: 'a.ts', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    record.attempts.push({
      n: 1,
      requests: 1,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: [],
    });
    saveRecord(stateDir, record);

    await checkStep(crew, 'i8');
    const updated = loadRecord(stateDir, 'i8');
    expect(updated?.attempts[0]?.gate).toBe('PUSH_FAILED');
  });

  it('failing first attempt calls retryFix and second attempt passes', async () => {
    vi.mocked(fixStep.retryFix).mockImplementation(async (c, rec, _failures) => {
      const newAtt = {
        n: 2,
        requests: 2,
        tests: 'not run' as const,
        pins: 'not run' as const,
        gate: 'NOT RUN',
        failures: [],
      };
      rec.attempts.push(newAtt);
      saveRecord(c.settings.stateDir, rec);
      return newAtt;
    });

    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
      GBM_MAX_ATTEMPTS: '2',
      NIGHT_TOKEN: 't',
      SONAR_TOKEN: 's',
    });

    let callCount = 0;
    const crew = {
      settings,
      run: async () => {
        callCount++;
        if (callCount === 1) {
          return { code: 1, stdout: 'fail', stderr: '', timedOut: false };
        }
        return { code: 0, stdout: 'ok', stderr: '', timedOut: false };
      },
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };

    const record = newRecord({ id: 'i9', file: 'a.ts', functionName: 'f', declaration: '', startLine: 1, endLine: 2, findings: [] }, 'sha');
    record.attempts.push({
      n: 1,
      requests: 1,
      tests: 'not run',
      pins: 'not run',
      gate: 'NOT RUN',
      failures: [],
    });
    saveRecord(stateDir, record);

    const res = await checkStep(crew, 'i9');
    expect(res).toBe('attempt 2 passed all three checks');
    expect(fixStep.retryFix).toHaveBeenCalled();
  });

  it('tests attemptPassed truth table', () => {
    const settings = settingsFromEnv({ GBM_STATE_DIR: stateDir, GBM_WORK_DIR: workDir });
    const crew = {
      settings,
      run: async () => ({ code: 0, stdout: '', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) }),
      sleep: async () => {},
      now: () => new Date(),
      log: () => {},
      note: () => {},
    };

    expect(attemptPassed(crew, { n: 1, requests: 1, tests: 'pass', pins: 'pass', gate: 'OK', failures: [] })).toBe(true);
    expect(attemptPassed(crew, { n: 1, requests: 1, tests: 'fail', pins: 'pass', gate: 'OK', failures: [] })).toBe(false);
    expect(attemptPassed(crew, { n: 1, requests: 1, tests: 'pass', pins: 'fail', gate: 'OK', failures: [] })).toBe(false);
    expect(attemptPassed(crew, { n: 1, requests: 1, tests: 'pass', pins: 'pass', gate: 'ERROR', failures: [] })).toBe(false);
  });
});
