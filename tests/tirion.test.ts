import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { tirionArgs, tirionEnv, readOutcome, runTirion, type TirionRequest } from '../src/tirion.js';
import type { Run } from '../src/exec.js';

describe('tirion module', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('tirionArgs gives exactly the expected array', () => {
    const request: TirionRequest = {
      promptFile: 'prompt.md',
      cwd: '/workspace',
      outPrefix: '/workspace/out/run',
      maxRequests: 10,
      timeoutSec: 300,
      model: 'gemini-pro',
      apiKey: 'secret-key',
    };

    const args = tirionArgs(request);
    expect(args).toEqual([
      '--prompt',
      '@prompt.md',
      '--cd',
      '/workspace',
      '--mode',
      'build',
      '--build-provider-profile',
      'google',
      '--build-base-model',
      'gemini-pro',
      '--max-model-requests',
      '10',
      '--no-subagents',
      '--no-memory-auto-save',
      '--in-process',
      '--access',
      'workspace',
      '--prompt-permission-mode',
      'fail-on-ask',
      '--timeout',
      '300',
      '--format',
      'jsonl',
      '--result-file',
      '/workspace/out/run.result.json',
      '-o',
      '/workspace/out/run.answer.md',
    ]);
  });

  it('tirionEnv removes forbidden variables and keeps others', () => {
    const base: NodeJS.ProcessEnv = {
      PATH: '/bin',
      HOME: '/home/user',
      GH_TOKEN: 'gh_val',
      GITHUB_TOKEN: 'github_val',
      NIGHT_TOKEN: 'night_val',
      SONAR_TOKEN: 'sonar_val',
      GEMINI_API_KEY: 'gemini_val',
      OPENAI_API_KEY: 'openai_val',
      my_secret: 'sec_val',
      DB_PASSWORD: 'pwd_val',
      API_KEY: 'api_val',
      APIKEY: 'apikey_val',
      SECRET: 'secret_val',
      TOKEN: 'token_val',
      COPILOT: 'copilot_val',
    };

    const env = tirionEnv(base, 'new-api-key');

    expect(env['PATH']).toBe('/bin');
    expect(env['HOME']).toBe('/home/user');
    expect(env['GH_TOKEN']).toBeUndefined();
    expect(env['GITHUB_TOKEN']).toBeUndefined();
    expect(env['NIGHT_TOKEN']).toBeUndefined();
    expect(env['SONAR_TOKEN']).toBeUndefined();
    expect(env['GEMINI_API_KEY']).toBeUndefined();
    expect(env['OPENAI_API_KEY']).toBeUndefined();
    expect(env['my_secret']).toBeUndefined();
    expect(env['DB_PASSWORD']).toBeUndefined();
    expect(env['API_KEY']).toBeUndefined();
    expect(env['APIKEY']).toBeUndefined();
    expect(env['SECRET']).toBeUndefined();
    expect(env['TOKEN']).toBeUndefined();
    expect(env['COPILOT']).toBeUndefined();

    expect(env['TIRION_GOOGLE_KEY']).toBe('new-api-key');
    expect(env['TIRION_DISABLE_TELEMETRY']).toBe('1');
    expect(env['TIRION_DISABLE_TRACE_UPLOADS']).toBe('1');
    expect(env['TIRION_DISABLE_UPDATE_CHECK']).toBe('1');

    // Does not change the base object
    expect(base['GH_TOKEN']).toBe('gh_val');
  });

  it('readOutcome for a full completed result', () => {
    const json = JSON.stringify({
      outcome: { status: 'completed' },
      exit_code: 0,
      stop_reason: 'end_turn',
      final_text: 'hello',
      model_steps: 7,
    });
    const outcome = readOutcome(json, 0);
    expect(outcome).toEqual({
      ok: true,
      exitCode: 0,
      requests: 7,
      status: 'completed',
      stopReason: 'end_turn',
      finalText: 'hello',
    });
  });

  it('for exit code 1 with status "completed" ok is false', () => {
    const json = JSON.stringify({
      outcome: { status: 'completed' },
      exit_code: 1,
      stop_reason: 'end_turn',
      final_text: 'hello',
      model_steps: 7,
    });
    const outcome = readOutcome(json, 1);
    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe('completed');
  });

  it('status "incomplete" gives ok false', () => {
    const json = JSON.stringify({
      outcome: { status: 'incomplete' },
      exit_code: 0,
      model_steps: 3,
    });
    const outcome = readOutcome(json, 0);
    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe('incomplete');
  });

  it('undefined gives status "missing" and requests 0', () => {
    const outcome = readOutcome(undefined, 0);
    expect(outcome).toEqual({
      ok: false,
      exitCode: 0,
      requests: 0,
      status: 'missing',
      stopReason: '',
      finalText: '',
    });
  });

  it('"not json" and "5" give "unreadable"', () => {
    expect(readOutcome('not json', 0).status).toBe('unreadable');
    expect(readOutcome('5', 0).status).toBe('unreadable');
    expect(readOutcome('[]', 0).status).toBe('unreadable');
    expect(readOutcome('null', 0).status).toBe('unreadable');
  });

  it('a result without model_steps gives requests 0', () => {
    const json = JSON.stringify({
      outcome: { status: 'completed' },
    });
    const outcome = readOutcome(json, 0);
    expect(outcome.requests).toBe(0);
    expect(outcome.ok).toBe(true);
  });

  it('runTirion with a fake run', async () => {
    const outPrefix = path.join(tmpDir, 'test-run');
    const fakeRun: Run = async (file, args, options) => {
      // find result file path from args following '--result-file'
      const idx = args.indexOf('--result-file');
      const resultFilePath = args[idx + 1] as string;
      fs.writeFileSync(
        resultFilePath,
        JSON.stringify({
          outcome: { status: 'completed' },
          model_steps: 4,
          stop_reason: 'max_requests',
          final_text: 'done',
        }),
        'utf-8'
      );

      // check received options
      const opts = options ?? { cwd: '', env: {}, timeoutMs: 0 };
      expect(opts.cwd).toBe('/my-cwd');
      expect(opts.timeoutMs).toBe(360000); // (300 + 60) * 1000
      expect(opts.env?.['GITHUB_TOKEN']).toBeUndefined();
      expect(opts.env?.['TIRION_GOOGLE_KEY']).toBe('my-key');

      return {
        code: 0,
        stdout: 'EVENT_LOGS',
        stderr: 'ERR_LOGS',
        timedOut: false,
      };
    };

    const request: TirionRequest = {
      promptFile: 'p.md',
      cwd: '/my-cwd',
      outPrefix,
      maxRequests: 5,
      timeoutSec: 300,
      model: 'model-x',
      apiKey: 'my-key',
    };

    const baseEnv = { GITHUB_TOKEN: 'secret', PATH: '/bin' };
    const outcome = await runTirion(fakeRun, request, baseEnv);

    expect(outcome).toEqual({
      ok: true,
      exitCode: 0,
      requests: 4,
      status: 'completed',
      stopReason: 'max_requests',
      finalText: 'done',
    });

    const eventsContent = fs.readFileSync(outPrefix + '.events.jsonl', 'utf-8');
    expect(eventsContent).toBe('EVENT_LOGS');

    const stderrContent = fs.readFileSync(outPrefix + '.stderr.log', 'utf-8');
    expect(stderrContent).toBe('ERR_LOGS');
  });

  it('runTirion with a fake run that writes no result file and returns code 1 gives status "missing" and ok false', async () => {
    const outPrefix = path.join(tmpDir, 'test-run-missing');
    const fakeRun: Run = async () => {
      return {
        code: 1,
        stdout: '',
        stderr: 'failure',
        timedOut: false,
      };
    };

    const request: TirionRequest = {
      promptFile: 'p.md',
      cwd: '/my-cwd',
      outPrefix,
      maxRequests: 5,
      timeoutSec: 300,
      model: 'model-x',
      apiKey: 'my-key',
    };

    const outcome = await runTirion(fakeRun, request);
    expect(outcome.status).toBe('missing');
    expect(outcome.ok).toBe(false);
    expect(outcome.exitCode).toBe(1);
  });
});
