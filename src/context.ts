import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import os from 'node:os';
import { run, type Run } from './exec.js';
import type { SonarConfig, FetchLike } from './sonar.js';
import { appendEntry, type LedgerStatus } from './ledger.js';
import { formatLogLine } from './runLog.js';

export interface Settings {
  targetRepo: string;
  targetBranch: string;
  stateDir: string;
  workDir: string;
  model: string;
  apiKey: string;
  githubToken: string;
  sonar: SonarConfig;
  dryRun: boolean;
  rules: string[];
  minBiteScore: number;
  maxAttempts: number;
  pinRequestCap: number;
  fixRequestCap: number;
  sessionTimeoutSec: number;
}

export interface Crew {
  settings: Settings;
  run: Run;
  fetchFn: FetchLike;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  log: (actor: string, message: string) => void;
  note: (issue: string, step: string, status: LedgerStatus, detail?: string) => void;
}

export function text(env: NodeJS.ProcessEnv, name: string, fallback: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  return value;
}

export function numberOf(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = env[name];
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return parsed;
}

export function settingsFromEnv(env: NodeJS.ProcessEnv): Settings {
  const targetRepo = text(env, 'GBM_TARGET_REPO', 'satanrayshe/lossless-json');
  const targetBranch = text(env, 'GBM_TARGET_BRANCH', 'main');
  const stateDir = text(env, 'GBM_STATE_DIR', '.shift');
  const workDir = text(env, 'GBM_WORK_DIR', join(os.tmpdir(), 'gbm-work'));
  const model = text(env, 'GBM_MODEL', 'gemini-3.5-flash-lite');
  const apiKey = text(env, 'GEMINI_API_KEY', '');
  const githubToken = text(env, 'NIGHT_TOKEN', '');

  const dryRunVal = text(env, 'GBM_DRY_RUN', 'false').toLowerCase();
  const dryRun = dryRunVal === '1' || dryRunVal === 'true';

  const sonarHost = text(env, 'SONAR_HOST_URL', 'https://sonarcloud.io');
  const sonarToken = text(env, 'SONAR_TOKEN', '');
  const slashIdx = targetRepo.indexOf('/');
  const defaultOrg = slashIdx >= 0 ? targetRepo.slice(0, slashIdx) : targetRepo;
  const sonarOrg = text(env, 'SONAR_ORGANIZATION', defaultOrg);
  const defaultProjKey = targetRepo.replace('/', '_');
  const sonarProjKey = text(env, 'SONAR_PROJECT_KEY', defaultProjKey);

  const sonar: SonarConfig = {
    host: sonarHost,
    token: sonarToken,
    organization: sonarOrg,
    projectKey: sonarProjKey,
  };

  const minBiteScore = numberOf(env, 'GBM_MIN_BITE_SCORE', 60);
  const maxAttempts = numberOf(env, 'GBM_MAX_ATTEMPTS', 2);
  const pinRequestCap = numberOf(env, 'GBM_PIN_REQUEST_CAP', 30);
  const fixRequestCap = numberOf(env, 'GBM_FIX_REQUEST_CAP', 25);
  const sessionTimeoutSec = numberOf(env, 'GBM_SESSION_TIMEOUT_SEC', 600);

  const rules = ['typescript:S3776', 'typescript:S3358'];

  return {
    targetRepo,
    targetBranch,
    stateDir,
    workDir,
    model,
    apiKey,
    githubToken,
    sonar,
    dryRun,
    rules,
    minBiteScore,
    maxAttempts,
    pinRequestCap,
    fixRequestCap,
    sessionTimeoutSec,
  };
}

export function logFile(stateDir: string): string {
  return join(stateDir, 'night-shift.log');
}

export function ledgerFile(stateDir: string): string {
  return join(stateDir, 'ledger.jsonl');
}

export function makeLog(
  stateDir: string,
  now: () => Date,
  echo: (line: string) => void
): (actor: string, message: string) => void {
  return (actor: string, message: string) => {
    const line = formatLogLine(now(), actor, message);
    const file = logFile(stateDir);
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, line + '\n', 'utf8');
    echo(line);
  };
}

export function makeCrew(
  settings: Settings,
  overrides?: Partial<Omit<Crew, 'settings'>>
): Crew {
  const now = overrides?.now ?? (() => new Date());
  const log = overrides?.log ?? makeLog(settings.stateDir, now, (line) => {
    process.stdout.write(line + '\n');
  });
  const note = overrides?.note ?? ((issue: string, step: string, status: LedgerStatus, detail?: string) => {
    const file = ledgerFile(settings.stateDir);
    if (detail === undefined) {
      appendEntry(file, { issue, step, status }, now);
    } else {
      appendEntry(file, { issue, step, status, detail }, now);
    }
  });

  return {
    settings,
    run: overrides?.run ?? run,
    fetchFn: overrides?.fetchFn ?? ((url, init) => fetch(url, init)),
    sleep: overrides?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))),
    now,
    log,
    note,
  };
}
