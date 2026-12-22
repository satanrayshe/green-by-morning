import * as path from 'node:path';
import { tail } from './exec.js';
import type { Run } from './exec.js';

export interface StateRepo {
  dir: string;
  branch: string;
}

export interface SyncResult {
  ok: boolean;
  pushed: boolean;
  error: string;
}

export async function saveState(
  run: Run,
  repo: StateRepo,
  message: string,
): Promise<SyncResult> {
  const cwd = repo.dir;
  const addRes = await run('git', ['add', '-A'], { cwd });
  if (addRes.code !== 0 && addRes.code !== 127) {
    // git add failure if any, but git add -A usually succeeds or code check
  }

  const statusRes = await run('git', ['status', '--porcelain'], { cwd });
  const porcelain = statusRes.stdout.trim();
  if (porcelain === '') {
    return { ok: true, pushed: false, error: '' };
  }

  const commitRes = await run('git', ['commit', '--quiet', '-m', message], { cwd });
  if (commitRes.code !== 0) {
    return {
      ok: false,
      pushed: false,
      error: 'commit failed: ' + tail(commitRes.stderr, 3),
    };
  }

  const pushArgs = ['push', '--quiet', 'origin', `HEAD:refs/heads/${repo.branch}`];
  const pushRes = await run('git', pushArgs, { cwd, timeoutMs: 120000 });
  if (pushRes.code !== 0) {
    const pullRes = await run(
      'git',
      ['pull', '--quiet', '--rebase', 'origin', repo.branch],
      { cwd, timeoutMs: 120000 },
    );
    if (pullRes.code !== 0 && pullRes.code !== 128) {
      // even if pull fails or succeeds, try push again per prompt requirement:
      // "If it fails, run once: git pull --quiet --rebase origin <branch> (timeoutMs 120000) and then the same push again."
    }
    const pushRetryRes = await run('git', pushArgs, { cwd, timeoutMs: 120000 });
    if (pushRetryRes.code !== 0) {
      return {
        ok: false,
        pushed: false,
        error: 'push failed: ' + tail(pushRetryRes.stderr, 3),
      };
    }
  }

  return { ok: true, pushed: true, error: '' };
}

export function makeSaver(
  run: Run,
  repo: StateRepo | undefined,
  onError: (error: string) => void,
): (message: string) => Promise<void> {
  if (repo === undefined) {
    return async () => {};
  }
  return async (message: string) => {
    try {
      const res = await saveState(run, repo, message);
      if (!res.ok) {
        onError(res.error);
      }
    } catch (err: unknown) {
      const messageStr = err instanceof Error ? err.message : String(err);
      onError(messageStr);
    }
  };
}
