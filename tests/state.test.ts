import { describe, it, expect } from 'vitest';
import { saveState, makeSaver, type StateRepo, type SyncResult } from '../src/state.js';
import type { Run, RunResult } from '../src/exec.js';

function fakeRun(answers: readonly RunResult[]): {
  run: Run;
  calls: { command: string; args: readonly string[]; options?: any }[];
} {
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

describe('state module', () => {
  const repo: StateRepo = { dir: '/path/to/repo', branch: 'main' };

  it('nothing to commit makes exactly two calls (add, status) and returns pushed false', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '   \n', stderr: '', timedOut: false },
    ]);

    const result = await saveState(run, repo, 'test message');
    expect(result).toEqual({ ok: true, pushed: false, error: '' });
    expect(calls).toEqual([
      {
        command: 'git',
        args: ['add', '-A'],
        options: { cwd: repo.dir },
      },
      {
        command: 'git',
        args: ['status', '--porcelain'],
        options: { cwd: repo.dir },
      },
    ]);
  });

  it('a change makes add, status, commit with the message, push to HEAD:refs/heads/<branch>, all with cwd = dir, and returns pushed true', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: 'M file.txt\n', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const result = await saveState(run, repo, 'step 1');
    expect(result).toEqual({ ok: true, pushed: true, error: '' });
    expect(calls).toEqual([
      {
        command: 'git',
        args: ['add', '-A'],
        options: { cwd: repo.dir },
      },
      {
        command: 'git',
        args: ['status', '--porcelain'],
        options: { cwd: repo.dir },
      },
      {
        command: 'git',
        args: ['commit', '--quiet', '-m', 'step 1'],
        options: { cwd: repo.dir },
      },
      {
        command: 'git',
        args: ['push', '--quiet', 'origin', 'HEAD:refs/heads/main'],
        options: { cwd: repo.dir, timeoutMs: 120000 },
      },
    ]);
  });

  it('a commit failure is reported and nothing is pushed', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: 'M file.txt\n', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'error: commit failed detail\nline2\nline3\nline4', timedOut: false },
    ]);

    const result = await saveState(run, repo, 'step 1');
    expect(result).toEqual({
      ok: false,
      pushed: false,
      error: 'commit failed: line2\nline3\nline4',
    });
    expect(calls).toHaveLength(3);
  });

  it('a first push failure triggers pull --rebase and a second push that succeeds', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: 'M file.txt\n', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'push rejected', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const result = await saveState(run, repo, 'step 1');
    expect(result).toEqual({ ok: true, pushed: true, error: '' });
    expect(calls[3]?.args).toEqual(['push', '--quiet', 'origin', 'HEAD:refs/heads/main']);
    expect(calls[4]?.args).toEqual(['pull', '--quiet', '--rebase', 'origin', 'main']);
    expect(calls[5]?.args).toEqual(['push', '--quiet', 'origin', 'HEAD:refs/heads/main']);
  });

  it('two push failures give push failed: ...', async () => {
    const { run } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: 'M file.txt\n', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'first fail\nlineA', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'second fail\nlineB', timedOut: false },
    ]);

    const result = await saveState(run, repo, 'step 1');
    expect(result).toEqual({
      ok: false,
      pushed: false,
      error: 'push failed: second fail\nlineB',
    });
  });

  it('makeSaver with undefined repo makes no call', async () => {
    let called = false;
    const { run } = fakeRun([]);
    const saver = makeSaver(run, undefined, () => {
      called = true;
    });
    await saver('msg');
    expect(called).toBe(false);
  });

  it('makeSaver calls onError with the message on failure and not on success', async () => {
    const errors: string[] = [];
    const { run } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: 'M file\n', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'commit error msg', timedOut: false },
    ]);

    const saver = makeSaver(run, repo, (err) => {
      errors.push(err);
    });

    await saver('msg 1');
    expect(errors).toHaveLength(1);

    const { run: successRun } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);
    const successSaver = makeSaver(successRun, repo, (err) => {
      errors.push(err);
    });
    await saver('msg 2');
    // Test that success does not call onError
    const successErrors: string[] = [];
    const saver2 = makeSaver(successRun, repo, (err) => {
      successErrors.push(err);
    });
    await saver2('msg 3');
    expect(successErrors).toHaveLength(0);
  });

  it('makeSaver does not throw when run itself rejects (wrap in try/catch and pass the error message to onError)', async () => {
    const errors: string[] = [];
    const throwingRun: Run = async () => {
      throw new Error('boom');
    };

    const saver = makeSaver(throwingRun, repo, (err) => {
      errors.push(err);
    });

    await expect(saver('msg')).resolves.toBeUndefined();
    expect(errors).toEqual(['boom']);
  });
});
