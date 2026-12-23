import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  prepareCheckout,
  headSha,
  parseStatus,
  changedFiles,
  keepOnly,
  diffOf,
  applyPatch,
  restoreFiles,
  IGNORED_PREFIXES,
} from '../src/checkout.js';
import { type Run, type RunResult } from '../src/exec.js';

describe('checkout module', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function fakeRun(answers: readonly RunResult[]): { run: Run; calls: { command: string; args: readonly string[]; options?: any }[] } {
    const calls: { command: string; args: readonly string[]; options?: any }[] = [];
    let index = 0;
    const run: Run = async (command, args, options) => {
      calls.push({ command, args, options });
      const next = answers[index];
      index++;
      if (next !== undefined) {
        return next;
      }
      return { code: 0, stdout: '', stderr: '', timedOut: false };
    };
    return { run, calls };
  }

  it('prepareCheckout runs four commands in order with right args, cwd, timeouts, and creates parent folder', async () => {
    const targetDir = path.join(tmpDir, 'sub', 'target-repo');
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const result = await prepareCheckout(run, {
      repo: 'owner/repo',
      sha: 'abcdef',
      dir: targetDir,
      extraPackages: ['pkg1'],
    });

    expect(result).toEqual({ ok: true, error: '' });
    expect(calls).toEqual([
      {
        command: 'git',
        args: ['clone', '--quiet', 'https://github.com/owner/repo.git', targetDir],
        options: { timeoutMs: 180000 },
      },
      {
        command: 'git',
        args: ['checkout', '--quiet', 'abcdef'],
        options: { cwd: targetDir, timeoutMs: 60000 },
      },
      {
        command: 'npm',
        args: ['ci', '--no-audit', '--no-fund'],
        options: { cwd: targetDir, timeoutMs: 600000 },
      },
      {
        command: 'npm',
        args: ['install', '--no-save', '--no-audit', '--no-fund', 'pkg1'],
        options: { cwd: targetDir, timeoutMs: 600000 },
      },
    ]);
  });

  it('prepareCheckout removes existing dir with a file in it first', async () => {
    const targetDir = path.join(tmpDir, 'existing');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, 'file.txt'), 'hello');

    const { run } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const result = await prepareCheckout(run, {
      repo: 'owner/repo',
      sha: 'abcdef',
      dir: targetDir,
      extraPackages: [],
    });

    expect(result.ok).toBe(true);
    expect(fs.existsSync(path.join(targetDir, 'file.txt'))).toBe(false);
  });

  it('prepareCheckout with no extraPackages only runs three commands', async () => {
    const targetDir = path.join(tmpDir, 'repo');
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    await prepareCheckout(run, {
      repo: 'owner/repo',
      sha: 'abcdef',
      dir: targetDir,
      extraPackages: [],
    });

    expect(calls).toHaveLength(3);
  });

  it('failing clone stops there and error is clone failed: stderr tail', async () => {
    const targetDir = path.join(tmpDir, 'repo');
    const { run } = fakeRun([
      { code: 1, stdout: '', stderr: 'fatal: repository not found\nline2\nline3\nline4\nline5\nline6', timedOut: false },
    ]);

    const result = await prepareCheckout(run, {
      repo: 'owner/repo',
      sha: 'abcdef',
      dir: targetDir,
      extraPackages: [],
    });

    expect(result).toEqual({
      ok: false,
      error: 'clone failed: line2\nline3\nline4\nline5\nline6',
    });
  });

  it('failing install gives install failed', async () => {
    const targetDir = path.join(tmpDir, 'repo');
    const { run } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'npm error code EBADENGINE', timedOut: false },
    ]);

    const result = await prepareCheckout(run, {
      repo: 'owner/repo',
      sha: 'abcdef',
      dir: targetDir,
      extraPackages: [],
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('install failed:');
  });

  it('headSha trims, and returns empty string on failure', async () => {
    const { run: runSuccess } = fakeRun([
      { code: 0, stdout: '  abc1234\n', stderr: '', timedOut: false },
    ]);
    expect(await headSha(runSuccess, tmpDir)).toBe('abc1234');

    const { run: runFailure } = fakeRun([
      { code: 1, stdout: '', stderr: 'error', timedOut: false },
    ]);
    expect(await headSha(runFailure, tmpDir)).toBe('');
  });

  it('parseStatus handles various statuses and drops ignored prefixes', async () => {
    const lines = [
      ' M src/a.ts',
      '?? pins/x.test.ts',
      'A  b.ts',
      'R  old.ts -> new.ts',
      ' M "quoted/path file.ts"',
      '',
      ...IGNORED_PREFIXES.map((prefix) => `?? ${prefix}ignored-file.ts`),
    ].join('\n');

    const result = parseStatus(lines);
    expect(result).toEqual([
      { path: 'src/a.ts', untracked: false },
      { path: 'pins/x.test.ts', untracked: true },
      { path: 'b.ts', untracked: false },
      { path: 'new.ts', untracked: false },
      { path: 'quoted/path file.ts', untracked: false },
    ]);
  });

  it('changedFiles returns empty on failure', async () => {
    const { run } = fakeRun([{ code: 1, stdout: '', stderr: '', timedOut: false }]);
    const files = await changedFiles(run, tmpDir);
    expect(files).toEqual([]);
  });

  it('keepOnly deletes untracked stray, restores tracked via git checkout, leaves allowed alone and returns reverted paths', async () => {
    const untrackedFile = path.join(tmpDir, 'untracked.ts');
    fs.writeFileSync(untrackedFile, 'untracked');
    const trackedFile = path.join(tmpDir, 'tracked.ts');
    fs.writeFileSync(trackedFile, 'tracked');
    const allowedFile = path.join(tmpDir, 'allowed.ts');
    fs.writeFileSync(allowedFile, 'allowed');

    const { run, calls } = fakeRun([
      {
        code: 0,
        stdout: '?? untracked.ts\n M tracked.ts\n M allowed.ts\n',
        stderr: '',
        timedOut: false,
      },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const reverted = await keepOnly(run, tmpDir, (p) => p === 'allowed.ts');

    expect(reverted).toEqual(['untracked.ts', 'tracked.ts']);
    expect(fs.existsSync(untrackedFile)).toBe(false);
    expect(calls.some((c) => c.command === 'git' && c.args.includes('checkout') && c.args.includes('tracked.ts'))).toBe(true);
  });

  it('diffOf passes paths after -- and returns stdout; with no paths returns empty and makes no call', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: 'diff output', stderr: '', timedOut: false },
    ]);

    const diff = await diffOf(run, tmpDir, 'abc123', ['file1.ts', 'file2.ts']);
    expect(diff).toBe('diff output');
    expect(calls[0]?.args).toEqual(['diff', 'abc123', '--', 'file1.ts', 'file2.ts']);

    const emptyDiff = await diffOf(run, tmpDir, 'abc123', []);
    expect(emptyDiff).toBe('');
    expect(calls).toHaveLength(1); // no new call made
  });

  it('diffOf returns empty on non-zero exit code', async () => {
    const { run } = fakeRun([
      { code: 1, stdout: 'diff', stderr: 'error', timedOut: false },
    ]);
    const diff = await diffOf(run, tmpDir, 'abc123', ['file1.ts']);
    expect(diff).toBe('');
  });

  it('applyPatch true on 0 and false on 1', async () => {
    const { run: run0 } = fakeRun([{ code: 0, stdout: '', stderr: '', timedOut: false }]);
    expect(await applyPatch(run0, tmpDir, 'patch.diff')).toBe(true);

    const { run: run1 } = fakeRun([{ code: 1, stdout: '', stderr: '', timedOut: false }]);
    expect(await applyPatch(run1, tmpDir, 'patch.diff')).toBe(false);
  });

  it('restoreFiles with paths and with none', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const res0 = await restoreFiles(run, tmpDir, []);
    expect(res0).toBe(true);
    expect(calls).toHaveLength(0);

    const res1 = await restoreFiles(run, tmpDir, ['a.ts']);
    expect(res1).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual(['checkout', 'HEAD', '--', 'a.ts']);
  });
});
