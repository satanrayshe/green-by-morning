import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCrew, settingsFromEnv } from '../src/context.js';
import type { Run } from '../src/exec.js';
import type { NightOptions } from '../src/night.js';
import type { Shift } from '../src/shift.js';
import {
  main,
  missingSettings,
  nightOptionsFromEnv,
  stateRepoFromEnv,
} from '../src/main.js';

function makeShift(finishedAt: string): Shift {
  return {
    startedAt: '2026-12-22T18:00:00.000Z',
    endsAt: '2026-12-23T00:15:00.000Z',
    finishedAt,
    runUrl: '',
    attempted: [],
    current: '',
    currentStartedAt: '',
    backlogStart: 0,
    backlogNow: 0,
    skipped: [],
    handOvers: 0,
  };
}

interface RecordedCall {
  command: string;
  args: readonly string[];
  cwd: string | undefined;
}

function makeFakeRun(recorded: RecordedCall[], failCommit = false): Run {
  return async (command, args, options) => {
    recorded.push({ command, args, cwd: options?.cwd });
    if (command === 'git' && args[0] === 'status') {
      return { code: 0, stdout: 'M shift.json\n', stderr: '', timedOut: false };
    }
    if (failCommit && command === 'git' && args[0] === 'commit') {
      return { code: 1, stdout: '', stderr: 'commit error', timedOut: false };
    }
    return { code: 0, stdout: '', stderr: '', timedOut: false };
  };
}

describe('main', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const dir of tmpDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tmpDirs.length = 0;
  });

  function createTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
    tmpDirs.push(dir);
    return dir;
  }

  function makeLogCollector(lines: string[]) {
    return (actor: string, message: string) => {
      lines.push(`${actor}: ${message}`);
    };
  }

  it('nightOptionsFromEnv returns defaults', () => {
    const save = async () => {};
    const options = nightOptionsFromEnv({}, save);
    expect(options).toEqual({
      minutes: 375,
      slotMinutes: 55,
      reserveMinutes: 12,
      heartbeatMinutes: 5,
      maxIssues: 8,
      runUrl: '',
      save,
    });
  });

  it('nightOptionsFromEnv honours every variable', () => {
    const save = async () => {};
    const env: NodeJS.ProcessEnv = {
      GBM_MINUTES: '240',
      GBM_SLOT_MINUTES: '40',
      GBM_RESERVE_MINUTES: '10',
      GBM_HEARTBEAT_MINUTES: '3',
      GBM_MAX_ISSUES: '5',
      GBM_RUN_URL: 'https://github.com/example/repo/actions/runs/1',
    };
    const options = nightOptionsFromEnv(env, save);
    expect(options).toEqual({
      minutes: 240,
      slotMinutes: 40,
      reserveMinutes: 10,
      heartbeatMinutes: 3,
      maxIssues: 5,
      runUrl: 'https://github.com/example/repo/actions/runs/1',
      save,
    });
  });

  it('nightOptionsFromEnv falls back when a value is non-numeric', () => {
    const save = async () => {};
    const env: NodeJS.ProcessEnv = {
      GBM_MINUTES: 'not-a-number',
      GBM_SLOT_MINUTES: '',
      GBM_RESERVE_MINUTES: 'Infinity',
      GBM_HEARTBEAT_MINUTES: 'NaN',
      GBM_MAX_ISSUES: 'abc',
    };
    const options = nightOptionsFromEnv(env, save);
    expect(options.minutes).toBe(375);
    expect(options.slotMinutes).toBe(55);
    expect(options.reserveMinutes).toBe(12);
    expect(options.heartbeatMinutes).toBe(5);
    expect(options.maxIssues).toBe(8);
  });

  it('stateRepoFromEnv with both, with one, with none', () => {
    const repoDir = createTempDir();
    expect(
      stateRepoFromEnv({ GBM_STATE_REPO_DIR: repoDir, GBM_STATE_BRANCH: 'state' })
    ).toEqual({ dir: repoDir, branch: 'state' });
    expect(stateRepoFromEnv({ GBM_STATE_REPO_DIR: repoDir })).toBeUndefined();
    expect(stateRepoFromEnv({ GBM_STATE_BRANCH: 'state' })).toBeUndefined();
    expect(stateRepoFromEnv({})).toBeUndefined();
  });

  it('missingSettings for a dry run with a key is empty', () => {
    const crew = makeCrew(settingsFromEnv({ GBM_DRY_RUN: 'true', GEMINI_API_KEY: 'key' }));
    expect(missingSettings(crew)).toEqual([]);
  });

  it('missingSettings for a dry run without a key reports GEMINI_API_KEY', () => {
    const crew = makeCrew(settingsFromEnv({ GBM_DRY_RUN: 'true' }));
    expect(missingSettings(crew)).toEqual(['GEMINI_API_KEY']);
  });

  it('missingSettings for a real run with nothing set reports all three names', () => {
    const crew = makeCrew(settingsFromEnv({ GBM_DRY_RUN: 'false' }));
    expect(missingSettings(crew)).toEqual(['GEMINI_API_KEY', 'NIGHT_TOKEN', 'SONAR_TOKEN']);
  });

  it('missingSettings for a real run with everything set is empty', () => {
    const crew = makeCrew(
      settingsFromEnv({
        GBM_DRY_RUN: 'false',
        GEMINI_API_KEY: 'k',
        NIGHT_TOKEN: 't',
        SONAR_TOKEN: 's',
      })
    );
    expect(missingSettings(crew)).toEqual([]);
  });

  it('main returns 2 and logs missing GEMINI_API_KEY without calling runNight', async () => {
    const stateDir = createTempDir();
    const logs: string[] = [];
    const calls: RecordedCall[] = [];
    let called = false;

    const code = await main(
      { GBM_STATE_DIR: stateDir, GBM_DRY_RUN: 'true' },
      { log: makeLogCollector(logs), run: makeFakeRun(calls) },
      async () => {
        called = true;
        return makeShift('2026-12-23T00:00:00.000Z');
      }
    );

    expect(code).toBe(2);
    expect(called).toBe(false);
    expect(logs).toContain('foreman: cannot start: missing GEMINI_API_KEY');
  });

  it('main returns 0 when shift has finishedAt set and passes minutes from env', async () => {
    const stateDir = createTempDir();
    const logs: string[] = [];
    const calls: RecordedCall[] = [];
    let received: NightOptions | undefined;

    const code = await main(
      {
        GBM_STATE_DIR: stateDir,
        GBM_DRY_RUN: 'true',
        GEMINI_API_KEY: 'key',
        GBM_MINUTES: '180',
      },
      { log: makeLogCollector(logs), run: makeFakeRun(calls) },
      async (_crew, options) => {
        received = options;
        return makeShift('2026-12-23T00:00:00.000Z');
      }
    );

    expect(code).toBe(0);
    expect(received?.minutes).toBe(180);
  });

  it('main returns 1 when finishedAt is empty', async () => {
    const stateDir = createTempDir();
    const logs: string[] = [];
    const calls: RecordedCall[] = [];

    const code = await main(
      { GBM_STATE_DIR: stateDir, GBM_DRY_RUN: 'true', GEMINI_API_KEY: 'key' },
      { log: makeLogCollector(logs), run: makeFakeRun(calls) },
      async () => makeShift('')
    );

    expect(code).toBe(1);
  });

  it('main returns 1 and logs when the fake night throws', async () => {
    const stateDir = createTempDir();
    const logs: string[] = [];
    const calls: RecordedCall[] = [];

    const code = await main(
      { GBM_STATE_DIR: stateDir, GBM_DRY_RUN: 'true', GEMINI_API_KEY: 'key' },
      { log: makeLogCollector(logs), run: makeFakeRun(calls) },
      async () => {
        throw new Error('boom');
      }
    );

    const code2 = await main(
      { GBM_STATE_DIR: stateDir, GBM_DRY_RUN: 'true', GEMINI_API_KEY: 'key' },
      { log: makeLogCollector(logs), run: makeFakeRun(calls) },
      async () => {
        throw 'plain failure';
      }
    );

    expect(code).toBe(1);
    expect(code2).toBe(1);
    expect(logs.some((line) => line.includes('the shift stopped on an error: boom'))).toBe(true);
    expect(logs.some((line) => line.includes('the shift stopped on an error: plain failure'))).toBe(
      true
    );
  });

  it('save handed to night calls git through crew.run when a state repo is configured', async () => {
    const stateDir = createTempDir();
    const repoDir = createTempDir();
    const logs: string[] = [];
    const calls: RecordedCall[] = [];

    const code = await main(
      {
        GBM_STATE_DIR: stateDir,
        GBM_DRY_RUN: 'true',
        GEMINI_API_KEY: 'key',
        GBM_STATE_REPO_DIR: repoDir,
        GBM_STATE_BRANCH: 'state',
      },
      { log: makeLogCollector(logs), run: makeFakeRun(calls, true) },
      async (_crew, options) => {
        await options.save('x');
        return makeShift('2026-12-23T00:00:00.000Z');
      }
    );

    expect(code).toBe(0);
    expect(calls.some((call) => call.command === 'git' && call.cwd === repoDir)).toBe(true);
    expect(logs.some((line) => line.includes('the state could not be pushed:'))).toBe(true);
  });
});
