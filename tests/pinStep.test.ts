import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { settingsFromEnv, type Crew } from '../src/context.js';
import { newRecord, loadRecord, saveRecord } from '../src/issue.js';
import { vaultDir, pinFile, ensureVault, runPins, runSession, savePin } from '../src/vault.js';
import { keepOnly } from '../src/checkout.js';
import { runBite } from '../src/bite.js';
import { briefTarget, writePins, pinStep, biteStep } from '../src/pinStep.js';

vi.mock('../src/vault.js', async () => ({
  ...(await vi.importActual<typeof import('../src/vault.js')>('../src/vault.js')),
  ensureVault: vi.fn(),
  runPins: vi.fn(),
  runSession: vi.fn(),
  savePin: vi.fn(),
}));

vi.mock('../src/checkout.js', async () => ({
  ...(await vi.importActual<typeof import('../src/checkout.js')>('../src/checkout.js')),
  keepOnly: vi.fn(),
}));

vi.mock('../src/bite.js', async () => ({
  ...(await vi.importActual<typeof import('../src/bite.js')>('../src/bite.js')),
  runBite: vi.fn(),
}));

describe('pinStep module', () => {
  let tmpDir: string;
  let stateDir: string;
  let workDir: string;
  let crew: Crew;
  let logs: string[];

  beforeEach(() => {
    vi.resetAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-pinStep-test-'));
    stateDir = path.join(tmpDir, 'state');
    workDir = path.join(tmpDir, 'work');
    logs = [];

    const settings = settingsFromEnv({
      GBM_STATE_DIR: stateDir,
      GBM_WORK_DIR: workDir,
    });

    crew = {
      settings,
      run: async () => ({ code: 0, stdout: '', stderr: '', timedOut: false }),
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({}) } as any),
      sleep: async () => {},
      now: () => new Date(),
      log: (a, m) => {
        logs.push(a + ' ' + m);
      },
      note: () => {},
    };

    vi.mocked(ensureVault).mockResolvedValue({ ok: true, error: '' });
    vi.mocked(runSession).mockResolvedValue({
      ok: true,
      exitCode: 0,
      requests: 7,
      status: 'completed',
      stopReason: 'end_turn',
      finalText: '',
    });
    vi.mocked(keepOnly).mockResolvedValue([]);
    vi.mocked(runPins).mockResolvedValue({ ok: true, passed: 12, failed: 0, failures: [] });
    vi.mocked(savePin).mockReturnValue(true);
    vi.mocked(runBite).mockResolvedValue({
      ok: true,
      result: { total: 10, killed: 9, survived: 1, timedOut: 0, noCoverage: 0, score: 90 },
    });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('pinStep happy path', async () => {
    const candidate = {
      id: 'iss-1',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const vDir = vaultDir(crew, 'iss-1');
    const targetPin = path.join(vDir, pinFile('iss-1'));
    fs.mkdirSync(path.dirname(targetPin), { recursive: true });
    fs.writeFileSync(targetPin, 'content', 'utf8');

    const result = await pinStep(crew, 'iss-1');
    expect(result).toBe('12 pins');
    const updated = loadRecord(stateDir, 'iss-1');
    expect(updated?.pinCases).toBe(12);
    expect(updated?.pinRequests).toBe(7);
  });

  it('pinStep throws without a record', async () => {
    await expect(pinStep(crew, 'missing')).rejects.toThrow('no record for missing');
  });

  it('pinStep skips a record with a verdict', async () => {
    const candidate = {
      id: 'iss-2',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    rec.verdict = 'refused';
    rec.reason = 'already refused';
    saveRecord(stateDir, rec);

    const result = await pinStep(crew, 'iss-2');
    expect(result).toBe('skipped: already refused');
  });

  it('vault failure refuses', async () => {
    vi.mocked(ensureVault).mockResolvedValue({ ok: false, error: 'checkout failed' });
    const candidate = {
      id: 'iss-3',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const result = await pinStep(crew, 'iss-3');
    expect(result).toContain('the vault checkout could not be prepared');
    const updated = loadRecord(stateDir, 'iss-3');
    expect(updated?.verdict).toBe('refused');
  });

  it('no pin file refuses with "the session wrote no pin file"', async () => {
    const candidate = {
      id: 'iss-4',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    // Do not create pin file, or delete if created by ensureVault/etc
    const result = await pinStep(crew, 'iss-4');
    expect(result).toBe('the session wrote no pin file');
  });

  it('failing pins refuse with the counts', async () => {
    vi.mocked(runPins).mockResolvedValue({ ok: false, passed: 5, failed: 2, failures: ['a'] });
    const candidate = {
      id: 'iss-5',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const vDir = vaultDir(crew, 'iss-5');
    const targetPin = path.join(vDir, pinFile('iss-5'));
    fs.mkdirSync(path.dirname(targetPin), { recursive: true });
    fs.writeFileSync(targetPin, 'content', 'utf8');

    const result = await pinStep(crew, 'iss-5');
    expect(result).toContain('the pins do not pass on the unchanged code (5 passed, 2 failed)');
  });

  it('biteStep happy path stores record.bite', async () => {
    const candidate = {
      id: 'iss-6',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const result = await biteStep(crew, 'iss-6');
    expect(result).toContain('score 90%');
    const updated = loadRecord(stateDir, 'iss-6');
    expect(updated?.bite?.score).toBe(90);
  });

  it('bite not ok refuses', async () => {
    vi.mocked(runBite).mockResolvedValue({ ok: false, error: 'failed' });
    const candidate = {
      id: 'iss-7',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const result = await biteStep(crew, 'iss-7');
    expect(result).toContain('the bite could not run');
  });

  it('total 0 refuses', async () => {
    vi.mocked(runBite).mockResolvedValue({
      ok: true,
      result: { total: 0, killed: 0, survived: 0, timedOut: 0, noCoverage: 0, score: 0 },
    });
    const candidate = {
      id: 'iss-8',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const result = await biteStep(crew, 'iss-8');
    expect(result).toContain('the bite could not change anything');
  });

  it('low score then second bite passes with strengthened true and runBite called twice', async () => {
    vi.mocked(runBite)
      .mockResolvedValueOnce({
        ok: true,
        result: { total: 10, killed: 2, survived: 8, timedOut: 0, noCoverage: 0, score: 20 },
      })
      .mockResolvedValueOnce({
        ok: true,
        result: { total: 10, killed: 9, survived: 1, timedOut: 0, noCoverage: 0, score: 90 },
      });

    const candidate = {
      id: 'iss-9',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const vDir = vaultDir(crew, 'iss-9');
    const targetPin = path.join(vDir, pinFile('iss-9'));
    fs.mkdirSync(path.dirname(targetPin), { recursive: true });
    fs.writeFileSync(targetPin, 'content', 'utf8');

    const result = await biteStep(crew, 'iss-9');
    expect(result).toContain('score 90%');
    const updated = loadRecord(stateDir, 'iss-9');
    expect(updated?.strengthened).toBe(true);
    expect(runBite).toHaveBeenCalledTimes(2);
  });

  it('low score twice refuses with too weak', async () => {
    vi.mocked(runBite).mockResolvedValue({
      ok: true,
      result: { total: 10, killed: 2, survived: 8, timedOut: 0, noCoverage: 0, score: 20 },
    });

    const candidate = {
      id: 'iss-10',
      file: 'src/foo.ts',
      functionName: 'foo',
      declaration: 'function foo() {}',
      startLine: 1,
      endLine: 5,
      findings: [],
    };
    const rec = newRecord(candidate, 'abc123');
    saveRecord(stateDir, rec);

    const vDir = vaultDir(crew, 'iss-10');
    const targetPin = path.join(vDir, pinFile('iss-10'));
    fs.mkdirSync(path.dirname(targetPin), { recursive: true });
    fs.writeFileSync(targetPin, 'content', 'utf8');

    const result = await biteStep(crew, 'iss-10');
    expect(result).toContain('the pins are too weak to trust: bite score 20% is under 60%');
  });
});
