import * as fs from 'node:fs';
import * as path from 'node:path';
import { type Run, tail } from './exec.js';

export interface CheckoutRequest {
  repo: string;
  sha: string;
  dir: string;
  extraPackages: readonly string[];
}

export interface StepResult {
  ok: boolean;
  error: string;
}

export interface ChangedFile {
  path: string;
  untracked: boolean;
}

export const IGNORED_PREFIXES: readonly string[] = [
  '.tirion/',
  '.agents/',
  'coverage/',
  '.scannerwork/',
  'reports/',
  '.stryker-tmp/',
  'node_modules/',
  'stryker.bite.json',
];

interface StepSpec {
  label: string;
  command: string;
  args: readonly string[];
  options?: {
    cwd?: string;
    timeoutMs?: number;
  };
  skip?: boolean;
}

export async function prepareCheckout(run: Run, request: CheckoutRequest): Promise<StepResult> {
  fs.rmSync(request.dir, { recursive: true, force: true });
  const parentDir = path.dirname(request.dir);
  fs.mkdirSync(parentDir, { recursive: true });

  const steps: readonly StepSpec[] = [
    {
      label: 'clone',
      command: 'git',
      args: ['clone', '--quiet', `https://github.com/${request.repo}.git`, request.dir],
      options: { timeoutMs: 180000 },
    },
    {
      label: 'checkout',
      command: 'git',
      args: ['checkout', '--quiet', request.sha],
      options: { cwd: request.dir, timeoutMs: 60000 },
    },
    {
      label: 'install',
      command: 'npm',
      args: ['ci', '--no-audit', '--no-fund'],
      options: { cwd: request.dir, timeoutMs: 600000 },
    },
    {
      label: 'extras',
      command: 'npm',
      args: ['install', '--no-save', '--no-audit', '--no-fund', ...request.extraPackages],
      options: { cwd: request.dir, timeoutMs: 600000 },
      skip: request.extraPackages.length === 0,
    },
  ];

  for (const step of steps) {
    if (step.skip) {
      continue;
    }
    const res = await run(step.command, step.args, step.options);
    if (res.code !== 0) {
      return {
        ok: false,
        error: `${step.label} failed: ${tail(res.stderr, 5)}`,
      };
    }
  }

  return { ok: true, error: '' };
}

export async function headSha(run: Run, dir: string): Promise<string> {
  const res = await run('git', ['rev-parse', 'HEAD'], { cwd: dir });
  if (res.code !== 0) {
    return '';
  }
  return res.stdout.trim();
}

export function parseStatus(porcelain: string): ChangedFile[] {
  const results: ChangedFile[] = [];
  const lines = porcelain.split('\n');
  for (const line of lines) {
    if (line === '') {
      continue;
    }
    const statusChars = line.slice(0, 2);
    const rest = line.slice(3);
    const rawPath = extractRawPath(rest);

    if (isIgnored(rawPath)) {
      continue;
    }
    const untracked = statusChars === '??';
    results.push({ path: rawPath, untracked });
  }
  return results;
}

function extractRawPath(rest: string): string {
  if (rest.includes(' -> ')) {
    const parts = rest.split(' -> ');
    const lastPart = parts.at(-1);
    return lastPart !== undefined ? normalizeRawPath(lastPart) : '';
  }
  return normalizeRawPath(rest);
}

function isIgnored(path: string): boolean {
  for (const prefix of IGNORED_PREFIXES) {
    if (path.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

function normalizeRawPath(rawPath: string): string {
  if (rawPath.startsWith('"') && rawPath.endsWith('"')) {
    return rawPath.slice(1, -1);
  }
  return rawPath;
}

export async function changedFiles(run: Run, dir: string): Promise<ChangedFile[]> {
  const res = await run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir });
  if (res.code !== 0) {
    return [];
  }
  return parseStatus(res.stdout);
}

export async function keepOnly(
  run: Run,
  dir: string,
  allowed: (path: string) => boolean,
): Promise<string[]> {
  const files = await changedFiles(run, dir);
  const reverted: string[] = [];
  const trackedToRestore: string[] = [];

  for (const file of files) {
    if (allowed(file.path)) {
      continue;
    }
    reverted.push(file.path);
    if (file.untracked) {
      const fullPath = path.join(dir, file.path);
      fs.rmSync(fullPath, { force: true });
    } else {
      trackedToRestore.push(file.path);
    }
  }

  if (trackedToRestore.length > 0) {
    await restoreFiles(run, dir, trackedToRestore);
  }

  return reverted;
}

export async function diffOf(run: Run, dir: string, base: string, paths: readonly string[]): Promise<string> {
  if (paths.length === 0) {
    return '';
  }
  const res = await run('git', ['diff', base, '--', ...paths], { cwd: dir });
  if (res.code !== 0) {
    return '';
  }
  return res.stdout;
}

export async function applyPatch(run: Run, dir: string, patchFile: string): Promise<boolean> {
  const res = await run('git', ['apply', '--whitespace=nowarn', patchFile], { cwd: dir });
  return res.code === 0;
}

export async function restoreFiles(
  run: Run,
  dir: string,
  paths: readonly string[],
): Promise<boolean> {
  if (paths.length === 0) {
    return true;
  }
  const res = await run('git', ['checkout', 'HEAD', '--', ...paths], { cwd: dir });
  return res.code === 0;
}
