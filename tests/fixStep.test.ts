import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as os from 'node:os';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeCrew } from '../src/context.js';
import { settingsFromEnv } from '../src/context.js';
import { newRecord, saveRecord, loadRecord } from '../src/issue.js';
import { fixStep, retryFix, runFixSession } from '../src/fixStep.js';
import { ensureFix, runSession } from '../src/vault.js';
import { keepOnly, diffOf } from '../src/checkout.js';

vi.mock('../src/vault.js', async () => ({
  ...(await vi.importActual<typeof import('../src/vault.js')>('../src/vault.js')),
  ensureFix: vi.fn(),
  runSession: vi.fn(),
}));

vi.mock('../src/checkout.js', async () => ({
  ...(await vi.importActual<typeof import('../src/checkout.js')>('../src/checkout.js')),
  keepOnly: vi.fn(),
  diffOf: vi.fn(),
}));

describe('fixStep', () => {
  let tmpDir: string;
  let crew: ReturnType<typeof makeCrew>;
  let logs: Array<{ actor: string; message: string }>;

  beforeEach(() => {
    vi.resetAllMocks();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-fix-test-'));
    logs = [];
    const settings = settingsFromEnv({
      GBM_STATE_DIR: tmpDir,
      GBM_WORK_DIR: tmpDir,
    });
    crew = makeCrew(settings, {
      log: (actor: string, message: string) => logs.push({ actor, message }),
      note: () => {},
    });

    vi.mocked(ensureFix).mockResolvedValue({ ok: true, error: '' });
    vi.mocked(runSession).mockResolvedValue({
      ok: true,
      exitCode: 0,
      requests: 6,
      status: 'completed',
      stopReason: 'end_turn',
      finalText: '',
    });
    vi.mocked(keepOnly).mockResolvedValue([]);
    vi.mocked(diffOf).mockResolvedValue('diff --git a/src/a.ts b/src/a.ts\n');
  });

  it('fixStep happy path writes patch and creates attempt', async () => {
    const candidate = {
      id: 'issue-1',
      file: 'src/a.ts',
      functionName: 'foo',
      declaration: 'export function foo()',
      startLine: 1,
      endLine: 10,
      findings: [],
    };
    const record = newRecord(candidate, 'sha123');
    saveRecord(tmpDir, record);

    const res = await fixStep(crew, 'issue-1');
    expect(res).toBe('attempt 1: patch saved');
    expect(ensureFix).toHaveBeenCalled();
    expect(runSession).toHaveBeenCalledWith(crew, expect.any(Object), 'fix-1', expect.any(String), expect.any(String), expect.any(Number));
    expect(diffOf).toHaveBeenCalledWith(crew.run, expect.any(String), 'sha123', ['src/a.ts']);

    const reloaded = loadRecord(tmpDir, 'issue-1')!;
    expect(reloaded.attempts).toHaveLength(1);
    expect(reloaded.attempts[0]?.requests).toBe(6);
    const patchPath = path.join(tmpDir, 'issues', 'issue-1', 'fix-1.patch');
    expect(fs.existsSync(patchPath)).toBe(true);
  });

  it('fixStep throws without a record', async () => {
    await expect(fixStep(crew, 'nonexistent')).rejects.toThrow('no record for nonexistent');
  });

  it('fixStep skips with a verdict', async () => {
    const record = newRecord({
      id: 'issue-2',
      file: 'src/a.ts',
      functionName: 'foo',
      declaration: 'export function foo()',
      startLine: 1,
      endLine: 10,
      findings: [],
    }, 'sha123');
    record.verdict = 'merged';
    saveRecord(tmpDir, record);

    const res = await fixStep(crew, 'issue-2');
    expect(res).toBe('skipped: already merged');
  });

  it('fixStep skips when an attempt exists', async () => {
    const record = newRecord({
      id: 'issue-3',
      file: 'src/a.ts',
      functionName: 'foo',
      declaration: 'export function foo()',
      startLine: 1,
      endLine: 10,
      findings: [],
    }, 'sha123');
    record.attempts.push({
      n: 1,
      requests: 5,
      tests: 'pass',
      pins: 'pass',
      gate: 'PASS',
      failures: [],
    });
    saveRecord(tmpDir, record);

    const res = await fixStep(crew, 'issue-3');
    expect(res).toBe('skipped: attempt 1 already exists');
  });

  it('fixStep refuses when ensureFix fails', async () => {
    vi.mocked(ensureFix).mockResolvedValue({ ok: false, error: 'disk error' });
    const record = newRecord({
      id: 'issue-4',
      file: 'src/a.ts',
      functionName: 'foo',
      declaration: 'export function foo()',
      startLine: 1,
      endLine: 10,
      findings: [],
    }, 'sha123');
    saveRecord(tmpDir, record);

    const res = await fixStep(crew, 'issue-4');
    expect(res).toContain('the fix checkout could not be prepared: disk error');
    const reloaded = loadRecord(tmpDir, 'issue-4')!;
    expect(reloaded.verdict).toBe('refused');
  });

  it('empty diff records failure and writes no patch', async () => {
    vi.mocked(diffOf).mockResolvedValue('');
    const record = newRecord({
      id: 'issue-5',
      file: 'src/a.ts',
      functionName: 'foo',
      declaration: 'export function foo()',
      startLine: 1,
      endLine: 10,
      findings: [],
    }, 'sha123');
    saveRecord(tmpDir, record);

    const attempt = await runFixSession(crew, record, 'some brief');
    expect(attempt.failures).toEqual(['the session changed nothing in src/a.ts']);
    const patchPath = path.join(tmpDir, 'issues', 'issue-5', 'fix-1.patch');
    expect(fs.existsSync(patchPath)).toBe(false);
  });

  it('retryFix makes attempt 2 with brief containing failure text', async () => {
    const record = newRecord({
      id: 'issue-6',
      file: 'src/a.ts',
      functionName: 'foo',
      declaration: 'export function foo()',
      startLine: 1,
      endLine: 10,
      findings: [],
    }, 'sha123');
    record.attempts.push({
      n: 1,
      requests: 6,
      tests: 'fail',
      pins: 'pass',
      gate: 'FAIL',
      failures: ['test failed'],
    });
    saveRecord(tmpDir, record);

    const attempt = await retryFix(crew, record, ['test failed']);
    expect(attempt.n).toBe(2);
    expect(runSession).toHaveBeenCalledWith(crew, record, 'fix-2', expect.stringContaining('test failed'), expect.any(String), expect.any(Number));
  });

  it('retryFix when ensureFix fails records attempt with failure and runs no session', async () => {
    vi.mocked(ensureFix).mockResolvedValue({ ok: false, error: 'vault corrupted' });
    const record = newRecord({
      id: 'issue-7',
      file: 'src/a.ts',
      functionName: 'foo',
      declaration: 'export function foo()',
      startLine: 1,
      endLine: 10,
      findings: [],
    }, 'sha123');
    saveRecord(tmpDir, record);

    const attempt = await retryFix(crew, record, ['something']);
    expect(attempt.failures).toEqual(['the fix checkout could not be prepared: vault corrupted']);
    expect(runSession).not.toHaveBeenCalled();
    const reloaded = loadRecord(tmpDir, 'issue-7')!;
    expect(reloaded.attempts).toHaveLength(1);
  });
});
