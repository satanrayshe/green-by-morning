import { Buffer } from 'node:buffer';
import { type Run, type RunResult, tail } from './exec.js';

export interface RepoAccess {
  repo: string;
  token: string;
}

export interface PullRequest {
  number: number;
  url: string;
}

export interface NewPullRequest {
  branch: string;
  base: string;
  title: string;
  body: string;
}

export function ghEnv(base: NodeJS.ProcessEnv, token: string): NodeJS.ProcessEnv {
  return {
    ...base,
    GH_TOKEN: token,
  };
}

export function authHeader(token: string): string {
  return 'AUTHORIZATION: basic ' + Buffer.from('x-access-token:' + token).toString('base64');
}

export async function pushBranch(
  run: Run,
  access: RepoAccess,
  dir: string,
  branch: string,
  message: string,
  paths: readonly string[]
): Promise<{ ok: boolean; error: string }> {
  const addRes = await run('git', ['add', '--', ...paths], { cwd: dir });
  if (addRes.code !== 0) {
    return { ok: false, error: 'commit failed: ' + tail(addRes.stderr, 3) };
  }

  const commitRes = await run('git', ['commit', '--quiet', '-m', message], { cwd: dir });
  if (commitRes.code !== 0) {
    const combined = commitRes.stdout + '\n' + commitRes.stderr;
    if (!combined.includes('nothing to commit')) {
      return { ok: false, error: 'commit failed: ' + tail(commitRes.stderr, 3) };
    }
  }

  const extraheader = `http.https://github.com/.extraheader=${authHeader(access.token)}`;
  const pushRes = await run(
    'git',
    ['-c', extraheader, 'push', '--force', 'origin', `HEAD:refs/heads/${branch}`],
    { cwd: dir, timeoutMs: 120000 }
  );

  if (pushRes.code !== 0) {
    return { ok: false, error: 'push failed: ' + tail(pushRes.stderr, 3) };
  }

  return { ok: true, error: '' };
}

function isObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null;
}

export function parsePullRequests(json: string): PullRequest[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const results: PullRequest[] = [];
  for (const item of parsed) {
    if (!isObject(item)) {
      continue;
    }
    const num = item['number'];
    const url = item['url'];
    if (typeof num === 'number' && Number.isInteger(num) && typeof url === 'string') {
      results.push({ number: num, url });
    }
  }
  return results;
}

export async function findPullRequest(
  run: Run,
  access: RepoAccess,
  branch: string
): Promise<PullRequest | undefined> {
  const res = await run(
    'gh',
    ['pr', 'list', '--repo', access.repo, '--head', branch, '--state', 'all', '--json', 'number,url', '--limit', '1'],
    {
      env: ghEnv(process.env, access.token),
      timeoutMs: 120000,
    }
  );

  if (res.code !== 0) {
    return undefined;
  }

  const list = parsePullRequests(res.stdout);
  return list[0];
}

export async function openPullRequest(
  run: Run,
  access: RepoAccess,
  request: NewPullRequest
): Promise<PullRequest | undefined> {
  const existing = await findPullRequest(run, access, request.branch);
  if (existing !== undefined) {
    return existing;
  }

  const createRes = await run(
    'gh',
    [
      'pr',
      'create',
      '--repo',
      access.repo,
      '--head',
      request.branch,
      '--base',
      request.base,
      '--title',
      request.title,
      '--body',
      request.body,
    ],
    {
      env: ghEnv(process.env, access.token),
      timeoutMs: 120000,
    }
  );

  if (createRes.code !== 0) {
    return undefined;
  }

  const found = await findPullRequest(run, access, request.branch);
  if (found === undefined) {
    return undefined;
  }

  const expectedPrefix = `https://github.com/${access.repo}/pull/`;
  if (!found.url.startsWith(expectedPrefix)) {
    return undefined;
  }

  return found;
}

export async function commentPullRequest(
  run: Run,
  access: RepoAccess,
  number: number,
  body: string
): Promise<boolean> {
  const res = await run(
    'gh',
    ['pr', 'comment', String(number), '--repo', access.repo, '--body-file', '-'],
    {
      env: ghEnv(process.env, access.token),
      timeoutMs: 120000,
      input: body,
    }
  );

  return res.code === 0;
}

export async function labelPullRequest(
  run: Run,
  access: RepoAccess,
  number: number,
  label: string
): Promise<boolean> {
  await run(
    'gh',
    ['label', 'create', label, '--repo', access.repo, '--force', '--color', 'D93F0B', '--description', 'The night crew refused this change; a person should look'],
    {
      env: ghEnv(process.env, access.token),
      timeoutMs: 120000,
    }
  );

  const editRes = await run(
    'gh',
    ['pr', 'edit', String(number), '--repo', access.repo, '--add-label', label],
    {
      env: ghEnv(process.env, access.token),
      timeoutMs: 120000,
    }
  );

  return editRes.code === 0;
}

export async function mergePullRequest(
  run: Run,
  access: RepoAccess,
  number: number
): Promise<boolean> {
  const viewRes = await run(
    'gh',
    ['pr', 'view', String(number), '--repo', access.repo, '--json', 'state'],
    {
      env: ghEnv(process.env, access.token),
      timeoutMs: 120000,
    }
  );

  if (viewRes.code === 0 && viewRes.stdout.includes('MERGED')) {
    return true;
  }

  const mergeRes = await run(
    'gh',
    ['pr', 'merge', String(number), '--repo', access.repo, '--squash', '--delete-branch'],
    {
      env: ghEnv(process.env, access.token),
      timeoutMs: 120000,
    }
  );

  return mergeRes.code === 0;
}
