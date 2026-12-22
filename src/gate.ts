import * as path from 'node:path';
import * as fs from 'node:fs';
import type { Run } from './exec.js';
import {
  type SonarConfig,
  type FetchLike,
  type Finding,
  type PullRequestRef,
  scannerArgs,
  readTaskId,
  waitForTask,
  gateStatus,
  openFindings,
} from './sonar.js';
import { tail } from './exec.js';

export interface GateRequest {
  dir: string;
  sonar: SonarConfig;
  sources: string;
  lcov?: string;
  pullRequest?: PullRequestRef;
  extraArgs?: readonly string[];
}

export interface GateOutcome {
  status: string;
  failed: string[];
  findings: Finding[];
  error: string;
}

export const SCANNER_PACKAGE = '@sonar/scan@5.1.0';

export async function scanAndGate(
  run: Run,
  fetchFn: FetchLike,
  sleep: (ms: number) => Promise<void>,
  request: GateRequest
): Promise<GateOutcome> {
  const reportPath = path.join(request.dir, '.scannerwork', 'report-task.txt');
  try {
    if (fs.existsSync(reportPath)) {
      fs.unlinkSync(reportPath);
    }
  } catch {
    // Ignore deletion errors if any
  }

  const extraArgs = request.extraArgs ?? [];
  const scanArgs = [
    '--yes',
    SCANNER_PACKAGE,
    ...scannerArgs(request.sonar, {
      sources: request.sources,
      lcov: request.lcov,
      pullRequest: request.pullRequest,
    }),
    ...extraArgs,
  ];

  const result = await run('npx', scanArgs, {
    cwd: request.dir,
    env: { ...process.env, SONAR_TOKEN: request.sonar.token },
    timeoutMs: 900000,
  });

  if (result.code !== 0) {
    return {
      status: 'SCAN_FAILED',
      failed: [],
      findings: [],
      error: tail(result.stdout + '\n' + result.stderr, 8),
    };
  }

  let reportText = '';
  try {
    if (fs.existsSync(reportPath)) {
      reportText = fs.readFileSync(reportPath, 'utf-8');
    }
  } catch {
    // report missing/unreadable
  }

  const taskId = readTaskId(reportText);
  if (!taskId) {
    return {
      status: 'SCAN_FAILED',
      failed: [],
      findings: [],
      error: 'the scanner left no task id',
    };
  }

  try {
    const state = await waitForTask(fetchFn, request.sonar, taskId, 60, sleep);
    if (state !== 'SUCCESS') {
      return {
        status: 'ANALYSIS_' + state,
        failed: [],
        findings: [],
        error: 'analysis task ' + state,
      };
    }

    const scope = request.pullRequest
      ? { pullRequest: request.pullRequest.key }
      : {};
    const gate = await gateStatus(fetchFn, request.sonar, scope);
    const findings = request.pullRequest
      ? await openFindings(fetchFn, request.sonar, [], scope)
      : [];

    return {
      status: gate.status,
      failed: gate.failed,
      findings,
      error: '',
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 'API_ERROR',
      failed: [],
      findings: [],
      error: message,
    };
  }
}
