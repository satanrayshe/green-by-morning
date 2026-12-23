import fs from 'node:fs';
import path from 'node:path';
import { type Run, tail } from './exec.js';

export interface BiteRequest {
  cwd: string;
  file: string;
  startLine: number;
  endLine: number;
  pinGlob: string;
  timeoutMs: number;
}

export interface BiteResult {
  total: number;
  killed: number;
  survived: number;
  timedOut: number;
  noCoverage: number;
  score: number;
}

export type BiteOutcome = { ok: true; result: BiteResult } | { ok: false; error: string };

export const BITE_CONFIG_FILE = 'stryker.bite.json';
export const BITE_REPORT_FILE = 'reports/bite/mutation.json';

export function strykerConfig(request: BiteRequest): Record<string, unknown> {
  return {
    testRunner: 'vitest',
    plugins: ['@stryker-mutator/vitest-runner'],
    mutate: [`${request.file}:${request.startLine}-${request.endLine}`],
    testFiles: [request.pinGlob],
    vitest: { related: false },
    concurrency: 1,
    coverageAnalysis: 'perTest',
    reporters: ['json', 'clear-text'],
    jsonReporter: { fileName: BITE_REPORT_FILE },
    timeoutMS: 10000,
    tempDirName: '.stryker-tmp',
    ignoreStatic: false,
    disableTypeChecks: true,
    tsconfigFile: 'no-tsconfig-for-stryker.json',
  };
}

export function scoreReport(reportJson: string): BiteResult {
  const empty: BiteResult = { total: 0, killed: 0, survived: 0, timedOut: 0, noCoverage: 0, score: 0 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(reportJson);
  } catch {
    return empty;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return empty;
  }

  const filesObj = (parsed as Record<string, unknown>).files;
  if (typeof filesObj !== 'object' || filesObj === null || Array.isArray(filesObj)) {
    return empty;
  }

  let killed = 0;
  let survived = 0;
  let timedOut = 0;
  let noCoverage = 0;

  for (const fileVal of Object.values(filesObj as Record<string, unknown>)) {
    [killed, survived, timedOut, noCoverage] = processFileMutants(
      fileVal,
      killed,
      survived,
      timedOut,
      noCoverage,
    );
  }

  const total = killed + survived + timedOut + noCoverage;
  let score = 0;
  if (total > 0) {
    score = Math.round(((killed + timedOut) / total) * 100 * 100) / 100;
  }

  return { total, killed, survived, timedOut, noCoverage, score };
}

function processFileMutants(
  fileVal: unknown,
  killed: number,
  survived: number,
  timedOut: number,
  noCoverage: number,
): [number, number, number, number] {
  if (typeof fileVal !== 'object' || fileVal === null || Array.isArray(fileVal)) {
    return [killed, survived, timedOut, noCoverage];
  }
  const mutants = (fileVal as Record<string, unknown>).mutants;
  if (!Array.isArray(mutants)) {
    return [killed, survived, timedOut, noCoverage];
  }
  for (const m of mutants) {
    [killed, survived, timedOut, noCoverage] = updateStatsForMutant(
      m,
      killed,
      survived,
      timedOut,
      noCoverage,
    );
  }
  return [killed, survived, timedOut, noCoverage];
}

function updateStatsForMutant(
  m: unknown,
  killed: number,
  survived: number,
  timedOut: number,
  noCoverage: number,
): [number, number, number, number] {
  if (typeof m !== 'object' || m === null || Array.isArray(m)) {
    return [killed, survived, timedOut, noCoverage];
  }
  const status = (m as Record<string, unknown>).status;
  if (typeof status !== 'string') {
    return [killed, survived, timedOut, noCoverage];
  }
  if (status === 'Killed') {
    killed++;
  } else if (status === 'Survived') {
    survived++;
  } else if (status === 'Timeout') {
    timedOut++;
  } else if (status === 'NoCoverage') {
    noCoverage++;
  }
  return [killed, survived, timedOut, noCoverage];
}

export async function runBite(run: Run, request: BiteRequest): Promise<BiteOutcome> {
  const cfg = strykerConfig(request);
  const cfgPath = path.join(request.cwd, BITE_CONFIG_FILE);
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf-8');

  const reportPath = path.join(request.cwd, BITE_REPORT_FILE);
  if (fs.existsSync(reportPath)) {
    fs.unlinkSync(reportPath);
  }

  const runResult = await run('npx', ['stryker', 'run', BITE_CONFIG_FILE], {
    cwd: request.cwd,
    timeoutMs: request.timeoutMs,
  });

  if (runResult.timedOut) {
    return { ok: false, error: 'bite timed out' };
  }

  if (!fs.existsSync(reportPath)) {
    const combined = `stdout:\n${runResult.stdout}\nstderr:\n${runResult.stderr}`;
    const errorMsg = 'no mutation report: ' + tail(combined, 5);
    return { ok: false, error: errorMsg };
  }

  let reportText = '';
  try {
    reportText = fs.readFileSync(reportPath, 'utf-8');
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: 'no mutation report: ' + msg };
  }

  const result = scoreReport(reportText);
  return { ok: true, result };
}
