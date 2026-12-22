import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Run, RunResult } from './exec.js';

export interface TirionRequest {
  promptFile: string;
  cwd: string;
  outPrefix: string;
  maxRequests: number;
  timeoutSec: number;
  model: string;
  apiKey: string;
}

export interface TirionOutcome {
  ok: boolean;
  exitCode: number;
  requests: number;
  status: string;
  stopReason: string;
  finalText: string;
}

export function tirionArgs(request: TirionRequest): string[] {
  return [
    '--prompt',
    '@' + request.promptFile,
    '--cd',
    request.cwd,
    '--mode',
    'build',
    '--build-provider-profile',
    'google',
    '--build-base-model',
    request.model,
    '--max-model-requests',
    String(request.maxRequests),
    '--no-subagents',
    '--no-memory-auto-save',
    '--in-process',
    '--access',
    'workspace',
    '--prompt-permission-mode',
    'fail-on-ask',
    '--timeout',
    String(request.timeoutSec),
    '--format',
    'jsonl',
    '--result-file',
    request.outPrefix + '.result.json',
    '-o',
    request.outPrefix + '.answer.md',
  ];
}

export function tirionEnv(base: NodeJS.ProcessEnv, apiKey: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  const forbidden = /^(token|secret|password|api_key|apikey|sonar|openai|copilot|gemini)$/i;

  for (const [key, value] of Object.entries(base)) {
    if (!forbidden.test(key) && !/token|secret|password|api_key|apikey|sonar|openai|copilot|gemini/i.test(key) && value !== undefined) {
      env[key] = value;
    }
  }

  env['TIRION_GOOGLE_KEY'] = apiKey;
  env['TIRION_DISABLE_TELEMETRY'] = '1';
  env['TIRION_DISABLE_TRACE_UPLOADS'] = '1';
  env['TIRION_DISABLE_UPDATE_CHECK'] = '1';

  return env;
}

export function readOutcome(resultJson: string | undefined, exitCode: number): TirionOutcome {
  if (resultJson === undefined) {
    return {
      ok: false,
      exitCode,
      requests: 0,
      status: 'missing',
      stopReason: '',
      finalText: '',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(resultJson);
  } catch {
    return {
      ok: false,
      exitCode,
      requests: 0,
      status: 'unreadable',
      stopReason: '',
      finalText: '',
    };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      exitCode,
      requests: 0,
      status: 'unreadable',
      stopReason: '',
      finalText: '',
    };
  }

  const rec = parsed as Record<string, unknown>;
  const outcomeObj = rec['outcome'];
  let status = 'completed';
  if (typeof outcomeObj === 'object' && outcomeObj !== null && !Array.isArray(outcomeObj)) {
    const outcomeRec = outcomeObj as Record<string, unknown>;
    if (typeof outcomeRec['status'] === 'string') {
      status = outcomeRec['status'];
    }
  }

  let requests = 0;
  if (typeof rec['model_steps'] === 'number') {
    requests = rec['model_steps'];
  }

  let stopReason = '';
  if (typeof rec['stop_reason'] === 'string') {
    stopReason = rec['stop_reason'];
  }

  let finalText = '';
  if (typeof rec['final_text'] === 'string') {
    finalText = rec['final_text'];
  }

  const ok = exitCode === 0 && status === 'completed';

  return {
    ok,
    exitCode,
    requests,
    status,
    stopReason,
    finalText,
  };
}

export async function runTirion(
  run: Run,
  request: TirionRequest,
  base?: NodeJS.ProcessEnv
): Promise<TirionOutcome> {
  mkdirSync(dirname(request.outPrefix), { recursive: true });

  const args = tirionArgs(request);
  const env = tirionEnv(base ?? process.env, request.apiKey);
  const timeoutMs = (request.timeoutSec + 60) * 1000;

  const result: RunResult = await run('tirion', args, {
    cwd: request.cwd,
    env,
    timeoutMs,
  });

  const { writeFileSync } = await import('node:fs');
  writeFileSync(request.outPrefix + '.events.jsonl', result.stdout, 'utf-8');
  writeFileSync(request.outPrefix + '.stderr.log', result.stderr, 'utf-8');

  let resultJson: string | undefined;
  try {
    resultJson = readFileSync(request.outPrefix + '.result.json', 'utf-8');
  } catch {
    resultJson = undefined;
  }

  return readOutcome(resultJson, result.code);
}
