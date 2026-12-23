import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Buffer } from 'node:buffer';
import {
  ghEnv,
  authHeader,
  pushBranch,
  parsePullRequests,
  findPullRequest,
  openPullRequest,
  commentPullRequest,
  labelPullRequest,
  mergePullRequest,
  type RepoAccess,
} from '../src/github.js';
import { type Run, type RunResult } from '../src/exec.js';

interface CallRecord {
  command: string;
  args: readonly string[];
  options?: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    input?: string;
  };
}

function fakeRun(answers: readonly RunResult[] = []): { run: Run; calls: CallRecord[] } {
  const calls: CallRecord[] = [];
  let index = 0;
  const run: Run = async (command: string, args: readonly string[], options?: Parameters<Run>[2]) => {
    calls.push({ command, args, options });
    const ans = answers[index];
    index++;
    if (ans !== undefined) {
      return ans;
    }
    return { code: 0, stdout: '', stderr: '', timedOut: false };
  };
  return { run, calls };
}

describe('github module', () => {
  let tmpDir: string;
  const access: RepoAccess = { repo: 'owner/repo', token: 'secret-token-123' };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ghEnv sets GH_TOKEN and does not change base', () => {
    const base: NodeJS.ProcessEnv = { FOO: 'bar' };
    const env = ghEnv(base, 'abc');
    expect(env['GH_TOKEN']).toBe('abc');
    expect(env['FOO']).toBe('bar');
    expect(base['GH_TOKEN']).toBeUndefined();
  });

  it('authHeader for token abc equals expected base64', () => {
    const header = authHeader('abc');
    const expected = 'AUTHORIZATION: basic ' + Buffer.from('x-access-token:abc').toString('base64');
    expect(header).toBe(expected);
  });

  it('pushBranch makes the three calls with exact args and extraheader, and no arg contains raw token', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const res = await pushBranch(run, access, tmpDir, 'feat-branch', 'commit msg', ['file1.ts', 'file2.ts']);
    expect(res).toEqual({ ok: true, error: '' });
    expect(calls).toHaveLength(3);

    expect(calls[0]?.command).toBe('git');
    expect(calls[0]?.args).toEqual(['add', '--', 'file1.ts', 'file2.ts']);

    expect(calls[1]?.command).toBe('git');
    expect(calls[1]?.args).toEqual(['commit', '--quiet', '-m', 'commit msg']);

    expect(calls[2]?.command).toBe('git');
    const pushArgs = calls[2]?.args ?? [];
    expect(pushArgs[0]).toBe('-c');
    expect(pushArgs[1]).toContain('http.https://github.com/.extraheader=AUTHORIZATION: basic ');
    expect(pushArgs[1]).not.toContain(access.token);
    expect(pushArgs.slice(2)).toEqual(['push', '--force', 'origin', 'HEAD:refs/heads/feat-branch']);

    // Check that no argument in any call contains the raw token
    for (const call of calls) {
      for (const arg of call.args) {
        expect(arg).not.toContain(access.token);
      }
      if (call.options?.env) {
        for (const val of Object.values(call.options.env)) {
          // env values can contain token, but test ensures push extraheader doesn't put token in git args
        }
      }
    }
  });

  it('pushBranch accepts nothing to commit', async () => {
    const { run } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'nothing to commit, working tree clean', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const res = await pushBranch(run, access, tmpDir, 'feat', 'msg', ['f.ts']);
    expect(res.ok).toBe(true);
  });

  it('a real commit failure stops before push', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'fatal: commit error', timedOut: false },
    ]);

    const res = await pushBranch(run, access, tmpDir, 'feat', 'msg', ['f.ts']);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('commit failed:');
    expect(calls).toHaveLength(2);
  });

  it('a push failure is reported', async () => {
    const { run } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'push rejected', timedOut: false },
    ]);

    const res = await pushBranch(run, access, tmpDir, 'feat', 'msg', ['f.ts']);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('push failed:');
  });

  it('parsePullRequests for good list, invalid JSON, object, and wrong types', () => {
    const valid = '[{"number":3,"url":"https://github.com/o/r/pull/3"}]';
    expect(parsePullRequests(valid)).toEqual([{ number: 3, url: 'https://github.com/o/r/pull/3' }]);

    expect(parsePullRequests('invalid-json')).toEqual([]);
    expect(parsePullRequests('{"number":3,"url":"..."}')).toEqual([]);
    expect(parsePullRequests('[{"number":"3","url":"url"},{"number":3,"url":123},{"number":3.5,"url":"url"}]')).toEqual([]);
  });

  it('findPullRequest passes --repo and --head and returns entry; undefined for [] and non-zero exit', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '[{"number":5,"url":"https://github.com/owner/repo/pull/5"}]', stderr: '', timedOut: false },
    ]);

    const pr = await findPullRequest(run, access, 'my-branch');
    expect(pr).toEqual({ number: 5, url: 'https://github.com/owner/repo/pull/5' });
    expect(calls[0]?.args).toContain('--repo');
    expect(calls[0]?.args).toContain('owner/repo');
    expect(calls[0]?.args).toContain('--head');
    expect(calls[0]?.args).toContain('my-branch');

    // []
    const { run: runEmpty } = fakeRun([
      { code: 0, stdout: '[]', stderr: '', timedOut: false },
    ]);
    expect(await findPullRequest(runEmpty, access, 'b')).toBeUndefined();

    // non-zero exit
    const { run: runError } = fakeRun([
      { code: 1, stdout: '', stderr: 'error', timedOut: false },
    ]);
    expect(await findPullRequest(runError, access, 'b')).toBeUndefined();
  });

  it('openPullRequest returns existing one and makes no create call', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '[{"number":10,"url":"https://github.com/owner/repo/pull/10"}]', stderr: '', timedOut: false },
    ]);

    const pr = await openPullRequest(run, access, {
      branch: 'b',
      base: 'main',
      title: 't',
      body: 'b',
    });

    expect(pr).toEqual({ number: 10, url: 'https://github.com/owner/repo/pull/10' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toContain('list');
  });

  it('openPullRequest creates when none exists and passes correct args', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '[]', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '[{"number":12,"url":"https://github.com/owner/repo/pull/12"}]', stderr: '', timedOut: false },
    ]);

    const pr = await openPullRequest(run, access, {
      branch: 'feature',
      base: 'main',
      title: 'Title',
      body: 'Body',
    });

    expect(pr).toEqual({ number: 12, url: 'https://github.com/owner/repo/pull/12' });
    expect(calls).toHaveLength(3);
    expect(calls[1]?.args).toEqual([
      'pr',
      'create',
      '--repo',
      'owner/repo',
      '--head',
      'feature',
      '--base',
      'main',
      '--title',
      'Title',
      '--body',
      'Body',
    ]);
  });

  it('openPullRequest returns undefined when url belongs to another repository', async () => {
    const { run } = fakeRun([
      { code: 0, stdout: '[]', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '[{"number":12,"url":"https://github.com/other/repo/pull/12"}]', stderr: '', timedOut: false },
    ]);

    const pr = await openPullRequest(run, access, {
      branch: 'feature',
      base: 'main',
      title: 'Title',
      body: 'Body',
    });

    expect(pr).toBeUndefined();
  });

  it('pushBranch handles add failure', async () => {
    const { run } = fakeRun([
      { code: 1, stdout: '', stderr: 'add failed', timedOut: false },
    ]);
    const res = await pushBranch(run, access, tmpDir, 'feat', 'msg', ['f.ts']);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('commit failed:');
  });

  it('openPullRequest handles create failure and empty found pr after create', async () => {
    const { run: run1 } = fakeRun([
      { code: 0, stdout: '[]', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'create error', timedOut: false },
    ]);
    const pr1 = await openPullRequest(run1, access, { branch: 'b', base: 'm', title: 't', body: 'd' });
    expect(pr1).toBeUndefined();

    const { run: run2 } = fakeRun([
      { code: 0, stdout: '[]', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 0, stdout: '[]', stderr: '', timedOut: false },
    ]);
    const pr2 = await openPullRequest(run2, access, { branch: 'b', base: 'm', title: 't', body: 'd' });
    expect(pr2).toBeUndefined();
  });

  it('commentPullRequest sends body as input and --body-file -', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const success = await commentPullRequest(run, access, 42, 'hello comment');
    expect(success).toBe(true);
    expect(calls[0]?.args).toEqual(['pr', 'comment', '42', '--repo', 'owner/repo', '--body-file', '-']);
    expect(calls[0]?.options?.input).toBe('hello comment');

    const { run: runFail } = fakeRun([
      { code: 1, stdout: '', stderr: 'err', timedOut: false },
    ]);
    expect(await commentPullRequest(runFail, access, 42, 'msg')).toBe(false);
  });

  it('labelPullRequest makes both calls and returns result of second even when first fails', async () => {
    const { run: run1, calls: calls1 } = fakeRun([
      { code: 1, stdout: '', stderr: 'label exists', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const res1 = await labelPullRequest(run1, access, 15, 'bug');
    expect(res1).toBe(true);
    expect(calls1).toHaveLength(2);
    expect(calls1[0]?.args[0]).toBe('label');
    expect(calls1[1]?.args).toEqual(['pr', 'edit', '15', '--repo', 'owner/repo', '--add-label', 'bug']);

    const { run: run2 } = fakeRun([
      { code: 0, stdout: '', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'edit failed', timedOut: false },
    ]);
    const res2 = await labelPullRequest(run2, access, 15, 'bug');
    expect(res2).toBe(false);
  });

  it('mergePullRequest does not merge when state is MERGED, merges with --squash --delete-branch otherwise', async () => {
    const { run: runMerged, calls: callsMerged } = fakeRun([
      { code: 0, stdout: '{"state":"MERGED"}', stderr: '', timedOut: false },
    ]);

    const resMerged = await mergePullRequest(runMerged, access, 7);
    expect(resMerged).toBe(true);
    expect(callsMerged).toHaveLength(1);
    expect(callsMerged[0]?.args[0]).toBe('pr');
    expect(callsMerged[0]?.args[1]).toBe('view');

    const { run: runOpen, calls: callsOpen } = fakeRun([
      { code: 0, stdout: '{"state":"OPEN"}', stderr: '', timedOut: false },
      { code: 0, stdout: '', stderr: '', timedOut: false },
    ]);

    const resOpen = await mergePullRequest(runOpen, access, 7);
    expect(resOpen).toBe(true);
    expect(callsOpen).toHaveLength(2);
    expect(callsOpen[1]?.args).toEqual([
      'pr',
      'merge',
      '7',
      '--repo',
      'owner/repo',
      '--squash',
      '--delete-branch',
    ]);

    const { run: runFail } = fakeRun([
      { code: 0, stdout: '{"state":"OPEN"}', stderr: '', timedOut: false },
      { code: 1, stdout: '', stderr: 'merge failed', timedOut: false },
    ]);
    expect(await mergePullRequest(runFail, access, 7)).toBe(false);
  });

  it('every gh call in these tests received env.GH_TOKEN and --repo', async () => {
    const { run, calls } = fakeRun([
      { code: 0, stdout: '[]', stderr: '', timedOut: false },
    ]);

    await findPullRequest(run, access, 'branch');
    for (const call of calls) {
      if (call.command === 'gh') {
        expect(call.options?.env?.['GH_TOKEN']).toBe(access.token);
        expect(call.args).toContain('--repo');
        expect(call.args).toContain(access.repo);
      }
    }
  });
});
