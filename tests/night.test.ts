import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { makeCrew, settingsFromEnv, type Crew } from '../src/context.js';
import { loadRecord, newRecord, saveRecord, type Candidate } from '../src/issue.js';
import type { ScoutResult } from '../src/scout.js';
import type { CrewStep } from '../src/crew.js';
import {
  beginShift,
  nightShift,
  patrol,
  takeNext,
  workCurrent,
  type NightOptions,
} from '../src/night.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbm-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

interface Harness {
  stateDir: string;
  crew: Crew;
  logs: Array<{ actor: string; message: string }>;
  saves: string[];
  options: NightOptions;
  getTime: () => number;
  advance: (ms: number) => void;
}

function makeCandidates(): Candidate[] {
  return [
    {
      id: 'a-one',
      file: 'src/a.ts',
      functionName: 'one',
      declaration: 'function one()',
      startLine: 1,
      endLine: 10,
      findings: [{ rule: 'typescript:S3776', line: 2, message: 'too complex' }],
    },
    {
      id: 'b-two',
      file: 'src/b.ts',
      functionName: 'two',
      declaration: 'function two()',
      startLine: 1,
      endLine: 20,
      findings: [{ rule: 'typescript:S3776', line: 2, message: 'too complex' }],
    },
  ];
}

function createHarness(scoutOverride?: (crew: Crew) => Promise<ScoutResult>): Harness {
  const root = makeTempDir();
  const stateDir = path.join(root, 'state');
  const workDir = path.join(root, 'work');
  let t = Date.parse('2026-12-23T00:30:00.000Z');
  const logs: Array<{ actor: string; message: string }> = [];
  const saves: string[] = [];

  const settings = settingsFromEnv({
    GBM_STATE_DIR: stateDir,
    GBM_WORK_DIR: workDir,
    GBM_DRY_RUN: '1',
  });

  const crew = makeCrew(settings, {
    now: () => new Date(t),
    sleep: async (ms) => {
      t += ms;
    },
    log: (actor, message) => {
      logs.push({ actor, message });
    },
    run: async () => ({
      code: 0,
      stdout: 'abcdef1234567890\trefs/heads/main\n',
      stderr: '',
      timedOut: false,
    }),
  });

  const defaultScout = async (): Promise<ScoutResult> => ({
    baseSha: 'abc123',
    backlog: 3,
    error: '',
    skipped: [],
    candidates: makeCandidates(),
  });

  const steps: CrewStep[] = [
    {
      id: 'decide',
      run: async (id) => {
        const record = loadRecord(stateDir, id);
        if (record !== undefined) {
          record.verdict = 'merged';
          record.closed = true;
          saveRecord(stateDir, record);
        }
        t += 60000;
        return 'merged';
      },
    },
  ];

  const options: NightOptions = {
    minutes: 60,
    slotMinutes: 20,
    reserveMinutes: 5,
    heartbeatMinutes: 5,
    maxIssues: 8,
    runUrl: '',
    save: async (m) => {
      saves.push(m);
    },
    scoutFn: scoutOverride ?? defaultScout,
    steps,
  };

  return {
    stateDir,
    crew,
    logs,
    saves,
    options,
    getTime: () => t,
    advance: (ms) => {
      t += ms;
    },
  };
}

describe('night', () => {
  it('beginShift opens a new shift and logs shift opened', async () => {
    const h = createHarness();
    const shift = await beginShift(h.crew, h.options);

    expect(shift.handOvers).toBe(0);
    expect(h.logs.some((l) => l.message.includes('shift opened'))).toBe(true);
    expect(h.saves).toContain('shift opened');
  });

  it('beginShift a second time increments handOvers and logs picked up on a fresh machine', async () => {
    const h = createHarness();
    await beginShift(h.crew, h.options);
    h.logs.length = 0;

    const resumed = await beginShift(h.crew, h.options);
    expect(resumed.handOvers).toBe(1);
    expect(h.logs.some((l) => l.message.includes('picked up on a fresh machine'))).toBe(true);
    expect(h.saves).toContain('shift resumed');
  });

  it('takeNext takes a-one, creates its record, and logs the queue line', async () => {
    const h = createHarness();
    const shift = await beginShift(h.crew, h.options);
    h.logs.length = 0;

    const worked = await takeNext(h.crew, shift, h.options);
    expect(worked).toBe('worked');
    expect(shift.current).toBe('a-one');
    expect(shift.attempted).toEqual(['a-one']);
    expect(loadRecord(h.stateDir, 'a-one')).toBeDefined();
    expect(h.logs.some((l) => l.actor === 'scout' && l.message.includes('taking a-one'))).toBe(true);
  });

  it('takeNext returns idle when the maxIssues cap is reached', async () => {
    const h = createHarness();
    const shift = await beginShift(h.crew, h.options);
    h.options.maxIssues = 0;

    const worked = await takeNext(h.crew, shift, h.options);
    expect(worked).toBe('idle');
    expect(h.logs.some((l) => l.message.includes('cap of 0'))).toBe(true);
  });

  it('takeNext returns retry when the scout returns an error', async () => {
    const h = createHarness(async () => ({
      baseSha: '',
      backlog: 0,
      error: 'sonar unreachable',
      skipped: [],
      candidates: [],
    }));
    const shift = await beginShift(h.crew, h.options);

    const worked = await takeNext(h.crew, shift, h.options);
    expect(worked).toBe('retry');
    expect(h.logs.some((l) => l.message.includes('could not build the queue'))).toBe(true);
  });

  it('workCurrent with a throwing step closes the record as refused with crew error reason', async () => {
    const h = createHarness();
    const shift = await beginShift(h.crew, h.options);
    const candidate = makeCandidates()[0];
    expect(candidate).toBeDefined();
    if (candidate === undefined) {
      return;
    }
    saveRecord(h.stateDir, newRecord(candidate, 'abc123'));
    shift.current = candidate.id;

    h.options.steps = [
      {
        id: 'decide',
        run: async () => {
          throw new Error('boom');
        },
      },
    ];

    await workCurrent(h.crew, shift, h.options);
    const rec = loadRecord(h.stateDir, candidate.id);
    expect(rec?.closed).toBe(true);
    expect(rec?.verdict).toBe('refused');
    expect(rec?.reason.startsWith('crew error')).toBe(true);
    expect(shift.current).toBe('');
  });

  it('patrol logs heartbeats containing abcdef1 until target time and calls save', async () => {
    const h = createHarness();
    const shift = await beginShift(h.crew, h.options);
    h.saves.length = 0;

    const until = new Date(h.getTime() + 10 * 60000);
    await patrol(h.crew, shift, until, h.options);

    const patrolLogs = h.logs.filter((l) => l.actor === 'patrol');
    expect(patrolLogs).toHaveLength(2);
    expect(patrolLogs.every((l) => l.message.includes('abcdef1'))).toBe(true);
    expect(h.saves.filter((s) => s === 'patrol')).toHaveLength(2);
  });

  it('patrol returns at once when a STOP file exists', async () => {
    const h = createHarness();
    const shift = await beginShift(h.crew, h.options);
    fs.writeFileSync(path.join(h.stateDir, 'STOP'), '', 'utf8');
    h.saves.length = 0;

    const until = new Date(h.getTime() + 10 * 60000);
    await patrol(h.crew, shift, until, h.options);

    expect(h.logs.filter((l) => l.actor === 'patrol')).toHaveLength(0);
    expect(h.saves).toHaveLength(0);
  });

  it('nightShift handles both candidates, writes morning-report.md, sets finishedAt, and logs summary', async () => {
    const h = createHarness();
    const shift = await nightShift(h.crew, h.options);

    expect(shift.finishedAt).not.toBe('');
    expect(shift.attempted).toEqual(['a-one', 'b-two']);
    expect(fs.existsSync(path.join(h.stateDir, 'morning-report.md'))).toBe(true);
    expect(
      h.logs.some((l) => l.message.includes('morning report written: 2 merged, 0 refused'))
    ).toBe(true);
  });

  it('calling nightShift again on the same state folder logs already finished', async () => {
    const h = createHarness();
    await nightShift(h.crew, h.options);
    h.logs.length = 0;

    const again = await nightShift(h.crew, h.options);
    expect(again.finishedAt).not.toBe('');
    expect(h.logs.some((l) => l.message.includes('already finished'))).toBe(true);
  });
});
